import os
import re
import secrets
import subprocess
import sys
import textwrap
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, APP_DIR)
from fastapi.testclient import TestClient  # noqa: E402
import db  # noqa: E402
from api.routers import reviews as reviews_router  # noqa: E402
from main import app  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = [ROOT / ".github/workflows" / f"{name}.yml" for name in ("deploy-back", "rollback-back", "deploy-front", "rollback-front")]
EXPECTED_REMOTE = {"deploy-back": 1, "rollback-back": 2, "deploy-front": 1, "rollback-front": 2}


def blocks(path):
    text = path.read_text()
    return re.findall(r"(?m)^\s*# checks:begin\n.*?^\s*# checks:end\s*$", text, re.S), text


def run_scripts(path):
    lines = path.read_text().splitlines()
    scripts = []
    for index, line in enumerate(lines):
        match = re.match(r"^(\s*)run:\s*[|>]([+-]?)\s*(?:#.*)?$", line)
        if not match:
            continue
        parent_indent = len(match.group(1))
        body = []
        for candidate in lines[index + 1:]:
            if candidate.strip() and len(candidate) - len(candidate.lstrip()) <= parent_indent:
                break
            body.append(candidate)
        indents = [len(item) - len(item.lstrip()) for item in body if item.strip()]
        if not indents:
            scripts.append("")
        else:
            indent = min(indents)
            scripts.append("\n".join(item[indent:] if item.strip() else "" for item in body).rstrip() + "\n")
    return scripts


def remote_scripts(script):
    return re.findall(r"(?m)^.*<<'REMOTE'\s*\n(.*?)^\s*REMOTE\s*$", script, re.S)


class FakeTable:
    def order(self, *args, **kwargs): return self
    def select(self, *args, **kwargs): return self
    def eq(self, col, val): return self
    def range(self, *args): return self
    def in_(self, *args): return self
    def execute(self):
        class Result:
            data = [{"id": "synthetic", "slug": "published", "book_title": "A book", "book_author": "An author", "asin": "B00000000001", "reviewer_rating": 5, "source": "manual", "status": "published", "created_at": "2026-01-01T00:00:00Z"}]
            count = 1
        return Result()


def test_contract(monkeypatch):
    for key in ("SESSION_SECRET", "ADMIN_PASSWORD_HASH", "SUPABASE_SERVICE_ROLE_KEY"):
        monkeypatch.setenv(key, secrets.token_hex(32))
    monkeypatch.setattr(reviews_router, "get_reviews_table", lambda: FakeTable())
    monkeypatch.setattr(reviews_router, "get_books_table", lambda: FakeTable())
    monkeypatch.setattr(reviews_router, "get_authors_table", lambda: FakeTable())
    db.get_supabase.cache_clear()
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        response = client.get("/api/reviews")
        assert response.status_code == 200
        items = response.json()["items"]
        assert items and all("book_author" in item for item in items)
        assert all(item.get("status") != "draft" and item.get("asin") for item in items)
        assert all(isinstance(item.get("reviewer_rating"), (int, float)) for item in items)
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
    assert len(all_blocks) == 3
    assert all(textwrap.dedent(block) == textwrap.dedent(all_blocks[0]) for block in all_blocks)


def test_checks_json_and_api_host_header():
    body = textwrap.dedent(blocks(WORKFLOWS[0])[0][0]).replace("# checks:begin", "").replace("# checks:end", "")
    received = []
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            received.append(self.headers.get("Host"))
            code = {"/health": 200, "/api/reviews": 200, "/api/auth/session": 401}.get(self.path, 404)
            self.send_response(code)
            self.end_headers()
            if self.path == "/api/reviews" and code == 200:
                self.wfile.write(b'{"items":[{"book_author":"Author"}]}')
        def log_message(self, *_): pass
    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.server_port}"
        run = subprocess.run(["bash", "-c", body + f"\nbase={base}\ncheck_api require_author\n"], capture_output=True, text=True)
        assert run.returncode == 0, run.stderr
        assert received and all(host == f"127.0.0.1:{server.server_port}" for host in received)
        negative = subprocess.run(["bash", "-c", body + "\nprintf '%s' '{\"reviews\":[]}' | check_reviews_json require_author\n"], capture_output=True, text=True)
        assert negative.returncode != 0
    finally:
        server.shutdown(); thread.join(); server.server_close()


def test_wait_port80_uses_real_function_and_checks_status(tmp_path):
    body = textwrap.dedent(blocks(WORKFLOWS[0])[0][0])
    body = body.replace("# checks:begin", "").replace("# checks:end", "")
    curl = tmp_path / "curl"
    curl.write_text('#!/bin/bash\nprintf "%s\\n" "$*" >> "$CURL_LOG"\nprintf "%s" "$CURL_CODE"\n')
    curl.chmod(0o755)
    sleep = tmp_path / "sleep"
    sleep.write_text("#!/bin/sh\nexit 0\n")
    sleep.chmod(0o755)
    env = os.environ | {"PATH": f"{tmp_path}:{os.environ['PATH']}", "CURL_LOG": str(tmp_path / "curl.log")}
    for path, expected in (("/api/reviews", "200"), ("/api/auth/session", "401")):
        script = body + f"\nwait_port80 {path} {expected}\n"
        env["CURL_CODE"] = expected
        passed = subprocess.run(["bash", "-c", script], env=env, capture_output=True, text=True)
        assert passed.returncode == 0, passed.stderr
        arguments = (tmp_path / "curl.log").read_text()
        assert "Host: livrinhos.shrimpdev.com" in arguments
        assert f"http://127.0.0.1{path}" in arguments
        env["CURL_CODE"] = "500"
        failed = subprocess.run(["bash", "-c", script], env=env, capture_output=True, text=True)
        assert failed.returncode == 1
        (tmp_path / "curl.log").write_text("")


def test_static_workflow_regressions_and_bash_syntax():
    all_remotes = {}
    for path in WORKFLOWS:
        scripts = run_scripts(path)
        assert scripts, f"{path.stem}: sem blocos run extraídos"
        remotes = []
        for script in scripts:
            result = subprocess.run(["bash", "-n"], input=script, text=True, capture_output=True)
            assert result.returncode == 0, f"{path}: {result.stderr}"
            remotes.extend(remote_scripts(script))
        assert len(remotes) >= EXPECTED_REMOTE[path.stem], f"{path.stem}: {len(remotes)} REMOTE"
        all_remotes[path.stem] = remotes
        for remote in remotes:
            result = subprocess.run(["bash", "-n"], input=textwrap.dedent(remote), text=True, capture_output=True)
            assert result.returncode == 0, f"{path} REMOTE: {result.stderr}"
    for name in ("deploy-back", "rollback-back"):
        text = (ROOT / ".github/workflows" / f"{name}.yml").read_text()
        assert "Host: livrinhos.shrimpdev.com" in text and "docker rm" not in text
        assert re.search(r'(?m)^\s*trap\s+(-\s+)?EXIT\b', "trap EXIT")
        assert re.search(r'(?m)^\s*trap\s+(-\s+)?EXIT\b', "trap - EXIT")
        assert not re.search(r'(?m)^\s*trap\s+(-\s+)?EXIT\b', text)
        remote = all_remotes[name][0 if name == "deploy-back" else 1]
        remote = textwrap.dedent(remote)
        trap = re.search(r"(?m)^trap rollback EXIT$", remote)
        assert trap, f"{name}: trap rollback ausente em linha própria, coluna 0"
        switch = 'docker rename "$old" "$prev"' if name == "deploy-back" else 'docker stop "$current" >/dev/null'
        switch_match = re.search(r"(?m)^" + re.escape(switch) + r"$", remote)
        assert switch_match, f"{name}: comando de troca ausente na coluna 0"
        assert trap.start() < switch_match.start(), f"{name}: trap deve preceder a troca"
    for name in ("deploy-back", "rollback-back"):
        for remote in all_remotes[name]:
            remote = textwrap.dedent(remote)
            assert 'test "$(hostname)" = instance-20260610-1814' in remote
            assert 'test "$(uname -m)" = aarch64' in remote
    rollback = (ROOT / ".github/workflows/rollback-back.yml").read_text()
    assert "same_secrets" in rollback and "::warning::" in rollback
    for remote in all_remotes["deploy-back"] + all_remotes["rollback-back"]:
        assert not re.search(r"\\n {2,}", remote)
        assert not re.search(r"(?m)^\s*[A-Za-z_][A-Za-z0-9_]*=\(\s*$.*?^\s*for\b.*?^\s*\)\s*$", remote, re.S)
    front_remote = all_remotes["deploy-front"][0]
    front_trap = re.search(r"(?m)^\s*trap rollback EXIT\s*$", front_remote)
    assert front_trap, "deploy-front: trap rollback ausente em linha própria"
    assert "nginx -t &&" not in front_remote[front_trap.end():]


@pytest.mark.parametrize("fail_rename", [True, False], ids=["rename-failure", "happy-path"])
def test_rollback_back_restores_current_when_rename_fails(tmp_path, fail_rename):
    import json
    import pytest

    workflow = ROOT / ".github/workflows/rollback-back.yml"
    remote = textwrap.dedent(remote_scripts(run_scripts(workflow)[2])[0])
    secrets_values = {"SESSION_SECRET": secrets.token_hex(32), "ADMIN_PASSWORD_HASH": secrets.token_hex(32)}
    state_file = tmp_path / "state.json"
    log_file = tmp_path / "calls.log"
    envs = [f"{key}={value}" for key, value in secrets_values.items()]
    state_file.write_text(json.dumps({
        "book-reviews-backend": {"id": "current-id", "running": True, "env": envs},
        "book-reviews-backend-previous-9": {"id": "previous-id", "running": False, "env": envs},
    }))
    docker_code = r'''#!{python}\nimport json, os, sys\np=os.environ['STATE']; log=os.environ['CALL_LOG']; a=sys.argv[1:]\nwith open(log,'a') as f: f.write(' '.join(a)+'\\n')\ns=json.load(open(p))\ndef save(): json.dump(s,open(p,'w'))\nif a[:2]==['image','inspect']:\n print('PATH=/usr/bin'); sys.exit(0)\nif a[:2]==['network','inspect'] or a[:1]==['exec']:\n sys.exit(0)\nif a[:1]==['inspect']:\n n=a[-1]\n if n not in s: sys.exit(1)\n if '-f' in a:\n  fmt=a[a.index('-f')+1]; c=s[n]\n  if fmt=='{{.Id}}': print(c['id'])\n  elif fmt=='{{.State.Running}}': print(str(c['running']).lower())\n  elif fmt=='{{.Image}}': print('image-id')\n  elif fmt=='{{range .Config.Env}}{{println .}}{{end}}': print('\\n'.join(c['env']))\n sys.exit(0)\nif a[:1]==['stop']:\n s[a[1]]['running']=False; save(); sys.exit(0)\nif a[:1]==['start']:\n s[a[1]]['running']=True; save(); sys.exit(0)\nif a[:1]==['rename']:\n src,dst=a[1:3]\n if os.environ.get('FAIL_RENAME')=='1' and src=='book-reviews-backend-previous-9' and dst=='book-reviews-backend' and not os.path.exists(os.environ['FAILED_ONCE']):\n  open(os.environ['FAILED_ONCE'],'w').close(); sys.exit(1)\n if src not in s or dst in s: sys.exit(1)\n s[dst]=s.pop(src); save(); sys.exit(0)\nsys.exit(1)\n'''.replace("{python}", sys.executable).replace(r"\n", "\n")
    docker = tmp_path / "docker"
    docker.write_text(docker_code)
    docker.chmod(0o755)
    curl_code = r'''#!{python}\nimport json, os, sys\na=sys.argv[1:]; s=json.load(open(os.environ['STATE'])); c=s.get('book-reviews-backend')\nif not c or not c['running']:\n if '-w' in a: print('000')\n sys.exit(7)\nif '-w' in a:\n u=' '.join(a); print('401' if '/api/auth/session' in u else '200')\nelse: print('{{"items":[{{"book_author":"x"}}]}}')\n'''.replace("{python}", sys.executable).replace(r"\n", "\n").replace("{{", "{").replace("}}", "}")
    curl = tmp_path / "curl"
    curl.write_text(curl_code)
    curl.chmod(0o755)
    for name, code in (("sleep", "#!/bin/sh\\nexit 0\\n"), ("hostname", "#!/bin/sh\\necho instance-20260610-1814\\n"), ("uname", "#!/bin/sh\\necho aarch64\\n")):
        executable = tmp_path / name
        executable.write_text(code.replace(r"\n", "\n"))
        executable.chmod(0o755)
    env = os.environ | {
        "PATH": f"{tmp_path}:{os.environ['PATH']}", "RUN_ID": "1",
        "PREVIOUS_CONTAINER": "book-reviews-backend-previous-9", "STATE": str(state_file),
        "CALL_LOG": str(log_file), "FAILED_ONCE": str(tmp_path / "failed-once"),
        "FAIL_RENAME": "1" if fail_rename else "0", **secrets_values,
    }
    result = subprocess.run(["bash", "-c", remote], env=env, capture_output=True, text=True)
    state = json.loads(state_file.read_text())
    log = log_file.read_text() if log_file.exists() else ""
    assert "rm" not in [line.split()[0] for line in log.splitlines() if line.strip()]
    assert all(value not in result.stdout + result.stderr for value in secrets_values.values())
    if fail_rename:
        assert result.returncode != 0
        assert state["book-reviews-backend"]["id"] == "current-id"
        assert state["book-reviews-backend"]["running"] is True
        assert state["book-reviews-backend-previous-9"]["id"] == "previous-id"
        assert "restaurado e saudável" in result.stdout
    else:
        assert result.returncode == 0, result.stderr
        assert state["book-reviews-backend"]["id"] == "previous-id"
        assert state["book-reviews-backend"]["running"] is True
        assert state["book-reviews-backend-failed-1"]["id"] == "current-id"
        assert state["book-reviews-backend-failed-1"]["running"] is False


def test_deploy_back_simulation_runs_read_only(tmp_path):
    workflow = ROOT / ".github/workflows/deploy-back.yml"
    script = next(run for run in run_scripts(workflow) if "SIMULAÇÃO" in run)
    root = tmp_path / "remote-root"
    root.mkdir()
    replaced = script.replace("/opt/book-reviews;", f"{root};")
    assert replaced != script

    ssh = tmp_path / "ssh"
    ssh.write_text(textwrap.dedent("""\
        #!/bin/bash
        bash -c "${@: -1}"
    """))
    hostname = tmp_path / "hostname"
    hostname.write_text(textwrap.dedent("""\
        #!/bin/sh
        echo instance-20260610-1814
    """))
    uname = tmp_path / "uname"
    uname.write_text(textwrap.dedent("""\
        #!/bin/sh
        echo aarch64
    """))
    docker = tmp_path / "docker"
    docker.write_text(textwrap.dedent("""\
        #!/bin/bash
        printf '%s\\n' "$*" >> "$DOCKER_LOG"
        if [[ "$1" == inspect && "$2" == -f ]]; then
            case "$3" in
                '{{.HostConfig.RestartPolicy.Name}}') echo unless-stopped ;;
                '{{range $n, $v := .NetworkSettings.Networks}}{{$n}} {{end}}') echo 'book-reviews_book-reviews-external ' ;;
                *) exit 1 ;;
            esac
        elif [[ "$1" == inspect ]]; then
            exit 0
        else
            exit 1
        fi
    """))
    for executable in (ssh, hostname, uname, docker):
        executable.chmod(0o755)
    env = os.environ | {
        "PATH": f"{tmp_path}:{os.environ['PATH']}",
        "VPS_HOST": "147.15.74.174", "HOME": str(tmp_path),
        "DOCKER_LOG": str(tmp_path / "docker.log"),
    }
    result = subprocess.run(["bash", "-c", replaced], env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    assert "SIMULAÇÃO" in result.stdout
    calls = (tmp_path / "docker.log").read_text().splitlines()
    assert calls and all(call.startswith("inspect") for call in calls)


def test_rejects_legacy_array_for_pattern():
    legacy = "X=(\nfor i in 1; do echo x; done\n)\n"
    assert re.search(r"(?m)^\s*[A-Za-z_][A-Za-z0-9_]*=\(\s*$.*?^\s*for\b.*?^\s*\)\s*$", legacy, re.S)
