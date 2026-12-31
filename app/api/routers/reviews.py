import logging
import re
import unicodedata
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError

from affiliate.links import is_purchase_link, normalize_amazon_link, parse_tag
from auth import require_session
from authors_store import resolve_author_id
from books_store import METADATA_FIELDS, discount_pct, save_manual_book_data
from db import get_authors_table, get_books_table, get_reviews_table
from publication import content_blockers, publication_blockers
from schemas import Review, ReviewCreate, ReviewDeleteResponse, ReviewList, ReviewUpdate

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
async def list_reviews(
    page: int = Query(1, ge=1), limit: int = 20, excerpt: bool = False
) -> ReviewList:
    limit = min(max(1, limit), 100)  # max 100 per page
    offset = (page - 1) * limit

    # Count separado: count + range pode retornar 416 além da última página.
    count_resp = get_reviews_table().select("id", count="exact").eq("status", "published").execute()
    total = count_resp.count if hasattr(count_resp, "count") else len(count_resp.data or [])
    last_page = (total + limit - 1) // limit if total > 0 else 1

    # Evita solicitar ao PostgREST uma faixa além do fim (erro 416).
    if offset >= total:
        rows = []
    else:
        resp = (
            get_reviews_table()
            .select("*")
            .eq("status", "published")
            .order("created_at", desc=True)
            .order("id", desc=True)
            .range(offset, offset + limit - 1)
            .execute()
        )
        rows = resp.data or []

    items = _public_with_metadata(rows)
    if excerpt:
        for item in items:
            if item.review_body is not None:
                item.review_body = item.review_body[:240]

    return ReviewList(items=items, total=total, page=page, last_page=last_page)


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
    # Pré-checagem barata; a garantia real é o índice único reviews_slug_key (23505) abaixo.
    if get_reviews_table().select("id").eq("slug", payload["slug"]).execute().data:
        raise HTTPException(status.HTTP_409_CONFLICT, REVIEW_DUPLICATE_DETAIL)

    provided_prices = review.model_fields_set & {"price_current", "price_previous"}
    current, previous = review.price_current, review.price_previous
    if current is not None and previous is not None and previous <= current:
        raise HTTPException(422, "price_previous deve ser maior que price_current")

    book = None
    if review.publish:
        if review.affiliate_url:
            try:
                linked_asin = normalize_amazon_link(review.affiliate_url).asin
            except Exception:
                linked_asin = None
            if linked_asin != review.asin:
                raise HTTPException(422, "ASIN do link não corresponde ao ASIN do review")
        try:
            book = _find_book_by_asin(review.asin)
        except Exception as exc:
            logging.getLogger(__name__).error("Falha ao validar publicação: %s", type(exc).__name__)
            raise HTTPException(503, "Falha ao gravar review") from None
        blockers = publication_blockers(payload, book) + content_blockers(payload)
        if blockers:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail={"detail": "Review não pode ser publicada", "reasons": blockers},
            )
        payload["status"] = "published"
        payload["book_id"] = book.get("id")

    book_data = {
        field: value
        for field in ("image_url",) + METADATA_FIELDS
        if (value := getattr(review, field)) is not None
    }
    book_data.update({name: getattr(review, name) for name in provided_prices
                      if getattr(review, name) is not None})
    if current is not None and previous is not None:
        # O desconto é exclusivamente derivado; nunca aceito do cliente.
        book_data["discount_pct"] = discount_pct(current, previous)
    if book_data and len(review.asin) != 10:
        raise HTTPException(422, "Dados do livro exigem ASIN de 10 caracteres")

    author_name = review.author_name.strip() if review.author_name else None
    # Stores auxiliares nunca devem converter qualquer 23505 em conflito de slug.
    try:
        author_id = resolve_author_id(author_name)
        if author_id:
            payload["author_id"] = author_id
        if book_data:
            saved_book = save_manual_book_data(review.asin, review.book_title, book_data)
            if not saved_book:
                raise RuntimeError("Book upsert returned no row")
    except Exception as exc:
        logging.getLogger(__name__).error("Falha ao preparar gravação: %s", type(exc).__name__)
        detail = (
            "Falha ao gravar review"
            if review.publish or not book_data
            else "Falha ao gravar os dados do livro; review não criada"
        )
        raise HTTPException(503, detail) from None

    try:
        resp = get_reviews_table().insert(payload).execute()
    except APIError as exc:
        if getattr(exc, "code", None) == UNIQUE_VIOLATION:
            message = " ".join(str(getattr(exc, key, "") or "") for key in ("message", "details", "hint", "constraint"))
            if "reviews_slug_key" in message:
                raise HTTPException(status.HTTP_409_CONFLICT, REVIEW_DUPLICATE_DETAIL) from None
            logging.getLogger(__name__).error("Falha ao gravar review: %s", type(exc).__name__)
            raise HTTPException(503 if review.publish else 500, "Falha ao gravar review") from None
        logging.getLogger(__name__).error("Falha ao gravar review: %s", type(exc).__name__)
        raise HTTPException(503 if review.publish else 500, "Falha ao gravar review") from None
    except Exception as exc:  # noqa: BLE001 - erro interno não deve ir à resposta
        logging.getLogger(__name__).error("Falha ao gravar review: %s", type(exc).__name__)
        raise HTTPException(503, "Falha ao gravar review") from None
    if resp.data:
        created = _public_with_metadata(resp.data)[0]
        # A resposta deve refletir os dados recém-gravados mesmo quando a projeção
        # auxiliar não consegue reler o store (ex.: fake/retorno eventual).
        for field in BOOK_FIELDS:
            if field in book_data:
                setattr(created, field, book_data[field])
        return created
    raise HTTPException(503 if review.publish else 502, "Falha ao gravar review")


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


@router.patch("/{slug}", response_model=Review, dependencies=[Depends(require_session)])
async def update_review(slug: str, changes: ReviewUpdate) -> Review:
    values = changes.model_dump(exclude_unset=True)
    if not values:
        raise HTTPException(422, "Nenhum campo enviado")
    old = _find_review_any_status(slug)
    final = dict(old)
    final.update(values)
    link_changed = "affiliate_url" in values and values["affiliate_url"] != old.get("affiliate_url")
    if link_changed:
        try:
            final["asin"] = normalize_amazon_link(values["affiliate_url"]).asin
        except Exception:
            raise HTTPException(422, "Link inválido") from None
    asin_changed = final.get("asin") != old.get("asin")
    if link_changed:
        final["affiliate_tag"] = parse_tag(values["affiliate_url"])

    try:
        old_book = _find_book_by_asin(final.get("asin") or "")
    except Exception as exc:
        logging.getLogger(__name__).error("Falha ao buscar livro para edição: %s", type(exc).__name__)
        raise HTTPException(503, "Falha ao gravar review") from None
    book_id = old.get("book_id")
    if final.get("asin") != old.get("asin"):
        book_id = old_book.get("id") if old_book else None
    book_fields = set(METADATA_FIELDS) | {"image_url", "price_current", "price_previous"}
    book_changes = {key: value for key, value in values.items() if key in book_fields}
    if old_book:
        book_changes = {key: value for key, value in book_changes.items() if value != old_book.get(key)}
    if book_changes and len(final.get("asin") or "") != 10:
        raise HTTPException(422, "Dados do livro exigem ASIN de 10 caracteres")

    prices_sent = {"price_current", "price_previous"} & values.keys()
    if prices_sent:
        current = values.get("price_current", (old_book or {}).get("price_current"))
        previous = values.get("price_previous", (old_book or {}).get("price_previous"))
        if current is not None and previous is not None and previous <= current:
            raise HTTPException(422, "price_previous deve ser maior que price_current")
        book_changes["discount_pct"] = discount_pct(current, previous)
        book_fields.update({"price_current", "price_previous", "discount_pct"})

    final.pop("author_name", None)
    final["book_id"] = book_id

    if old.get("status") == "published":
        field_codes = {"reviewer_rating": "rating_missing", "review_title": "review_title_missing",
                       "review_body": "review_body_short"}
        content = [field_codes[k] for k in field_codes if k in values and
                   field_codes[k] in content_blockers(final)]
        blockers = []
        if link_changed:
            blockers.extend(publication_blockers(final, old_book))
        if content:
            blockers.extend(content)
        if blockers:
            raise HTTPException(409, {"detail": "Review não pode ser publicada", "reasons": blockers})

    books = get_books_table()
    review_changes = {
        key: value for key, value in values.items()
        if key not in book_fields and key != "author_name" and value != old.get(key)
    }
    if link_changed:
        review_changes["affiliate_tag"] = final.get("affiliate_tag")
    if asin_changed:
        review_changes.update(asin=final["asin"], book_id=book_id)
    if not review_changes and book_changes:
        review_changes = {"slug": old["slug"]}

    book_write = None
    try:
        # Validar tudo antes de causar efeitos (incluindo inserir um autor).
        if "author_name" in values:
            name = values["author_name"]
            final["author_id"] = resolve_author_id(name.strip() if name else None)
            review_changes["author_id"] = final["author_id"]

        if book_changes:
            if old_book:
                query = books.update(book_changes).eq("id", old_book["id"])
                cas_fields = set(book_changes)
                if prices_sent:
                    cas_fields.update({"price_current", "price_previous", "discount_pct"})
                for key in cas_fields:
                    prior = old_book.get(key)
                    query = query.is_(key, "null") if prior is None else query.eq(key, prior)
                result = query.execute()
                if not result.data:
                    raise RuntimeError("Book compare-and-set conflict")
                persisted_fields = set(book_changes)
                if prices_sent:
                    persisted_fields.update({"price_current", "price_previous", "discount_pct"})
                restore_fields = {field for field in persisted_fields
                                  if old_book.get(field) != result.data[0].get(field)}
                book_write = ("existing", old_book, result.data[0], restore_fields, cas_fields)
            else:
                result = books.insert({"asin": final["asin"], "title": final.get("book_title"), **book_changes}).execute()
                if not result.data:
                    # resposta vazia não autoriza assumir que a inserção ocorreu
                    raise RuntimeError("Book insert returned no row")
                persisted = result.data[0]
                restore_fields = {field for field in book_changes if persisted.get(field) is not None}
                guard_fields = set(book_changes)
                if set(book_changes) & {"price_current", "price_previous", "discount_pct"}:
                    guard_fields.update({"price_current", "price_previous", "discount_pct"})
                book_write = ("new", persisted, persisted, restore_fields, guard_fields)

        if review_changes:
            query = get_reviews_table().update(review_changes).eq("id", old["id"])
            query = query.eq("status", old.get("status")) if old.get("status") is not None else query.is_("status", "null")
            query = query.eq("asin", old.get("asin")) if old.get("asin") is not None else query.is_("asin", "null")
            saved = query.execute()
            if not saved.data:
                raise RuntimeError("Review compare-and-set conflict")
            saved_rows = saved.data
        else:
            query = get_reviews_table().select("id").eq("id", old["id"])
            query = query.eq("status", old["status"]) if old.get("status") is not None else query.is_("status", "null")
            query = query.eq("asin", old["asin"]) if old.get("asin") is not None else query.is_("asin", "null")
            checked = query.execute()
            if not checked.data:
                raise RuntimeError("Review compare-and-set conflict")
            saved_rows = [old]
    except Exception as exc:
        # Reverte por unidade: cada metadado tem CAS próprio; preços formam um grupo.
        if book_write:
            kind, original, persisted, restore_fields, guard_fields = book_write
            price_fields = {"price_current", "price_previous", "discount_pct"}
            units = []
            if restore_fields & price_fields:
                units.append((restore_fields & price_fields, guard_fields & price_fields))
            units.extend(({field}, {field}) for field in restore_fields - price_fields)
            for restore, guard in units:
                restore_values = ({field: None for field in restore} if kind == "new"
                                  else {field: original.get(field) for field in restore})
                if not restore_values:
                    continue
                try:
                    rollback = books.update(restore_values).eq("id", persisted["id"])
                    for field in guard:
                        value = persisted.get(field)
                        rollback = rollback.is_(field, "null") if value is None else rollback.eq(field, value)
                    if kind == "new":
                        # Conservar a casca pending; não deletar por causa da FK/cascade.
                        rollback = rollback.eq("extraction_status", persisted.get("extraction_status", "pending"))
                    rollback.execute()
                except Exception as rollback_exc:
                    logging.getLogger(__name__).error("Falha na compensação: %s", type(rollback_exc).__name__)
        logging.getLogger(__name__).error("Falha ao gravar review: %s", type(exc).__name__)
        raise HTTPException(503, "Falha ao gravar review") from None
    return _public_with_metadata(saved_rows)[0]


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

