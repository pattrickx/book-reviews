import json
import re
import subprocess
import textwrap
from pathlib import Path

import sys
import os
APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)

from fastapi.testclient import TestClient

from main import app  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
DEPLOY = ROOT / ".github/workflows/deploy-back.yml"
ROLLBACK = ROOT / ".github/workflows/rollback-back.yml"

FUNCTIONS = r'''# checks:begin
http_code() { curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }
check_reviews_json() {
  python3 -c 'import json,sys; d=json.load(sys.stdin); mode=sys.argv[1]; ok=isinstance(d,dict) and isinstance(d.get("items"),list) and "reviews" not in d; ok=ok and (mode!="require_author" or (bool(d["items"]) and all(isinstance(x,dict) and "book_author" in x for x in d["items"]))); sys.exit(0 if ok else 1)' "$1" 2>/dev/null || { echo 'JSON de reviews inválido'; return 1; }
}
check_api() {
  mode=$1
  code=$(http_code "$base/health") || { echo 'Falha /health: esperado 200'; return 1; }
  [ "$code" = 200 ] || { echo "Falha /health: esperado 200, recebido $code"; return 1; }
  code=$(http_code "$base/api/reviews") || { echo 'Falha /api/reviews: esperado 200'; return 1; }
  [ "$code" = 200 ] || { echo "Falha /api/reviews: esperado 200, recebido $code"; return 1; }
  curl -fsS --max-time 10 "$base/api/reviews" | check_reviews_json "$mode" || { echo 'Falha /api/reviews: JSON inválido'; return 1; }
  code=$(http_code "$base/api/auth/session") || { echo 'Falha /api/auth/session: esperado 401'; return 1; }
  [ "$code" = 401 ] || { echo "Falha /api/auth/session: esperado 401, recebido $code"; return 1; }
}
app_env() {
  container=$1
  image=$(docker inspect -f '{{.Image}}' "$container") || return 1
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$container" > "$env_tmp" || return 1
  docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$image" > "$image_env_tmp" || return 1
  grep -vxF -f <(printf '%s\n' "$(<"$image_env_tmp")") "$env_tmp" | grep -Ev '^(PATH|PYTHON_[^=]*)='
}
require_secrets() {
  text=$1
  for name in SESSION_SECRET ADMIN_PASSWORD_HASH; do
    value=$(printf '%s\n' "$text" | grep -m1 "^$name=" | cut -d= -f2-)
    [ -n "$value" ] || { echo "Segredo ausente ou vazio: $name" >&2; return 1; }
  done
}
same_secrets() {
  for name in SESSION_SECRET ADMIN_PASSWORD_HASH; do
    a=$(printf '%s\n' "$1" | grep -m1 "^$name=" | cut -d= -f2-)
    b=$(printf '%s\n' "$2" | grep -m1 "^$name=" | cut -d= -f2-)
    [ "$a" = "$b" ] || { echo "Segredo diferente: $name" >&2; return 1; }
  done
}
# checks:end'''


def test_contract():
    from fastapi.testclient import TestClient
    from main import app  # noqa: E402
    # Set SUPABASE_URL only; service role key should be provided by test environment
    os.environ.setdefault("SUPABASE_URL", "http://supabase.invalid")
    client = TestClient(app)
    response = client.get('/api/reviews')
    assert response.status_code == 200
    assert 'items' in response.json() and 'reviews' not in response.json()
    assert client.get('/api/auth/session').status_code == 401


def test_checks_blocks_identical_and_no_unsafe_flags():
    blocks = []
    for path in (DEPLOY, ROLLBACK):
        text = path.read_text()
        assert 'compose' not in text and 'set -x' not in text
        blocks.extend(re.findall(r'# checks:begin.*?# checks:end', text, re.S))
    assert len(blocks) == 3
    assert all(textwrap.dedent(b) == textwrap.dedent(blocks[0]) for b in blocks)


def test_json_and_api_checks():
    for mode, value, expected in [('require_author', {'items':[{'book_author':None}]}, 0), ('require_author', {'items':[{}]}, 1), ('any_author', {'items':[{}]}, 0), ('require_author', {'reviews':[]}, 1), ('any_author', [], 1), ('require_author', {'items':[]}, 1), ('any_author', {'items':[]}, 0)]:
        result = subprocess.run(['bash','-c', FUNCTIONS + '\ncheck_reviews_json "$1"', '_', mode], input=json.dumps(value), text=True, capture_output=True)
        assert (result.returncode == 0) == (expected == 0)
        if expected: assert 'fictitious' not in result.stdout + result.stderr
    # The checks run against loopback-only test server.
    import http.server, threading
    class Handler(http.server.BaseHTTPRequestHandler):
        status = {'/health':200, '/api/reviews':200, '/api/auth/session':401}
        payload = {'items':[{'book_author':None}]}
        def do_GET(self):
            code = self.status.get(self.path, 404)
            self.send_response(code); self.end_headers()
            if self.path == '/api/reviews' and code == 200: self.wfile.write(json.dumps(self.payload).encode())
        def log_message(self, *_): pass
    server = http.server.HTTPServer(('127.0.0.1',0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
    try:
        base=f'http://127.0.0.1:{server.server_port}'
        for change, mode, ok in [({},'require_author',True), ({'/health':500},'require_author',False), ({'/api/reviews':500},'require_author',False), ({'/api/auth/session':200},'require_author',False)]:
            Handler.status = {'/health':200, '/api/reviews':200, '/api/auth/session':401} | change
            cmd = FUNCTIONS + f'\nbase={base}\ncheck_api {mode}'
            result=subprocess.run(['bash','-c',cmd],text=True,capture_output=True)
            assert (result.returncode == 0) == ok
    finally:
        server.shutdown(); thread.join(); server.server_close()


def test_secrets_and_workflow_syntax():
    for path in (DEPLOY, ROLLBACK):
        text=path.read_text()
        blocks=re.findall(r'# checks:begin.*?# checks:end',text,re.S)
        for b in blocks:
            r=subprocess.run(['bash','-n'],input=textwrap.dedent(b),text=True,capture_output=True); assert r.returncode==0
