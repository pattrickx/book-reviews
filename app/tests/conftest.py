import ipaddress
import os
import socket

import pytest

for _name in ("ADMIN_PASSWORD_HASH", "SESSION_SECRET", "SUPABASE_SERVICE_ROLE_KEY"):
    os.environ.pop(_name, None)
os.environ["SUPABASE_URL"] = "http://supabase.invalid"


def _allowed(host):
    if isinstance(host, bytes):
        host = host.decode(errors="replace")
    if host.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host.split("%", 1)[0]).is_loopback
    except ValueError:
        return False


@pytest.fixture(autouse=True)
def block_external_network(monkeypatch):
    attempts = []
    original_connect = socket.socket.connect
    original_connect_ex = socket.socket.connect_ex
    original_getaddrinfo = socket.getaddrinfo

    def check(host):
        if not _allowed(host):
            attempts.append(host)
            raise OSError(f"external network blocked: {host}")

    def connect(sock, address):
        if sock.family != socket.AF_UNIX:
            check(address[0])
        return original_connect(sock, address)

    def connect_ex(sock, address):
        if sock.family != socket.AF_UNIX:
            check(address[0])
        return original_connect_ex(sock, address)

    def getaddrinfo(host, *args, **kwargs):
        check(host)
        return original_getaddrinfo(host, *args, **kwargs)

    monkeypatch.setattr(socket.socket, "connect", connect)
    monkeypatch.setattr(socket.socket, "connect_ex", connect_ex)
    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    yield
    if attempts:
        pytest.fail(f"external network attempts: {attempts!r}")
