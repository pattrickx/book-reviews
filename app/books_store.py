"""Gravação do resultado de extração em `books` (LB-16).

Regra: só grava quando a extração é `verified`. `pending` não grava nada,
para não criar linha com dado parcial. Upsert pelo ASIN (books.asin é único),
então repetir a extração é idempotente.
"""
from datetime import datetime, timezone
from typing import Optional

from db import get_books_table

METADATA_FIELDS = ("book_author", "book_year", "book_isbn", "book_genre")


def discount_pct(current: Optional[float], previous: Optional[float]) -> Optional[float]:
    """Calcula o percentual de desconto quando ambos os preços são válidos."""
    if current is None or previous is None or previous <= current:
        return None
    return round((previous - current) / previous * 100, 1)


def upsert_verified_book(product: dict) -> Optional[dict]:
    """Grava/atualiza a linha de `books` com extraction_status='verified'.

    `product` vem de extract_from_link (status verified). Retorna a linha gravada
    ou None quando não há o que gravar.
    """
    asin = product.get("asin")
    if not asin or len(asin) != 10:
        return None
    payload = {
        "asin": asin,
        "title": product.get("name"),
        "extraction_status": "verified",
        "extracted_at": datetime.now(timezone.utc).isoformat(),
    }
    resp = get_books_table().upsert(payload, on_conflict="asin").execute()
    data = resp.data or []
    return data[0] if data else None


def save_manual_book_data(asin: str, title: str, values: dict) -> bool:
    """Grava os campos informados, inclusive `None`; indica se obteve uma linha.

    Linha existente: atualiza só esses campos. Linha nova: fica 'pending'
    (dado manual não libera publicação).
    """
    table = get_books_table()
    if table.update(values).eq("asin", asin).execute().data:
        return True
    result = table.upsert({"asin": asin, "title": title, **values}, on_conflict="asin").execute()
    return bool(result.data)
