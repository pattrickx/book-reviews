"""Remoção administrativa de uma linha de `books` pelo ASIN (sessão obrigatória).

Apaga somente a linha de `books` com aquele ASIN. Não toca em `reviews`.
Se o banco recusar por integridade referencial (23503), responde 409 sem apagar nada.
"""
import logging

from fastapi import APIRouter, Depends, HTTPException, Path, status
from postgrest.exceptions import APIError

from auth import require_session
from db import get_books_table
from schemas import BookDeleteResponse

router = APIRouter(prefix="/api/books", tags=["books"])
log = logging.getLogger(__name__)

ASIN_PATTERN = r"^[A-Z0-9]{10}$"
FOREIGN_KEY_VIOLATION = "23503"  # PostgreSQL: foreign_key_violation


@router.delete(
    "/{asin}",
    response_model=BookDeleteResponse,
    dependencies=[Depends(require_session)],
)
async def delete_book(asin: str = Path(..., pattern=ASIN_PATTERN)) -> BookDeleteResponse:
    try:
        resp = get_books_table().delete().eq("asin", asin).execute()
    except APIError as exc:
        if getattr(exc, "code", None) == FOREIGN_KEY_VIOLATION:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "Livro não pode ser apagado: ainda há registros que dependem dele",
            ) from None
        raise
    if not resp.data:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Livro não encontrado")
    return BookDeleteResponse(asin=asin, deleted=True)
