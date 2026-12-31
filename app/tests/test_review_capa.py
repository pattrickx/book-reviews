"""t_c35dd429: GET público de reviews devolve a capa (books.image_url) pelo asin, sem N+1."""
import os
import sys
from types import SimpleNamespace

import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient  # noqa: E402

from api.routers import reviews as reviews_router  # noqa: E402
from main import app  # noqa: E402

CAPA = "https://m.media-amazon.com/images/I/capa.jpg"


def _row(n, status="published"):
    return {"id": str(n), "slug": f"r{n}", "book_title": f"Livro {n}", "asin": f"B00000000{n}",
            "reviewer_rating": 4, "affiliate_url": None, "source": "manual",
            "status": status, "created_at": "2026-01-01T00:00:00Z"}


class Table:
    def __init__(self, rows, calls, fail=False):
        self.rows, self.calls, self.fail = rows, calls, fail

    def select(self, *a, **k):
        return self

    def eq(self, col, val):
        return Table([r for r in self.rows if r.get(col) == val], self.calls, self.fail)

    def in_(self, col, vals):
        self.calls.append(list(vals))
        return Table([r for r in self.rows if r.get(col) in vals], self.calls, self.fail)

    def order(self, *a, **k):
        return self

    def range(self, start, end):
        return Table(self.rows[start:end + 1], self.calls, self.fail)

    def execute(self):
        if self.fail:
            raise RuntimeError("indisponível")
        return SimpleNamespace(data=self.rows, count=len(self.rows))


@pytest.fixture
def calls(monkeypatch):
    seen = []
    reviews = [_row(1), _row(2), _row(3, "draft")]
    books = [{"asin": "B000000001", "image_url": CAPA}, {"asin": "B000000003", "image_url": CAPA}]
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: Table(reviews, []))
    monkeypatch.setattr(reviews_router, "get_books_table", lambda: Table(books, seen))
    return seen


def test_list_has_cover_and_null_with_single_books_query(calls):
    r = TestClient(app).get("/api/reviews")
    assert r.status_code == 200
    assert [i["image_url"] for i in r.json()["items"]] == [CAPA, None]
    assert calls == [["B000000001", "B000000002"]]  # uma consulta; rascunho fora


@pytest.mark.parametrize("slug,expected", [("r1", CAPA), ("r2", None)])
def test_slug_with_and_without_cover(calls, slug, expected):
    r = TestClient(app).get(f"/api/reviews/{slug}")
    assert r.status_code == 200
    assert r.json()["image_url"] == expected


def test_draft_stays_404_without_touching_books(calls):
    assert TestClient(app).get("/api/reviews/r3").status_code == 404
    assert calls == []


def test_books_failure_keeps_review_readable(monkeypatch, calls):
    monkeypatch.setattr(reviews_router, "get_books_table", lambda: Table([], [], fail=True))
    r = TestClient(app).get("/api/reviews/r1")
    assert r.status_code == 200
    assert r.json()["image_url"] is None
