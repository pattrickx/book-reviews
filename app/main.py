# FastAPI + Supabase para book-reviews
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from api.routers.affiliate import router as affiliate_router
from api.routers.books import router as books_router
from api.routers.auth import router as auth_router
from api.routers.reviews import router as reviews_router
from db import DatabaseConfigError

app = FastAPI(title="book-reviews API", version="0.1.0")
app.include_router(auth_router)
app.include_router(reviews_router)
app.include_router(affiliate_router)
app.include_router(books_router)


@app.exception_handler(DatabaseConfigError)
async def database_config_error_handler(request: Request, exc: DatabaseConfigError):
    # Mensagem genérica: não revela detalhes de configuração ao cliente.
    return JSONResponse(status_code=503, content={"detail": "Serviço indisponível"})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    # Pydantic inclui 'input' e 'ctx' nos erros, o que ecoa a senha enviada
    # no login. Mantém apenas localização, mensagem e tipo.
    errors = [
        {"loc": list(e.get("loc", ())), "msg": e.get("msg", ""), "type": e.get("type", "")}
        for e in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": errors})


@app.get("/")
async def root():
    return {"message": "book-reviews API is running"}


@app.get("/health")
async def health():
    return {"status": "ok"}


# ── Run locally ──────────────────────────────────────────────────
if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
