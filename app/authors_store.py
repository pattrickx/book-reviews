"""Resolução de autores sem renomear registros existentes."""
from typing import Optional

from db import get_authors_table


def resolve_author_id(name: Optional[str]) -> Optional[str]:
    """Retorna o ID do autor pelo nome aparado, criando-o se necessário."""
    if name is None:
        return None
    normalized = name.strip()
    if not normalized:
        return None

    table = get_authors_table()
    found = table.select("id").eq("name", normalized).execute().data or []
    if found:
        return found[0]["id"]

    inserted = table.insert({"name": normalized}).execute().data or []
    if not inserted:
        raise RuntimeError("Author insert returned no row")
    return inserted[0]["id"]
