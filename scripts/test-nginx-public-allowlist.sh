#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONF="$ROOT/nginx.conf.proposed-t_ec7b1567"
NAME="nginx-allowlist-test-$$"
PORT="${PORT:-18081}"
NETWORK="nginx-allowlist-net-$$"
BACKEND="nginx-allowlist-backend-$$"
TMPDIR_TEST="$(mktemp -d "${TMPDIR:-/home/hermes/.hermes/profiles/devops-specialist/cache/scratch}/nginx-allowlist.XXXXXX")"
BODY="$TMPDIR_TEST/api.json"
cleanup() {
  docker rm -f "$NAME" "$BACKEND" >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
  rm -rf "$TMPDIR_TEST"
}
trap cleanup EXIT

docker network create "$NETWORK" >/dev/null
cat >"$TMPDIR_TEST/backend.conf" <<'NGINX'
events { worker_connections 32; }
http { server { listen 8000; location = /api/reviews { default_type application/json; return 200 '[]'; } location / { return 404; } } }
NGINX
docker run -d --name "$BACKEND" --network "$NETWORK" --network-alias book-reviews-backend \
  -v "$TMPDIR_TEST/backend.conf:/etc/nginx/nginx.conf:ro" nginx:alpine >/dev/null
docker run --rm --network "$NETWORK" -v "$CONF:/etc/nginx/nginx.conf:ro" nginx:alpine nginx -t
# Rede Docker interna e descartável; backend fixture; sem upstream real/produção.
docker run -d --name "$NAME" --network "$NETWORK" -p "127.0.0.1:${PORT}:80" \
  -v "$ROOT:/usr/share/nginx/html:ro" \
  -v "$CONF:/etc/nginx/nginx.conf:ro" nginx:alpine >/dev/null
for _ in {1..30}; do
  if curl -fsS -o /dev/null "http://127.0.0.1:${PORT}/health"; then break; fi
  sleep 1
done

for path in / /index.html /review.html /login.html /assets/app.js /assets/style.css /robots.txt /sitemap.xml /health; do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}${path}")"
  [[ "$status" == 200 ]] || { echo "FAIL public $path => $status"; exit 1; }
  echo "PASS public $path => $status"
done
for path in /admin/ /api/admin/reviews.js /prototipos/ /shots/ /.backup-t1708/ /.env /docker-compose.yml /nginx.conf /nginx.conf.proposed-t_ec7b1567 /assets/admin.js.bak /app/ /docs/ /supabase/ /node_modules/ /package.json /Makefile /reviews/.internal-sentinel.txt; do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}${path}")"
  [[ "$status" == 404 || "$status" == 403 ]] || { echo "FAIL blocked $path => $status"; exit 1; }
  echo "PASS blocked $path => $status"
done
# API deve chegar ao backend e devolver contrato funcional: HTTP 200 e JSON array.
api_status="$(curl -sS -o "$BODY" -w '%{http_code}' "http://127.0.0.1:${PORT}/api/reviews")"
if [[ "$api_status" != 200 ]]; then
  echo "FAIL API /api/reviews: esperado HTTP 200, recebido $api_status (falha funcional do backend; não aprovar rota)"
  exit 1
fi
python3 - "$BODY" <<'PY'
import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    payload = json.load(f)
if not isinstance(payload, list):
    raise SystemExit("FAIL API: /api/reviews não retornou array JSON")
print(f"PASS API /api/reviews => HTTP 200; JSON array ({len(payload)} registros)")
PY
