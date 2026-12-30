"""DELETE /api/books/{asin}: sessão obrigatória, só apaga a linha do ASIN, 404 e 409.

Execução (a partir de app/): ../.venv-test/bin/python -m pytest tests/test_delete_book_asin.py -q
Supabase é substituído por um fake; nenhuma chamada de rede.
"""
import os
import sys

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

SECRET = "segredo-de-teste-muito-longo-0123456789"
ASIN_A = "B000TESTA1"
ASIN_B = "B000TESTB2"

from fastapi.testclient import TestClient  # noqa: E402
from postgrest.exceptions import APIError  # noqa: E402

import auth  # noqa: E402
from api.routers import books as books_router  # noqa: E402
from main import app  # noqa: E402


class FakeTable:
    def __init__(self, rows, fk_asins=()):
        self.rows = dict(rows)  # asin -> row
        self.fk_asins = set(fk_asins)  # ASINs "referenciados": delete recusado (23503)
        self._op = None
        self._asin = None

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, col, val):
        assert col == "asin"
        self._asin = val
        return self

    def execute(self):
        if self._asin in self.fk_asins:
            raise APIError({"code": "23503", "message": "fk", "details": "", "hint": ""})

        class R:
            data = []

        r = R()
        if self._op == "delete" and self._asin in self.rows:
            r.data = [self.rows.pop(self._asin)]
        return r


@pytest.fixture
def books(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    table = FakeTable({ASIN_A: {"asin": ASIN_A, "title": "A"}, ASIN_B: {"asin": ASIN_B, "title": "B"}})
    monkeypatch.setattr(books_router, "get_books_table", lambda: table)
    return table


@pytest.fixture
def client(books):
    return TestClient(app)


def _cookie():
    return {"session": auth.issue_session_token(SECRET)}


def test_sem_sessao_retorna_401_e_nao_apaga(client, books):
    r = client.delete(f"/api/books/{ASIN_A}")
    assert r.status_code == 401
    assert ASIN_A in books.rows


def test_sessao_forjada_retorna_401(client, books):
    r = client.delete(f"/api/books/{ASIN_A}", cookies={"session": "x.y"})
    assert r.status_code == 401
    assert ASIN_A in books.rows


def test_sessao_expirada_retorna_401(client, books):
    expirada = auth.issue_session_token(SECRET, now=1)  # exp no passado
    r = client.delete(f"/api/books/{ASIN_A}", cookies={"session": expirada})
    assert r.status_code == 401
    assert ASIN_A in books.rows


def test_apaga_so_o_asin_pedido(client, books):
    r = client.delete(f"/api/books/{ASIN_A}", cookies=_cookie())
    assert r.status_code == 200
    assert r.json() == {"asin": ASIN_A, "deleted": True}
    assert ASIN_A not in books.rows
    assert ASIN_B in books.rows  # outra linha intocada


def test_asin_inexistente_retorna_404(client, books):
    r = client.delete("/api/books/B0000NOPE1", cookies=_cookie())
    assert r.status_code == 404
    assert books.rows.keys() == {ASIN_A, ASIN_B}


def test_asin_com_formato_invalido_retorna_422(client, books):
    r = client.delete("/api/books/abc", cookies=_cookie())
    assert r.status_code == 422
    assert books.rows.keys() == {ASIN_A, ASIN_B}


def test_dependencia_de_integridade_retorna_409_sem_apagar(monkeypatch, client):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    table = FakeTable({ASIN_A: {"asin": ASIN_A}}, fk_asins={ASIN_A})
    monkeypatch.setattr(books_router, "get_books_table", lambda: table)
    r = client.delete(f"/api/books/{ASIN_A}", cookies=_cookie())
    assert r.status_code == 409
    assert ASIN_A in table.rows
