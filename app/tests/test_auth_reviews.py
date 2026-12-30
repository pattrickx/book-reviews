"""Testes locais: login por cookie HttpOnly e proteção de POST/DELETE em reviews.

Execução (a partir de app/):  python -m pytest tests -q
Supabase é substituído por um fake; nenhuma chamada de rede é feita.
"""
import os
import sys
import time

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

PASSWORD = "senha-de-teste-123"
SECRET = "segredo-de-teste-muito-longo-0123456789"

from fastapi.testclient import TestClient  # noqa: E402

import auth  # noqa: E402
from main import app  # noqa: E402
from api.routers import reviews as reviews_router  # noqa: E402


class FakeTable:
    def __init__(self):
        self.rows = {}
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

    def delete(self):
        self._op = "delete"
        return self

    def execute(self):
        class R:
            data = []

        r = R()
        if self._op == "insert":
            row = {"id": "1", "created_at": "2026-01-01T00:00:00Z", **self._payload}
            self.rows[row["slug"]] = row
            r.data = [row]
        elif self._op == "select" and self._filter:
            col, val = self._filter
            r.data = [x for x in self.rows.values() if x.get(col) == val]
        elif self._op == "delete" and self._filter:
            slug = self._filter[1]
            r.data = [self.rows.pop(slug)] if slug in self.rows else []
        return r


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", auth.hash_password(PASSWORD, n=2**10))
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    table = FakeTable()
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: table)
    return table


@pytest.fixture
def client(env):
    return TestClient(app)


def _review(**over):
    body = {
        "book_title": "Dom Casmurro",
        "asin": "B000TEST01",
        "reviewer_rating": 5,
        "affiliate_url": None,
        "source": "manual",
    }
    body.update(over)
    return body


def _valid_cookie():
    return auth.issue_session_token(SECRET)


# ── Login ────────────────────────────────────────────────────────
def test_login_sets_hardened_cookie(client):
    r = client.post("/api/auth/login", json={"password": PASSWORD})
    assert r.status_code == 200
    assert r.json() == {"ok": True}
    set_cookie = r.headers["set-cookie"].lower()
    assert "session=" in set_cookie
    assert "httponly" in set_cookie
    assert "secure" in set_cookie
    assert "samesite=strict" in set_cookie


def test_login_wrong_password_is_401_without_echo(client):
    wrong = "senha-errada-XYZ-987"
    r = client.post("/api/auth/login", json={"password": wrong})
    assert r.status_code == 401
    assert wrong not in r.text
    assert "set-cookie" not in r.headers


def test_login_missing_password_422_does_not_echo_input(client):
    r = client.post("/api/auth/login", json={"outro": PASSWORD})
    assert r.status_code == 422
    assert PASSWORD not in r.text
    assert "input" not in r.text


def test_login_without_env_is_503_and_no_detail(monkeypatch, env):
    monkeypatch.delenv("ADMIN_PASSWORD_HASH", raising=False)
    client = TestClient(app)
    r = client.post("/api/auth/login", json={"password": PASSWORD})
    assert r.status_code == 503
    assert "ADMIN_PASSWORD_HASH" not in r.text
    assert "SESSION_SECRET" not in r.text


def test_malformed_hash_fails_closed(monkeypatch, env):
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", "lixo$nao$valido")
    r = TestClient(app).post("/api/auth/login", json={"password": PASSWORD})
    assert r.status_code == 401


# ── POST / DELETE protegidos ─────────────────────────────────────
def test_post_review_without_cookie_401(client):
    assert client.post("/api/reviews", json=_review()).status_code == 401


def test_post_review_forged_cookie_401(client):
    forged = _valid_cookie()
    payload, _sig = forged.split(".")
    client.cookies.set("session", f"{payload}.AAAA")
    assert client.post("/api/reviews", json=_review()).status_code == 401


def test_post_review_signed_with_other_secret_401(client):
    bad = auth.issue_session_token("outro-segredo-qualquer-0000000000")
    client.cookies.set("session", bad)
    assert client.post("/api/reviews", json=_review()).status_code == 401


def test_post_review_expired_cookie_401(client):
    old = auth.issue_session_token(SECRET, now=int(time.time()) - 10 * 3600)
    client.cookies.set("session", old)
    assert client.post("/api/reviews", json=_review()).status_code == 401


def test_post_review_with_valid_session_201_and_real_model(client):
    client.cookies.set("session", _valid_cookie())
    r = client.post("/api/reviews", json=_review())
    assert r.status_code == 201
    body = r.json()
    assert body["slug"] == "dom-casmurro"
    assert set(body) >= {"id", "slug", "book_title", "asin", "reviewer_rating", "source", "created_at"}


def test_delete_review_without_cookie_401(client, env):
    env.rows["x"] = {"slug": "x"}
    assert client.delete("/api/reviews/x").status_code == 401
    assert "x" in env.rows


def test_delete_review_expired_or_forged_401(client, env):
    env.rows["x"] = {"slug": "x"}
    client.cookies.set("session", auth.issue_session_token(SECRET, now=1))
    assert client.delete("/api/reviews/x").status_code == 401
    client.cookies.set("session", "naoeumtoken")
    assert client.delete("/api/reviews/x").status_code == 401
    assert "x" in env.rows


def test_delete_review_with_session_200_and_model(client, env):
    env.rows["x"] = {"slug": "x"}
    client.cookies.set("session", _valid_cookie())
    r = client.delete("/api/reviews/x")
    assert r.status_code == 200
    assert r.json() == {"slug": "x", "deleted": True}
    assert "x" not in env.rows


def test_delete_missing_review_404(client):
    client.cookies.set("session", _valid_cookie())
    assert client.delete("/api/reviews/nao-existe").status_code == 404


def test_password_hash_roundtrip():
    h = auth.hash_password("abc", n=2**10)
    assert h.startswith("scrypt$1024$8$1$")
    assert auth.verify_password("abc", h)
    assert not auth.verify_password("abd", h)
    assert not auth.verify_password("abc", "")
