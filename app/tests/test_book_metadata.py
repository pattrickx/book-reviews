"""t_1b70bcb3: metadados do LIVRO: scraper, gravação, POST e GET. Ausente = null."""
import pytest
from fastapi.testclient import TestClient

from test_affiliate import FRIEREN, JANTAR, SABOROSO, _html  # também ajusta o sys.path
from test_review_capa import Table, _row

import books_store
from affiliate import scraper
from api.routers import reviews as reviews_router
from auth import require_session
from main import app

META = ("book_author", "book_year", "book_isbn", "book_genre")
ASIN = "6555981881"


@pytest.mark.parametrize("asin, esperado", [
    (SABOROSO, ["Agustina Bazterrica", 2022, "9786555981889", "Distópico"]),  # tradutora fora
    (FRIEREN, ["Kanehito Yamada", 2026, "9786525922515", "Mangá"]),
    (JANTAR, ["Raphael Montes", 2016, "9788535928358", "Suspense"]),
])
def test_scraper_extracts_metadata_from_real_pages(asin, esperado):
    data = scraper.parse_product_page(_html(asin))
    assert [data[f] for f in META] == esperado


def test_scraper_missing_metadata_is_null():
    html = ('<span id="productTitle">X</span><div id="bylineInfo"><span class="author">'
            '<a>Fulano</a><span class="contribution">(Tradutor)</span></span></div>'
            '<script>{"priceAmount":10.0}</script>')
    data = scraper.parse_product_page(html)
    assert all(data[f] is None for f in META)


class Books:
    """books em memória: update().eq() e upsert(on_conflict='asin')."""

    def __init__(self, rows=(), fail=False):
        self.rows = {r["asin"]: dict(r) for r in rows}
        self.fail = fail

    def update(self, values):
        self._op = lambda asin: [self.rows[asin]] if asin in self.rows and not self.rows[asin].update(values) else []
        return self

    def eq(self, col, val):
        self._key = val
        return self

    def upsert(self, payload, on_conflict=None):
        def op(_):
            self.rows.setdefault(payload["asin"], {}).update(payload)
            return [self.rows[payload["asin"]]]
        self._op, self._key = op, None
        return self

    def execute(self):
        if self.fail:
            raise RuntimeError("indisponível")
        return type("R", (), {"data": self._op(self._key)})


def test_reextraction_without_metadata_keeps_saved_values(monkeypatch):
    books = Books([{"asin": ASIN, "book_author": "Manual", "book_genre": "Terror",
                    "book_isbn": "ISBN salvo", "book_year": 1999}])
    monkeypatch.setattr(books_store, "get_books_table", lambda: books)
    books_store.upsert_verified_book({"asin": ASIN, "name": "X", "book_author": None,
                                      "book_isbn": "ISBN extraído"})
    row = books.rows[ASIN]
    assert (row["book_author"], row["book_genre"], row["book_isbn"], row["book_year"]) == \
        ("Manual", "Terror", "ISBN salvo", 1999)


class Reviews(Table):
    def __init__(self):
        super().__init__([], [])
        self.inserted = []

    def insert(self, payload):
        self.inserted.append(payload)
        return Table([{**payload, "id": "1", "created_at": "2026-01-01T00:00:00Z"}], [])


BODY = {"book_title": "Livro", "asin": ASIN, "reviewer_rating": 3, "source": "manual"}


def _post(monkeypatch, extra, books, auth=True):
    reviews = Reviews()
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: reviews)
    monkeypatch.setattr(books_store, "get_books_table", lambda: books)
    if auth:
        monkeypatch.setitem(app.dependency_overrides, require_session, lambda: None)
    return TestClient(app).post("/api/reviews", json={**BODY, **extra}), reviews


def test_post_saves_only_informed_book_data(monkeypatch):
    books = Books()
    r, reviews = _post(monkeypatch, {"book_author": " Agustina ", "book_isbn": "978-6555981889", "book_genre": "",
                                     "image_url": "https://exemplo.com/capa.jpg"}, books)
    assert r.status_code == 201
    assert books.rows[ASIN] == {"asin": ASIN, "title": "Livro", "book_author": "Agustina",
                                "book_isbn": "9786555981889", "image_url": "https://exemplo.com/capa.jpg"}
    assert r.json()["book_isbn"] == "9786555981889"
    assert r.json()["book_genre"] is None and r.json()["book_year"] is None
    assert not set(META) & set(reviews.inserted[0])  # metadado não vai para reviews


def test_post_saves_all_book_metadata(monkeypatch):
    values = {"book_author": "Agustina", "book_year": 2022,
              "book_isbn": "9786555981889", "book_genre": "Distópico"}
    books = Books()
    r, _ = _post(monkeypatch, values, books)
    assert r.status_code == 201
    assert {field: r.json()[field] for field in META} == values
    assert {field: books.rows[ASIN][field] for field in META} == values


def test_post_updates_existing_book_without_wiping(monkeypatch):
    books = Books([{"asin": ASIN, "extraction_status": "verified", "book_isbn": "6555981881"}])
    r, _ = _post(monkeypatch, {"book_year": 2022}, books)
    assert r.status_code == 201
    assert books.rows[ASIN] == {"asin": ASIN, "extraction_status": "verified",
                                "book_isbn": "6555981881", "book_year": 2022}


def test_post_without_metadata_does_not_touch_books(monkeypatch):
    r, _ = _post(monkeypatch, {}, Books(fail=True))
    assert r.status_code == 201
    assert all(r.json()[f] is None for f in META)


@pytest.mark.parametrize("extra", [
    {"book_year": 0}, {"book_isbn": "123"}, {"image_url": "javascript:alert(1)"},
    {"asin": "ABC", "book_genre": "Terror"},
])
def test_post_rejects_invalid_book_data(monkeypatch, extra):
    books = Books()
    r, reviews = _post(monkeypatch, extra, books)
    assert r.status_code == 422
    assert not books.rows and not reviews.inserted


def test_post_book_failure_creates_no_review(monkeypatch):
    r, reviews = _post(monkeypatch, {"book_genre": "Terror"}, Books(fail=True))
    assert r.status_code == 503
    assert not reviews.inserted


def test_post_without_session_is_denied_and_writes_nothing(monkeypatch):
    books = Books()
    r, reviews = _post(monkeypatch, {"book_genre": "Terror"}, books, auth=False)
    assert r.status_code == 401
    assert not books.rows and not reviews.inserted


@pytest.mark.parametrize("book, esperado", [
    ({"book_author": "Autora", "book_year": 2022, "book_isbn": "9786555981889", "book_genre": "Terror"},
     ["Autora", 2022, "9786555981889", "Terror"]),
    ({}, [None] * 4),  # inclui banco ainda sem as colunas da 0008
])
def test_public_get_projects_book_metadata(monkeypatch, book, esperado):
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: Table([_row(1)], []))
    monkeypatch.setattr(reviews_router, "get_books_table",
                        lambda: Table([{"asin": "B000000001", **book}], []))
    client = TestClient(app)
    for item in (client.get("/api/reviews").json()["items"][0], client.get("/api/reviews/r1").json()):
        assert [item[f] for f in META] == esperado
