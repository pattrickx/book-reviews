"""Scraping da página de produto (URL limpa) com cascata de seletores do promo-extractor.

Regras:
- a única URL buscada é https://www.amazon.com.br/dp/<ASIN> (sem query, sem tag);
- timeout explícito em cada requisição (REQUEST_TIMEOUT_S);
- HTTP 503 e falhas de rede viram FetchError (o serviço devolve pending);
- preço anterior só é gravado quando maior que o atual; desconto = (anterior-atual)/anterior;
- sem preço atual => None: nenhum dado parcial é devolvido.
"""
import json
import random
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Callable, Optional

from bs4 import BeautifulSoup

AMAZON_HOST = "www.amazon.com.br"
PRODUCT_URL = "https://" + AMAZON_HOST + "/dp/{asin}"
DELAY_S = 1.5  # promo-extractor: delay_before_return_html=1.5
PAUSA_ENTRE_REQUISICOES = (1.0, 20.0)  # promo-extractor: 1–20 s entre produtos
MAX_BYTES = 3_000_000  # páginas reais de produto têm ~1,6–1,8 MB
REQUEST_TIMEOUT_S = 15


def clean_product_url(asin: str) -> str:
    """URL limpa, sem query e sem tag (a tag fica em affiliate_tag)."""
    return PRODUCT_URL.format(asin=asin)
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0 Safari/537.36"
)
HEADERS = {
    "User-Agent": USER_AGENT,
    "Accept-Language": "pt-BR,pt;q=0.9",
    "Accept": "text/html,application/xhtml+xml",
}

# Cascatas copiadas do promo-extractor (extract_prices.py): a primeira que retornar valor vence.
SELETORES_NOME = ["#productTitle", "#ebooksProductTitle", "#title"]
SELETORES_IMAGEM = ["#landingImage", "#imgBlkFront", "#ebooksImgBlkFront", "#imgTagWrapperId img"]
SELETORES_PRECO_ATUAL = [
    "#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen",
    "#corePrice_feature_div .priceToPay .a-offscreen",
    ".priceToPay .a-offscreen",
    "#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen",
    "#price_inside_buybox",
    "#kindle-price",
]
SELETORES_PRECO_ANTERIOR = [
    ".basisPrice .a-offscreen",
    "#corePrice_feature_div .a-price.a-text-price .a-offscreen",
    ".a-price.a-text-price[data-a-strike='true'] .a-offscreen",
    "#listPrice",
    ".a-text-price .a-offscreen",
]

RE_PRECO = re.compile(r"R\$\s*([\d.]+,\d{2})")
RE_PRICE_AMOUNT = re.compile(r'"priceAmount"\s*:\s*([\d.]+)')
RE_SUFIXO_IMAGEM = re.compile(r"\._[A-Za-z0-9,_\-]+_(\.\w+)$")


class FetchError(Exception):
    """Página não obtida (503, timeout, erro de rede). A mensagem não inclui a URL com tag."""

    def __init__(self, motivo: str, status: Optional[int] = None):
        super().__init__(motivo)
        self.status = status


def fetch_page(
    url: str,
    *,
    timeout: float = REQUEST_TIMEOUT_S,
    opener: Optional[urllib.request.OpenerDirector] = None,
) -> str:
    """GET da página. Levanta FetchError em 503, timeout, erro de rede ou página acima de MAX_BYTES."""
    req = urllib.request.Request(url, method="GET", headers=HEADERS)
    op = opener or urllib.request.build_opener()
    try:
        with op.open(req, timeout=timeout) as resp:
            host = urllib.parse.urlparse(resp.geturl()).hostname or ""
            if host != AMAZON_HOST:
                raise FetchError("página final fora de amazon.com.br")
            corpo = resp.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as erro:
        raise FetchError(f"HTTP {erro.code}", status=erro.code) from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise FetchError("falha de rede ou timeout") from None
    if len(corpo) > MAX_BYTES:
        raise FetchError("página acima do limite de bytes")
    return corpo.decode("utf-8", errors="replace")


# ─── Pacing (promo-extractor: delay 1.5 s; pausa aleatória 1–20 s entre requisições) ───

_RNG = random.Random()
_pacing_lock = threading.Lock()
_last_request_at: Optional[float] = None


def throttle(
    *,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
    rng: random.Random = _RNG,
) -> None:
    """Antes de cada requisição: pausa aleatória 1–20 s desde a anterior e o delay de 1,5 s."""
    global _last_request_at
    with _pacing_lock:
        agora = clock()
        if _last_request_at is not None:
            alvo = _last_request_at + rng.uniform(*PAUSA_ENTRE_REQUISICOES)
            if alvo > agora:
                sleep(alvo - agora)
        sleep(DELAY_S)
        _last_request_at = clock()


def fetch_product_page(
    asin: str,
    *,
    opener: Optional[urllib.request.OpenerDirector] = None,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
    rng: random.Random = _RNG,
) -> str:
    """Busca https://www.amazon.com.br/dp/<ASIN> (URL limpa) com pacing aplicado."""
    throttle(clock=clock, sleep=sleep, rng=rng)
    return fetch_page(clean_product_url(asin), opener=opener)


def parse_preco(texto: Optional[str]) -> Optional[float]:
    """'R$ 1.299,90' -> 1299.90."""
    m = RE_PRECO.search(texto or "")
    if not m:
        return None
    return float(m.group(1).replace(".", "").replace(",", "."))


def _preco_pelos_seletores(soup: BeautifulSoup, seletores: list[str]) -> Optional[float]:
    for seletor in seletores:
        for el in soup.select(seletor):
            valor = parse_preco(el.get_text(" ", strip=True))
            if valor is not None:
                return valor
    return None


def _nome(soup: BeautifulSoup) -> str:
    for seletor in SELETORES_NOME:
        el = soup.select_one(seletor)
        if el and el.get_text(strip=True):
            return el.get_text(" ", strip=True)
    return ""


def _imagem(soup: BeautifulSoup) -> str:
    def validar(valor) -> str:
        if not isinstance(valor, str) or not valor or any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 or ch == "\\" for ch in valor):
            return ""
        try:
            partes = urllib.parse.urlsplit(valor)
        except (ValueError, TypeError):
            return ""
        hosts_permitidos = {"m.media-amazon.com", "images-na.ssl-images-amazon.com"}
        netloc = partes.netloc.lower()
        if partes.scheme.lower() != "https" or netloc not in hosts_permitidos | {host + ":443" for host in hosts_permitidos}:
            return ""
        return valor

    for seletor in SELETORES_IMAGEM:
        el = soup.select_one(seletor)
        if not el:
            continue
        for candidato in (el.get("data-old-hires"), el.get("src")):
            valido = validar(candidato)
            if valido:
                return RE_SUFIXO_IMAGEM.sub(r"\1", valido)
        try:
            opcoes = json.loads(el.get("data-a-dynamic-image") or "{}")
            if not isinstance(opcoes, dict):
                opcoes = {}
        except (ValueError, TypeError, RecursionError):
            opcoes = {}
        validas = []
        for candidato, dimensoes in opcoes.items():
            valido = validar(candidato)
            try:
                largura = dimensoes[0]
                if isinstance(largura, bool) or not isinstance(largura, (int, float)):
                    continue
            except (TypeError, IndexError, KeyError):
                continue
            if valido:
                validas.append((largura, valido))
        if validas:
            url = max(validas, key=lambda item: item[0])[1]
            return RE_SUFIXO_IMAGEM.sub(r"\1", url)
    og = soup.select_one("meta[property='og:image']")
    url = validar((og.get("content") if og else "") or "")
    return RE_SUFIXO_IMAGEM.sub(r"\1", url) if url else ""


def _autor(soup: BeautifulSoup) -> Optional[str]:
    """Só quem está marcado como (Autor) no byline; tradutor/ilustrador ficam fora."""
    nomes = []
    for bloco in soup.select("#bylineInfo span.author"):
        papel = bloco.select_one(".contribution")
        link = bloco.select_one("a")
        if papel and link and re.search(r"\((?:[^)]*,\s*)?Autor\b", papel.get_text(" ", strip=True)):
            nome = link.get_text(" ", strip=True)
            if nome and nome not in nomes:
                nomes.append(nome)
    return ", ".join(nomes) or None


def _detalhes(soup: BeautifulSoup) -> dict:
    """Pares rótulo -> valor de "Detalhes do produto"."""
    pares = {}
    for item in soup.select("#detailBullets_feature_div li"):
        texto = item.get_text(" ", strip=True).replace("\u200f", "").replace("\u200e", "")
        rotulo, separador, valor = texto.partition(":")
        if separador and valor.strip():
            pares.setdefault(rotulo.strip(), valor.strip())
    return pares


def _genero(soup: BeautifulSoup) -> Optional[str]:
    """Categoria mais específica da trilha, somente na árvore de Livros."""
    trilha = [a.get_text(" ", strip=True) for a in soup.select("#wayfinding-breadcrumbs_feature_div li a")]
    if len(trilha) < 2 or trilha[0] != "Livros":
        return None
    return trilha[-1] or None


def _metadados(soup: BeautifulSoup) -> dict:
    detalhes = _detalhes(soup)
    ano = re.search(r"\b(1[5-9]\d\d|20\d\d)\b", detalhes.get("Data da publicação", ""))
    isbn = None
    for rotulo in ("ISBN-13", "ISBN-10"):
        valor = detalhes.get(rotulo, "").replace("-", "").replace(" ", "").upper()
        if re.fullmatch(r"\d{9}[\dX]|\d{13}", valor):
            isbn = valor
            break
    return {
        "book_author": _autor(soup),
        "book_year": int(ano.group(1)) if ano else None,
        "book_isbn": isbn,
        "book_genre": _genero(soup),
    }


def parse_product_page(html: str) -> Optional[dict]:
    """Campos do produto, ou None se não houver preço atual (pending, sem dado parcial)."""
    soup = BeautifulSoup(html, "lxml")

    preco_atual = _preco_pelos_seletores(soup, SELETORES_PRECO_ATUAL)
    if preco_atual is None:
        # Fallback: JSON do buybox embutido na página ("priceAmount":38.99).
        m = RE_PRICE_AMOUNT.search(html)
        preco_atual = float(m.group(1)) if m else None
    if preco_atual is None:
        return None

    preco_anterior = _preco_pelos_seletores(soup, SELETORES_PRECO_ANTERIOR)
    if preco_anterior is not None and preco_anterior <= preco_atual:
        preco_anterior = None  # preço anterior só conta se for maior que o atual

    desconto = None
    if preco_anterior is not None:
        desconto = round((preco_anterior - preco_atual) / preco_anterior * 100, 1)

    return {
        "name": _nome(soup),
        "image_url": _imagem(soup),
        "current_price": round(preco_atual, 2),
        "previous_price": round(preco_anterior, 2) if preco_anterior is not None else None,
        "discount_pct": desconto,
        **_metadados(soup),
    }
