"""Regressão: links longos (>500 chars) não podem responder 422 em /api/affiliate/extract.

Offline: scraping stubado com HTML salvo em tests/fixtures. Limite do schema = 2048.
Execução (a partir de app/): python -m pytest tests -q
"""
import os
import sys

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from affiliate import service  # noqa: E402

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures")
SABOROSO = "6555981881"
JANTAR = "8535928359"
TAG = "usuario-a-20"


def _html(asin):
    with open(os.path.join(FIXTURES, f"{asin}.html"), encoding="utf-8") as f:
        return f.read()


def _long_link(asin, total_len):
    base = f"https://www.amazon.com.br/Saboroso-Cadaver/dp/{asin}/?tag={TAG}&ref=sr_1_1&linkCode=ll1&q="
    return base + "a" * (total_len - len(base))


def _post(monkeypatch, link, asin):
    import books_store
    from api.routers import affiliate as _aff_router
    from auth import require_session
    from fastapi.testclient import TestClient
    from main import app

    monkeypatch.setenv("SESSION_SECRET", "segredo-de-teste-muito-longo-0123456789")
    monkeypatch.setattr(books_store, "upsert_verified_book", lambda product: None)
    monkeypatch.setattr(_aff_router, "upsert_verified_book", lambda product: None)
    monkeypatch.setattr(service.scraper, "fetch_page", lambda url, *, timeout: _html(asin))
    monkeypatch.setattr(service, "pause_between_requests", lambda rng: 0.0)
    app.dependency_overrides[require_session] = lambda: None
    try:
        return TestClient(app).post("/api/affiliate/extract", json={"url": link})
    finally:
        app.dependency_overrides.clear()


def test_link_de_705_caracteres_nao_retorna_422(monkeypatch):
    link = _long_link(SABOROSO, 705)
    assert len(link) == 705
    r = _post(monkeypatch, link, SABOROSO)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "verified"


def test_link_curto_jantar_secreto(monkeypatch):
    link = f"https://www.amazon.com.br/dp/{JANTAR}?tag={TAG}"
    r = _post(monkeypatch, link, JANTAR)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "verified"


def test_url_acima_de_2048_ainda_retorna_422(monkeypatch):
    link = _long_link(SABOROSO, 2049)
    r = _post(monkeypatch, link, SABOROSO)
    assert r.status_code == 422
