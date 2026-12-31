"""Testes LB-9: publicar/despublicar review com regras de extraction e link.

Cobre: 401 sem sessão, 409 quando não verificado ou link inválido, 200 com
verificação completa e leitura pública após publicar/despublicar.

Execução (a partir de app/):  python -m pytest tests -q
Supabase é substituído por fakes em memória; nenhuma chamada de rede é feita.
"""
import os
import sys

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from fastapi.testclient import TestClient  # noqa: E402

import auth  # noqa: E402
from api.routers import reviews as reviews_router  # noqa: E402
from main import app  # noqa: E402
from publication import (  # noqa: E402
    REASON_AFFILIATE_TAG_MISMATCH,
    REASON_AFFILIATE_TAG_MISSING,
    REASON_AFFILIATE_URL_MISSING,
    REASON_ASIN_INVALID,
    REASON_EXTRACTION_NOT_VERIFIED,
    publication_blockers,
)

# E-mails: testes não podem disparar e-mail (ainda não há envio no caminho
# de publicação; se algum dia houver, isso é só o cliente SMTP padrão).
os.environ.setdefault("EMAIL_MODE", "log")

PASSWORD = "senha-de-teste-123"
SECRET = "segredo-de-teste-muito-longo-0123456789"
ASIN = "B0TESTE001"
URL = f"https://www.amazon.com.br/dp/{ASIN}?tag=livrinho-20"


class FakeTable:
    """Tabela em memória: select/eq/insert/update/delete encadeados, como PostgREST."""

    def __init__(self, rows):
        self.rows = rows  # lista compartilhada entre chamadas
        self._op = None
        self._filters = []
        self._payload = None

    def select(self, *args, count=None):
        self._op = "select"
        self._count = count
        return self

    def eq(self, col, val):
        self._filters.append((col, val))
        return self

    def insert(self, payload):
        self._op, self._payload = "insert", payload
        return self

    def update(self, payload):
        self._op, self._payload = "update", payload
        return self

    def delete(self):
        self._op = "delete"
        return self

    def _match(self):
        return [r for r in self.rows if all(r.get(c) == v for c, v in self._filters)]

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
        if self._op == "select":
            r.data = [dict(x) for x in self._match()]
            if self._count == "exact":
                r.count = len(r.data)
        elif self._op == "update":
            hit = self._match()
            for row in hit:
                row.update(self._payload)
            r.data = [dict(x) for x in hit]
        elif self._op == "delete":
            hit = self._match()
            for row in hit:
                self.rows.remove(row)
            r.data = hit
        elif self._op == "insert":
            row = {"id": str(len(self.rows) + 1), "created_at": "2026-01-01T00:00:00Z", **self._payload}
            self.rows.append(row)
            r.data = [row]
        # Apply range if set
        if getattr(self, '_range', None) is not None:
            start, end = self._range
            r.data = r.data[start : end + 1]
        return r


def _review(**over):
    row = {
        "id": "r1",
        "slug": "dom-casmurro",
        "book_title": "Dom Casmurro",
        "asin": ASIN,
        "reviewer_rating": 5,
        "affiliate_url": URL,
        "affiliate_tag": "livrinho-20",
        "source": "creators",
        "status": "draft",
        "created_at": "2026-01-01T00:00:00Z",
    }
    row.update(over)
    return row


def _book(status="verified", asin=ASIN):
    return {"id": "b1", "asin": asin, "title": "Dom Casmurro", "extraction_status": status}


@pytest.fixture
def stores(monkeypatch):
    reviews = [_review()]
    books = [_book()]
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: FakeTable(reviews))
    monkeypatch.setattr(reviews_router, "get_books_table", lambda: FakeTable(books))
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", auth.hash_password(PASSWORD, n=2**10))
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    return {"reviews": reviews, "books": books}


@pytest.fixture
def client(stores):
    c = TestClient(app)
    c.cookies.set("session", auth.issue_session_token(SECRET))
    return c


def _status(stores, slug="dom-casmurro"):
    return next(r for r in stores["reviews"] if r["slug"] == slug)["status"]


# ── Função pura: regras de publicação ────────────────────────────
def test_blockers_empty_when_everything_valid():
    assert publication_blockers(_review(), _book()) == []


def test_blockers_book_missing_or_not_verified():
    assert REASON_EXTRACTION_NOT_VERIFIED in publication_blockers(_review(), None)
    for st in ("pending", "no_offer", "failed"):
        assert publication_blockers(_review(), _book(st)) == [REASON_EXTRACTION_NOT_VERIFIED]


def test_blockers_link_and_tag_rules():
    assert publication_blockers(_review(affiliate_url=None), _book()) == [REASON_AFFILIATE_URL_MISSING]
    no_tag = "https://www.amazon.com.br/dp/" + ASIN
    assert publication_blockers(_review(affiliate_url=no_tag), _book()) == [REASON_AFFILIATE_TAG_MISSING]
    assert publication_blockers(_review(affiliate_tag="outra-21"), _book()) == [REASON_AFFILIATE_TAG_MISMATCH]
    assert publication_blockers(_review(asin="curto"), _book()) == [REASON_ASIN_INVALID]


# ── 401 sem sessão ───────────────────────────────────────────────
def test_publish_without_session_401_and_no_change(stores):
    c = TestClient(app)
    assert c.patch("/api/reviews/dom-casmurro/publish").status_code == 401
    assert _status(stores) == "draft"


def test_unpublish_without_session_401_and_no_change(stores):
    stores["reviews"][0]["status"] = "published"
    c = TestClient(app)
    assert c.patch("/api/reviews/dom-casmurro/unpublish").status_code == 401
    assert _status(stores) == "published"


def test_publish_forged_or_expired_session_401(stores):
    c = TestClient(app)
    c.cookies.set("session", auth.issue_session_token(SECRET, now=1))
    assert c.patch("/api/reviews/dom-casmurro/publish").status_code == 401
    c.cookies.set("session", "lixo.lixo")
    assert c.patch("/api/reviews/dom-casmurro/publish").status_code == 401
    assert _status(stores) == "draft"


# ── 409 quando não verificado / link inválido ────────────────────
@pytest.mark.parametrize("book_status", ["pending", "no_offer", "failed"])
def test_publish_409_when_extraction_not_verified(client, stores, book_status):
    stores["books"][0]["extraction_status"] = book_status
    r = client.patch("/api/reviews/dom-casmurro/publish")
    assert r.status_code == 409
    assert REASON_EXTRACTION_NOT_VERIFIED in r.json()["detail"]["reasons"]
    assert _status(stores) == "draft"


def test_publish_409_when_book_absent(client, stores):
    stores["books"].clear()
    r = client.patch("/api/reviews/dom-casmurro/publish")
    assert r.status_code == 409
    assert _status(stores) == "draft"


def test_publish_409_when_affiliate_url_missing(client, stores):
    stores["reviews"][0]["affiliate_url"] = None
    stores["reviews"][0]["affiliate_tag"] = None
    r = client.patch("/api/reviews/dom-casmurro/publish")
    assert r.status_code == 409
    assert r.json()["detail"]["reasons"] == [REASON_AFFILIATE_URL_MISSING]
    assert _status(stores) == "draft"


def test_publish_409_when_tag_mismatch(client, stores):
    stores["reviews"][0]["affiliate_tag"] = "outra-21"
    r = client.patch("/api/reviews/dom-casmurro/publish")
    assert r.status_code == 409
    assert r.json()["detail"]["reasons"] == [REASON_AFFILIATE_TAG_MISMATCH]
    assert _status(stores) == "draft"


def test_409_body_has_no_url_or_tag_values(client, stores):
    stores["books"][0]["extraction_status"] = "pending"
    r = client.patch("/api/reviews/dom-casmurro/publish")
    assert "livrinho-20" not in r.text
    assert "amazon" not in r.text


# ── 200 + leitura pública ────────────────────────────────────────
def test_anonymous_cannot_read_draft_before_publish(stores):
    assert TestClient(app).get("/api/reviews/dom-casmurro").status_code == 404


def test_publish_200_then_public_read_works(client, stores):
    r = client.patch("/api/reviews/dom-casmurro/publish")
    assert r.status_code == 200
    assert r.json()["status"] == "published"
    assert _status(stores) == "published"

    anon = TestClient(app)  # sem cookie
    single = anon.get("/api/reviews/dom-casmurro")
    assert single.status_code == 200
    assert single.json()["slug"] == "dom-casmurro"
    listed = [i["slug"] for i in anon.get("/api/reviews").json()["items"]]
    assert listed == ["dom-casmurro"]


def test_publish_is_idempotent(client, stores):
    assert client.patch("/api/reviews/dom-casmurro/publish").status_code == 200
    assert client.patch("/api/reviews/dom-casmurro/publish").status_code == 200
    assert _status(stores) == "published"


def test_publish_missing_slug_404_with_session(client):
    assert client.patch("/api/reviews/nao-existe/publish").status_code == 404


# ── Despublicar ──────────────────────────────────────────────────
def test_unpublish_200_then_public_read_404(client, stores):
    client.patch("/api/reviews/dom-casmurro/publish")
    r = client.patch("/api/reviews/dom-casmurro/unpublish")
    assert r.status_code == 200
    assert r.json()["status"] == "draft"
    assert _status(stores) == "draft"
    anon = TestClient(app)
    assert anon.get("/api/reviews/dom-casmurro").status_code == 404
    assert anon.get("/api/reviews").json()["items"] == []


def test_unpublish_does_not_require_verification(client, stores):
    stores["reviews"][0]["status"] = "published"
    stores["books"][0]["extraction_status"] = "failed"
    assert client.patch("/api/reviews/dom-casmurro/unpublish").status_code == 200
    assert _status(stores) == "draft"


def test_unpublish_missing_slug_404(client):
    assert client.patch("/api/reviews/nao-existe/unpublish").status_code == 404
