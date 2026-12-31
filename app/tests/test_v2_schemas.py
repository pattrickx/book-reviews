import os
import sys

import pytest
from pydantic import ValidationError

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from publication import content_blockers  # noqa: E402
from schemas import BookInput, ReviewCreate, ReviewUpdate


BASE = {
    "book_title": "Livro",
    "asin": "1234567890",
    "reviewer_rating": 0,
    "source": "manual",
}


def test_create_keeps_rating_zero_and_defaults_publish_false():
    review = ReviewCreate(**BASE)
    assert review.reviewer_rating == 0
    assert review.publish is False


def test_book_prices_are_optional_and_bounded():
    assert BookInput(price_current=0, price_previous=99999999.99)
    for value in (-0.01, 100000000):
        with pytest.raises(ValidationError):
            BookInput(price_current=value)


def test_review_create_author_name_limit():
    ReviewCreate(**BASE, author_name="a" * 120)
    with pytest.raises(ValidationError):
        ReviewCreate(**BASE, author_name="a" * 121)


def test_update_accepts_optional_null_but_rejects_required_null():
    assert ReviewUpdate(book_genre=None, price_current=None).book_genre is None
    for field in ("book_title", "review_title", "review_body", "reviewer_rating", "affiliate_url"):
        with pytest.raises(ValidationError):
            ReviewUpdate(**{field: None})


def test_update_rejects_unknown_and_nonpatch_fields():
    for field in ("status", "asin", "source", "affiliate_tag", "discount_pct", "slug", "other"):
        with pytest.raises(ValidationError):
            ReviewUpdate(**{field: "x"})


def test_update_limits_and_blank_affiliate_url():
    with pytest.raises(ValidationError):
        ReviewUpdate(affiliate_url="  ")
    with pytest.raises(ValidationError):
        ReviewUpdate(review_title="")
    with pytest.raises(ValidationError):
        ReviewUpdate(review_title="x" * 201)
    with pytest.raises(ValidationError):
        ReviewUpdate(reviewer_rating=0)


@pytest.mark.parametrize(
    "review,expected",
    [
        ({"reviewer_rating": 0, "review_title": "", "review_body": ""}, ["rating_missing", "review_title_missing", "review_body_short"]),
        ({"reviewer_rating": 1, "review_title": "  ", "review_body": "x" * 200}, ["review_title_missing"]),
        ({"reviewer_rating": 1, "review_title": "T", "review_body": " " + "x" * 199 + " "}, ["review_body_short"]),
        ({"reviewer_rating": 1, "review_title": "T", "review_body": "x" * 200}, []),
    ],
)
def test_content_blockers(review, expected):
    assert content_blockers(review) == expected
