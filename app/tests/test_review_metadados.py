"""t_e734d5bb: GET público projeta metadados de `books` e `authors`; ausente = null."""
import pytest
from fastapi.testclient import TestClient

from test_review_capa import CAPA, Table, _row  # também ajusta o sys.path

from api.routers import reviews as reviews_router
from main import app

FIELDS = ("image_url", "price_current", "price_previous", "discount_pct", "author_name")
BOOK = {"id": "b1", "asin": "B000000001", "image_url": CAPA,
        "price_current": 39.9, "price_previous": 59.9, "discount_pct": 33.4}


def _setup(monkeypatch, reviews, books, authors, fail_authors=False):
    calls = {"books": [], "authors": []}
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: Table(reviews, []))
    monkeypatch.setattr(reviews_router, "get_books_table", lambda: Table(books, calls["books"]))
    monkeypatch.setattr(reviews_router, "get_authors_table",
                        lambda: Table(authors, calls["authors"], fail=fail_authors))
    return calls


def _get_both(slug="r1"):
    client = TestClient(app)
    listed, one = client.get("/api/reviews"), client.get(f"/api/reviews/{slug}")
    assert (listed.status_code, one.status_code) == (200, 200)
    return listed.json()["items"][0], one.json()


def test_all_fields_by_book_id_and_author(monkeypatch):
    # asin da review difere do livro: só o book_id pode casar.
    review = {**_row(1), "asin": "B000000009", "book_id": "b1", "author_id": "a1"}
    calls = _setup(monkeypatch, [review], [BOOK], [{"id": "a1", "name": "Maria"}])
    for item in _get_both():
        assert [item[f] for f in FIELDS] == [CAPA, 39.9, 59.9, 33.4, "Maria"]
    assert calls == {"books": [["b1"]] * 2, "authors": [["a1"]] * 2}  # sem consulta extra


@pytest.mark.parametrize("extra", [{}, {"book_id": "sumiu"}])
def test_falls_back_to_asin(monkeypatch, extra):
    _setup(monkeypatch, [{**_row(1), **extra}], [BOOK], [])
    for item in _get_both():
        assert item["price_current"] == 39.9


def test_missing_data_is_null_not_zero(monkeypatch):
    calls = _setup(monkeypatch, [_row(1)], [], [])
    for item in _get_both():
        assert all(f in item and item[f] is None for f in FIELDS)
        assert "amazon_rating" not in item
    assert calls["authors"] == []


def test_partial_book_keeps_zero_and_null(monkeypatch):
    _setup(monkeypatch, [_row(1)], [{**BOOK, "price_previous": None, "discount_pct": 0}], [])
    for item in _get_both():
        assert item["price_previous"] is None
        assert item["discount_pct"] == 0


def test_author_failure_keeps_review_and_book(monkeypatch):
    _setup(monkeypatch, [{**_row(1), "author_id": "a1"}], [BOOK], [], fail_authors=True)
    for item in _get_both():
        assert item["author_name"] is None
        assert item["price_current"] == 39.9
