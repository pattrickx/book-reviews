#!/usr/bin/env python3
"""Constrói fixtures Git locais para o harness de pipeline."""
import os
import pathlib
import shutil
import subprocess

ROOT = pathlib.Path('/repo')
BARE = pathlib.Path('/srv/origin.git')


def run(*args, cwd=None, env=None):
    return subprocess.run(args, cwd=cwd, env=env, check=True, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout.strip()


def _git(repo, *args, env=None):
    return run('git', '-C', str(repo), *args, env=env)


def _write_stub(repo, version, bad_host=False):
    app = repo / 'app'
    if app.exists():
        shutil.rmtree(app)
    app.mkdir()
    (app / 'Dockerfile.fastapi').write_text(
        'FROM python:3.12-alpine\nWORKDIR /srv\nCOPY app/ /srv/\n'
        'EXPOSE 8000\nCMD ["python3", "server.py"]\n')
    (app / 'server.py').write_text('''import json, os, signal
from http.server import BaseHTTPRequestHandler, HTTPServer
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health": self.send_response(200); body=b"ok"
        elif self.path == "/api/reviews":
            if BAD and self.headers.get("Host") == "livrinhos.shrimpdev.com": self.send_response(500); body=b"error"
            else: self.send_response(200); body=json.dumps({"items":[{"book_author":"x"}]}).encode()
        elif self.path == "/api/auth/session": self.send_response(401); body=b"{}"
        else: self.send_response(404); body=b"{}"
        self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def log_message(self, *args): pass
server=HTTPServer(("0.0.0.0",8000),Handler)
BAD=''' + repr(bool(bad_host)) + '''
signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
server.serve_forever()
''')
    (app / 'VERSION').write_text(version + '\n')
    fixtures=app/'tests/fixtures'; fixtures.mkdir(parents=True)
    for name in ('one','two','three'): (fixtures/(name+'.html')).write_text('not public')


def _commit(repo, label, date):
    _git(repo, 'add', '-A')
    env = os.environ.copy()
    env.update({'GIT_AUTHOR_NAME': 'Pipeline Fixture', 'GIT_AUTHOR_EMAIL': 'fixture@example.invalid',
                'GIT_COMMITTER_NAME': 'Pipeline Fixture', 'GIT_COMMITTER_EMAIL': 'fixture@example.invalid',
                'GIT_AUTHOR_DATE': date, 'GIT_COMMITTER_DATE': date})
    _git(repo, 'commit', '-m', label, env=env)
    return _git(repo, 'rev-parse', 'HEAD')


def build_repo():
    if BARE.exists(): shutil.rmtree(BARE)
    BARE.parent.mkdir(parents=True, exist_ok=True)
    run('git', 'init', '--bare', '--initial-branch=main', str(BARE))
    work = pathlib.Path('/tmp/harness/fixture-work')
    if work.exists(): shutil.rmtree(work)
    shutil.copytree(ROOT, work, ignore=shutil.ignore_patterns('.git', 'app', 'node_modules', '.pytest_cache', 'pm-review-450', 'pm-review-legacy.md', 'pm-revisao-454.md', 'retorno-revisao-452.md'))
    _write_stub(work, 'base')
    run('git', 'init', '-b', 'main', str(work))
    _git(work, 'config', 'user.name', 'Pipeline Fixture')
    _git(work, 'config', 'user.email', 'fixture@example.invalid')
    _git(work, 'remote', 'add', 'origin', str(BARE))
    base = _commit(work, 'fixture base', '2020-01-01T00:00:00+00:00')
    _git(work, 'push', '-u', 'origin', 'main')
    (work / 'index.html').write_text((work / 'index.html').read_text().replace('</head>', '<!-- release-ok -->\n</head>'))
    (work / 'assets/release-extra.txt').write_text('new release target\n')
    _write_stub(work, 'ok')
    ok = _commit(work, 'fixture release ok', '2020-01-02T00:00:00+00:00')
    _git(work, 'push', 'origin', 'main')
    _write_stub(work, 'back80', True)
    back80 = _commit(work, 'fixture backend host failure', '2020-01-03T00:00:00+00:00')
    _git(work, 'push', 'origin', 'main')
    _write_stub(work, 'ok')
    (work / 'nginx.conf').write_text('this is intentionally invalid nginx configuration\n')
    frontbad = _commit(work, 'fixture invalid frontend config', '2020-01-04T00:00:00+00:00')
    _git(work, 'push', 'origin', 'main')
    _write_stub(work, 'ok')
    (work / 'nginx.conf').write_text((ROOT / 'nginx.conf').read_text())
    (work / 'README.md').write_text((work / 'README.md').read_text() + '\n<!-- no-ci fixture -->\n')
    noci = _commit(work, 'fixture no ci', '2020-01-05T00:00:00+00:00')
    _git(work, 'push', 'origin', 'main')
    green = pathlib.Path('/tmp/harness/green-shas')
    green.parent.mkdir(parents=True, exist_ok=True)
    green.write_text('\n'.join((base, ok, back80, frontbad)) + '\n')
    return {'base': base, 'ok': ok, 'back80': back80, 'frontbad': frontbad, 'noci': noci}


def clone(dest):
    dest = pathlib.Path(dest)
    if dest.exists(): shutil.rmtree(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    run('git', 'clone', str(BARE), str(dest))
    return str(dest)
