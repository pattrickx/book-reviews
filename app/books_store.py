"""Gravação do resultado de extração em `books` (LB-16).

Regra: só grava quando a extração é `verified`. `pending` não grava nada,
para não criar linha com dado parcial. Upsert pelo ASIN (books.asin é único),
então repetir a extração é idempotente.
"""
from typing import Optional

from db import get_books_table

METADATA_FIELDS = ("book_author", "book_year", "book_isbn", "book_genre")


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
        "image_url": product.get("image_url"),
        "price_current": product.get("current_price"),
        "price_previous": product.get("previous_price"),
        "discount_pct": product.get("discount_pct"),
        "extraction_status": "verified",
    }
    # Só envia o que a página trouxe: reextrair não apaga metadado já gravado.
    payload.update({f: product[f] for f in METADATA_FIELDS if product.get(f) is not None})
    resp = get_books_table().upsert(payload, on_conflict="asin").execute()
    data = resp.data or []
    return data[0] if data else None


def save_manual_book_data(asin: str, title: str, values: dict) -> None:
    """Grava os dados informados pelo admin em `books` (só campos não nulos).

    Linha existente: atualiza só esses campos. Linha nova: fica 'pending'
    (dado manual não libera publicação).
    """
    table = get_books_table()
    if table.update(values).eq("asin", asin).execute().data:
        return
    table.upsert({"asin": asin, "title": title, **values}, on_conflict="asin").execute()
