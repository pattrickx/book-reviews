"""Testes LB-13: affiliate_url é o link de compra completo com a tag do usuário.

Regras cobertas:
- o CTA (affiliate_url) é o link enviado pelo usuário, com a tag preservada;
- a URL limpa https://www.amazon.com.br/dp/<ASIN> só serve para scraping e nunca
  aparece em nenhum campo público (resposta de extração, review criada, leitura pública);
- review sem tag / URL limpa não é aceita como CTA (422 na criação; None na leitura pública).

Offline: scraping e Supabase são substituídos por fakes. Execução (a partir de app/):
    python -m pytest tests -q
"""
import os
import re
import sys

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from fastapi.testclient import TestClient  # noqa: E402

from affiliate import links, service  # noqa: E402
from api.routers import reviews as reviews_router  # noqa: E402
from auth import require_session  # noqa: E402
from main import app  # noqa: E402

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures")
FRIEREN = "6525922518"
SABOROSO = "6555981881"
TAG_A = "usuario-a-20"
TAG_B = "outro-leitor-21"


def _html(asin):
    with open(os.path.join(FIXTURES, f"{asin}.html"), encoding="utf-8") as f:
        return f.read()

CLEAN = f"https://www.amazon.com.br/dp/{FRIEREN}"
CLEAN_RE = re.compile(r"amazon\.com\.br/dp/" + FRIEREN + r"(?![A-Za-z0-9?])")


def _no_clean_url(text: str) -> bool:
    """True se a URL limpa aparece sem tag (inclusive dentro de JSON). Links com ?tag= são CTA."""
    return CLEAN_RE.search(text) is None


# ── validação defensiva de origem ──────────────────────────────────────────────
@pytest.mark.parametrize("host", ["amazon.com.br", "www.amazon.com.br"])
def test_origens_amazon_exatas_sao_aceitas(host):
    url = f"https://{host}/dp/{FRIEREN}?tag={TAG_A}"
    assert links.is_purchase_link(url)
    assert links.normalize_amazon_link(url).asin == FRIEREN


def test_origem_amazon_com_porta_443_explicita_e_aceita():
    url = f"https://www.amazon.com.br:443/dp/{FRIEREN}?tag={TAG_A}"
    assert links.is_purchase_link(url)
    assert links.normalize_amazon_link(url).asin == FRIEREN


@pytest.mark.parametrize("url", [
    f"http://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
    f"https://shop.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
    f"https://smile.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
    f"https://amazon.com.br.evil.test/dp/{FRIEREN}?tag={TAG_A}",
    f"https://www.amazon.com.br.:444/dp/{FRIEREN}?tag={TAG_A}",
    f"https://www.amazon.com.br:444/dp/{FRIEREN}?tag={TAG_A}",
    f"https://user@www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
    f"https://@www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
    f"https://www.amazon.com.br:bad/dp/{FRIEREN}?tag={TAG_A}",
    f"https://www.amazon.com.br\\\\@evil.test/dp/{FRIEREN}?tag={TAG_A}",
    f"https://www.amazon.com.br /dp/{FRIEREN}?tag={TAG_A}",
])
def test_origens_invalidas_rejeitadas_sem_excecao_cta(url):
    assert links.is_purchase_link(url) is False
    with pytest.raises(links.LinkError, match="Origem Amazon inválida"):
        links.normalize_amazon_link(url)


def test_extracao_invalida_nao_faz_fetch():
    bad = f"https://user@www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}"
    calls = []
    with pytest.raises(links.LinkError):
        service.extract_from_link(bad, fetch=lambda *a, **k: calls.append(a),
                                  sleep=lambda *a: calls.append(a))
    assert calls == []


# ── extração: CTA = link completo com a tag do usuário ─────────────────────────
@pytest.mark.parametrize("tag", [TAG_A, TAG_B, "livrinho-20"])
def test_cta_is_full_link_with_user_tag_preserved(tag):
    link = f"https://www.amazon.com.br/dp/{FRIEREN}?tag={tag}&ref=sr_1_1&linkCode=ll1"
    res = service.extract_from_link(
        link, fetch=lambda url, timeout: _html(FRIEREN), sleep=lambda s: None
    )
    assert res.status == "verified"
    assert res.product["affiliate_url"] == link
    assert res.product["affiliate_tag"] == tag
    assert links.parse_tag(res.product["affiliate_url"]) == tag
    assert res.product["affiliate_url"] != CLEAN


def test_cta_keeps_user_path_variant_not_clean_url():
    link = f"https://www.amazon.com.br/Frieren-vol-10/dp/{FRIEREN}/?tag={TAG_A}#customerReviews"
    res = service.extract_from_link(
        link, fetch=lambda url, timeout: _html(FRIEREN), sleep=lambda s: None
    )
    assert res.product["affiliate_url"] == link
    assert res.product["affiliate_url"] != CLEAN


def test_fetch_is_clean_url_but_cta_is_not():
    seen = []
    link = f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}"

    def fake_fetch(url, timeout):
        seen.append(url)
        return _html(FRIEREN)

    res = service.extract_from_link(link, fetch=fake_fetch, sleep=lambda s: None)
    assert seen == [CLEAN]  # scraping usa a URL limpa
    assert res.product["affiliate_url"] == link  # CTA usa o link com tag


def test_clean_url_absent_from_every_public_field_of_extraction_result():
    link = f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}"
    res = service.extract_from_link(
        link, fetch=lambda url, timeout: _html(FRIEREN), sleep=lambda s: None
    )
    for value in res.product.values():
        assert not (isinstance(value, str) and value == CLEAN), value
    assert CLEAN not in str(res.product).replace(link, "")


def test_pending_result_has_no_product_and_no_cta():
    from affiliate.scraper import FetchError

    def boom(url, timeout):
        raise FetchError("HTTP 503", status=503)

    link = f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}"
    res = service.extract_from_link(link, fetch=boom, sleep=lambda s: None)
    assert res.status == "pending"
    assert res.product is None
    assert CLEAN not in res.reason


def test_endpoint_response_cta_uses_tagged_link_and_no_clean_url(monkeypatch):
    import books_store  # LB-16: gravação em books stubada (sem Supabase no teste)
    monkeypatch.setattr(books_store, "upsert_verified_book", lambda product: None)
    from api.routers import affiliate as _aff_router
    monkeypatch.setattr(_aff_router, 'upsert_verified_book', lambda product: None)
    link = f"https://www.amazon.com.br/dp/{SABOROSO}?tag={TAG_B}"
    monkeypatch.setattr(service.scraper, "fetch_page", lambda url, *, timeout: _html(SABOROSO))
    monkeypatch.setattr(service, "pause_between_requests", lambda rng: 0.0)
    app.dependency_overrides[require_session] = lambda: None
    try:
        r = TestClient(app).post("/api/affiliate/extract", json={"url": link})
    finally:
        app.dependency_overrides.clear()
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "verified"
    assert body["product"]["affiliate_url"] == link
    assert body["product"]["affiliate_tag"] == TAG_B
    assert _no_clean_url(r.text)


# ── criação de review: CTA recusado sem tag ────────────────────────────────────
class _FakeTable:
    def __init__(self, rows=None):
        self.rows = rows if rows is not None else []
        self.inserted = []
        self._filters = []

    def select(self, *args, count=None):
        self._count = count
        return self

    def eq(self, col, val):
        self._filters.append((col, val))
        return self

    def insert(self, payload):
        self.inserted.append(payload)
        # Add the row to rows with generated id and created_at
        row = {"id": str(len(self.rows) + 1), "created_at": "2026-01-01T00:00:00Z", **payload}
        self.rows.append(row)
        return self

    def order(self, *a, **k):
        return self

    def range(self, start, end):
        """Define range for next execute call (inclusive, 0-indexed)."""
        self._range = (start, end)
        return self

    def execute(self):
        class R:
            data = []
            count = None
        r = R()
        # Handle select with filters
        if self._filters:
            r.data = [x for x in self.rows if all(x.get(c) == v for c, v in self._filters)]
        else:
            r.data = self.rows[:]
        # Handle count
        if getattr(self, "_count", None) == "exact":
            r.count = len(r.data)
        return r


@pytest.fixture
def review_table(monkeypatch):
    t = _FakeTable()
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: t)
    app.dependency_overrides[require_session] = lambda: None
    yield t
    app.dependency_overrides.clear()


def _create_body(affiliate_url):
    return {
        "book_title": "Frieren vol. 10",
        "asin": FRIEREN,
        "reviewer_rating": 5,
        "affiliate_url": affiliate_url,
        "source": "manual",
    }


def test_create_review_with_clean_url_is_rejected_422(review_table):
    r = TestClient(app).post("/api/reviews", json=_create_body(CLEAN))
    assert r.status_code == 422
    assert review_table.inserted == []  # nada gravado


def test_create_review_with_tagged_link_stores_cta_and_tag(review_table):
    link = f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}&ref=x"
    r = TestClient(app).post("/api/reviews", json=_create_body(link))
    assert r.status_code == 201
    assert review_table.inserted[0]["affiliate_url"] == link
    assert review_table.inserted[0]["affiliate_tag"] == TAG_A
    assert r.json()["affiliate_url"] == link
    assert r.json()["affiliate_tag"] == TAG_A


def test_create_review_rejects_foreign_domain_cta(review_table):
    r = TestClient(app).post(
        "/api/reviews", json=_create_body(f"https://evil.com/dp/{FRIEREN}?tag={TAG_A}")
    )
    assert r.status_code == 422
    assert review_table.inserted == []


@pytest.mark.parametrize("url", [
    f"http://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
    f"https://shop.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
    f"https://smile.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
    f"https://www.amazon.com.br:444/dp/{FRIEREN}?tag={TAG_A}",
    f"https://user@www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
    f"https://www.amazon.com.br:bad/dp/{FRIEREN}?tag={TAG_A}",
])
def test_create_rejects_invalid_origins_without_writing(review_table, url):
    r = TestClient(app).post("/api/reviews", json=_create_body(url))
    assert r.status_code == 422
    assert review_table.inserted == []


def test_create_rejects_smile_amazon_subdomain(review_table):
    url = f"https://smile.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}"
    r = TestClient(app).post("/api/reviews", json=_create_body(url))
    assert r.status_code == 422
    assert review_table.inserted == []


# ── leitura pública: URL limpa nunca sai ───────────────────────────────────────
def _published(slug, affiliate_url):
    return {
        "id": slug, "slug": slug, "book_title": slug, "asin": FRIEREN,
        "reviewer_rating": 4, "affiliate_url": affiliate_url, "affiliate_tag": None,
        "source": "manual", "status": "published", "created_at": "2026-01-01T00:00:00Z",
    }


@pytest.fixture
def public_table(monkeypatch):
    rows = [
        _published("com-tag", f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}"),
        _published("legado-limpo", CLEAN),  # dado legado sem tag
        _published("legado-origem-invalida", f"https://evil.com/dp/{FRIEREN}?tag={TAG_A}"),
    ]
    t = _FakeTable(rows)
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: t)
    return t


def test_public_get_returns_tagged_cta_intact(public_table):
    r = TestClient(app).get("/api/reviews/com-tag")
    assert r.status_code == 200
    assert r.json()["affiliate_url"] == f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}"
    assert r.json()["affiliate_tag"] == TAG_A


def test_public_get_hides_clean_legacy_url(public_table):
    r = TestClient(app).get("/api/reviews/legado-limpo")
    assert r.status_code == 200
    assert r.json()["affiliate_url"] is None
    assert r.json()["affiliate_tag"] is None
    assert _no_clean_url(r.text)


def test_public_list_never_contains_clean_url(public_table):
    r = TestClient(app).get("/api/reviews")
    assert r.status_code == 200
    assert _no_clean_url(r.text)
    by_slug = {i["slug"]: i for i in r.json()["items"]}
    assert by_slug["com-tag"]["affiliate_url"].endswith(f"?tag={TAG_A}")
    assert by_slug["legado-limpo"]["affiliate_url"] is None
    assert by_slug["legado-origem-invalida"]["affiliate_url"] is None
    assert by_slug["legado-origem-invalida"]["affiliate_tag"] is None
