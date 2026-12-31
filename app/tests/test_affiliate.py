"""Testes LB-10/LB-17: extração por scraping a partir do link completo de afiliado (offline).

Sem rede: as páginas reais estão salvas em tests/fixtures/<ASIN>.html (obtidas
pelo navegador, pois curl recebe 503). Nenhuma requisição real é feita.
Regra: o scraping só busca https://www.amazon.com.br/dp/<ASIN> (sem tag).
affiliate_url (CTA de compra) é o link completo enviado, com a tag do usuário.
Execução (a partir de app/):  python -m pytest tests -q
"""
import os
import random
import sys
from types import SimpleNamespace

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from affiliate import links, scraper, service  # noqa: E402
from schemas import AffiliateExtractRequest, ReviewCreate  # noqa: E402

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures")

FRIEREN = "6525922518"  # 'Frieren e a jornada para o além vol. 10' (decisão provisória)
SABOROSO = "6555981881"  # Saboroso Cadáver
JANTAR = "8535928359"  # Jantar secreto
ASINS = [FRIEREN, SABOROSO, JANTAR]

TAG_A = "usuario-a-20"
TAG_B = "outro-leitor-21"


def _html(asin):
    with open(os.path.join(FIXTURES, f"{asin}.html"), encoding="utf-8") as f:
        return f.read()


# ── normalização de links completos ─────────────────────────────────
@pytest.mark.parametrize(
    "link, asin, tag",
    [
        (f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}&ref=sr_1_1&linkCode=ll1", FRIEREN, TAG_A),
        (f"https://amazon.com.br/gp/product/{SABOROSO}/ref=ox_sc_act?tag={TAG_B}", SABOROSO, TAG_B),
        (f"https://www.amazon.com.br/Frieren-vol-10/dp/{FRIEREN}/?tag={TAG_A}#customerReviews", FRIEREN, TAG_A),
        (f"HTTPS://WWW.AMAZON.COM.BR/dp/{JANTAR}", JANTAR, None),
        (f"https://www.amazon.com.br/dp/{JANTAR}?tag=", JANTAR, None),
    ],
)
def test_full_links_normalize_to_clean_dp_url(link, asin, tag):
    n = links.normalize_amazon_link(link)
    assert n.asin == asin
    assert n.clean_url == f"https://www.amazon.com.br/dp/{asin}"
    assert "?" not in n.clean_url and "#" not in n.clean_url
    assert n.tag == tag


def test_asin_is_uppercased_from_path():
    assert links.normalize_amazon_link("https://www.amazon.com.br/dp/b08zk6n3xz").asin == "B08ZK6N3XZ"


@pytest.mark.parametrize(
    "link",
    [
        "https://amzn.to/3abcDEF",  # encurtado: não aceito
        "https://a.co/d/abc123",
        f"https://www.amazon.com/dp/{FRIEREN}",  # outro domínio Amazon
        f"https://www.amazon.com.mx/dp/{FRIEREN}",
        f"https://evil.com/dp/{FRIEREN}",
        f"https://amazon.com.br.evil.com/dp/{FRIEREN}",
        f"ftp://www.amazon.com.br/dp/{FRIEREN}",
        "https://www.amazon.com.br/s?k=livro",  # sem ASIN
        "https://www.amazon.com.br/dp/65259225",  # 8 caracteres
        "https://www.amazon.com.br/dp/6525922519",  # checksum ISBN-10 errado
        f"https://www.amazon.com.br/dp/{JANTAR[:-1]}8",  # checksum errado
        "",
    ],
)
def test_invalid_links_are_rejected(link):
    with pytest.raises(links.LinkError):
        links.normalize_amazon_link(link)


@pytest.mark.parametrize("asin", ASINS)
def test_reference_asins_are_valid_isbn10(asin):
    assert links.is_isbn10_valid(asin)


def test_isbn10_checksum_with_x_check_digit():
    assert links.is_isbn10_valid("080442957X")  # exemplo clássico de ISBN-10 com X
    assert not links.is_isbn10_valid("080442957x")
    assert not links.is_isbn10_valid("0804429570")


# ── parsing das páginas reais (fixtures) ────────────────────────────
def test_frieren_fixture_extracts_name_prices_discount_and_image():
    d = scraper.parse_product_page(_html(FRIEREN))
    assert "Frieren e a jornada para o além vol. 10" in d["name"]
    assert d["current_price"] == 38.99
    assert d["previous_price"] == 46.90
    assert d["discount_pct"] == round((46.90 - 38.99) / 46.90 * 100, 1)  # 16.9
    assert d["image_url"].startswith("https://m.media-amazon.com/images/I/91Ub-92UXxL")
    assert "._SY342_" not in d["image_url"]  # sufixo de tamanho removido


def test_saboroso_fixture_extracts_prices_and_discount():
    d = scraper.parse_product_page(_html(SABOROSO))
    assert d["name"] == "Saboroso Cadáver"
    assert d["current_price"] == 47.59
    assert d["previous_price"] == 74.90
    assert d["discount_pct"] == round((74.90 - 47.59) / 74.90 * 100, 1)  # 36.5


def test_jantar_fixture_extracts_prices_and_discount():
    d = scraper.parse_product_page(_html(JANTAR))
    assert d["name"] == "Jantar secreto"
    # Acessibilidade (a-offscreen) e JSON do buybox concordam em 52,40.
    assert d["current_price"] == 52.40
    assert d["previous_price"] == 74.90
    assert d["discount_pct"] == round((74.90 - 52.40) / 74.90 * 100, 1)  # 30.0


def test_previous_price_only_when_greater_than_current():
    html = """<html><body><span id="productTitle">Livro</span>
    <div id="corePrice_feature_div"><span class="a-price"><span class="a-offscreen">R$ 80,00</span></span></div>
    <span class="basisPrice"><span class="a-offscreen">R$ 60,00</span></span></body></html>"""
    d = scraper.parse_product_page(html)
    assert d["current_price"] == 80.0
    assert d["previous_price"] is None and d["discount_pct"] is None


def test_page_without_price_returns_none_no_partial_data():
    html = '<html><head><title>Robot Check</title></head><body><span id="productTitle">Livro</span></body></html>'
    assert scraper.parse_product_page(html) is None


def test_buybox_json_fallback_when_no_price_selector_matches():
    html = '<html><body><script>{"priceAmount":38.99}</script></body></html>'
    assert scraper.parse_product_page(html)["current_price"] == 38.99


@pytest.mark.parametrize("host", ["m.media-amazon.com", "images-na.ssl-images-amazon.com"])
@pytest.mark.parametrize("port", ["", ":443"])
def test_cover_accepts_only_exact_https_image_hosts(host, port):
    url = f"https://{host}{port}/images/I/cover._SY342_.jpg"
    html = f'<html><body><img id="landingImage" src="{url}"></body></html>'
    assert scraper._imagem(scraper.BeautifulSoup(html, "lxml")) == f"https://{host}{port}/images/I/cover.jpg"


@pytest.mark.parametrize("url", [
    "http://m.media-amazon.com/images/I/a.jpg",
    "https://evilm.media-amazon.com/images/I/a.jpg",
    "https://m.media-amazon.com.evil.test/images/I/a.jpg",
    "https://user@m.media-amazon.com/images/I/a.jpg",
    "https://@m.media-amazon.com/images/I/a.jpg",
    "https://m.media-amazon.com:444/images/I/a.jpg",
    "https://m.media-amazon.com:/images/I/a.jpg",
    "https://m.media-amazon.com:notaport/images/I/a.jpg",
    " https://m.media-amazon.com/images/I/a.jpg",
    "https://m.media-amazon.com\\\\@evil.test/a.jpg",
])
def test_invalid_cover_candidates_are_discarded(url):
    html = f'<html><body><img id="landingImage" src="{url}"></body></html>'
    assert scraper._imagem(scraper.BeautifulSoup(html, "lxml")) == ""


def test_invalid_primary_uses_valid_dynamic_then_ignores_larger_invalid_candidate():
    html = '''<html><body><img id="landingImage" src="http://bad.test/a.jpg"
      data-a-dynamic-image='{"https://m.media-amazon.com/images/I/small.jpg":[100,100],
      "https://evil.test/images/I/huge.jpg":[999,999]}'></body></html>'''
    assert scraper._imagem(scraper.BeautifulSoup(html, "lxml")) == "https://m.media-amazon.com/images/I/small.jpg"


def test_invalid_cover_falls_back_to_valid_og_image_and_metadata_survive():
    html = '''<html><head><meta property="og:image" content="https://images-na.ssl-images-amazon.com/images/I/og._SX1_.jpg"></head><body>
    <span id="productTitle">Livro</span><div id="corePrice_feature_div"><span class="a-price"><span class="a-offscreen">R$ 38,99</span></span></div>
    <span class="basisPrice"><span class="a-offscreen">R$ 46,90</span></span><img id="landingImage" src="https://wrong.test/a.jpg">
    <div id="detailBullets_feature_div"><li>ISBN-13: 9781234567897</li></div>
    </body></html>'''
    result = scraper.parse_product_page(html)
    assert result["image_url"] == "https://images-na.ssl-images-amazon.com/images/I/og.jpg"
    assert (result["current_price"], result["previous_price"], result["discount_pct"]) == (38.99, 46.9, 16.9)
    assert result["name"] == "Livro" and result["book_isbn"] == "9781234567897"


@pytest.mark.parametrize("cover", ["<img id='landingImage' src='https://invalid.example/cover.jpg'>", ""])
def test_service_verifies_product_when_cover_is_invalid_or_missing(cover):
    html = f'''<html><body><span id="productTitle">Livro verificado</span>
    <div id="corePrice_feature_div"><span class="a-price"><span class="a-offscreen">R$ 38,99</span></span></div>
    <span class="basisPrice"><span class="a-offscreen">R$ 46,90</span></span>
    <div id="detailBullets_feature_div"><li>ISBN-13: 9781234567897</li></div>{cover}</body></html>'''
    calls, sleeps = [], []
    result = service.extract_from_link(
        f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
        fetch=lambda url, *, timeout: calls.append((url, timeout)) or html,
        sleep=sleeps.append,
        rng=random.Random(1),
    )
    assert result.status == "verified"
    assert result.product["image_url"] == ""
    assert result.product["name"] == "Livro verificado"
    assert result.product["book_isbn"] == "9781234567897"
    assert (result.product["current_price"], result.product["previous_price"], result.product["discount_pct"]) == (38.99, 46.9, 16.9)
    assert calls == [(f"https://www.amazon.com.br/dp/{FRIEREN}", scraper.REQUEST_TIMEOUT_S)]
    assert sleeps[-1] == 1.5


def test_invalid_primary_and_og_yield_empty_image():
    html = '''<html><body><img id="landingImage" src="https://wrong.test/a.jpg"></body>
    <head><meta property="og:image" content="https://m.media-amazon.com.evil.test/a.jpg"></head></html>'''
    assert scraper._imagem(scraper.BeautifulSoup(html, "lxml")) == ""


# ── serviço: fluxo completo com fetch e pausa falsos ────────────────
def test_verified_flow_fetches_only_clean_url_and_keeps_tag_out_of_scrape():
    calls, sleeps = [], []
    link = f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}&ref=x"

    def fake_fetch(url, *, timeout):
        calls.append((url, timeout))
        return _html(FRIEREN)

    res = service.extract_from_link(link, fetch=fake_fetch, sleep=sleeps.append, rng=random.Random(1))
    assert res.status == "verified"
    assert calls == [(f"https://www.amazon.com.br/dp/{FRIEREN}", scraper.REQUEST_TIMEOUT_S)]
    assert TAG_A not in calls[0][0]  # tag nunca vai para a URL buscada
    assert res.product["affiliate_tag"] == TAG_A
    # CTA de compra: link completo enviado pelo usuário, com a tag dele.
    assert res.product["affiliate_url"] == link
    assert res.product["current_price"] == 38.99 and res.product["previous_price"] == 46.90


def test_random_pause_is_between_1_and_20_seconds_before_request():
    order, sleeps = [], []
    for seed in range(50):
        sleeps.clear()
        order.clear()
        service.extract_from_link(
            f"https://www.amazon.com.br/dp/{SABOROSO}?tag={TAG_B}",
            fetch=lambda url, *, timeout: order.append("fetch") or _html(SABOROSO),
            sleep=lambda s: (sleeps.append(s), order.append("sleep")),
            rng=random.Random(seed),
        )
        assert 1.0 <= sleeps[0] <= 20.0
        assert sleeps[1] == 1.5  # delay do promo-extractor
        assert order == ["sleep", "sleep", "fetch"]  # pausas antes da requisição


def test_pause_helper_bounds():
    rng = random.Random(7)
    values = [service.pause_between_requests(rng) for _ in range(2000)]
    assert min(values) >= 1.0 and max(values) <= 20.0
    assert len(set(round(v, 3) for v in values)) > 100  # de fato aleatória


@pytest.mark.parametrize("status", [503, 500, 404])
def test_http_error_is_pending_without_partial_data(status):
    def fetch_fail(url, *, timeout):
        raise scraper.FetchError(f"HTTP {status}", status=status)

    res = service.extract_from_link(f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}",
                                    fetch=fetch_fail, sleep=lambda s: None)
    assert res.status == "pending"
    assert res.product is None
    assert res.asin == FRIEREN and res.tag == TAG_A


def test_timeout_or_network_error_is_pending():
    def fetch_timeout(url, *, timeout):
        raise scraper.FetchError("falha de rede ou timeout")

    res = service.extract_from_link(f"https://www.amazon.com.br/dp/{JANTAR}?tag={TAG_A}",
                                    fetch=fetch_timeout, sleep=lambda s: None)
    assert res.status == "pending" and res.product is None


def test_page_without_price_is_pending_without_partial_data():
    res = service.extract_from_link(
        f"https://www.amazon.com.br/dp/{JANTAR}?tag={TAG_A}",
        fetch=lambda url, *, timeout: "<html><title>Página</title><span id='productTitle'>Livro</span></html>",
        sleep=lambda s: None,
    )
    assert res.status == "pending" and res.product is None
    assert "sem preço" in res.reason


def test_link_without_tag_is_pending_and_never_fetches():
    calls = []
    res = service.extract_from_link(f"https://www.amazon.com.br/dp/{FRIEREN}",
                                    fetch=lambda *a, **k: calls.append(1), sleep=lambda s: calls.append(2))
    assert res.status == "pending" and calls == []


def test_invalid_host_raises_link_error_before_any_request():
    calls = []
    with pytest.raises(links.LinkError):
        service.extract_from_link("https://amzn.to/abc", fetch=lambda *a, **k: calls.append(1),
                                  sleep=lambda s: calls.append(2))
    assert calls == []


# ── endpoint ─────────────────────────────────────────────────────────
def test_endpoint_requires_session(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", "segredo-de-teste-muito-longo-0123456789")
    from fastapi.testclient import TestClient
    from main import app

    client = TestClient(app)
    r = client.post("/api/affiliate/extract", json={"url": f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}"})
    assert r.status_code == 401


def test_endpoint_rejects_foreign_host_with_422():
    from fastapi.testclient import TestClient
    from auth import require_session
    from main import app

    app.dependency_overrides[require_session] = lambda: None
    try:
        r = TestClient(app).post("/api/affiliate/extract", json={"url": "https://amzn.to/abc123"})
    finally:
        app.dependency_overrides.clear()
    assert r.status_code == 422


def test_endpoint_verified_response_with_fixture(monkeypatch):
    import books_store  # LB-16: gravação em books stubada (sem Supabase no teste)
    monkeypatch.setattr(books_store, "upsert_verified_book", lambda product: None)
    from api.routers import affiliate as _aff_router
    monkeypatch.setattr(_aff_router, 'upsert_verified_book', lambda product: None)
    from fastapi.testclient import TestClient
    from auth import require_session
    from main import app

    link = f"https://www.amazon.com.br/dp/{FRIEREN}?tag={TAG_A}"
    monkeypatch.setattr(service.scraper, "fetch_page", lambda url, *, timeout: _html(FRIEREN))
    monkeypatch.setattr(service, "pause_between_requests", lambda rng: 0.0)
    app.dependency_overrides[require_session] = lambda: None
    try:
        r = TestClient(app).post("/api/affiliate/extract", json={"url": link})
    finally:
        app.dependency_overrides.clear()
    body = r.json()
    assert r.status_code == 200 and body["status"] == "verified"
    assert body["product"]["affiliate_tag"] == TAG_A
    assert body["product"]["affiliate_url"] == link


# ── LB-17: link longo (705+ chars) aceito na extração e na criação ──────────
from schemas import AffiliateExtractRequest, ReviewCreate  # noqa: E402

SABOROSO_LONG_LINK = (
    "https://www.amazon.com.br/Saboroso-Cad%C3%A1ver-Agustina-Bazterrica/dp/6555981881"
    "?__mk_pt_BR=%C3%85M%C3%85%C5%BD%C3%95%C3%91&crid=502S32WE4CR7"
    "&dib=eyJ2IjoiMSJ9.n3yasiPc3N5ySJzYkkmLCu4VasyeN2Wgf9O3YktgFVRIoeJ7RmQyZh53f6xmDJMMhWE6"
    "-Z7gvmGCENiKOJhZvUnwR0kXbAL-SVOvmai1yJGRs6C3g3gIa7drjQYj4SlVa__OJWsuOzbkRvVKFTKXsz7K2D3XD0izKVyFXbaQCyi76rWFF-dGGriml48lk9d9F1TAapdgXnfyp07wDK6mriOAuyG3rSRsekbtfpHbiebwChgNLjHFValjQp8MfEOYs0ke8Yu-uHrm-QmZ4oSd-WpLgarqu74YZ6fvAY4oLO8"
    ".k7rk4xNLnrfX_-YDF3lUY4iqz9IZwYEZ2PB2XbLIud4&dib_tag=se"
    "&keywords=Saboroso%2BCad%C3%A1ver&qid=1798046786"
    "&sprefix=saboroso%2Bcad%C3%A1ver%2Caps%2C410&sr=8-1&th=1"
    "&linkCode=ll2&tag=pattrickx-20"
    "&linkId=4a1b278923d45dc892457a3e921dd9f3&ref_=as_li_ss_tl"
)


def test_saboroso_long_link_normalizes_and_preserves_tag():
    n = links.normalize_amazon_link(SABOROSO_LONG_LINK)
    assert n.asin == "6555981881"
    assert n.tag == "pattrickx-20"
    assert n.clean_url == "https://www.amazon.com.br/dp/6555981881"
    assert len(SABOROSO_LONG_LINK) == 705


def test_affiliate_extract_request_accepts_705_char_link():
    req = AffiliateExtractRequest(url=SABOROSO_LONG_LINK)
    assert req.url == SABOROSO_LONG_LINK
    assert len(req.url) == 705


def test_review_create_accepts_705_char_affiliate_url():
    review = ReviewCreate(book_title="Saboroso Cadáver", asin="6555981881", reviewer_rating=4,
                         source="manual", affiliate_url=SABOROSO_LONG_LINK)
    assert len(review.affiliate_url) == 705
    assert review.affiliate_url == SABOROSO_LONG_LINK


def test_affiliate_extract_endpoint_accepts_705_char_link(monkeypatch):
    """O link de 705 caracteres não devolve mais 422 (antes: max_length=500)."""
    import books_store
    monkeypatch.setattr(books_store, "upsert_verified_book", lambda product: None)
    from api.routers import affiliate as _aff_router
    monkeypatch.setattr(_aff_router, "upsert_verified_book", lambda product: None)
    monkeypatch.setattr(service.scraper, "fetch_page",
                        lambda url, *, timeout: _html(SABOROSO))
    monkeypatch.setattr(service, "pause_between_requests", lambda rng: 0.0)

    from fastapi.testclient import TestClient
    from auth import require_session
    from main import app

    app.dependency_overrides[require_session] = lambda: None
    try:
        r = TestClient(app).post("/api/affiliate/extract", json={"url": SABOROSO_LONG_LINK})
    finally:
        app.dependency_overrides.clear()

    assert r.status_code == 200, f"expected 200, got {r.status_code}: {r.json()}"
    body = r.json()
    assert body["status"] == "verified"
    assert body["product"]["asin"] == "6555981881"
    assert body["product"]["affiliate_tag"] == "pattrickx-20"
    assert body["product"]["affiliate_url"] == SABOROSO_LONG_LINK
    assert len(body["product"]["affiliate_url"]) == 705


def test_affiliate_extract_request_rejects_over_2048():
    too_long = SABOROSO_LONG_LINK + "x" * (2048 - 705 + 1)
    with pytest.raises(ValueError):
        AffiliateExtractRequest(url=too_long)


# ── review: affiliate_tag gravada a partir da URL de afiliado ────────
@pytest.mark.parametrize("tag", [TAG_A, TAG_B])
def test_review_insert_records_affiliate_tag_from_url(monkeypatch, tag):
    import asyncio

    from api.routers import reviews as reviews_router
    from schemas import ReviewCreate

    captured = {}

    class FakeInsert:
        def __init__(self, payload):
            captured["payload"] = payload

        def execute(self):
            return SimpleNamespace(data=[{"id": "1", "created_at": "2026-01-01T00:00:00Z", **captured["payload"]}])

    class FakeSelect:
        def eq(self, *_):
            return self

        def execute(self):
            return SimpleNamespace(data=[])  # pré-checagem de slug: sem duplicata

    class FakeTable:
        def select(self, *_):
            return FakeSelect()

        def insert(self, payload):
            return FakeInsert(payload)

    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: FakeTable())
    review = ReviewCreate(book_title="Livro", asin=FRIEREN, reviewer_rating=4, source="creators",
                          affiliate_url=f"https://www.amazon.com.br/dp/{FRIEREN}?tag={tag}")
    body = asyncio.run(reviews_router.create_review(review))
    assert captured["payload"]["affiliate_tag"] == tag
    assert body.affiliate_tag == tag


def test_fetch_page_rejects_body_over_byte_limit(monkeypatch):
    import io
    monkeypatch.setattr(scraper, "MAX_BYTES", 100)

    class Resp(io.BytesIO):
        def geturl(self):
            return "https://www.amazon.com.br/dp/6525922518"

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    class Opener:
        def open(self, req, timeout=None):
            assert timeout == scraper.REQUEST_TIMEOUT_S
            return Resp(b"x" * 500)

    with pytest.raises(scraper.FetchError, match="limite de bytes"):
        scraper.fetch_page("https://www.amazon.com.br/dp/6525922518", opener=Opener())
