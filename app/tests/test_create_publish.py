"""Criação/publicação de reviews, sem Supabase ou rede externa."""
import os
import secrets
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

APP_DIR = str(Path(__file__).resolve().parents[1])
if APP_DIR not in sys.path:
    sys.path.insert(0, APP_DIR)

import auth  # noqa: E402
import authors_store  # noqa: E402
import books_store  # noqa: E402
import db  # noqa: E402
from api.routers import reviews as reviews_router  # noqa: E402
from main import app  # noqa: E402
from tests.fakes import MemoryTable  # noqa: E402


def _body(**overrides):
    body = {
        "book_title": "Livro de teste",
        "asin": "B000TEST01",
        "reviewer_rating": 5,
        "affiliate_url": None,
        "source": "manual",
    }
    body.update(overrides)
    return body


@pytest.fixture
def setup_api(monkeypatch):
    password, secret = secrets.token_hex(16), secrets.token_hex(32)
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", auth.hash_password(password, n=2**10))
    monkeypatch.setenv("SESSION_SECRET", secret)
    reviews = MemoryTable()
    books = MemoryTable()
    authors = MemoryTable()
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: reviews)
    monkeypatch.setattr(reviews_router, "get_books_table", lambda: books)
    monkeypatch.setattr(reviews_router, "get_authors_table", lambda: authors)
    monkeypatch.setattr(authors_store, "get_authors_table", lambda: authors)
    monkeypatch.setattr(db, "get_books_table", lambda: books)
    monkeypatch.setattr(books_store, "get_books_table", lambda: books)
    client = TestClient(app, base_url="https://testserver")
    login = client.post("/api/auth/login", json={"password": password})
    assert login.status_code == 200
    return client, reviews, books, authors


def _verified(books, asin="B000TEST01"):
    books.rows.append({"id": "book-verified", "asin": asin, "title": "Livro de teste",
                       "extraction_status": "verified"})


def _long_content(**extra):
    return {"reviewer_rating": 0, "review_title": "Título", "review_body": "x" * 220, **extra}


def test_publish_valido_e_r10_com_dados_de_livro_vazios(setup_api):
    client, reviews, books, _ = setup_api
    _verified(books)
    body = _body(
        affiliate_url="https://www.amazon.com.br/dp/B000TEST01?tag=teste-20",
        **_long_content(),
        publish=True,
    )
    response = client.post("/api/reviews", json=body)
    assert response.status_code == 409  # rating 0 chega ao blocker de conteúdo
    assert response.json()["detail"]["reasons"] == ["rating_missing"]
    assert reviews.rows == []

    body["reviewer_rating"] = 5
    response = client.post("/api/reviews", json=body)
    assert response.status_code == 201
    assert response.json()["status"] == "published"
    assert reviews.rows[0]["book_id"] == "book-verified"
    assert response.json()["book_author"] is None

    public_client = TestClient(app, base_url="https://testserver")
    public_response = public_client.get("/api/reviews")
    assert public_response.status_code == 200
    assert response.json()["slug"] in [item["slug"] for item in public_response.json()["items"]]


def test_publish_sem_link_retorna_blocker_sem_escritas_inclusive_autor(setup_api):
    client, reviews, books, authors = setup_api
    _verified(books)
    response = client.post("/api/reviews", json=_body(publish=True, author_name="Novo autor", **_long_content()))
    assert response.status_code == 409
    assert response.json()["detail"] == {
        "detail": "Review não pode ser publicada",
        "reasons": ["affiliate_url_missing", "rating_missing"],
    }
    assert not reviews.rows and not authors.rows
    assert len(books.rows) == 1 and books.rows[0]["asin"] == "B000TEST01"


def test_publish_sem_livro_ou_texto_curto_nao_grava(setup_api):
    client, reviews, books, authors = setup_api
    link = "https://www.amazon.com.br/dp/B000TEST01?tag=teste-20"
    response = client.post("/api/reviews", json=_body(
        publish=True, affiliate_url=link, author_name="Autor", reviewer_rating=5,
        review_title="Título", review_body="curto",
    ))
    assert response.status_code == 409
    assert response.json()["detail"]["reasons"] == ["extraction_not_verified", "review_body_short"]
    assert not reviews.rows and not books.rows and not authors.rows


def test_asin_do_link_divergente_422_sem_escritas(setup_api):
    client, reviews, books, authors = setup_api
    _verified(books)
    response = client.post("/api/reviews", json=_body(
        publish=True, affiliate_url="https://www.amazon.com.br/dp/B000OTHER1?tag=teste-20",
        author_name="Autor", **_long_content(reviewer_rating=5),
    ))
    assert response.status_code == 422
    assert not reviews.rows and not authors.rows
    assert len(books.rows) == 1 and books.rows[0]["asin"] == "B000TEST01"


def test_draft_por_padrao_e_autor_resolvido_com_nome_na_resposta(setup_api):
    client, reviews, _, authors = setup_api
    response = client.post("/api/reviews", json=_body(author_name="  Autora  "))
    assert response.status_code == 201
    assert response.json()["status"] == "draft"
    assert response.json()["author_name"] == "Autora"
    assert len(authors.rows) == 1 and authors.rows[0]["name"] == "Autora"
    assert reviews.rows[0]["author_id"] == authors.rows[0]["id"]


def test_precos_desconto_derived_preco_isolado_e_invalidacao(setup_api):
    client, _, books, _ = setup_api
    one = client.post("/api/reviews", json=_body(asin="B000TEST02", price_current=20))
    assert one.status_code == 201
    saved = next(row for row in books.rows if row["asin"] == "B000TEST02")
    assert saved["price_current"] == 20
    assert "discount_pct" not in saved

    bad = client.post("/api/reviews", json=_body(asin="B000TEST03", book_title="Preço inválido", price_current=20, price_previous=20))
    assert bad.status_code == 422
    assert not any(row["asin"] == "B000TEST03" for row in books.rows)

    good = client.post("/api/reviews", json=_body(asin="B000TEST04", book_title="Preço válido", price_current=20, price_previous=25,
                                                   discount_pct=99))
    assert good.status_code == 201
    saved = next(row for row in books.rows if row["asin"] == "B000TEST04")
    assert saved["discount_pct"] == 20.0


def test_titulo_repetido_409(setup_api):
    client, _, _, _ = setup_api
    assert client.post("/api/reviews", json=_body()).status_code == 201
    response = client.post("/api/reviews", json=_body(asin="B000TEST02"))
    assert response.status_code == 409


def test_falha_de_gravacao_e_503_generico_loga_so_tipo(setup_api, caplog):
    client, reviews, _, _ = setup_api

    def fail(_operation, _payload):
        raise RuntimeError("segredo=nao-expor")

    reviews._before_write = fail
    response = client.post("/api/reviews", json=_body())
    assert response.status_code == 503
    assert response.json() == {"detail": "Falha ao gravar review"}
    assert "segredo=nao-expor" not in caplog.text
    assert "RuntimeError" in caplog.text


def _valid_publish(books):
    _verified(books)
    return _body(
        affiliate_url="https://www.amazon.com.br/dp/B000TEST01?tag=teste-20",
        reviewer_rating=5, review_title="Título", review_body="x" * 220, publish=True,
    )


def test_publish_apierror_no_insert_retorna_503_sanitizado(setup_api):
    from postgrest.exceptions import APIError
    client, reviews, books, _ = setup_api
    body = _valid_publish(books)
    reviews._before_write = lambda *_: (_ for _ in ()).throw(APIError({
        "code": "08006", "message": "credencial interna"}))
    response = client.post("/api/reviews", json=body)
    assert response.status_code == 503
    assert response.json() == {"detail": "Falha ao gravar review"}
    assert "credencial interna" not in response.text


def test_draft_insert_sem_linha_retorna_502(setup_api):
    client, reviews, _, _ = setup_api
    reviews.insert = lambda _payload: type("NoRow", (), {"execute": lambda self: type("R", (), {"data": []})()})()
    response = client.post("/api/reviews", json=_body())
    assert response.status_code == 502
    assert response.json() == {"detail": "Falha ao gravar review"}


def test_publish_insert_sem_linha_retorna_503(setup_api):
    client, reviews, books, _ = setup_api
    _verified(books)
    reviews.insert = lambda _payload: type("NoRow", (), {"execute": lambda self: type("R", (), {"data": []})()})()
    response = client.post("/api/reviews", json=_valid_publish(books))
    assert response.status_code == 503


def test_unicidade_de_constraint_que_nao_e_slug_nao_e_409(setup_api, monkeypatch):
    from postgrest.exceptions import APIError
    client, _, _, _ = setup_api
    monkeypatch.setattr(reviews_router, "resolve_author_id", lambda _name: (_ for _ in ()).throw(
        APIError({"code": "23505", "message": "duplicate key", "details": "authors_name_key"})))
    response = client.post("/api/reviews", json=_body(author_name="Autor"))
    assert response.status_code == 503
    assert "Já existe review" not in response.text


@pytest.mark.parametrize("publish", [False, True], ids=["draft", "publication"])
def test_autor_informado_sem_linha_retorna_503_sem_review(setup_api, monkeypatch, publish):
    client, reviews, books, authors = setup_api
    authors.insert = lambda _payload: type("NoRow", (), {"execute": lambda self: type("R", (), {"data": []})()})()
    payload = _body(author_name="Autor ausente", publish=publish)
    if publish:
        payload = _valid_publish(books)
        payload["author_name"] = "Autor ausente"
    response = client.post("/api/reviews", json=payload)
    assert response.status_code == 503
    assert reviews.rows == []


def test_book_store_sem_linha_em_draft_retorna_503(setup_api):
    client, reviews, books, _ = setup_api
    books.upsert = lambda *_args, **_kwargs: type("NoRow", (), {"execute": lambda self: type("R", (), {"data": []})()})()
    response = client.post("/api/reviews", json=_body(price_current=19))
    assert response.status_code == 503
    assert response.json() == {"detail": "Falha ao gravar os dados do livro; review não criada"}
    assert reviews.rows == []
    assert books.rows == []
