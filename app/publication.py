"""Regras de publicação de review (draft -> published).

Uma review só pode ser publicada se:
- o livro (books, casado pelo ASIN) tiver extraction_status == 'verified';
- o ASIN tiver 10 caracteres (mesmo contrato de books.asin);
- o link de afiliado existir e carregar tag, e a tag gravada na review
  (affiliate_tag) for igual à tag da própria URL.

As razões são códigos fixos, sem valores de credenciais nem da URL.
"""
from typing import Optional

from affiliate.links import parse_tag

REASON_EXTRACTION_NOT_VERIFIED = "extraction_not_verified"
REASON_ASIN_INVALID = "asin_invalid"
REASON_AFFILIATE_URL_MISSING = "affiliate_url_missing"
REASON_AFFILIATE_TAG_MISSING = "affiliate_tag_missing"
REASON_AFFILIATE_TAG_MISMATCH = "affiliate_tag_mismatch"


def publication_blockers(review: dict, book: Optional[dict]) -> list[str]:
    """Lista de razões que impedem publicar. Lista vazia = pode publicar."""
    reasons: list[str] = []

    if book is None or book.get("extraction_status") != "verified":
        reasons.append(REASON_EXTRACTION_NOT_VERIFIED)

    asin = review.get("asin") or ""
    if len(asin) != 10:
        reasons.append(REASON_ASIN_INVALID)

    url = review.get("affiliate_url")
    if not url:
        reasons.append(REASON_AFFILIATE_URL_MISSING)
    else:
        url_tag = parse_tag(url)
        if not url_tag:
            reasons.append(REASON_AFFILIATE_TAG_MISSING)
        elif review.get("affiliate_tag") != url_tag:
            reasons.append(REASON_AFFILIATE_TAG_MISMATCH)

    return reasons


def content_blockers(review: dict) -> list[str]:
    """Retorna bloqueios de conteúdo, em ordem estável e sem validar dados do livro."""
    reasons: list[str] = []
    if (review.get("reviewer_rating") or 0) < 1:
        reasons.append("rating_missing")
    title = review.get("review_title")
    if not isinstance(title, str) or not title.strip():
        reasons.append("review_title_missing")
    body = review.get("review_body")
    if not isinstance(body, str) or len(body.strip()) < 200:
        reasons.append("review_body_short")
    return reasons
