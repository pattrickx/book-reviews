import os
import sys

from fastapi.testclient import TestClient

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from auth import require_session  # noqa: E402
from main import app  # noqa: E402
from api.routers import affiliate as affiliate_router  # noqa: E402


def test_persist_failure_returns_generic_503_without_sensitive_log(monkeypatch, caplog):
    import logging

    sentinels = ("INTERNAL_MSG_7f3", "TAG_SECRET_91a", "CREDENTIAL_FAKE_2bc", "ASIN_FAKE_3d4", "URL_FAKE_5e6")
    internal_message, tag, credential, asin, url = sentinels
    product = {"asin": asin, "title": "Livro", "author": "Autor"}
    result = type("Extraction", (), {"status": "verified", "product": product,
                                      "asin": asin, "tag": tag, "reason": None})()
    extracted_urls = []

    def extract(link):
        extracted_urls.append(link)
        return result

    def fail_upsert(_product):
        raise RuntimeError(f"{internal_message} {tag} {credential}")

    monkeypatch.setattr(affiliate_router, "extract_from_link", extract)
    monkeypatch.setattr(affiliate_router, "upsert_verified_book", fail_upsert)
    app.dependency_overrides[require_session] = lambda: None
    caplog.set_level(logging.ERROR, logger=affiliate_router.__name__)
    try:
        response = TestClient(app, raise_server_exceptions=False).post(
            "/api/affiliate/extract", json={"url": url}
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 503
    assert response.json() == {"detail": "Falha ao gravar o livro; extração não confirmada"}
    assert extracted_urls == [url]
    records = [r for r in caplog.records if r.name == affiliate_router.__name__]
    assert len(records) == 1
    assert records[0].getMessage() == "Falha ao gravar livro verificado"
    assert records[0].exc_info is None
    visible = "\n".join([caplog.text, response.text])
    assert "Traceback" not in visible
    for sentinel in sentinels:
        assert sentinel not in visible


def test_without_session_returns_401_without_extraction_or_persist(monkeypatch):
    def unexpected(*_args, **_kwargs):
        raise AssertionError("dependência executada sem sessão")

    monkeypatch.setattr(affiliate_router, "extract_from_link", unexpected)
    monkeypatch.setattr(affiliate_router, "upsert_verified_book", unexpected)
    app.dependency_overrides.pop(require_session, None)
    response = TestClient(app, raise_server_exceptions=False).post(
        "/api/affiliate/extract", json={"url": "https://example.invalid/item"}
    )
    assert response.status_code == 401
