"""PATCH de reviews via API, com stores locais e sessão efêmera."""
import secrets
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

APP_DIR = str(Path(__file__).resolve().parents[1])
if APP_DIR not in sys.path:
    sys.path.insert(0, APP_DIR)

import auth
import authors_store
import books_store
import db
from api.routers import reviews as router
from main import app
from tests.fakes import MemoryTable


@pytest.fixture
def api(monkeypatch):
    password, secret = secrets.token_hex(16), secrets.token_hex(32)
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", auth.hash_password(password, n=2**10))
    monkeypatch.setenv("SESSION_SECRET", secret)
    initial = {"id": "r1", "slug": "livro-original", "created_at": "2026-01-01T00:00:00Z", "asin": "B000TEST01", "book_id": "b1",
               "book_title": "Livro original", "affiliate_url": "https://amazon.com.br/dp/B000TEST01?tag=old-20",
               "affiliate_tag": "old-20", "status": "draft", "reviewer_rating": 4,
               "review_title": "Review", "review_body": "texto" * 50, "author_id": "a1",
               "source": "manual"}
    reviews = MemoryTable([initial])
    books = MemoryTable([{"id": "b1", "asin": "B000TEST01", "title": "Livro original",
                          "extraction_status": "verified", "price_current": 10.0,
                          "price_previous": 15.0, "discount_pct": 33.3, "book_genre": "Ficção"}])
    authors = MemoryTable([{"id": "a1", "name": "Autora antiga"}])
    monkeypatch.setattr(router, "get_reviews_table", lambda: reviews)
    monkeypatch.setattr(router, "get_books_table", lambda: books)
    monkeypatch.setattr(router, "get_authors_table", lambda: authors)
    monkeypatch.setattr(authors_store, "get_authors_table", lambda: authors)
    monkeypatch.setattr(books_store, "get_books_table", lambda: books)
    monkeypatch.setattr(db, "get_books_table", lambda: books)
    client = TestClient(app, base_url="https://testserver")
    client.post("/api/auth/login", json={"password": password})
    return client, reviews, books, authors


def patch(api, **changes):
    return api[0].patch("/api/reviews/livro-original", json=changes)


def test_edita_so_nota_genero_titulo_sem_alterar_restante(api):
    client, reviews, books, _ = api
    original = dict(reviews.rows[0])
    assert patch(api, reviewer_rating=5).status_code == 200
    assert reviews.rows[0]["reviewer_rating"] == 5
    assert reviews.rows[0]["review_title"] == original["review_title"]
    assert patch(api, book_genre="Drama").status_code == 200
    assert books.rows[0]["book_genre"] == "Drama"
    assert reviews.rows[0]["slug"] == original["slug"]
    assert patch(api, book_title="Título atualizado").status_code == 200
    assert reviews.rows[0]["book_title"] == "Título atualizado"
    assert reviews.rows[0]["slug"] == "livro-original"


def test_null_limpa_campos_e_null_obrigatorio_desconhecido_rejeitados(api):
    assert patch(api, book_genre=None, price_current=None).status_code == 200
    assert api[2].rows[0]["book_genre"] is None
    assert api[2].rows[0]["price_current"] is None
    assert patch(api, book_title=None).status_code == 422
    assert patch(api, status="published").status_code == 422


def test_precos_estado_final_e_desconto(api):
    assert patch(api, price_current=12).status_code == 200
    assert api[2].rows[0]["discount_pct"] == 20.0
    assert patch(api, price_previous=11).status_code == 422


def test_limpar_autor_e_resolver_novo(api):
    assert patch(api, author_name=None).status_code == 200
    assert api[1].rows[0]["author_id"] is None
    assert patch(api, author_name="Autora nova").status_code == 200
    assert api[1].rows[0]["author_id"] != "a1"


def test_autor_nao_resolvido_se_validacao_de_preco_falhar(api):
    response = patch(api, author_name="Não criar", price_previous=9)
    assert response.status_code == 422
    assert all(row["name"] != "Não criar" for row in api[3].rows)


def test_patch_rejeita_url_de_origem_invalida_sem_alterar_review(api):
    before = dict(api[1].rows[0])
    response = patch(api, affiliate_url="https://user@www.amazon.com.br/dp/B000TEST01?tag=novo-20")
    assert response.status_code == 422
    assert api[1].rows[0] == before


def test_link_muda_asin_sem_autorizar_livro_nao_verificado(api):
    api[1].rows[0]["status"] = "published"
    response = patch(api, affiliate_url="https://amazon.com.br/dp/B000TEST02?tag=novo-20")
    assert response.status_code == 409
    assert api[1].rows[0]["asin"] == "B000TEST01"


def test_nova_linha_de_book_insert_e_rollback_em_falha_review(api):
    client, reviews, books, _ = api

    def concurrent_then_fail(operation, payload):
        if operation == "update":
            new_book = next(row for row in books.rows if row["asin"] == "B000TEST02")
            new_book["price_previous"] = 20.0
            raise RuntimeError("segredo")

    reviews._before_write = concurrent_then_fail
    response = client.patch("/api/reviews/livro-original", json={
        "affiliate_url": "https://amazon.com.br/dp/B000TEST02?tag=novo-20",
        "book_genre": "Mistério", "price_current": 9,
    })
    assert response.status_code == 503
    new_book = next(row for row in books.rows if row["asin"] == "B000TEST02")
    assert new_book.get("book_genre") is None
    assert new_book["price_current"] == 9.0
    assert new_book["price_previous"] == 20.0
    assert new_book.get("discount_pct") is None
    assert new_book["extraction_status"] == "pending"
    assert reviews.rows[0]["asin"] == "B000TEST01"


def test_rollback_book_preserva_extracao_concorrente_e_limpa_campos_do_patch(api):
    client, reviews, books, _ = api

    def concurrent_extract_then_fail(operation, payload):
        if operation == "update":
            new_book = next(row for row in books.rows if row["asin"] == "B000TEST02")
            new_book.update(title="Título extraído", extraction_status="verified",
                            extracted_at="2026-02-01T12:00:00Z")
            raise RuntimeError("segredo")

    reviews._before_write = concurrent_extract_then_fail
    response = client.patch("/api/reviews/livro-original", json={
        "affiliate_url": "https://amazon.com.br/dp/B000TEST02?tag=novo-20",
        "book_genre": "Mistério", "price_current": 9, "price_previous": 12,
    })

    assert response.status_code == 503
    assert response.json() == {"detail": "Falha ao gravar review"}
    new_book = next(row for row in books.rows if row["asin"] == "B000TEST02")
    assert new_book.get("book_genre") is None
    assert new_book.get("price_current") is None
    assert new_book.get("price_previous") is None
    assert new_book.get("discount_pct") is None
    assert new_book["title"] == "Título extraído"
    assert new_book["extraction_status"] == "verified"
    assert new_book["extracted_at"] == "2026-02-01T12:00:00Z"
    assert new_book["id"]
    assert reviews.rows[0]["asin"] == "B000TEST01"
    assert reviews.rows[0]["book_id"] == "b1"


def test_resposta_vazia_de_update_reverte_book(api):
    client, reviews, books, _ = api
    before = dict(books.rows[0])
    original_update = reviews.update
    reviews.update = lambda payload: type("Q", (), {"eq": lambda self, *_: self,
        "is_": lambda self, *_: self, "execute": lambda self: type("R", (), {"data": []})()})()
    response = patch(api, book_genre="Drama")
    assert response.status_code == 503
    assert books.rows[0] == before
    reviews.update = original_update


def test_cas_preserva_alteracoes_concorrentes_em_colunas_nao_tocadas(api):
    client, reviews, books, _ = api
    books.rows[0]["book_year"] = 2020
    original_hook = reviews._before_write
    def concurrent(operation, payload):
        if operation == "update":
            reviews.rows[0]["review_body"] = "edição concorrente"
            books.rows[0]["book_year"] = 2024
        original_hook(operation, payload)
    reviews._before_write = concurrent
    response = patch(api, review_title="Novo título", book_genre="Drama")
    assert response.status_code == 200
    assert reviews.rows[0]["review_body"] == "edição concorrente"
    assert books.rows[0]["book_year"] == 2024
    assert reviews.rows[0]["review_title"] == "Novo título"
    assert books.rows[0]["book_genre"] == "Drama"


def test_sem_sessao_forjada_e_expirada_401_sem_alteracao_de_stores(api, monkeypatch):
    import auth as auth_module

    client, reviews, books, authors = api
    before = ( [dict(row) for row in reviews.rows], [dict(row) for row in books.rows],
               [dict(row) for row in authors.rows] )
    path = "/api/reviews/livro-original"
    client.cookies.clear()
    assert client.patch(path, json={"reviewer_rating": 5}).status_code == 401

    # Token assinado com segredo efêmero errado: imita cookie forjado sem segredo real.
    client.cookies.set(auth_module.SESSION_COOKIE_NAME,
                       auth_module.issue_session_token(secrets.token_hex(32)))
    assert client.patch(path, json={"reviewer_rating": 5}).status_code == 401

    # Cookie legítimo emitido pelo login, validado após o relógio avançar além do TTL.
    password = secrets.token_hex(16)
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", auth.hash_password(password, n=2**10))
    monkeypatch.setenv("SESSION_SECRET", secrets.token_hex(32))
    login_client = TestClient(app, base_url="https://testserver")
    assert login_client.post("/api/auth/login", json={"password": password}).status_code == 200
    monkeypatch.setattr(auth_module.time, "time", lambda: 10**12)
    assert login_client.patch(path, json={"reviewer_rating": 5}).status_code == 401
    assert ([dict(row) for row in reviews.rows], [dict(row) for row in books.rows],
            [dict(row) for row in authors.rows]) == before


def test_link_verificado_atualiza_asin_tag_e_book_id(api):
    client, reviews, books, _ = api
    books.rows.append({"id": "b2", "asin": "B000TEST02", "title": "Outro",
                       "extraction_status": "verified"})
    response = patch(api, affiliate_url="https://amazon.com.br/dp/B000TEST02?tag=novo-20")
    assert response.status_code == 200
    assert reviews.rows[0]["asin"] == "B000TEST02"
    assert reviews.rows[0]["affiliate_tag"] == "novo-20"
    assert reviews.rows[0]["book_id"] == "b2"


def test_autor_informado_sem_linha_patch_503_sem_mudar_vinculo(api, monkeypatch):
    api[3].insert = lambda _payload: type("NoRow", (), {"execute": lambda self: type("R", (), {"data": []})()})()
    response = patch(api, author_name="Autor ausente")
    assert response.status_code == 503
    assert api[0].cookies
    assert api[1].rows[0]["author_id"] == "a1"
    assert api[3].rows == [{"id": "a1", "name": "Autora antiga"}]


def test_patch_vazio_nao_invoca_gravacao_metadata(api, monkeypatch):
    calls = []
    monkeypatch.setattr(books_store, "save_manual_book_data",
                        lambda *args, **kwargs: calls.append((args, kwargs)))
    response = api[0].patch("/api/reviews/livro-original", json={})
    assert response.status_code == 422
    assert calls == []


def test_autor_existente_reutilizado(api):
    response = patch(api, author_name="Autora antiga")
    assert response.status_code == 200
    assert api[1].rows[0]["author_id"] == "a1"
    assert len(api[3].rows) == 1


def test_published_valida_so_conteudo_alterado(api):
    api[1].rows[0]["status"] = "published"
    api[1].rows[0]["review_title"] = "x"
    api[1].rows[0]["review_body"] = "curto"
    # Problemas antigos em título/texto não bloqueiam mudança independente de nota/gênero.
    assert patch(api, reviewer_rating=5).status_code == 200
    assert patch(api, book_genre="Drama").status_code == 200
    # Campo de conteúdo inválido enviado explicitamente deve validar e bloquear.
    response = patch(api, review_body="também curto")
    assert response.status_code == 409
    assert "review_body_short" in response.json()["detail"]["reasons"]


def test_falha_review_reverte_book_com_503_generico_e_log_so_tipo(api, caplog):
    client, reviews, books, _ = api
    before = dict(books.rows[0])
    reviews._before_write = lambda operation, payload: (_ for _ in ()).throw(
        RuntimeError("segredo-nao-logar")) if operation == "update" else None
    response = client.patch("/api/reviews/livro-original", json={"book_genre": "Drama", "reviewer_rating": 5})
    assert response.status_code == 503
    assert response.json() == {"detail": "Falha ao gravar review"}
    assert books.rows[0] == before
    assert "segredo-nao-logar" not in caplog.text
    assert "RuntimeError" in caplog.text


def test_compensacao_metadados_independentes_preserva_concorrencia(api):
    client, reviews, books, _ = api
    books.rows[0]["book_author"] = "Autor anterior"
    books.rows[0]["book_genre"] = "Ficção"

    def concurrent_then_fail(operation, payload):
        if operation == "update":
            books.rows[0]["book_genre"] = "Drama concorrente"
            raise RuntimeError("segredo")

    reviews._before_write = concurrent_then_fail
    response = patch(api, book_author="Autor pedido", book_genre="Drama")
    assert response.status_code == 503
    assert response.json() == {"detail": "Falha ao gravar review"}
    assert books.rows[0]["book_author"] == "Autor anterior"
    assert books.rows[0]["book_genre"] == "Drama concorrente"


def test_compensacao_precos_como_unidade_independente_de_metadado(api):
    client, reviews, books, _ = api
    books.rows[0].update(price_current=10.0, price_previous=15.0, discount_pct=33.3,
                         book_author="Autor anterior")

    def concurrent_then_fail(operation, payload):
        if operation == "update":
            books.rows[0]["price_previous"] = 20.0
            books.rows[0]["discount_pct"] = 40.0
            books.rows[0]["book_genre"] = "Drama concorrente"
            raise RuntimeError("segredo")

    reviews._before_write = concurrent_then_fail
    response = patch(api, price_current=12, book_author="Autor pedido")
    assert response.status_code == 503
    assert response.json() == {"detail": "Falha ao gravar review"}
    assert books.rows[0]["price_current"] == 12.0
    assert books.rows[0]["price_previous"] == 20.0
    assert books.rows[0]["discount_pct"] == 40.0
    assert books.rows[0]["book_author"] == "Autor anterior"
    assert books.rows[0]["book_genre"] == "Drama concorrente"


def test_cas_nao_sobrescreve_mesmo_campo_de_book_apos_falha_review(api):
    client, reviews, books, _ = api
    books.rows[0]["book_year"] = 2020
    original_hook = reviews._before_write

    def concurrent_then_fail(operation, payload):
        if operation == "update":
            books.rows[0]["book_genre"] = "Drama concorrente"
            books.rows[0]["book_year"] = 2024
            raise RuntimeError("segredo")
        original_hook(operation, payload)

    reviews._before_write = concurrent_then_fail
    response = patch(api, book_genre="Drama")
    assert response.status_code == 503
    assert books.rows[0]["book_genre"] == "Drama concorrente"
    assert books.rows[0]["book_year"] == 2024
    assert reviews.rows[0]["book_id"] == "b1"
