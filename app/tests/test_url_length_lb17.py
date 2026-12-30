"""LB-17: limite de tamanho das URLs de afiliado em schemas.py (2048).

Regressão: link completo do Saboroso Cadáver (705 caracteres) era recusado com 422.
Offline: scraping stubado; nenhuma requisição real.
Execução (a partir de app/):  python -m pytest tests -q
"""
import os
import sys

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from schemas import AffiliateExtractRequest, ReviewCreate  # noqa: E402

SABOROSO = "6555981881"
JANTAR = "8535928359"
TAG = "usuario-a-20"
FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures")


def _long_link(total_len: int = 705) -> str:
    """Link completo do Saboroso Cadáver com parâmetros ref de tamanho exato `total_len`."""
    base = f"https://www.amazon.com.br/dp/{SABOROSO}?tag={TAG}&ref=x"
    pad = total_len - len(base) - len("&pd=")
    link = base + "&pd=" + ("a" * pad)
    assert len(link) == total_len
    return link


def _short_link() -> str:
    return f"https://www.amazon.com.br/dp/{JANTAR}?tag={TAG}"


def test_long_saboroso_link_705_chars_is_accepted_by_extract_schema():
    assert len(_long_link()) == 705
    assert AffiliateExtractRequest(url=_long_link()).url == _long_link()


def test_extract_schema_limit_is_2048():
    assert len(_long_link(2048)) == 2048
    assert AffiliateExtractRequest(url=_long_link(2048)).url == _long_link(2048)
    with pytest.raises(Exception):
        AffiliateExtractRequest(url=_long_link(2049))


def test_review_affiliate_url_705_chars_is_accepted():
    review = ReviewCreate(
        book_title="Saboroso Cadáver",
        asin=SABOROSO,
        reviewer_rating=4,
        affiliate_url=_long_link(),
        source="manual",
    )
    assert review.affiliate_url == _long_link()


def test_review_affiliate_url_above_2048_is_rejected():
    too_long = _long_link(2049)
    with pytest.raises(Exception):
        ReviewCreate(book_title="x", asin=SABOROSO, reviewer_rating=4, affiliate_url=too_long, source="manual")


def test_endpoint_accepts_long_saboroso_link_and_short_jantar_link(monkeypatch):
    """Endpoint: link de 705 chars não dá 422 por tamanho; link curto do Jantar secreto verified."""
    monkeypatch.setenv("SESSION_SECRET", "segredo-de-teste-muito-longo-0123456789")
    import books_store
    from api.routers import affiliate as aff_router
    from affiliate import service
    from auth import require_session
    from fastapi.testclient import TestClient
    from main import app

    def page(url, *, timeout):
        asin = url.rsplit("/", 1)[-1]
        with open(os.path.join(FIXTURES, f"{asin}.html"), encoding="utf-8") as fh:
            return fh.read()

    monkeypatch.setattr(books_store, "upsert_verified_book", lambda product: None)
    monkeypatch.setattr(aff_router, "upsert_verified_book", lambda product: None)
    monkeypatch.setattr(service.scraper, "fetch_page", page)
    monkeypatch.setattr(service, "pause_between_requests", lambda rng: 0.0)

    app.dependency_overrides[require_session] = lambda: None
    try:
        client = TestClient(app)
        long_r = client.post("/api/affiliate/extract", json={"url": _long_link()})
        short_r = client.post("/api/affiliate/extract", json={"url": _short_link()})
    finally:
        app.dependency_overrides.clear()

    assert long_r.status_code != 422, long_r.text
    assert short_r.status_code == 200, short_r.text
    assert short_r.json()["status"] == "verified"
    assert short_r.json()["asin"] == JANTAR
