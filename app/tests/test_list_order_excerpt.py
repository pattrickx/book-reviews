"""Contrato de paginação estável e excerpt na lista pública."""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient  # noqa: E402

from api.routers import reviews as reviews_router  # noqa: E402
from main import app  # noqa: E402
from tests.fakes import MemoryTable  # noqa: E402


def _row(id, created_at, body, status="published"):
    return {
        "id": id, "slug": f"review-{id}", "book_title": f"Livro {id}",
        "asin": f"B0000000{id}", "reviewer_rating": 4, "affiliate_url": None,
        "source": "manual", "status": status, "created_at": created_at,
        "review_body": body,
    }


def _client(monkeypatch, rows):
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: MemoryTable(rows))
    monkeypatch.setattr(reviews_router, "get_books_table", lambda: MemoryTable())
    monkeypatch.setattr(reviews_router, "get_authors_table", lambda: MemoryTable())
    return TestClient(app)


def test_list_orders_by_created_at_then_id_desc_before_pagination(monkeypatch):
    rows = [
        _row("a", "2026-01-01T00:00:00Z", "a"),
        _row("c", "2026-01-02T00:00:00Z", "c"),
        _row("b", "2026-01-02T00:00:00Z", "b"),
        _row("draft", "2027-01-01T00:00:00Z", "draft", "draft"),
    ]
    client = _client(monkeypatch, rows)
    response = client.get("/api/reviews?limit=1&page=2")
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == ["b"]
    assert response.json()["total"] == 3
    assert response.json()["page"] == 2
    assert response.json()["last_page"] == 3


def test_excerpt_truncates_only_non_null_body_and_default_keeps_full_text(monkeypatch):
    body = "x" * 260
    client = _client(monkeypatch, [
        _row("a", "2026-01-02T00:00:00Z", body),
        _row("b", "2026-01-01T00:00:00Z", None),
    ])
    full = client.get("/api/reviews").json()["items"]
    excerpt = client.get("/api/reviews?excerpt=true").json()["items"]
    assert full[0]["review_body"] == body
    assert excerpt[0]["review_body"] == "x" * 240
    assert excerpt[1]["review_body"] is None
    assert set(client.get("/api/reviews").json()) == {"items", "total", "page", "last_page"}


def test_page_past_end_returns_empty_items_with_exact_total(monkeypatch):
    client = _client(monkeypatch, [_row("a", "2026-01-01T00:00:00Z", "text")])
    response = client.get("/api/reviews?page=9&limit=1")
    assert response.status_code == 200
    assert response.json()["items"] == []
    assert response.json()["total"] == 1
    assert response.json()["page"] == 9
    assert response.json()["last_page"] == 1
