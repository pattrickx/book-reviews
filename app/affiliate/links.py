"""Normalização de links completos da Amazon.com.br (sem rede).

Entrada: link completo colado pelo usuário, por exemplo
  https://www.amazon.com.br/dp/6525922518?tag=usuario-20&ref=...
  https://amazon.com.br/gp/product/6555981881/ref=...?tag=usuario-21
  https://www.amazon.com.br/Titulo-do-livro/dp/8535928359/?tag=...

Saída: URL limpa https://www.amazon.com.br/dp/<ASIN> (sem query e sem fragmento),
ASIN em maiúsculas e a tag do link, que vai só para o campo `affiliate_tag`.

Links encurtados (amzn.to, a.co) e outros domínios são recusados com LinkError:
não há GET de resolução, então o endpoint não age como proxy.
"""
import re
import urllib.parse
from dataclasses import dataclass
from typing import Optional

ALLOWED_HOST = "amazon.com.br"
CLEAN_URL_TEMPLATE = "https://www.amazon.com.br/dp/{asin}"
_ASIN_PATH_RE = re.compile(r"/(?:dp|gp/product)/([A-Za-z0-9]{10})(?=[/?#]|$)")
_ASIN_CHARS_RE = re.compile(r"^[A-Z0-9]{10}$")


class LinkError(ValueError):
    """Link recusado: domínio fora de amazon.com.br, formato inválido ou ASIN inválido."""


@dataclass(frozen=True)
class NormalizedLink:
    asin: str
    clean_url: str
    tag: Optional[str]


def is_isbn10_valid(code: str) -> bool:
    """Checksum ISBN-10 (último dígito pode ser X = 10). ASINs de livros coincidem com o ISBN-10."""
    if len(code) != 10 or not code[:9].isdigit() or not (code[9].isdigit() or code[9] == "X"):
        return False
    total = 0
    for i, ch in enumerate(code):
        value = 10 if ch == "X" else int(ch)
        total += value * (10 - i)
    return total % 11 == 0


def _host_allowed(host: str) -> bool:
    host = (host or "").lower().rstrip(".")
    return host == ALLOWED_HOST or host == "www." + ALLOWED_HOST or host.endswith("." + ALLOWED_HOST)


def parse_tag(url: str) -> Optional[str]:
    """Valor do parâmetro `tag` da query, ou None. Usado também por reviews/publication."""
    values = urllib.parse.parse_qs(urllib.parse.urlparse(url).query).get("tag")
    if not values or not values[0].strip():
        return None
    return values[0].strip()


def normalize_amazon_link(url: str) -> NormalizedLink:
    """Valida o link e devolve ASIN, URL limpa e tag. Levanta LinkError se algo não bater."""
    raw = (url or "").strip()
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme not in ("http", "https"):
        raise LinkError("Use um link completo começando com https://www.amazon.com.br/")
    if not _host_allowed(parsed.hostname or ""):
        raise LinkError("Domínio não permitido: aceitamos somente links de amazon.com.br (links encurtados não são aceitos)")

    match = _ASIN_PATH_RE.search(parsed.path)
    if not match:
        raise LinkError("Link sem ASIN: o caminho precisa conter /dp/ASIN ou /gp/product/ASIN")

    asin = match.group(1).upper()
    if not _ASIN_CHARS_RE.match(asin):
        raise LinkError("ASIN inválido: deve ter 10 caracteres alfanuméricos")
    if asin.isdigit() and not is_isbn10_valid(asin):
        raise LinkError("ASIN inválido: checksum ISBN-10 não confere")

    return NormalizedLink(asin=asin, clean_url=CLEAN_URL_TEMPLATE.format(asin=asin), tag=parse_tag(raw))


def is_purchase_link(url: Optional[str]) -> bool:
    """True se o valor é link de compra publicável: amazon.com.br com tag do usuário.

    URL limpa (sem `tag`) nunca é CTA. Sem rede.
    """
    if not url:
        return False
    raw = url.strip()
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme not in ("http", "https") or not _host_allowed(parsed.hostname or ""):
        return False
    return parse_tag(raw) is not None


def purchase_link(url: str) -> str:
    """Devolve o link de compra (affiliate_url) como enviado, com a tag do usuário preservada.

    Levanta LinkError se não for link Amazon válido com tag. Nunca devolve a URL limpa.
    """
    normalize_amazon_link(url)  # valida host, ASIN e formato
    if not is_purchase_link(url):
        raise LinkError("Link de compra precisa conter a tag de afiliado (parâmetro tag=)")
    return url.strip()

