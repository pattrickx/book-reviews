"""LB-6 / t_b648365f: review duplicada (mesmo slug) deve retornar 409 controlado, nunca 500.

Offline: Supabase substituído por fake que replica o índice único reviews_slug_key
(migração 0004) e levanta APIError code 23505 como o PostgREST real.
Execução (a partir de app/):  python -m pytest tests/test_duplicate_review_409.py -q
"""
import os
import sys

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

import auth  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from postgrest.exceptions import APIError  # noqa: E402

from api.routers import reviews as reviews_router  # noqa: E402
from main import app  # noqa: E402

PASSWORD = "senha-de-teste-lb6"
SECRET = "segredo-de-teste-lb6"


class UniqueSlugTable:
    """Fake de public.reviews com UNIQUE(slug). `race=True` simula duas requisições
    concorrentes: o SELECT de pré-checagem não enxerga a linha, só o INSERT colide."""

    def __init__(self, race=False):
        self.rows = {}
        self.race = race
        self._op = None
        self._filter = None
        self._payload = None

    def select(self, *_):
        self._op = "select"
        return self

    def eq(self, col, val):
        self._filter = (col, val)
        return self

    def insert(self, payload):
        self._op, self._payload = "insert", payload
        return self

    def execute(self):
        class R:
            data = []

        r = R()
        if self._op == "select":
            col, val = self._filter
            if not self.race:
                r.data = [x for x in self.rows.values() if x.get(col) == val]
        elif self._op == "insert":
            slug = self._payload["slug"]
            if slug in self.rows:
                raise APIError({
                    "code": "23505",
                    "message": 'duplicate key value violates unique constraint "reviews_slug_key"',
                    "hint": None,
                    "details": f"Key (slug)=({slug}) already exists.",
                })
            row = {"id": str(len(self.rows) + 1), "created_at": "2026-01-01T00:00:00Z", **self._payload}
            self.rows[slug] = row
            r.data = [row]
        return r


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", auth.hash_password(PASSWORD, n=2**10))
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    return monkeypatch


def _client(env, table):
    env.setattr(reviews_router, "get_reviews_table", lambda: table)
    c = TestClient(app)
    c.cookies.set("session", auth.issue_session_token(SECRET))
    return c


def _body(**over):
    b = {
        "book_title": "Dom Casmurro",
        "asin": "B000TEST01",
        "reviewer_rating": 5,
        "affiliate_url": None,
        "source": "manual",
    }
    b.update(over)
    return b


def test_primeira_criacao_201(env):
    table = UniqueSlugTable()
    r = _client(env, table).post("/api/reviews", json=_body())
    assert r.status_code == 201
    assert r.json()["slug"] == "dom-casmurro"


def test_duplicada_mesmo_slug_retorna_409_controlado(env):
    table = UniqueSlugTable()
    c = _client(env, table)
    assert c.post("/api/reviews", json=_body()).status_code == 201
    r = c.post("/api/reviews", json=_body())
    assert r.status_code == 409
    assert "reviews_slug_key" not in r.text  # sem vazar nome de constraint
    assert "Traceback" not in r.text
    assert len(table.rows) == 1  # não grava segunda linha


def test_duplicada_por_titulo_com_acento_mesmo_slug_409(env):
    table = UniqueSlugTable()
    c = _client(env, table)
    assert c.post("/api/reviews", json=_body(book_title="Mão de Obra")).status_code == 201
    r = c.post("/api/reviews", json=_body(book_title="Mao de Obra", asin="B000TEST02"))
    assert r.status_code == 409


def test_corrida_pre_checagem_nao_ve_linha_mas_insert_colide_409(env):
    # Duas requisições simultâneas: a pré-checagem passa e só o banco rejeita (23505).
    table = UniqueSlugTable(race=True)
    c = _client(env, table)
    assert c.post("/api/reviews", json=_body()).status_code == 201
    r = c.post("/api/reviews", json=_body())
    assert r.status_code == 409
    assert len(table.rows) == 1


def test_erro_de_banco_que_nao_e_unicidade_continua_500_sem_detalhe(env):
    class Quebrado(UniqueSlugTable):
        def execute(self):
            if self._op == "insert":
                raise APIError({"code": "08006", "message": "conexão caiu senha=XYZ"})
            return super().execute()

    c = _client(env, Quebrado())
    c_app = TestClient(app, raise_server_exceptions=False)
    c_app.cookies.set("session", auth.issue_session_token(SECRET))
    env.setattr(reviews_router, "get_reviews_table", lambda: Quebrado())
    r = c_app.post("/api/reviews", json=_body())
    assert r.status_code == 500
    assert "XYZ" not in r.text


def test_duplicada_sem_sessao_401_antes_de_checar_conflito(env):
    table = UniqueSlugTable()
    env.setattr(reviews_router, "get_reviews_table", lambda: table)
    r = TestClient(app).post("/api/reviews", json=_body())
    assert r.status_code == 401
    assert table.rows == {}
