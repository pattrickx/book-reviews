"""Endpoints de extração de produto por link completo de afiliado (scraping da URL limpa)."""
import logging

from fastapi import APIRouter, Depends, HTTPException
from starlette.concurrency import run_in_threadpool

from affiliate.links import LinkError
from affiliate.service import extract_from_link
from books_store import upsert_verified_book
from auth import require_session
from schemas import AffiliateExtractRequest, AffiliateExtractResponse, AffiliateProduct

router = APIRouter(tags=["affiliate"])
log = logging.getLogger(__name__)


async def _extract(body: AffiliateExtractRequest) -> AffiliateExtractResponse:
    try:
        result = await run_in_threadpool(extract_from_link, body.url)
    except LinkError as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from None
    if result.status == "verified" and result.product:
        # LB-16: a publicação lê books.extraction_status; sem esta gravação o publish dá 409 sempre.
        # pending não grava nada (sem dado parcial).
        try:
            upsert_verified_book(result.product)
        except Exception:  # noqa: BLE001 - qualquer falha de gravação vira 503 genérico, sem detalhe
            log.exception("falha ao gravar books para ASIN %s", result.asin)
            raise HTTPException(status_code=503, detail="Falha ao gravar o livro; extração não confirmada") from None
    product = AffiliateProduct(**result.product) if result.product else None
    return AffiliateExtractResponse(
        status=result.status,
        reason=result.reason,
        asin=result.asin,
        tag=result.tag,
        product=product,
    )


@router.post(
    "/api/affiliate/extract",
    response_model=AffiliateExtractResponse,
    dependencies=[Depends(require_session)],
)
async def extract_affiliate(body: AffiliateExtractRequest) -> AffiliateExtractResponse:
    return await _extract(body)

