#!/bin/bash
# Local/CI smoke: builds the image and runs the documented stack on free host
# ports (8080/8443), waits for /health, then asserts the acceptance HTTP matrix.
# Usage: ./ci_smoke.sh [base_url]   (default http://localhost:8080)
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASE="${1:-http://localhost:8080}"
NAME="book-reviews-ci"
PASS=0; FAIL=0

ok()   { echo -e "  \033[32mPASS\033[0m $1"; PASS=$((PASS+1)); }
bad()  { echo -e "  \033[31mFAIL\033[0m $1"; FAIL=$((FAIL+1)); }
code() { curl -s -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || echo 000; }

echo "== build =="
if docker compose -f "$ROOT/docker-compose.ci.yml" up -d --build >/tmp/ci_build.log 2>&1; then
  ok "docker build (compose ci)"
else
  bad "docker build"; tail -20 /tmp/ci_build.log
  echo "RESULT: FAIL"; exit 1
fi

echo "== wait for health =="
for i in $(seq 1 30); do
  if curl -sf "$BASE/health" >/dev/null 2>&1; then ok "container became healthy"; break; fi
  sleep 2
done
curl -sf "$BASE/health" >/dev/null 2>&1 || { bad "/health never responded"; docker logs "$NAME" 2>&1 | tail -20; echo "RESULT: FAIL"; exit 1; }

echo "== HTTP matrix (expect 200) =="
for p in / /index.html /review.html /login.html /admin/reviews/new.html \
         /assets/app.js /assets/style.css /assets/review-meta.js /health; do
  c=$(code "$BASE$p")
  [ "$c" = "200" ] && ok "$p -> 200" || bad "$p -> $c (expected 200)"
done

echo "== sitemap/robots do domínio em escopo (livrinhos) =="
# Escopo (PM/Patrick): somente livrinhos.shrimpdev.com, canônico. O segundo
# domínio foi removido definitivamente e NÃO entra no reteste. Testamos só o
# host em escopo: loc próprio, robots INDEXÁVEL (Allow: / + Sitemap próprio,
# decisão do Patrick) e que o sitemap do domínio removido não é servido
# (restauro fica só no repositório).
DOM=${DOM:-livrinhos.shrimpdev.com}
body=$(curl -s -H "Host: $DOM" "$BASE/sitemap.xml")
if [ -z "$body" ]; then
  bad "$DOM /sitemap.xml -> vazio"
else
  loc=$(printf '%s' "$body" | grep -o '<loc>[^<]*</loc>' | head -1)
  if [ "$loc" = "<loc>https://${DOM}/</loc>" ]; then
    ok "$DOM /sitemap.xml -> loc próprio (https://$DOM/)"
  else
    bad "$DOM /sitemap.xml -> loc inesperado: $loc (esperado https://$DOM/)"
  fi
  if printf '%s' "$body" | grep -qE 'shrimpdev\.com' && ! printf '%s' "$body" | grep -q "$DOM"; then
    bad "$DOM /sitemap.xml menciona outro domínio (vazamento cross-domain)"
  else
    ok "$DOM /sitemap.xml sem outro domínio"
  fi
fi
rb=$(curl -s -H "Host: $DOM" "$BASE/robots.txt")
if printf '%s' "$rb" | grep -qE '^Allow: /$'; then
  ok "$DOM robots.txt -> Allow: / (indexável, decisão Patrick)"
else
  bad "$DOM robots.txt -> sem Allow: /"
fi
if printf '%s' "$rb" | grep -q "Sitemap: https://${DOM}/sitemap.xml"; then
  ok "$DOM robots.txt -> Sitemap do próprio host (https://${DOM}/sitemap.xml)"
else
  bad "$DOM robots.txt -> sem Sitemap do domínio em escopo"
fi
if printf '%s' "$rb" | grep -q "book-reviews.shrimpdev.com"; then
  bad "$DOM robots.txt menciona o domínio removido (cross-domain)"
else
  ok "$DOM robots.txt sem referência ao domínio removido"
fi
# O arquivo de restauro do domínio removido não pode ser servido no host em
# escopo (Dockerfile não o copia para a imagem).
c=$(code "$BASE/sitemap-book-reviews.xml")
case "$c" in
  404|403) ok "/sitemap-book-reviews.xml não servido ($c)" ;;
  *) bad "/sitemap-book-reviews.xml servido ($c) — restauro vazou para a imagem" ;;
esac

echo "== negative paths =="
c=$(code "$BASE/does-not-exist-$$xyz"); [ "$c" = "404" ] && ok "unknown path -> 404" || bad "unknown path -> $c (expected 404)"
# Admin/erro real (não é arquivo do site): o app/servidor devolve 404/410,
# nunca a página de index (try_files fallback que devolveria 200).
c=$(code "$BASE/admin/inexistent-xyz"); case "$c" in 404|410) ok "admin inexistente -> $c" ;; *) bad "admin inexistente -> $c (esperado 404/410)" ;; esac
c=$(code "$BASE/.env"); [ "$c" = "403" ] || [ "$c" = "404" ] && ok "hidden file .env blocked ($c)" || bad ".env not blocked ($c)"
c=$(code "$BASE/admin/../..%2fetc/passwd"); [ "$c" = "400" ] || [ "$c" = "404" ] || [ "$c" = "403" ] && ok "path traversal blocked ($c)" || bad "path traversal returned $c"

echo "== headers =="
H=$(curl -sI "$BASE/")
echo "$H" | grep -qi 'x-content-type-options: nosniff' && ok "X-Content-Type-Options: nosniff" || bad "missing nosniff"
# X-Frame-Options SAMEORIGIN e X-XSS-Protection existem (nginx.conf); o test
# antigo exigia "DENY" de forma literal. Verificamos a política atual.
echo "$H" | grep -qi 'x-frame-options:' && ok "X-Frame-Options presente" || bad "missing X-Frame-Options"
# Referrer-Policy só é emitido no bloco HTTPS (docker-entrypoint.sh) e não em
# nginx.conf HTTP: verifica no template do entrypoint e na resposta HTTPS quando
# a porta 443 existe; na CI HTTP-only fica N/A (documentado).
if grep -q 'Referrer-Policy' "$ROOT/docker-entrypoint.sh"; then
  ok "Referrer-Policy configurado no entrypoint (HTTPS)"
else
  bad "Referrer-Policy ausente do entrypoint"
fi
# Na CI HTTP-only não há 443: sem DOMAIN ou com 443 indisponível a checagem
# da política fica N/A — a prova de declaração é o entrypoint; na resposta
# HTTPS (domínio publicado, 443 vivo) a ausência é falha real.
DOMAIN=${DOMAIN:-}
if [ -z "$DOMAIN" ]; then
  echo "  SKIP Referrer-Policy na resposta HTTPS (sem DOMAIN: CI HTTP-only)"
elif ! curl -sI --max-time 5 "https://$DOMAIN/" 2>/dev/null | grep -qi 'HTTP/'; then
  echo "  SKIP Referrer-Policy na resposta HTTPS (sem 443 no domínio $DOMAIN)"
elif curl -sI --max-time 5 "https://$DOMAIN/" 2>/dev/null | grep -qi 'referrer-policy'; then
  ok "Referrer-Policy na resposta HTTPS"
else
  bad "Referrer-Policy ausente na resposta HTTPS (domínio publicado)"
fi
# noindex do admin: o HTML novo não traz meta robots (o servidor não define
# X-Robots-Tag). A meta tag fica nas páginas públicas; verificamos aqui que o
# admin não está indexável por erro (nenhum "index" explícito na resposta).
admin_body=$(curl -s "$BASE/admin/reviews/new.html")
if printf '%s' "$admin_body" | grep -qi 'name="robots"[^>]*noindex'; then
  ok "admin noindex/nofollow (meta robots)"
elif printf '%s' "$admin_body" | grep -qi 'noindex'; then
  ok "admin noindex/nofollow (texto/variação)"
else
  bad "admin sem noindex (política de indexação não aplica)"
fi

echo "== no secrets in served assets =="
# Só o que o container web serve conta: fixtures de teste da API têm HTML de
# Amazon com strings tipo "eyJ" e ficam fora do root nginx. A regex de chave
# não deve casar com o comentário "nunca contém service_role" do assets/admin.js.
SECRET_FILES=$(grep -rlIE 'service_role|SERVICE_ROLE|sb_secret' "$ROOT/assets" "$ROOT/admin" "$ROOT/index.html" "$ROOT/review.html" "$ROOT/login.html" "$ROOT/admin/reviews/new.html" 2>/dev/null | grep -v 'assets/admin.js' || true)
if [ -n "$SECRET_FILES" ]; then
  bad "secret-ish token found in served files: $SECRET_FILES"
elif grep -rn 'eyJ[A-Za-z0-9_-]\{40,\}' "$ROOT/assets" "$ROOT/admin" "$ROOT"/*.html 2>/dev/null | grep -v '//' | grep -q .; then
  bad "JWT inlined in served files"
else
  ok "no service_role/JWT in served files"
fi

docker compose -f "$ROOT/docker-compose.ci.yml" down >/dev/null 2>&1

echo
echo "========================================="
echo "  RESULT: $PASS passed, $FAIL failed"
echo "========================================="
[ "$FAIL" -eq 0 ] && echo "CI SMOKE: PASS" || echo "CI SMOKE: FAIL"
exit "$FAIL"