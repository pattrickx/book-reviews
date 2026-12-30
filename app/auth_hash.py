"""Gera o valor de ADMIN_PASSWORD_HASH.

Uso:  python -m auth_hash        (lê a senha do stdin, sem eco)
A senha nunca é impressa; apenas o hash é emitido.
"""
import getpass
import sys

from auth import hash_password


def main() -> int:
    password = getpass.getpass("Senha do administrador: ")
    if not password:
        print("Senha vazia; nada gerado.", file=sys.stderr)
        return 1
    print(hash_password(password))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
