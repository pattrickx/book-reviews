"""Extração de produto a partir do link completo de afiliado da Amazon.com.br (scraping).

Substitui a Creators API (LB-3/LB-3b). Fluxo:
1. normaliza o link: aceita só amazon.com.br; ASIN de /dp/ ou /gp/product/;
   link inválido ou de outro domínio levanta LinkError (o endpoint responde 422);
2. sem tag no link => pending, sem nenhuma requisição;
3. pausa aleatória de 1 a 20 s antes da requisição (sleep injetável);
4. GET somente da URL limpa https://www.amazon.com.br/dp/<ASIN>, com timeout;
5. 503, timeout ou falha de rede => pending; página sem preço atual => pending;
   nenhum dado parcial é devolvido em pending.

Status:
- verified : página obtida e preço atual encontrado;
- pending  : qualquer outro caso. Sem CTA publicável.

A tag do link nunca entra na URL buscada. Ela vai só para `affiliate_tag`.
`affiliate_url` é a URL limpa do produto.
"""
import logging
import random
import time
from dataclasses import dataclass, field
from typing import Callable, Optional

from affiliate import links as link_mod
from affiliate import scraper

log = logging.getLogger("affiliate")

PAUSE_MIN_S = 1.0
PAUSE_MAX_S = 20.0


@dataclass
class ExtractionResult:
    status: str  # verified | pending
    reason: str
    asin: Optional[str] = None
    tag: Optional[str] = None
    product: Optional[dict] = None
    notes: list = field(default_factory=list)


def pause_between_requests(rng: random.Random) -> float:
    """Segundos de pausa aleatória (1 a 20 s)."""
    return rng.uniform(PAUSE_MIN_S, PAUSE_MAX_S)


def extract_from_link(
    url: str,
    *,
    fetch: Optional[Callable[..., str]] = None,
    sleep: Optional[Callable[[float], None]] = None,
    rng: Optional[random.Random] = None,
) -> ExtractionResult:
    """Fluxo completo. Levanta LinkError se o link não for um link Amazon válido.

    `fetch(url, timeout=...)`, `sleep` e `rng` são injetáveis para testes offline.
    """
    normalized = link_mod.normalize_amazon_link(url)  # LinkError sobe para o endpoint (422)

    if not normalized.tag:
        return ExtractionResult("pending", "link sem tag de afiliado", asin=normalized.asin)

    do_sleep = sleep or time.sleep
    do_fetch = fetch or scraper.fetch_page
    do_sleep(pause_between_requests(rng or random.Random()))  # pausa aleatória 1–20 s
    do_sleep(scraper.DELAY_S)  # delay de 1,5 s do promo-extractor antes da leitura da página

    try:
        html = do_fetch(normalized.clean_url, timeout=scraper.REQUEST_TIMEOUT_S)
    except scraper.FetchError as erro:
        log.warning("página indisponível para ASIN %s: %s", normalized.asin, erro)
        return ExtractionResult("pending", f"página indisponível ({erro})",
                                asin=normalized.asin, tag=normalized.tag)

    data = scraper.parse_product_page(html)
    if data is None:
        return ExtractionResult("pending", "página sem preço atual", asin=normalized.asin, tag=normalized.tag)

    product = {
        "asin": normalized.asin,
        "name": data["name"],
        "image_url": data["image_url"],
        "current_price": data["current_price"],
        "previous_price": data["previous_price"],
        "discount_pct": data["discount_pct"],
        **{campo: data.get(campo) for campo in ("book_author", "book_year", "book_isbn", "book_genre")},
        # CTA de compra (LB-13): link completo enviado pelo usuário, com a tag dele preservada.
        # A URL limpa (dp/<ASIN>) é usada só no scraping e nunca vai para nenhum campo público.
        "affiliate_url": link_mod.purchase_link(url),
        "affiliate_tag": normalized.tag,
    }
    return ExtractionResult("verified", "preço extraído da página do produto",
                            asin=normalized.asin, tag=normalized.tag, product=product)
