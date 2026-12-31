"""Testes: leitura anônima só de 'published' e chave service_role só do ambiente.

Execução (a partir de app/):  python -m pytest tests -q
Supabase é substituído por um fake; nenhuma chamada de rede é feita.
"""
import os
import sys

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from fastapi.testclient import TestClient  # noqa: E402

import db  # noqa: E402
from api.routers import reviews as reviews_router  # noqa: E402
from main import app  # noqa: E402

KEY = "chave-service-role-fake-nao-real-0123456789"


class FakeTable:
    """Tabela em memória com filtros eq() encadeados (como o PostgREST)."""

    def __init__(self, rows):
        self.rows = list(rows)
        self._filters = []
        self._op = None

    def select(self, *args, count=None):
        self._op = "select"
        self._count = count
        return self

    def eq(self, col, val):
        self._filters.append((col, val))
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
        matched = [x for x in self.rows if all(x.get(c) == v for c, v in self._filters)]
        # Apply range if set
        if getattr(self, '_range', None) is not None:
            start, end = self._range
            matched = matched[start : end + 1]
        r.data = matched
        if self._count == "exact":
            r.count = len(matched)
        return r


ROWS = [
    {"id": "1", "slug": "publicado", "book_title": "Publicado", "asin": "B000000001",
     "reviewer_rating": 5, "affiliate_url": None, "source": "manual",
     "status": "published", "created_at": "2026-01-01T00:00:00Z"},
    {"id": "2", "slug": "rascunho", "book_title": "Rascunho", "asin": "B000000002",
     "reviewer_rating": 3, "affiliate_url": None, "source": "manual",
     "status": "draft", "created_at": "2026-01-01T00:00:00Z"},
]


@pytest.fixture
def table(monkeypatch):
    t = FakeTable(ROWS)
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: t)
    return t


@pytest.fixture
def client(table):
    return TestClient(app)


# ── Leitura anônima ──────────────────────────────────────────────
def test_anonymous_list_returns_only_published(client):
    r = client.get("/api/reviews")
    assert r.status_code == 200
    slugs = [item["slug"] for item in r.json()["items"]]
    assert slugs == ["publicado"]


def test_anonymous_get_published_by_slug_200(client):
    r = client.get("/api/reviews/publicado")
    assert r.status_code == 200
    assert r.json()["slug"] == "publicado"


def test_anonymous_get_draft_by_slug_is_404(client):
    # Rascunho não pode vazar por slug; resposta idêntica a "não existe".
    r_draft = client.get("/api/reviews/rascunho")
    r_missing = client.get("/api/reviews/nao-existe")
    assert r_draft.status_code == 404
    assert r_draft.json() == r_missing.json()


def test_get_by_slug_query_filters_status_published(monkeypatch):
    seen = []

    class Spy(FakeTable):
        def eq(self, col, val):
            seen.append((col, val))
            return super().eq(col, val)

    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: Spy(ROWS))
    TestClient(app).get("/api/reviews/publicado")
    assert ("status", "published") in seen


# ── Chave service_role só do ambiente ────────────────────────────
def test_db_module_has_no_anon_key_and_no_literal_key():
    src = open(db.__file__, encoding="utf-8").read()
    assert "ANON" not in src
    assert "sb_publishable_" not in src
    assert "sb_secret_" not in src
    assert "eyJ" not in src  # nenhum JWT literal


def test_missing_service_role_key_raises_without_value(monkeypatch):
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.setenv("SUPABASE_ANON_KEY", "nao-deve-ser-usada")
    with pytest.raises(db.DatabaseConfigError) as exc:
        db._service_role_key()
    msg = str(exc.value)
    assert "SUPABASE_SERVICE_ROLE_KEY" in msg
    assert "nao-deve-ser-usada" not in msg


def test_service_role_key_read_from_env(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", KEY)
    assert db._service_role_key() == KEY


def test_api_without_service_role_is_503_generic(monkeypatch):
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    db.get_supabase.cache_clear()  # sem cliente em cache: o caminho real de db.py é exercitado
    try:
        r = TestClient(app).get("/api/reviews")
    finally:
        db.get_supabase.cache_clear()
    assert r.status_code == 503
    assert r.json() == {"detail": "Serviço indisponível"}
    assert "SUPABASE" not in r.text
