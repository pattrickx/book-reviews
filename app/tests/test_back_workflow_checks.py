import json
import os
import re
import secrets
import subprocess
import sys
import textwrap
from pathlib import Path

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)
from fastapi.testclient import TestClient  # noqa: E402
import db  # noqa: E402
from api.routers import reviews as reviews_router  # noqa: E402
from main import app  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = [ROOT / ".github/workflows" / f"{name}.yml" for name in ("deploy-back", "rollback-back", "deploy-front", "rollback-front")]


class FakeTable:
    def __init__(self):
        self.filters = []

    def select(self, *args, **kwargs):
        return self

    def eq(self, col, val):
        self.filters.append((col, val))
        return self

    def range(self, *args):
        return self

    def execute(self):
        class Result:
            data = [
                {
                    "id": "synthetic",
                    "slug": "published",
                    "book_title": "A book",
                    "book_author": "An author",
                    "asin": "B00000000001",
                    "reviewer_rating": "4.5",
                    "source": "test_source",
                    "status": "published",
                    "created_at": "2026-01-01T00:00:00Z",
                }
            ]
            count = 1
        return Result()


def blocks(path):
    text = path.read_text()
    return re.findall(r"# checks:begin.*?# checks:end", text, re.S), text


def test_contract(monkeypatch):
    for key in ("SESSION_SECRET", "ADMIN_PASSWORD_HASH", "SUPABASE_SERVICE_ROLE_KEY"):
        monkeypatch.setenv(key, secrets.token_hex(32))
    table = FakeTable()
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: table)
    db.get_supabase.cache_clear()
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        response = client.get("/api/reviews")
        assert response.status_code == 200
        items = response.json()["items"]
        assert items and all("book_author" in item for item in items)
        assert all(item.get("status") != "draft" for item in items)
        assert all(item.get("asin") for item in items)
        assert all(item.get("reviewer_rating") for item in items)
        assert all(item.get("source") for item in items)
        assert "reviews" not in response.json()
        assert client.get("/api/auth/session").status_code == 401
    db.get_supabase.cache_clear()


def test_checks_blocks_identical_and_no_unsafe_flags():
    all_blocks = []
    for path in WORKFLOWS:
        found, text = blocks(path)
        all_blocks.extend(found)
        assert "compose" not in text and "set -x" not in text
    assert len(all_blocks) == 4
    assert all(textwrap.dedent(b) == textwrap.dedent(all_blocks[0]) for b in all_blocks)


def test_checks_json_and_api_host_header():
    checks = textwrap.dedent(blocks(WORKFLOWS[0])[0]).replace("# checks:begin", "").replace("# checks:end", "")
    import http.server
    import threading

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            code = {"/health": 200, "/api/reviews": 200, "/api/auth/session": 401}.get(self.path, 404)
            self.send_response(code)
            self.end_headers()
            if self.path == "/api/reviews" and code == 200:
                self.wfile.write(b'{"items":[{"book_author":null}]}')
            def log_message(self, *_):
                pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.server_port}"
        run = subprocess.run(
            ["bash", "-c", checks + "\ncheck_api require_author " + base + " -H 'Host: livrinhos.shrimpdev.com'"],
            capture_output=True,
            text=True,
        )
        assert run.returncode == 0, run.stderr
    finally:
        server.shutdown()
        thread.join()
        server.server_close()


def test_static_workflow_regressions_and_bash_syntax():
    for path in WORKFLOWS:
        text = path.read_text()
        # Validate each shell run block and each embedded REMOTE body.
        for match in re.finditer(r"(?m)^        run: \\|\\n((?:          .*\\n|\\n)+)", text):
            body = textwrap.dedent(match.group(1))
            result = subprocess.run(["bash", "-n"], input=body, text=True, capture_output=True)
            assert result.returncode == 0, f"{path}: {result.stderr}"
            for remote in re.findall(r"<<'REMOTE'\n(.*?)\n\s*REMOTE", body, re.S):
                result = subprocess.run(["bash", "-n"], input=textwrap.dedent(remote), text=True, capture_output=True)
                assert result.returncode == 0, f"{path} REMOTE: {result.stderr}"
    for name in ("deploy-back", "rollback-back"):
        text = (ROOT / ".github/workflows" / f"{name}.yml").read_text()
        assert "Host: livrinhos.shrimpdev.com" in text
        assert "docker rm" not in text
    rollback = (ROOT / ".github/workflows/rollback-back.yml").read_text()
    assert "same_secrets" not in rollback