"""Modelos Pydantic da API de reviews (fonte única)."""
import re
from typing import List, Optional

from pydantic import BaseModel, Field, HttpUrl, TypeAdapter, ValidationError, ValidationInfo, field_validator, model_validator


_HTTP_URL_ADAPTER = TypeAdapter(HttpUrl)


def _image_url_authority(url: str) -> str:
    """Retorna a autoridade da URL HTTPS sem caminho, query ou fragmento."""
    if not url.startswith("https://"):
        return ""
    authority_and_rest = url[len("https://"):]
    return authority_and_rest.split("/", 1)[0].split("?", 1)[0].split("#", 1)[0]


class BookMetadata(BaseModel):
    """Dados do LIVRO. null = não há dado; nunca preencher com 0 ou texto padrão."""

    book_author: Optional[str] = None
    book_year: Optional[int] = None
    book_isbn: Optional[str] = None
    book_genre: Optional[str] = None


class ReviewBase(BaseModel):
    book_title: str = Field(..., min_length=1, max_length=200)
    asin: str = Field(..., min_length=1, max_length=20)  # ASIN da Amazon
    reviewer_rating: int = Field(..., ge=0, le=5)
    affiliate_url: Optional[str] = Field(None, max_length=2048)
    source: str = Field(..., min_length=1)  # 'creators' ou 'manual'
    review_title: Optional[str] = Field(None, max_length=200)  # título do review (0007)
    review_body: Optional[str] = Field(None, max_length=20000)  # texto do review (0007)

    @field_validator("source")
    @classmethod
    def source_must_be_valid(cls, v: str) -> str:
        if v not in ("creators", "manual"):
            raise ValueError("source deve ser 'creators' ou 'manual'")
        return v


class BookInput(BookMetadata):
    book_author: Optional[str] = Field(None, max_length=300)
    book_year: Optional[int] = Field(None, ge=1450, le=2100)
    book_isbn: Optional[str] = Field(None, max_length=20)
    book_genre: Optional[str] = Field(None, max_length=100)
    image_url: Optional[str] = Field(None, max_length=2048)  # capa por URL https (sem upload)
    price_current: Optional[float] = Field(None, ge=0, le=99999999.99)
    price_previous: Optional[float] = Field(None, ge=0, le=99999999.99)

    @field_validator("book_author", "book_year", "book_isbn", "book_genre", "image_url", mode="before")
    @classmethod
    def blank_is_null(cls, v, info: ValidationInfo):
        if isinstance(v, str):
            if v.strip() == "":
                return None
            if info.field_name == "image_url":
                return v
            v = v.strip()
        return None if v == "" else v

    @field_validator("book_isbn")
    @classmethod
    def isbn_format(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        limpo = v.replace("-", "").replace(" ", "").upper()
        if not re.fullmatch(r"\d{9}[\dX]|\d{13}", limpo):
            raise ValueError("isbn deve ter 10 ou 13 dígitos")
        return limpo

    @field_validator("image_url")
    @classmethod
    def image_url_https(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        authority = _image_url_authority(v)
        if (
            any(ord(char) < 32 or ord(char) == 127 for char in v)
            or any(char.isspace() for char in v)
            or "\\" in v
        ):
            raise ValueError("image_url inválida")
        if not authority or authority.endswith(":") or "@" in authority:
            raise ValueError("image_url inválida")
        try:
            parsed = _HTTP_URL_ADAPTER.validate_python(v)
        except ValidationError:
            raise ValueError("image_url inválida") from None
        if parsed.scheme != "https" or not parsed.host:
            raise ValueError("image_url inválida")
        return v

def validate_affiliate_url(v: Optional[str]) -> Optional[str]:
    # LB-13: CTA é sempre o link completo com a tag do usuário; URL limpa é recusada.
    if v is None or v.strip() == "":
        return None
    from affiliate.links import LinkError, purchase_link

    try:
        return purchase_link(v)
    except LinkError as erro:
        raise ValueError(str(erro)) from None


class ReviewCreate(ReviewBase, BookInput):
    author_name: Optional[str] = Field(None, max_length=120)
    publish: bool = False

    _affiliate_url = field_validator("affiliate_url")(validate_affiliate_url)


class ReviewUpdate(BookInput):
    book_title: Optional[str] = Field(None, min_length=1, max_length=200)
    review_title: Optional[str] = Field(None, min_length=1, max_length=200)
    review_body: Optional[str] = Field(None, max_length=20000)
    reviewer_rating: Optional[int] = Field(None, ge=1, le=5)
    affiliate_url: Optional[str] = Field(None, max_length=2048)
    author_name: Optional[str] = Field(None, max_length=120)

    model_config = {"extra": "forbid"}

    _affiliate_url = field_validator("affiliate_url")(validate_affiliate_url)

    @model_validator(mode="after")
    def reject_null_for_required_fields(self):
        for field in ("book_title", "review_title", "review_body", "reviewer_rating", "affiliate_url"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} não pode ser null")
        return self


class Review(ReviewBase, BookMetadata):
    id: str
    slug: str
    created_at: str
    affiliate_tag: Optional[str] = None  # derivada de affiliate_url no servidor
    status: Optional[str] = None  # draft | published (aditivo: LB-9)
    # Só leitura (GET público). null = não há dado persistido; nunca preencher com 0.
    image_url: Optional[str] = None  # books.image_url (por book_id; senão asin)
    price_current: Optional[float] = None  # books.price_current
    price_previous: Optional[float] = None  # books.price_previous
    discount_pct: Optional[float] = None  # books.discount_pct
    author_name: Optional[str] = None  # authors.name: quem escreveu a REVIEW, não o autor do livro

    model_config = {"from_attributes": True}


class LoginRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=512)


class LoginResponse(BaseModel):
    ok: bool = True


class ReviewDeleteResponse(BaseModel):
    slug: str
    deleted: bool = True


class BookDeleteResponse(BaseModel):
    asin: str
    deleted: bool = True


class ReviewList(BaseModel):
    items: List[Review]
    total: int
    page: int
    last_page: int


class AffiliateExtractRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=2048)  # link curto enviado pelo usuário


class AffiliateProduct(BookMetadata):
    asin: str
    name: str
    image_url: str
    current_price: float
    previous_price: Optional[float] = None
    discount_pct: Optional[float] = None
    affiliate_url: str
    affiliate_tag: Optional[str] = None  # tag do link enviado; a mesma usada em affiliate_url


class AffiliateExtractResponse(BaseModel):
    status: str  # verified | pending (scraping da URL limpa; sem preço/503 = pending)
    reason: str
    asin: Optional[str] = None
    tag: Optional[str] = None
    product: Optional[AffiliateProduct] = None
