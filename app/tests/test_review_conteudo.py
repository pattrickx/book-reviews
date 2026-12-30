"""Testes t_4e8020a8: título e texto do review (migração 0007) no schema, gravação e leitura pública.

Execução (a partir de app/): python -m pytest tests/test_review_conteudo.py -q
"""
import asyncio
import os
import sys
from types import SimpleNamespace

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from api.routers import reviews as reviews_router  # noqa: E402
from schemas import Review, ReviewCreate  # noqa: E402

ASIN = "6555981881"


def _payload(**over):
    base = {"book_title": "Saboroso Cadáver", "asin": ASIN, "reviewer_rating": 4,
            "source": "manual"}
    base.update(over)
    return base


def test_review_create_accepts_title_and_body():
    r = ReviewCreate(**_payload(review_title="Um banquete perturbador", review_body="Primeira linha.\nSegunda."))
    assert r.review_title == "Um banquete perturbador"
    assert r.review_body.startswith("Primeira linha.")


def test_title_and_body_are_optional_for_old_clients():
    r = ReviewCreate(**_payload())
    assert r.review_title is None and r.review_body is None


def test_title_over_200_is_rejected():
    with pytest.raises(ValueError):
        ReviewCreate(**_payload(review_title="x" * 201))


def test_body_over_limit_is_rejected():
    with pytest.raises(ValueError):
        ReviewCreate(**_payload(review_body="x" * 20001))


def test_insert_payload_stores_title_and_body(monkeypatch):
    captured = {}

    class FakeInsert:
        def __init__(self, payload):
            captured["payload"] = payload

        def execute(self):
            return SimpleNamespace(data=[{"id": "1", "slug": "saboroso-cadaver",
                                          "created_at": "2026-01-01T00:00:00Z",
                                          "status": "draft", **captured["payload"]}])

    class FakeSelect:
        def eq(self, *a, **k):
            return self

        def execute(self):
            return SimpleNamespace(data=[])  # pré-checagem de duplicata: sem conflito

    class FakeTable:
        def insert(self, payload):
            return FakeInsert(payload)

        def select(self, *a, **k):
            return FakeSelect()

    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: FakeTable())
    body = asyncio.run(reviews_router.create_review(
        ReviewCreate(**_payload(review_title="Título", review_body="Texto"))))
    assert captured["payload"]["review_title"] == "Título"
    assert captured["payload"]["review_body"] == "Texto"
    assert body.review_title == "Título" and body.review_body == "Texto"


def test_public_projection_carries_title_and_body():
    row = {"id": "1", "slug": "saboroso-cadaver", "book_title": "Saboroso Cadáver", "asin": ASIN,
           "reviewer_rating": 4, "source": "manual", "status": "published",
           "created_at": "2026-01-01T00:00:00Z", "review_title": "Título", "review_body": "Texto",
           "affiliate_url": None}
    pub = reviews_router._public(row)
    assert pub.review_title == "Título" and pub.review_body == "Texto"


def test_legacy_row_without_new_columns_reads_as_none():
    row = {"id": "1", "slug": "antigo", "book_title": "Antigo", "asin": ASIN,
           "reviewer_rating": 3, "source": "creators", "status": "published",
           "created_at": "2026-01-01T00:00:00Z", "affiliate_url": None}
    pub = reviews_router._public(row)
    assert pub.review_title is None and pub.review_body is None
