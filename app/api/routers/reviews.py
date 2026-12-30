import logging
import re
import unicodedata
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError

from affiliate.links import is_purchase_link, parse_tag
from auth import require_session
from books_store import METADATA_FIELDS, save_manual_book_data
from db import get_authors_table, get_books_table, get_reviews_table
from publication import publication_blockers
from schemas import Review, ReviewCreate, ReviewDeleteResponse, ReviewList

router = APIRouter(prefix="/api/reviews", tags=["reviews"])

UNIQUE_VIOLATION = "23505"  # PostgreSQL: unique_violation
REVIEW_DUPLICATE_DETAIL = "Já existe review com este título (slug)"  # sem nome de constraint


def _public(row: dict) -> Review:
    """Projeção pública (LB-13): affiliate_url só vai ao cliente se for link de compra com tag.

    Qualquer valor sem tag (ex.: URL limpa legada) vira None; a URL limpa nunca chega ao CTA.
    """
    data = dict(row)
    if is_purchase_link(data.get("affiliate_url")):
        data["affiliate_tag"] = parse_tag(data["affiliate_url"])  # tag sempre vem da própria URL
    else:
        data["affiliate_url"] = None
        data["affiliate_tag"] = None
    return Review(**data)


BOOK_FIELDS = ("image_url", "price_current", "price_previous", "discount_pct") + METADATA_FIELDS


def _lookup(table, columns: str, key: str, values: set) -> dict:
    """Uma consulta `in_`, indexada por `key`. Metadado é opcional: falha devolve {}."""
    if not values:
        return {}
    try:
        resp = table().select(columns).in_(key, sorted(values)).execute()
        return {r[key]: r for r in (resp.data or [])}
    except Exception as exc:  # só o tipo no log: a mensagem pode citar URL/credencial
        logging.getLogger(__name__).warning("Falha ao buscar metadados: %s", type(exc).__name__)
        return {}


def _public_with_metadata(rows: list) -> list:
    """Projeção pública com dados de `books` e `authors`, em lote (sem N+1).

    O livro é casado por book_id; sem book_id (ou sem linha), pelo asin.
    """
    columns = "*"  # não quebra capa/preço se a 0008 ainda não foi aplicada
    by_id = _lookup(get_books_table, columns, "id", {r["book_id"] for r in rows if r.get("book_id")})
    asins = {r["asin"] for r in rows if r.get("asin") and r.get("book_id") not in by_id}
    by_asin = _lookup(get_books_table, columns, "asin", asins)
    author_ids = {r["author_id"] for r in rows if r.get("author_id")}
    authors = _lookup(get_authors_table, "id,name", "id", author_ids)

    items = []
    for row in rows:
        book = by_id.get(row.get("book_id")) or by_asin.get(row.get("asin")) or {}
        data = {**row, **{field: book.get(field) for field in BOOK_FIELDS}}
        for field in ("image_url", "book_author", "book_isbn", "book_genre"):
            data[field] = data[field] or None
        data["author_name"] = (authors.get(row.get("author_id")) or {}).get("name") or None
        items.append(_public(data))
    return items


def _slugify(title: str) -> str:
    # LB-16: slug ASCII (sem acento) para URL limpa e compartilhável. Só afeta reviews novas.
    ascii_title = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^\w]+", "-", ascii_title.lower()).strip("-")


@router.get("", response_model=ReviewList)
async def list_reviews(page: int = Query(1, ge=1), limit: int = 20) -> ReviewList:
    limit = min(max(1, limit), 100)  # max 100 per page
    offset = (page - 1) * limit
    
    # Count total for pagination metadata
    count_resp = get_reviews_table().select("*", count="exact").eq("status", "published").execute()
    total = count_resp.count if hasattr(count_resp, 'count') else len(count_resp.data or [])
    
    # Fetch page of reviews
    resp = get_reviews_table().select("*").eq("status", "published").range(offset, offset + limit - 1).execute()
    
    return ReviewList(
        items=_public_with_metadata(resp.data or []),
        total=total,
        page=page,
        last_page=(total + limit - 1) // limit if total > 0 else 1
    )


@router.post(
    "",
    response_model=Review,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_session)],
)
async def create_review(review: ReviewCreate) -> Review:
    payload = {
        "book_title": review.book_title,
        "asin": review.asin,
        "reviewer_rating": review.reviewer_rating,
        "affiliate_url": review.affiliate_url,
        "review_title": review.review_title,
        "review_body": review.review_body,
        # Tag nunca vem do cliente: é lida da própria URL de afiliado gravada.
        "affiliate_tag": parse_tag(review.affiliate_url) if review.affiliate_url else None,
        "source": review.source,
        "status": "draft",
        "slug": _slugify(review.book_title),
    }
    # Pré-checagem barata; a garantia real é o índice único reviews_slug_key (23505) abaixo,
    # que cobre a corrida entre duas requisições com o mesmo título.
    if get_reviews_table().select("id").eq("slug", payload["slug"]).execute().data:
        raise HTTPException(status.HTTP_409_CONFLICT, REVIEW_DUPLICATE_DETAIL)
    book_data = {
        field: value
        for field in ("image_url",) + METADATA_FIELDS
        if (value := getattr(review, field)) is not None
    }
    if book_data:
        if len(review.asin) != 10:
            raise HTTPException(422, "Dados do livro exigem ASIN de 10 caracteres")
        # Antes do insert: se falhar, não fica review criada sem os dados.
        try:
            save_manual_book_data(review.asin, review.book_title, book_data)
        except Exception as exc:  # noqa: BLE001 - só o tipo no log
            logging.getLogger(__name__).error("Falha ao gravar livro: %s", type(exc).__name__)
            raise HTTPException(503, "Falha ao gravar os dados do livro; review não criada") from None
    try:
        resp = get_reviews_table().insert(payload).execute()
    except APIError as exc:
        if getattr(exc, "code", None) == UNIQUE_VIOLATION:
            raise HTTPException(status.HTTP_409_CONFLICT, REVIEW_DUPLICATE_DETAIL) from None
        raise
    if resp.data:
        return Review(**{**resp.data[0], **book_data})
    raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Falha ao gravar review")


@router.get("/{slug}", response_model=Review)
async def get_review_by_slug(slug: str) -> Review:
    # Leitura pública: só 'published'. service_role ignora RLS, então este
    # filtro é a única barreira; rascunhos respondem 404 (sem vazar existência).
    resp = (
        get_reviews_table()
        .select("*")
        .eq("slug", slug)
        .eq("status", "published")
        .execute()
    )
    if not resp.data:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Review não encontrada")
    return _public_with_metadata(resp.data[:1])[0]


@router.delete(
    "/{slug}",
    response_model=ReviewDeleteResponse,
    dependencies=[Depends(require_session)],
)
async def delete_review(slug: str) -> ReviewDeleteResponse:
    resp = get_reviews_table().delete().eq("slug", slug).execute()
    if not resp.data:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Review não encontrada")
    return ReviewDeleteResponse(slug=slug, deleted=True)


def _find_review_any_status(slug: str) -> dict:
    """Busca interna (sessão obrigatória): enxerga rascunhos, diferente da leitura pública."""
    resp = get_reviews_table().select("*").eq("slug", slug).execute()
    if not resp.data:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Review não encontrada")
    return resp.data[0]


def _find_book_by_asin(asin: str) -> Optional[dict]:
    resp = get_books_table().select("*").eq("asin", asin).execute()
    return resp.data[0] if resp.data else None


def _set_status(slug: str, new_status: str) -> Review:
    resp = get_reviews_table().update({"status": new_status}).eq("slug", slug).execute()
    if not resp.data:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Review não encontrada")
    return Review(**resp.data[0])


@router.patch(
    "/{slug}/publish",
    response_model=Review,
    dependencies=[Depends(require_session)],
)
async def publish_review(slug: str) -> Review:
    review = _find_review_any_status(slug)
    if review.get("status") == "published":
        return Review(**review)  # idempotente
    blockers = publication_blockers(review, _find_book_by_asin(review.get("asin") or ""))
    if blockers:
        # Só códigos fixos; nada de tag, URL ou credencial na resposta.
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail={"detail": "Review não pode ser publicada", "reasons": blockers},
        )
    return _set_status(slug, "published")


@router.patch(
    "/{slug}/unpublish",
    response_model=Review,
    dependencies=[Depends(require_session)],
)
async def unpublish_review(slug: str) -> Review:
    _find_review_any_status(slug)  # 404 se não existe
    return _set_status(slug, "draft")

