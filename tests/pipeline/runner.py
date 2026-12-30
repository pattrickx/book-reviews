#!/usr/bin/env python3
"""Workflow YAML reader/executor core for the isolated pipeline harness."""
import os, pathlib, subprocess, sys, tempfile
import yaml
ROOT = pathlib.Path('/repo')
WORKFLOWS = ('deploy-back', 'rollback-back', 'deploy-front', 'rollback-front')

def workflow(name):
    path = ROOT / '.github/workflows' / (name + '.yml')
    if not path.is_file():
        raise RuntimeError(f'workflow ausente: {path.name}')
    # PyYAML's YAML 1.1 parser treats the unquoted `on` key as True.
    data = yaml.safe_load(path.read_text())
    jobs = data.get('jobs') or {}
    if len(jobs) != 1:
        raise RuntimeError(f'{path.name}: esperado exatamente um job')
    return next(iter(jobs.values()))

def run_workflow(name, inputs):
    job = workflow(name)
    env = os.environ.copy()
    env.update({'GITHUB_REPOSITORY':'livrinho/book-reviews','GITHUB_RUN_ID':'501','GITHUB_RUN_ATTEMPT':'1',
                'RUNNER_TEMP':'/tmp/runner','HOME':'/tmp/home'})
    pathlib.Path(env['RUNNER_TEMP']).mkdir(exist_ok=True)
    pathlib.Path(env['HOME']).mkdir(exist_ok=True)
    for key, value in (job.get('env') or {}).items():
        env[key] = substitute(value, inputs)
    rc = 0
    for step in job.get('steps', []):
        if 'uses' in step: continue
        cond = step.get('if', '')
        if cond:
            if cond not in ('${{ inputs.simulate }}', '${{ !inputs.simulate }}'):
                raise RuntimeError(f'if não suportado em {name}: {cond}')
            if (inputs.get('simulate', 'false').lower() == 'true') != (cond == '${{ inputs.simulate }}'): continue
        for key, value in (step.get('env') or {}).items(): env[key] = substitute(value, inputs)
        text = step.get('run')
        if not isinstance(text, str): continue
        with tempfile.NamedTemporaryFile('w', delete=False, dir='/tmp', prefix='step-') as f:
            f.write(text); script = f.name
        try:
            result = subprocess.run(['bash','-e',script], env=env, cwd='/tmp')
            rc = result.returncode
        finally: os.unlink(script)
        if rc: break
    return rc

def substitute(value, inputs):
    if not isinstance(value, str): return str(value)
    import re
    def repl(m):
        token = m.group(1).strip()
        if token.startswith('inputs.'):
            key=token[7:]
            if key not in inputs: raise RuntimeError(f'input desconhecido: {key}')
            return inputs[key]
        if token.startswith('secrets.'):
            key=token[8:]
            if key not in os.environ: raise RuntimeError(f'secret não configurado: {key}')
            return os.environ[key]
        if token == 'github.token': return 'fake-runtime-token'
        raise RuntimeError(f'expressão desconhecida: {token}')
    return re.sub(r'\$\{\{\s*(.*?)\s*\}\}', repl, value)

if __name__ == '__main__':
    selected = sys.argv[1:] or list(WORKFLOWS)
    unknown = set(selected)-set(WORKFLOWS)
    if unknown: raise SystemExit('cenário inválido: '+', '.join(sorted(unknown)))
    for name in selected:
        workflow(name)
    print('ERRO: ambiente de cenários não foi provisionado; nenhum workflow executado.', file=sys.stderr)
    raise SystemExit(2)
