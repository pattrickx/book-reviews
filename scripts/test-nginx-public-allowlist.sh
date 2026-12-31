#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONF="$ROOT/nginx.conf"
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

# O clone pode ser privado (0700/0600); servir uma cópia descartável legível
# pelo worker nginx, sem alterar permissões nem expor arquivos internos do clone.
mkdir "$TMPDIR_TEST/site"
cp -R "$ROOT/assets" "$ROOT/admin" "$TMPDIR_TEST/site/"
cp "$ROOT/index.html" "$ROOT/review.html" "$ROOT/login.html" "$ROOT/reviews.html" "$ROOT/robots.txt" "$TMPDIR_TEST/site/"
# Sentinelas inofensivas provam bloqueio mesmo quando o arquivo existe no disco.
mkdir -p "$TMPDIR_TEST/site/app" "$TMPDIR_TEST/site/reviews"
for path in app/db.py docker-compose.yml nginx.conf assets/admin.js assets/data.js reviews/.internal-sentinel.txt; do
  printf 'internal-test-sentinel\n' >"$TMPDIR_TEST/site/$path"
done
chmod -R a+rX "$TMPDIR_TEST/site"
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
  -v "$TMPDIR_TEST/site:/usr/share/nginx/html:ro" \
  -v "$CONF:/etc/nginx/nginx.conf:ro" nginx:alpine >/dev/null
for _ in {1..30}; do
  if curl -fsS -o /dev/null "http://127.0.0.1:${PORT}/health"; then break; fi
  sleep 1
done

# Derivar todos os assets dos seis HTML; falhar se faltar arquivo ou location exata.
python3 - "$ROOT" >"$TMPDIR_TEST/assets.txt" <<'PY'
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
import sys
root = Path(sys.argv[1])
conf = (root / "nginx.conf").read_text()
assets = set()
class Assets(HTMLParser):
    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("src", "href", "content") and value:
                url = urlsplit(urljoin("https://local/" + self.page, value))
                if url.netloc in ("local", "livrinhos.shrimpdev.com") and url.path.startswith("/assets/"):
                    assets.add(url.path)
for page in ("index.html", "review.html", "login.html", "reviews.html", "admin/reviews/new.html", "admin/reviews/edit.html"):
    parser = Assets()
    parser.page = page
    parser.feed((root / page).read_text())
for asset in sorted(assets):
    if not (root / asset.lstrip("/")).is_file():
        raise SystemExit("FAIL arquivo ausente: " + asset)
    if "location = " + asset + " { try_files $uri =404; }" not in conf:
        raise SystemExit("FAIL location ausente: " + asset)
    print(asset)
PY
mapfile -t assets <"$TMPDIR_TEST/assets.txt"
for path in / /index.html /review.html /login.html /reviews /admin/reviews/new.html /admin/reviews/edit.html /robots.txt /sitemap.xml /health "${assets[@]}"; do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}${path}")"
  [[ "$status" == 200 ]] || { echo "FAIL public $path => $status"; exit 1; }
  echo "PASS public $path => $status"
done
for path in /reviews.html /assets/admin.js /assets/data.js /assets/sitemap.xml /app/db.py /admin/ /api/admin/reviews.js /prototipos/ /shots/ /.backup-t1708/ /.env /docker-compose.yml /nginx.conf /nginx.conf.proposed-t_ec7b1567 /assets/admin.js.bak /app/ /docs/ /supabase/ /node_modules/ /package.json /Makefile /reviews/.internal-sentinel.txt; do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}${path}")"
  [[ "$status" == 404 ]] || { echo "FAIL blocked $path => $status"; exit 1; }
  echo "PASS blocked $path => $status"
done
status="$(curl -sS -D "$TMPDIR_TEST/redirect.headers" -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/reviews/")"
[[ "$status" == 301 ]] || { echo "FAIL /reviews/ => $status"; exit 1; }
tr -d '\r' <"$TMPDIR_TEST/redirect.headers" | grep -Fxqi 'Location: /reviews' || { echo "FAIL redirect não relativo para /reviews"; exit 1; }
echo "PASS /reviews/ => 301 Location: /reviews"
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
