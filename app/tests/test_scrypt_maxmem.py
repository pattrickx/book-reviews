"""Testes t_775e7470: scrypt com maxmem explícito e erro de configuração separado de senha errada.

Execução (a partir de app/): python -m pytest tests/test_scrypt_maxmem.py -q
"""
import os
import sys

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

import auth  # noqa: E402
from auth import PasswordHashConfigError, hash_password, verify_password  # noqa: E402


def test_hash_default_params_verifies_right_and_rejects_wrong():
    h = hash_password("senha-correta-123")  # n=2**15, r=8: cabe em 128 MB
    assert verify_password("senha-correta-123", h) is True
    assert verify_password("senha-errada", h) is False


def test_verify_uses_explicit_maxmem(monkeypatch):
    seen = {}
    real = auth.hashlib.scrypt

    def spy(*a, **k):
        seen.update(k)
        return real(*a, **k)

    monkeypatch.setattr(auth.hashlib, "scrypt", spy)
    h = hash_password("x")
    verify_password("x", h)
    assert seen.get("maxmem") == auth._SCRYPT_MAXMEM == 128 * 1024 * 1024


def test_params_needing_more_memory_than_limit_are_config_error_not_wrong_password():
    # n=2**17, r=16 -> 128*n*r = 256 MB > 128 MB: erro de configuração, não False
    stored = f"scrypt$131072$16$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
    with pytest.raises(PasswordHashConfigError):
        verify_password("qualquer", stored)


def test_malformed_hash_still_false_without_exception():
    assert verify_password("x", "lixo") is False
    assert verify_password("x", "scrypt$abc$8$1$AA$AA") is False


def test_login_config_error_is_500_without_leak(monkeypatch):
    from fastapi.testclient import TestClient
    from api.routers import auth as auth_router
    from main import app

    monkeypatch.setenv("ADMIN_PASSWORD_HASH", hash_password("x"))
    monkeypatch.setenv("SESSION_SECRET", "segredo-de-teste-muito-longo-0123456789")

    def boom(password, stored):
        raise PasswordHashConfigError("detalhe interno")

    monkeypatch.setattr(auth_router, "verify_password", boom)
    r = TestClient(app).post("/api/auth/login", json={"password": "x"})
    assert r.status_code == 500
    assert r.json() == {"detail": "Autenticação indisponível"}
    assert "detalhe interno" not in r.text


def test_login_wrong_password_still_401(monkeypatch):
    from fastapi.testclient import TestClient
    from main import app

    monkeypatch.setenv("ADMIN_PASSWORD_HASH", hash_password("certa-123"))
    monkeypatch.setenv("SESSION_SECRET", "segredo-de-teste-muito-longo-0123456789")
    r = TestClient(app).post("/api/auth/login", json={"password": "errada-999"})
    assert r.status_code == 401
