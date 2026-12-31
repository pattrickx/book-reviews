import os
import secrets
import sys
from http.cookies import SimpleCookie

import pytest
from fastapi.testclient import TestClient

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

import auth  # noqa: E402
from main import app  # noqa: E402
from settings import SESSION_COOKIE_NAME  # noqa: E402


@pytest.fixture
def client(monkeypatch):
    password = secrets.token_urlsafe(24)
    secret = secrets.token_urlsafe(48)
    password_hash = auth.hash_password(password, n=2**10)
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", password_hash)
    monkeypatch.setenv("SESSION_SECRET", secret)
    client = TestClient(app, base_url="https://testserver")
    client._test_password = password
    return client


def _deleted_cookie(response):
    cookies = SimpleCookie()
    cookies.load(response.headers["set-cookie"])
    morsel = cookies[SESSION_COOKIE_NAME]
    return {
        "path": morsel["path"],
        "secure": morsel["secure"],
        "httponly": morsel["httponly"],
        "samesite": morsel["samesite"],
        "max-age": morsel["max-age"],
    }


def test_anonymous_logout_is_success_and_clears_hardened_cookie(client):
    response = client.post("/api/auth/logout")

    assert response.status_code == 200
    assert response.json() == {"ok": True}
    assert _deleted_cookie(response) == {
        "path": "/",
        "secure": True,
        "httponly": True,
        "samesite": "strict",
        "max-age": "0",
    }


def test_logout_invalidates_a_legitimate_login_session(client):
    login = client.post("/api/auth/login", json={"password": client._test_password})
    assert login.status_code == 200
    before = client.get("/api/auth/session")
    assert before.status_code == 200

    logout = client.post("/api/auth/logout")
    assert logout.status_code == 200
    assert logout.json() == {"ok": True}
    assert _deleted_cookie(logout) == {
        "path": "/",
        "secure": True,
        "httponly": True,
        "samesite": "strict",
        "max-age": "0",
    }
    assert SESSION_COOKIE_NAME not in client.cookies
    after = client.get("/api/auth/session")
    assert after.status_code == 401
