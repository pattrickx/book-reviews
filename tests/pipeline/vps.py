#!/usr/bin/env python3
"""Provisiona uma VPS descartável no Docker-in-Docker do harness."""
import hashlib
import os
import pathlib
import secrets
import shutil
import subprocess
import time
import urllib.error
import urllib.request

DOCKER = '/usr/local/bin/docker'
ROOT = pathlib.Path('/repo')
SITE = pathlib.Path('/opt/book-reviews')


def _run(*args, check=True):
    p = subprocess.run(args, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if check and p.returncode:
        raise RuntimeError(f'{args[0]} falhou ({p.returncode}): {p.stderr.strip()}')
    return p.stdout.strip()


def container(name):
    raw = _run(DOCKER, 'inspect', name, check=False)
    if not raw: return None
    import json
    try: data = json.loads(raw)[0]
    except (ValueError, IndexError): return None
    state = data['State']
    return {'id': data['Id'], 'image': data['Config']['Image'],
            'started': state.get('StartedAt'), 'running': bool(state.get('Running'))}


def containers(prefix):
    raw = _run(DOCKER, 'ps', '-a', '--format', '{{.Names}}')
    return sorted(x for x in raw.splitlines() if x.startswith(prefix))


def _wait(port, path, host=None, expected=200, attempts=60):
    for _ in range(attempts):
        if http(port, path, host) == expected: return
        time.sleep(1)
    raise RuntimeError(f'HTTP {port}{path} não respondeu {expected}')


def reset(shas):
    for name in _run(DOCKER, 'ps', '-aq').splitlines():
        if name: _run(DOCKER, 'rm', '-f', name)
    for pattern in ('/opt/book-reviews*', '/tmp/back-*', '/tmp/front-*'):
        for path in pathlib.Path('/').glob(pattern.lstrip('/')) if pattern.startswith('/opt') else pathlib.Path('/tmp').glob(pattern.split('/')[-1]):
            if path.is_dir() and not path.is_symlink(): shutil.rmtree(path)
            elif path.exists() or path.is_symlink(): path.unlink()
    pathlib.Path('/tmp/harness/fail-once').unlink(missing_ok=True)
    import pwd, tarfile
    ubuntu = pwd.getpwnam('ubuntu')
    pathlib.Path('/opt').mkdir(exist_ok=True)
    os.chown('/opt', 0, 0); os.chmod('/opt', 0o755)
    SITE.mkdir(parents=True, exist_ok=True)
    os.chown(SITE, ubuntu.pw_uid, ubuntu.pw_gid); os.chmod(SITE, 0o755)
    fixture = pathlib.Path('/tmp/harness/fixture-base')
    if fixture.exists(): shutil.rmtree(fixture)
    fixture.mkdir(parents=True)
    archive = subprocess.run(['git', '--git-dir=/srv/origin.git', 'archive', shas['base']], stdout=subprocess.PIPE, check=True).stdout
    import io
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:') as tar: tar.extractall(fixture)
    for src in fixture.glob('*.html'):
        shutil.copy2(src, SITE / src.name); os.chown(SITE / src.name, ubuntu.pw_uid, ubuntu.pw_gid); os.chmod(SITE / src.name, 0o644)
    for name in ('assets', 'admin'):
        src, dst = fixture / name, SITE / name
        if dst.exists(): shutil.rmtree(dst)
        shutil.copytree(src, dst)
        for f in dst.rglob('*'):
            if f.is_file(): os.chown(f, ubuntu.pw_uid, ubuntu.pw_gid); os.chmod(f, 0o644)
            elif f.is_dir(): os.chown(f, ubuntu.pw_uid, ubuntu.pw_gid); os.chmod(f, 0o775)
        os.chown(dst, ubuntu.pw_uid, ubuntu.pw_gid); os.chmod(dst, 0o775)
    shutil.copy2(fixture / 'nginx.conf', SITE / 'nginx.conf')
    os.chown(SITE / 'nginx.conf', ubuntu.pw_uid, ubuntu.pw_gid); os.chmod(SITE / 'nginx.conf', 0o660)
    (SITE / '.env').write_text('SESSION_SECRET=' + secrets.token_hex(32) + '\nADMIN_PASSWORD_HASH=' + secrets.token_hex(32) + '\n')
    os.chown(SITE / '.env', ubuntu.pw_uid, ubuntu.pw_gid); os.chmod(SITE / '.env', 0o600)
    network = 'book-reviews_book-reviews-external'
    _run(DOCKER, 'network', 'rm', network, check=False)
    _run(DOCKER, 'network', 'create', network)
    image = 'pipeline-book-reviews-backend:fixture'
    _run(DOCKER, 'build', '-t', image, '-f', str(fixture / 'app/Dockerfile.fastapi'), str(fixture))
    envfile = '/tmp/harness/backend.env'
    pathlib.Path(envfile).write_text('SESSION_SECRET=' + secrets.token_hex(32) + '\nADMIN_PASSWORD_HASH=' + secrets.token_hex(32) + '\n')
    os.chmod(envfile, 0o600)
    _run(DOCKER, 'run', '-d', '--name', 'book-reviews-backend', '--restart', 'unless-stopped', '-p', '8000:8000', '--network', network, '--network-alias', 'backend', '--network-alias', 'book-reviews-backend', '--env-file', envfile, image)
    _run(DOCKER, 'run', '-d', '--name', 'book-reviews-web', '-p', '80:80', '-p', '443:443', '-v', f'{SITE}/nginx.conf:/etc/nginx/nginx.conf:ro', '-v', f'{SITE}:/usr/share/nginx/html:ro', '--network', network, '--network-alias', 'web', '--network-alias', 'book-reviews-web', 'nginx:alpine')
    _wait(8000, '/health')
    _wait(80, '/')
    return {'backend': container('book-reviews-backend'), 'web': container('book-reviews-web')}


def http(port, path, host=None):
    req = urllib.request.Request(f'http://127.0.0.1:{port}{path}')
    if host: req.add_header('Host', host)
    try:
        with urllib.request.urlopen(req, timeout=3) as response: return response.status
    except urllib.error.HTTPError as error: return error.code
    except (OSError, ValueError): return 0


def hashes():
    result = {}
    for pattern in ('*.html', 'admin/**/*', 'assets/**/*', 'nginx.conf'):
        for path in SITE.glob(pattern):
            if path.is_file(): result[str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
    return dict(sorted(result.items()))


def fail_once(prefix):
    directory = pathlib.Path('/tmp/harness')
    directory.mkdir(parents=True, exist_ok=True)
    os.chmod(directory, 0o777)
    marker = directory / 'fail-once'
    marker.write_text(str(prefix))
    os.chmod(marker, 0o666)
    return str(marker)


def report():
    for name in containers('book-reviews-'):
        info = container(name)
        print(f"{name} {info['id'][:12]} {info['image']} {info['started']} running={info['running']}")
    print('HTTP 8000/api/reviews', http(8000, '/api/reviews'))
    print('HTTP 80/', http(80, '/', 'livrinhos.shrimpdev.com'))
    print('HTTP 80/api/reviews', http(80, '/api/reviews', 'livrinhos.shrimpdev.com'))
