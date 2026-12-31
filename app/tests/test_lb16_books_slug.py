"""Testes LB-16: gravação de books.extraction_status após extract verified + slug ASCII.

Cobre: verified grava (upsert pelo ASIN, idempotente); pending não grava nada;
publish passa a aceitar após a gravação; slug de título com acento vira ASCII.
Supabase é substituído por fake em memória; nenhuma chamada de rede.
Execução (a partir de app/): python -m pytest tests -q
"""
import asyncio
import os
import sys

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from api.routers import reviews as reviews_router  # noqa: E402
from affiliate import service  # noqa: E402
from publication import publication_blockers  # noqa: E402

ASIN = "6525922518"
TAG = "livrinho-20"
LINK = f"https://www.amazon.com.br/dp/{ASIN}?tag={TAG}"


class UpsertTable:
    """Tabela books em memória com upsert(on_conflict) como o PostgREST."""

    def __init__(self, rows):
        self.rows = rows
        self._payload = None
        self._conflict = None

    def upsert(self, payload, on_conflict=None):
        self._payload, self._conflict = payload, on_conflict
        return self

    def execute(self):
        class R:
            data = []

        key = self._payload[self._conflict]
        for row in self.rows:
            if row[self._conflict] == key:
                row.update(self._payload)
                R.data = [dict(row)]
                return R
        row = {"id": str(len(self.rows) + 1), **self._payload}
        self.rows.append(row)
        R.data = [dict(row)]
        return R


def _html_frieren():
    sys.path.insert(0, os.path.dirname(__file__))
    import test_affiliate as ta  # fixture HTML salva do Frieren
    return ta._html(ta.FRIEREN)


@pytest.fixture
def books(monkeypatch):
    rows = []
    import books_store
    monkeypatch.setattr(books_store, "get_books_table", lambda: UpsertTable(rows))
    monkeypatch.setattr(service, "pause_between_requests", lambda rng: 0.0)
    monkeypatch.setattr(service.scraper, "DELAY_S", 0.0)
    return rows


def _run_extract(monkeypatch, html):
    from fastapi.testclient import TestClient
    from auth import require_session
    from main import app

    monkeypatch.setattr(service.scraper, "fetch_page", lambda url, *, timeout: html)
    app.dependency_overrides[require_session] = lambda: None
    try:
        return TestClient(app).post("/api/affiliate/extract", json={"url": LINK})
    finally:
        app.dependency_overrides.clear()


def test_verified_extract_writes_books_row(monkeypatch, books):
    r = _run_extract(monkeypatch, _html_frieren())
    assert r.status_code == 200 and r.json()["status"] == "verified"
    assert len(books) == 1
    row = books[0]
    assert row["asin"] == ASIN and row["extraction_status"] == "verified"
    from datetime import datetime
    timestamp = datetime.fromisoformat(row["extracted_at"])
    assert timestamp.tzinfo is not None and timestamp.utcoffset().total_seconds() == 0
    assert "price_current" not in row


def test_repeated_verified_extract_is_idempotent(monkeypatch, books):
    _run_extract(monkeypatch, _html_frieren())
    _run_extract(monkeypatch, _html_frieren())
    assert len(books) == 1  # upsert pelo ASIN, sem duplicar


def test_pending_extract_writes_nothing(monkeypatch, books):
    r = _run_extract(monkeypatch, "<html><body>sem preço</body></html>")
    assert r.status_code == 200 and r.json()["status"] == "pending"
    assert books == []


def test_publish_accepted_after_verified_book_row():
    review = {"asin": ASIN, "affiliate_url": LINK, "affiliate_tag": TAG}
    assert publication_blockers(review, None) != []  # sem linha: bloqueia
    book = {"asin": ASIN, "extraction_status": "verified"}
    assert publication_blockers(review, book) == []  # após gravação: aceita


def test_slug_is_ascii_for_accented_title():
    assert reviews_router._slugify("Frieren e a jornada para o além vol. 10") == \
        "frieren-e-a-jornada-para-o-alem-vol-10"
    assert reviews_router._slugify("Saboroso Cadáver") == "saboroso-cadaver"
    assert reviews_router._slugify("Jantar secreto") == "jantar-secreto"


def test_books_write_failure_returns_503_and_no_verified_claim(monkeypatch):
    """Gravação estrita: falha no Supabase → 503 genérico, nunca 'verified' sem linha em books."""
    import books_store

    class Boom:
        def upsert(self, *a, **k):
            raise RuntimeError("supabase fora do ar (detalhe que não deve vazar)")

    monkeypatch.setattr(books_store, "get_books_table", lambda: Boom())
    r = _run_extract(monkeypatch, _html_frieren())
    assert r.status_code == 503
    body = r.json()
    assert body["detail"] == "Falha ao gravar o livro; extração não confirmada"
    assert "status" not in body and "supabase" not in r.text.lower()
