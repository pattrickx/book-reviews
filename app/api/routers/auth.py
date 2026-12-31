from fastapi import APIRouter, Depends, HTTPException, Response, status

from auth import PasswordHashConfigError, issue_session_token, require_session, verify_password
from schemas import LoginRequest, LoginResponse
from settings import (
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    ConfigError,
    get_admin_password_hash,
    get_session_secret,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.get("/session")
async def session_status(_: None = Depends(require_session)):
    return {"ok": True}


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        secure=True,
        httponly=True,
        samesite="strict",
    )
    return {"ok": True}


@router.post("/login", response_model=LoginResponse)
async def login(body: LoginRequest, response: Response) -> LoginResponse:
    try:
        stored_hash = get_admin_password_hash()
        secret = get_session_secret()
    except ConfigError:
        # Mensagem genérica: não revela qual variável falta nem loga valores.
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Autenticação indisponível")

    try:
        ok = verify_password(body.password, stored_hash)
    except PasswordHashConfigError:
        # Erro de configuração do ambiente: não é senha errada, e não vaza detalhe.
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Autenticação indisponível")
    if not ok:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Credenciais inválidas")

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=issue_session_token(secret),
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        secure=True,
        samesite="strict",
        path="/",
    )
    return LoginResponse(ok=True)
