"""Autenticação por sessão assinada (HMAC-SHA256) com cookie HttpOnly.

Formato do hash de senha (ADMIN_PASSWORD_HASH), gerado por
`python -m auth_hash "<senha>"`:

    scrypt$<n>$<r>$<p>$<salt_b64url>$<dk_b64url>

Formato do token de sessão: base64url(json({"sub": "admin", "exp": <epoch>}))
+ "." + base64url(HMAC-SHA256(SESSION_SECRET, payload_b64)).
"""
import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Optional

from fastapi import Cookie, HTTPException, status

from settings import (
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    ConfigError,
    get_admin_password_hash,
    get_session_secret,
)

_SCRYPT_MAX_N = 2**17  # teto defensivo contra hashes absurdos no ambiente
# LB-775e7470: memória explícita. O padrão do OpenSSL/hashlib (32 MB) é justo para n=32768, r=8
# e falha em alguns hosts; 128 MB dá folga sem mudar o formato do hash.
_SCRYPT_MAXMEM = 128 * 1024 * 1024


class PasswordHashConfigError(RuntimeError):
    """Hash/parâmetros de scrypt inviáveis no ambiente (erro de configuração, não senha errada)."""


def _b64e(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64d(text: str) -> bytes:
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + padding)


def _check_memory(n: int, r: int) -> None:
    """scrypt usa ~128*n*r bytes; se o teto não cobre, é erro de configuração do ambiente."""
    if 128 * n * r > _SCRYPT_MAXMEM:
        raise PasswordHashConfigError("parâmetros de scrypt exigem mais memória que o permitido")


def hash_password(password: str, *, n: int = 2**15, r: int = 8, p: int = 1) -> str:
    salt = secrets.token_bytes(16)
    _check_memory(n, r)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=32, maxmem=_SCRYPT_MAXMEM)
    return f"scrypt${n}${r}${p}${_b64e(salt)}${_b64e(dk)}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Compara em tempo constante. Hash malformado retorna False, sem exceção."""
    try:
        scheme, n_s, r_s, p_s, salt_s, dk_s = stored_hash.split("$")
        if scheme != "scrypt":
            return False
        n, r, p = int(n_s), int(r_s), int(p_s)
        if not (1 < n <= _SCRYPT_MAX_N):
            return False
        salt = _b64d(salt_s)
        expected = _b64d(dk_s)
        _check_memory(n, r)
        candidate = hashlib.scrypt(
            password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=len(expected),
            maxmem=_SCRYPT_MAXMEM,
        )
    except PasswordHashConfigError:
        raise
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(candidate, expected)


def _sign(secret: str, payload_b64: str) -> str:
    mac = hmac.new(secret.encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256)
    return _b64e(mac.digest())


def issue_session_token(secret: str, *, now: Optional[int] = None) -> str:
    issued = int(time.time()) if now is None else now
    payload = json.dumps({"sub": "admin", "iat": issued, "exp": issued + SESSION_TTL_SECONDS},
                         separators=(",", ":")).encode("utf-8")
    payload_b64 = _b64e(payload)
    return f"{payload_b64}.{_sign(secret, payload_b64)}"


def validate_session_token(secret: str, token: Optional[str], *, now: Optional[int] = None) -> bool:
    """True só se assinatura válida, sub == admin e exp no futuro."""
    if not token or token.count(".") != 1:
        return False
    payload_b64, sig = token.split(".")
    if not hmac.compare_digest(_sign(secret, payload_b64), sig):
        return False
    try:
        claims = json.loads(_b64d(payload_b64))
    except (ValueError, TypeError):
        return False
    current = int(time.time()) if now is None else now
    return (
        isinstance(claims, dict)
        and claims.get("sub") == "admin"
        and isinstance(claims.get("exp"), int)
        and claims["exp"] > current
    )


_UNAUTHORIZED = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Não autenticado",
    headers={"WWW-Authenticate": "Cookie"},
)


def require_session(session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME)) -> None:
    """Dependência FastAPI: 401 sem cookie, expirado ou forjado."""
    try:
        secret = get_session_secret()
    except ConfigError:
        # Sem segredo configurado nenhuma sessão é válida. Não vaza o motivo.
        raise _UNAUTHORIZED
    if not validate_session_token(secret, session):
        raise _UNAUTHORIZED
