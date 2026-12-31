"""LB-18: validação de link Amazon no admin (JS), page>=1 em reviews e rate limit de login (nginx).

Execução (a partir de app/): python -m pytest tests/test_lb18_security.py -q
"""
import os
import re
import shutil
import sys
from unittest import mock

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ROOT_DIR = os.path.abspath(os.path.join(APP_DIR, ".."))
sys.path.insert(0, APP_DIR)

from fastapi.testclient import TestClient  # noqa: E402
from pydantic import ValidationError  # noqa: E402
from main import app  # noqa: E402
from api.routers import reviews as reviews_router  # noqa: E402
from schemas import ReviewCreate  # noqa: E402

def _link_error(link):
    """Valida o link como o POST /api/reviews faz (ReviewCreate); None = aceito."""
    try:
        ReviewCreate(book_title="Livro", asin="6525922518", reviewer_rating=4,
                     source="manual", affiliate_url=link)
    except ValidationError as erro:
        assert [e["loc"] for e in erro.errors()] == [("affiliate_url",)]
        return str(erro)
    return None


@pytest.mark.parametrize("link", [
    "javascript:x?tag=1",
    "https://evil.example/?tag=1",
    "https://amazon.com.br.evil.example/dp/6525922518?tag=x-20",
    "https://smile.amazon.com.br/dp/6525922518?tag=usuario-20",
    "https://evil.example/amazon.com.br/dp/6525922518?tag=x-20",
    "https://amzn.to/abc?tag=x-20",
    "http://evil.example/?tag=1",
])
def test_api_recusa_host_fora_da_amazon(link):
    assert _link_error(link) is not None


@pytest.mark.parametrize("link", [
    "https://www.amazon.com.br/dp/6525922518?tag=usuario-20",
    "https://amazon.com.br/gp/product/6555981881/ref=x?tag=usuario-21",
])
def test_api_aceita_amazon_br_com_tag(link):
    assert _link_error(link) is None


def test_api_link_sem_tag_continua_recusado():
    assert _link_error("https://www.amazon.com.br/dp/6525922518") is not None


@pytest.fixture
def client():
    return TestClient(app)


@pytest.mark.parametrize("page", [0, -1])
def test_list_reviews_recusa_page_menor_que_1(client, page):
    r = client.get("/api/reviews", params={"page": page})
    assert r.status_code == 422


def test_list_reviews_aceita_page_1(client):
    table = mock.MagicMock()
    chain = table.select.return_value.eq.return_value
    chain.execute.return_value = mock.MagicMock(count=0, data=[])
    chain.range.return_value.execute.return_value = mock.MagicMock(data=[])
    with mock.patch.object(reviews_router, "get_reviews_table", return_value=table):
        r = client.get("/api/reviews", params={"page": 1})
    assert r.status_code == 200
    assert r.json()["page"] == 1


def test_nginx_login_tem_limit_req():
    """Garante que o nginx.conf aplica limit_req ao endpoint de login (zona definida no próprio arquivo)."""
    conf = open(os.path.join(ROOT_DIR, "nginx.conf"), encoding="utf-8").read()
    assert re.search(r"limit_req_zone\s+\$binary_remote_addr\s+zone=login:", conf)
    block = re.search(r"location\s*=\s*/api/auth/login\s*\{(.*?)\}", conf, re.S)
    assert block, "location /api/auth/login ausente"
    assert re.search(r"limit_req\s+zone=login\b", block.group(1))
    assert "limit_req_status 429" in block.group(1)
