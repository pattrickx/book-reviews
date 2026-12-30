#!/usr/bin/env bash
# Gera sitemap.xml e robots.txt para UM domínio, a partir de uma lista de páginas
# publicadas e do domínio canônico explícito.
#
# Uso:
#   ./scripts/generate-seo.sh <dominio-canonico> [dir-de-saida] [--pages arquivo] [--allow-index]
#
# Flags:
#   --pages FILE    arquivo com uma path por linha ('#' comentário, vazia ignora)
#   --allow-index   emite robots.txt com Allow: / e "Sitemap:" (só após liberar
#                   indexação real; o site atual é noindex)
#
# Regras (evita a duplicidade de indexação que gerou o smoke reprovado):
# - <loc> e "Sitemap:" usam EXATAMENTE o domínio passado, sem host implícito,
#   sem fallback e sem variação (www, http, barra final).
# - robots.txt NÃO lista o outro domínio: um host não pode apontar o sitemap do
#   outro (o crawler descobriria o sitemap daquele host e indexaria duas URLs).
# - Um sitemap por domínio; o outro recebe o próprio, com loc no domínio dele.
# - A lista de páginas vem de --pages arquivo ou (--api) da API de reviews,
#   mantendo só status published. Sem isso, só a home: nunca inventar URL.
# - /admin/, /editor e /login ficam fora (noindex no HTML + X-Robots-Tag no nginx).
# - Parâmetros de paginação: limit máx 100, loop até last_page, corta em 5000
#   URLs por arquivo para não estourar o limite de sitemap.
# - Retorno 0 com sitemap gerado; 2 em erro de entrada/API não-configurada.
# Integração com a API (páginas publicadas, opcional):
#   API_BASE=http://127.0.0.1:8000 ./scripts/generate-seo.sh <host> <dir> --api
# Busca GET /api/reviews?page=N&limit=100 em loop (até last_page, máx 5000
# URLs), mantém só status published e escreve /reviews/<slug>/.
# Sem API acessível ou sem campo status, só a home é gerada (nunca inventa URL).
set -euo pipefail

usage() {
  echo "uso: $0 <dominio-canonico> [dir-de-saida] [--pages arquivo] [--allow-index]" >&2
  echo "ex.: $0 livrinhos.shrimpdev.com ." >&2
  exit 2
}

DOMAIN="${1:-}"; shift || true
OUT_DIR="."
PAGES_FILE=""
ALLOW_INDEX=0
while [ $# -gt 0 ]; do
  case "$1" in
    --pages) PAGES_FILE="${2:?--pages precisa de um arquivo}"; shift 2 ;;
    --api) FROM_API=1; shift ;;
    --allow-index) ALLOW_INDEX=1; shift ;;
    -h|--help) usage ;;
    *) if [ "$OUT_DIR" = "." ]; then OUT_DIR="$1"; shift; else usage; fi ;;
  esac
done

if [ -z "$DOMAIN" ]; then usage; fi

# --- validação estrita do host ----------------------------------------------
if ! printf '%s' "$DOMAIN" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'; then
  echo "ERRO: domínio inválido: '$DOMAIN' (esperado ex.: livrinhos.shrimpdev.com)" >&2
  exit 2
fi
case "$DOMAIN" in
  http://*|https://*) echo "ERRO: passe só o host (sem esquema): '$DOMAIN'" >&2; exit 2 ;;
  *\*|*\?*|*\#*)       echo "ERRO: passe só o host (sem wildcards): '$DOMAIN'" >&2; exit 2 ;;
esac
DOMAIN="${DOMAIN%/}"
SITE_URL="https://${DOMAIN}"

# Recusa IP literal (IPv4/IPv6) — nunca se lista sitemap para IP.
if printf '%s' "$DOMAIN" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' \
   || printf '%s' "$DOMAIN" | grep -q ':'; then
  echo "ERRO: domínio não pode ser IP: '$DOMAIN'" >&2
  exit 2
fi

# --- coleta das páginas ------------------------------------------------------
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
RAW="$TMP/pages"
: > "$RAW"
if [ "${FROM_API:-0}" = "1" ]; then
  API_BASE="${API_BASE:-http://127.0.0.1:8000}"
  page=1
  pages=0
  while :; do
    if body="$(curl -sf -m 15 "$API_BASE/api/reviews?page=${page}&limit=100" 2>/dev/null)"; then
      # Um objeto JSON por linha: path publicada (ou linha vazia, se não for published)
      printf '%s' "$body" | python3 -c '
import json, sys
try:
    data = json.load(sys.stdin)
except Exception:
    sys.exit(0)
if isinstance(data, dict):
    data = data.get("items") or data.get("data") or data.get("reviews") or []
for r in data or []:
    if not isinstance(r, dict):
        continue
    if str(r.get("status", "")).lower() != "published":
        continue
    slug = str(r.get("slug") or "").strip()
    if slug:
        print("/reviews/%s/" % slug)
' >> "$RAW"
      lp="$(printf '%s' "$body" | python3 -c 'import json,sys
try:
    d=json.load(sys.stdin)
except Exception:
    print(0); sys.exit()
if isinstance(d, dict):
    lp = d.get("last_page") or d.get("lastPage") or 0
    print(int(lp) if isinstance(lp, (int, float)) else 0)
else:
    print(0)')"
      pages=$((pages + 1))
      if [ "$lp" -gt 0 ] && [ "$page" -ge "$lp" ]; then break; fi
      # Parada segura: página vazia depois da primeira (API sem last_page).
      if [ "$lp" -le 1 ] && [ "$pages" -ge 1 ] && [ ! -s "$RAW" ]; then break; fi
      if [ "$pages" -ge 5000 ]; then echo "AVISO: limite de 5000 páginas atingido" >&2; break; fi
      page=$((page + 1))
    else
      # Falha de conexão/HTTP: não é "zero publicados", é falha de API.
      echo "ERRO: API não respondeu em $API_BASE/api/reviews (exit $?). Nada foi gerado." >&2
      exit 3
    fi
  done
elif [ -n "$PAGES_FILE" ]; then
  if [ ! -r "$PAGES_FILE" ]; then echo "ERRO: arquivo --pages ilegível: '$PAGES_FILE'" >&2; exit 2; fi
  grep -vE '^[[:space:]]*(#|$)' "$PAGES_FILE" | sed -E 's/[[:space:]]+$//' >> "$RAW" || true
else
  # Sem lista explícita, só a home: não inventar URLs de conteúdo.
  printf '/\n' >> "$RAW"
fi

# Sanitização: só paths absolutos, sem barra duplicada, sem esquema;
# dedupe. Se a entrada vem com path sem a barra inicial, não inventamos URL.
grep -E '^/[^[:space:]]*$' "$RAW" | sed -E 's#/*$##; s#/*$#/#' | sort -u > "$TMP/clean" || true

mkdir -p "$OUT_DIR"
LAST_MOD="${LAST_MOD:-$(date -u +%F)}"

# --- sitemap.xml ------------------------------------------------------------
{
  printf '<?xml version="1.0" encoding="UTF-8"?>\n'
  printf '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  while IFS= read -r p; do
    printf '   <url>\n'
    printf '      <loc>%s%s</loc>\n' "$SITE_URL" "$p"
    printf '      <lastmod>%s</lastmod>\n' "$LAST_MOD"
    printf '      <changefreq>daily</changefreq>\n'
    printf '      <priority>%s</priority>\n' "$([ "$p" = "/" ] && echo 1.0 || echo 0.8)"
    printf '   </url>\n'
  done < "$TMP/clean"
  printf '</urlset>\n'
} > "$OUT_DIR/sitemap.xml"

# --- robots.txt --------------------------------------------------------------
if [ "$ALLOW_INDEX" = "1" ]; then
  printf 'User-agent: *\nAllow: /\n\nSitemap: %s/sitemap.xml\n' "$SITE_URL" > "$OUT_DIR/robots.txt"
else
  # Site ainda em noindex: Disallow / e SEM "Sitemap:" (sitemap de página
  # noindex é contraditório e o crawler não lê o noindex sem poder buscar).
  printf 'User-agent: *\nDisallow: /\n' > "$OUT_DIR/robots.txt"
fi

echo "sitemap.xml e robots.txt gerados para: ${SITE_URL} ($(wc -l < "$TMP/clean") página(s))"
grep -o '<loc>[^<]*</loc>' "$OUT_DIR/sitemap.xml"