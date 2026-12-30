#!/usr/bin/env bash
# Testes do gerador de sitemap/robots: aceita o domínio certo, rejeita os erros
# comuns e verifica que cada domínio tem sitemap próprio (sem cross-domain).
set -uo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/generate-seo.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
fail=0

expect_ok() {
  local label="$1" domain="$2" expect_loc="$3" out="$4"
  if "$SCRIPT" "$domain" "$out" >/dev/null 2>&1; then
    local loc
    loc="$(grep -o '<loc>[^<]*</loc>' "$out/sitemap.xml" | head -1)"
    if [ "$loc" = "<loc>${expect_loc}</loc>" ]; then
      echo "  OK   $label -> $loc"
    else
      echo "  FAIL $label -> loc inesperado: $loc (esperado <loc>${expect_loc}</loc>)"
      fail=1
    fi
  else
    echo "  FAIL $label -> deveria aceitar '$domain'"
    fail=1
  fi
}

expect_reject() {
  local label="$1" domain="$2" out="$3"
  if "$SCRIPT" "$domain" "$out" >/dev/null 2>&1; then
    echo "  FAIL $label -> deveria rejeitar '$domain'"
    fail=1
  else
    echo "  OK   $label -> rejeitado"
  fi
}

expect_noindex_default() {
  local label="$1" out="$2"
  if grep -qE '^Disallow: /$' "$out/robots.txt" && ! grep -q 'Sitemap:' "$out/robots.txt"; then
    echo "  OK   $label -> robots sem sitemap e disallow / (site ainda noindex)"
  else
    echo "  FAIL $label -> robots não segue o default noindex"
    fail=1
  fi
}

echo "== domínios canônicos =="
expect_ok "canônico livrinhos" "livrinhos.shrimpdev.com" "https://livrinhos.shrimpdev.com/" "$TMP/a"
expect_ok "canônico book-reviews" "book-reviews.shrimpdev.com" "https://book-reviews.shrimpdev.com/" "$TMP/b"

echo "== rejeições de entrada (não escrevem nada) =="
expect_reject "com esquema https" "https://livrinhos.shrimpdev.com" "$TMP/r1"
expect_reject "com barra final" "livrinhos.shrimpdev.com/" "$TMP/r2"
expect_reject "com barra de path" "livrinhos.shrimpdev.com/reviews/" "$TMP/r3"
expect_reject "vazio" "" "$TMP/r4"
expect_reject "sem ponto" "livrinhos" "$TMP/r5"
expect_reject "IP literal" "192.168.0.15" "$TMP/r6"
expect_reject "domínio com porta" "livrinhos.shrimpdev.com:8080" "$TMP/r7"
expect_reject "http explícito" "http://livrinhos.shrimpdev.com" "$TMP/r8"
expect_reject "host com espaço" "livrinhos .shrimpdev.com" "$TMP/r9"

echo "== ausência de vazamento entre domínios =="
if grep -q "book-reviews.shrimpdev.com" "$TMP/a/sitemap.xml" "$TMP/a/robots.txt" 2>/dev/null; then
  echo "  FAIL sitemap/robots de livrinhos menciona book-reviews"; fail=1
else
  echo "  OK   sitemap/robots de livrinhos não menciona o outro domínio"
fi
if grep -q "livrinhos.shrimpdev.com" "$TMP/b/robots.txt" 2>/dev/null; then
  echo "  FAIL robots de book-reviews menciona livrinhos"; fail=1
else
  echo "  OK   robots de book-reviews não menciona o outro domínio"
fi
if grep -q "livrinhos.shrimpdev.com/" "$TMP/b/sitemap.xml"; then
  echo "  FAIL sitemap de book-reviews não mapeia só para o próprio host"; fail=1
else
  echo "  OK   sitemap de book-reviews só tem loc próprios do host"
fi

echo "== sitemap e robots do MESMO domínio são coerentes =="
if "$SCRIPT" livrinhos.shrimpdev.com "$TMP/c" --allow-index >/dev/null 2>&1 \
   && grep -q "Sitemap: https://livrinhos.shrimpdev.com/sitemap.xml" "$TMP/c/robots.txt" \
   && grep -q "https://livrinhos.shrimpdev.com/" "$TMP/c/sitemap.xml"; then
  echo "  OK   robots aponta para o sitemap do próprio host (quando indexado)"
else
  echo "  FAIL robots/sitemap divergentes"; fail=1
fi

echo "== default sem indexação =="
expect_noindex_default "default do gerador (livrinhos)" "$TMP/a"
expect_noindex_default "default do gerador (book-reviews)" "$TMP/b"

echo "== gerador não emite canonical nem regras raras =="
if grep -q "canonical" "$TMP/a/sitemap.xml" "$TMP/a/robots.txt"; then
  echo "  FAIL gerador emitiu canonical"; fail=1
else
  echo "  OK   gerador não emite canonical (fica no HTML/nginx)"
fi

echo "== determinismo: mesmo domínio gera mesmo conteúdo (lastmod por env) =="
if LAST_MOD=2026-12-28 "$SCRIPT" livrinhos.shrimpdev.com "$TMP/d" >/dev/null 2>&1 \
   && LAST_MOD=2026-12-28 "$SCRIPT" livrinhos.shrimpdev.com "$TMP/e" >/dev/null 2>&1 \
   && diff -q "$TMP/d/sitemap.xml" "$TMP/e/sitemap.xml" >/dev/null; then
  echo "  OK   sitemap determinístico"
else
  echo "  FAIL sitemap não determinístico"; fail=1
fi

echo "== páginas extras entram com loc do domínio passado =="
printf '/\n/reviews/teste/\n# comentário\n' > "$TMP/pages.txt"
if "$SCRIPT" livrinhos.shrimpdev.com "$TMP/f" --pages "$TMP/pages.txt" >/dev/null 2>&1 \
   && grep -q "https://livrinhos.shrimpdev.com/reviews/teste/" "$TMP/f/sitemap.xml" \
   && [ "$(grep -c '<loc>' "$TMP/f/sitemap.xml")" = "2" ]; then
  echo "  OK   páginas extras entram com loc do domínio passado (dedupe/comentários OK)"
else
  echo "  FAIL páginas extras não entraram corretamente"; fail=1
fi

echo "== entrada inválida no --pages não gera loc inesperado =="
printf 'https://evil.example.com/\nadmin/reviews/new.html\n/reviews/\n' > "$TMP/badpages.txt"
if "$SCRIPT" livrinhos.shrimpdev.com "$TMP/g" --pages "$TMP/badpages.txt" >/dev/null 2>&1 \
   && grep -q "https://livrinhos.shrimpdev.com/reviews/" "$TMP/g/sitemap.xml" \
   && ! grep -q "evil.example.com" "$TMP/g/sitemap.xml" \
   && ! grep -q "admin" "$TMP/g/sitemap.xml"; then
  echo "  OK   páginas não absolutas/admin filtradas do sitemap"
else
  echo "  FAIL filtragem de páginas inválidas falhou"; fail=1
fi

echo "== --api: só published entram (API falsa) =="
cat > "$TMP/mock_api.py" <<'PY'
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] == "/api/reviews":
            body = json.dumps({"items": [
                {"slug": "ok-publico", "status": "published"},
                {"slug": "rascunho", "status": "draft"},
                {"slug": "aguardando", "status": "pending"}],
                "total": 3, "page": 1, "last_page": 1}).encode()
            self.send_response(200); self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body))); self.end_headers()
            self.wfile.write(body)
        else:
            self.send_response(404); self.end_headers()
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
PY
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
python3 "$TMP/mock_api.py" "$PORT" >/dev/null 2>&1 &
MOCK_PID=$!
sleep 1
if API_BASE="http://127.0.0.1:$PORT" "$SCRIPT" livrinhos.shrimpdev.com "$TMP/i" --api >/dev/null 2>&1 \
   && grep -q "https://livrinhos.shrimpdev.com/reviews/ok-publico/" "$TMP/i/sitemap.xml" \
   && ! grep -q "rascunho" "$TMP/i/sitemap.xml" \
   && ! grep -q "aguardando" "$TMP/i/sitemap.xml"; then
  echo "  OK   --api inclui published e exclui draft/pending"
else
  echo "  FAIL --api não filtrou corretamente"; fail=1
fi
kill "$MOCK_PID" 2>/dev/null || true

echo "== --api sem API acessível: falha alto, sem sitemap enganoso =="
if API_BASE="http://127.0.0.1:1" "$SCRIPT" livrinhos.shrimpdev.com "$TMP/j" --api >/dev/null 2>&1; then
  echo "  FAIL --api offline deveria falhar (exit != 0)"; fail=1
elif [ -e "$TMP/j/sitemap.xml" ]; then
  echo "  FAIL --api offline escreveu sitemap"; fail=1
else
  echo "  OK   --api offline sai com erro e não escreve sitemap"
fi

if [ "$fail" -eq 0 ]; then
  echo "TESTES DE GERAÇÃO: PASS"
  exit 0
fi
echo "TESTES DE GERAÇÃO: FAIL"
exit 1