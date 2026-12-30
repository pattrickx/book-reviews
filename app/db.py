"""Cliente Supabase (service_role) criado sob demanda (sem efeito colateral no import).

A chave vem EXCLUSIVAMENTE do ambiente (SUPABASE_SERVICE_ROLE_KEY). Não há
valor padrão no código e a chave nunca é logada nem ecoada em erros.

Como service_role ignora RLS, a API é a única barreira de leitura pública:
toda rota anônima deve filtrar status='published' explicitamente.
"""
import os
from functools import lru_cache

from supabase import Client, create_client

SUPABASE_URL: str = os.getenv("SUPABASE_URL", "https://vwcypbhehubkiryfetqx.supabase.co")


class DatabaseConfigError(RuntimeError):
    """Chave do banco ausente. A mensagem cita só o NOME da variável."""


def _service_role_key() -> str:
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not key:
        raise DatabaseConfigError("Variável de ambiente obrigatória ausente: SUPABASE_SERVICE_ROLE_KEY")
    return key


@lru_cache(maxsize=1)
def get_supabase() -> Client:
    return create_client(SUPABASE_URL, _service_role_key())


def get_reviews_table():
    return get_supabase().table("reviews")


def get_books_table():
    return get_supabase().table("books")


def get_authors_table():
    return get_supabase().table("authors")
