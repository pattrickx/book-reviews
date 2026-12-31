"""Servidor E2E local com app real e dependências externas isoladas."""
from __future__ import annotations

import os
import secrets
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "app"
if str(APP) not in sys.path:
    sys.path.insert(0, str(APP))
os.chdir(APP)

from auth_hash import hash_password  # noqa: E402
password = os.environ.get("LB_SENHA_TESTE") or secrets.token_urlsafe(24)
if "LB_SENHA_TESTE" not in os.environ:
    print("LB_SENHA_TESTE ausente; senha efêmera gerada (não exibida)", file=sys.stderr)
os.environ["ADMIN_PASSWORD_HASH"] = hash_password(password)
os.environ["SESSION_SECRET"] = secrets.token_urlsafe(48)
os.environ.pop("SUPABASE_SERVICE_ROLE_KEY", None)
os.environ.pop("SUPABASE_URL", None)

from tests.fakes import MemoryTable  # noqa: E402
import db  # noqa: E402
import books_store  # noqa: E402
import authors_store  # noqa: E402
from api.routers import books as books_router, reviews as reviews_router  # noqa: E402
from affiliate import scraper, service as affiliate_service  # noqa: E402
from api.routers import affiliate as affiliate_router  # noqa: E402


def _seed():
    books, authors, reviews = [], [], []
    for i in range(48):
        asin = f"B0E2E2{i:04d}"
        has_book = i != 47
        author_id = f"author-{i % 4}"
        if author_id not in {a["id"] for a in authors}:
            authors.append({"id": author_id, "name": f"Autora de teste {i % 4}"})
        if has_book:
            books.append({"id": f"book-{i}", "asin": asin, "title": f"Livro de teste {i:02d}",
                          "extraction_status": "verified", "image_url": None, "price_current": None,
                          "price_previous": None, "discount_pct": None, "book_author": "Autor fixture",
                          "book_year": 2020, "book_isbn": None, "book_genre": "Ficção"})
        reviews.append({"id": f"review-{i}", "slug": f"review-e2e-{i:02d}", "asin": asin,
                        "book_id": f"book-{i}" if has_book else None,
                        "book_title": f"Livro de teste {i:02d}" if has_book else "Review sem metadados",
                        "review_title": f"Review publicada {i:02d}",
                        "review_body": "Texto de review E2E para leitura local. " * 12,
                        "reviewer_rating": 4, "author_id": author_id, "affiliate_url": None,
                        "affiliate_tag": None, "status": "published", "source": "manual",
                        "created_at": f"2026-01-{(i % 28)+1:02d}T12:00:00+00:00"})
    return MemoryTable(reviews), MemoryTable(books), MemoryTable(authors)

reviews_table, books_table, authors_table = _seed()
get_reviews = lambda: reviews_table
get_books = lambda: books_table
get_authors = lambda: authors_table

# Os módulos usam getters importados diretamente; substituí-los todos evita DB real.
for module in (reviews_router, books_router):
    if hasattr(module, "get_reviews_table"):
        module.get_reviews_table = get_reviews
    if hasattr(module, "get_books_table"):
        module.get_books_table = get_books
    if hasattr(module, "get_authors_table"):
        module.get_authors_table = get_authors
books_store.get_books_table = get_books
authors_store.get_authors_table = get_authors
db.get_reviews_table = get_reviews
db.get_books_table = get_books
db.get_authors_table = get_authors
db.get_supabase = lambda: (_ for _ in ()).throw(RuntimeError("DB desabilitado no E2E"))

FIXTURES = {"8535928359": APP / "tests/fixtures/8535928359.html",
            "6525922518": APP / "tests/fixtures/6525922518.html",
            "6555981881": APP / "tests/fixtures/6555981881.html"}


def fixture_fetch(url: str, *, timeout=15):
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or parsed.hostname != "www.amazon.com.br"
            or parsed.path.count("/") != 2 or not parsed.path.startswith("/dp/")):
        raise scraper.FetchError("fixture indisponível")
    path = FIXTURES.get(parsed.path.rsplit("/", 1)[-1])
    if path is None or not path.is_file():
        raise scraper.FetchError("fixture indisponível")
    return path.read_text(encoding="utf-8", errors="replace")

# service importa fetch_page diretamente; substitui o símbolo resolvido em runtime.
affiliate_service.fetch_page = fixture_fetch
scraper.fetch_page = fixture_fetch
scraper.DELAY_S = 0
affiliate_service.PAUSE_MIN_S = affiliate_service.PAUSE_MAX_S = 0
# O router também capturou a função do service no import.
affiliate_router.extract_from_link = affiliate_service.extract_from_link

import mimetypes  # noqa: E402
from fastapi.responses import FileResponse, PlainTextResponse, RedirectResponse  # noqa: E402
from main import app  # noqa: E402

PAGES = {"/": "index.html", "/index.html": "index.html", "/review.html": "review.html",
         "/login.html": "login.html", "/admin/reviews/new.html": "admin/reviews/new.html",
         "/admin/reviews/edit.html": "admin/reviews/edit.html", "/reviews": "reviews.html",
         "/robots.txt": "robots.txt", "/sitemap.xml": "assets/sitemap.xml"}
# Tira somente o root da instância E2E; preserva handlers, auth e rotas reais.
app.router.routes[:] = [r for r in app.router.routes if not (getattr(r, "path", None) == "/" and "GET" in getattr(r, "methods", set()))]


@app.get("/", include_in_schema=False)
@app.get("/{path:path}", include_in_schema=False)
async def local_web(path: str = ""):
    raw = unquote(path)
    if raw == "reviews/":
        return RedirectResponse(url="/reviews", status_code=301)
    url = "/" + raw
    rel = PAGES.get(url)
    if rel is None and raw.startswith("assets/") and ".." not in Path(raw).parts:
        rel = raw
    if rel is None:
        return PlainTextResponse("Not Found", status_code=404)
    file = (ROOT / rel).resolve()
    assets_root = (ROOT / "assets").resolve()
    if not file.is_file() or (rel.startswith("assets/") and assets_root not in file.parents):
        return PlainTextResponse("Not Found", status_code=404)
    return FileResponse(file, media_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream",
                        headers={"Cache-Control": "no-store"})

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("LB_E2E_PORT", "4417"))
    if not 1 <= port <= 65535:
        raise SystemExit("LB_E2E_PORT inválida")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
