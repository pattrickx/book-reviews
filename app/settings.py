"""Configuração lida exclusivamente do ambiente.

Nenhum valor sensível é definido no código. Mensagens de erro citam apenas o
NOME da variável, nunca o valor.
"""
import os

SESSION_COOKIE_NAME = "session"
SESSION_TTL_SECONDS = 8 * 60 * 60  # 8 horas


class ConfigError(RuntimeError):
    """Variável de ambiente obrigatória ausente ou vazia."""


def _required_env(name: str) -> str:
    value = os.environ.get(name, "")
    if not value:
        raise ConfigError(f"Variável de ambiente obrigatória ausente: {name}")
    return value


def get_admin_password_hash() -> str:
    return _required_env("ADMIN_PASSWORD_HASH")


def get_session_secret() -> str:
    return _required_env("SESSION_SECRET")
