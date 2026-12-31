#!/usr/bin/env python3
"""Executor for workflows inside the isolated DIND harness."""
import contextlib, io, os, pathlib, re, secrets, subprocess, sys, tempfile, time
ROOT=pathlib.Path('/repo'); SCENARIOS={1:'deploy-front ok',2:'deploy-front frontbad',3:'deploy-front then rollback-front',4:'rollback-front invalid paths',5:'deploy-back ok',6:'deploy-back back80',7:'deploy-back then rollback-back',8:'rollback-back invalid names',9:'deploy-back fail rename rollback',10:'deploy-back fail run',11:'noci deploy front/back',12:'front unreadable-target guard and unrelated legacy file',13:'front rollback after post-write failure',14:'front backup-copy failure has no site writes or reload',15:'front rollback rejects invalid v1 backups before site changes',16:'front historical backup simulation integrity and real refusal',17:'front non-directory parent refuses before READY and mode parity',18:'same SHA/run ID preserves immutable backup',19:'candidate inventory restricts all writes and restore',20:'manual rollback trusted completeness rejects coherent reduction',21:'inaccessible ancestor nonprivileged preflight and absent positive',22:'backup enumeration read errors fail closed with intact controls',23:'manifest projection and trusted read errors fail closed'}

def workflow(name):
 import yaml
 data=yaml.safe_load((ROOT/'.github/workflows'/(name+'.yml')).read_text())
 return next(iter(data['jobs'].values()))
def subst(v,inputs):
 if not isinstance(v,str): return str(v)
 def r(m):
  x=m.group(1).strip()
  if x.startswith('inputs.'): return str(inputs[x[7:]])
  if x.startswith('secrets.'):
   return {'secrets.VPS_HOST':'147.15.74.174','secrets.VPS_SSH_KEY':'fake-key'}.get(x,'fake-secret')
  if x=='github.token': return 'fake-runtime-token'
  raise RuntimeError('expressão desconhecida: '+x)
 return re.sub(r'\$\{\{\s*(.*?)\s*\}\}',r,v)
def run_workflow(name,inputs):
 import fixture
 job=workflow(name)
 with tempfile.TemporaryDirectory() as td:
  wd=pathlib.Path(td)/'repo'; fixture.clone(wd); home=pathlib.Path(td)/'home'; temp=pathlib.Path(td)/'temp'; home.mkdir(); temp.mkdir()
  env=os.environ.copy(); env.update(HOME=str(home),RUNNER_TEMP=str(temp),GITHUB_REPOSITORY='fixture/book-reviews',GITHUB_RUN_ID=inputs.get('_run_id') or f'{int(time.time())}{secrets.token_hex(4)}',VPS_HOST='147.15.74.174',VPS_SSH_KEY='fake-key',PATH='/harness/shims:'+env.get('PATH',''))
  env['GITHUB_ENV']=str(pathlib.Path(td)/'github-env')
  env.update({k:subst(v,inputs) for k,v in (job.get('env') or {}).items()}); out=[]
  for s in job.get('steps',[]):
   if s.get('uses'): continue
   cond=s.get('if','')
   if 'inputs.simulate' in cond and ((inputs.get('simulate')=='true') != ('!' not in cond)): continue
   if not s.get('run'): continue
   e=env.copy(); e.update({k:subst(v,inputs) for k,v in (s.get('env') or {}).items()})
   p=subprocess.run(['bash','-e','-c',s['run']],cwd=wd,env=e,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=240)
   if pathlib.Path(env['GITHUB_ENV']).exists():
    env.update(line.split('=',1) for line in pathlib.Path(env['GITHUB_ENV']).read_text().splitlines())
   if s.get('name')=='Prepare trusted original commit inventory' and inputs.get('_missing_source'): env['TRUSTED_INVENTORY']=''
   out.append('## '+s.get('name','step')+'\n'+p.stdout)
   if p.returncode: return p.returncode,''.join(out)
  return 0,''.join(out)
def check(x,msg):
 if not x: raise AssertionError(msg)
def main():
 import fixture,vps
 selected=[int(x) for x in sys.argv[1:]] or list(SCENARIOS)
 if any(x not in SCENARIOS for x in selected): raise SystemExit('cenário inválido')
 shas=fixture.build_repo(); passed=[]
 def wf(name,**kw):
  rc,o=run_workflow(name,kw); print(f'  {name}: exit {rc}'); return rc,o
 for n in selected:
  title=SCENARIOS[n]; print(f'\n=== {n}: {title} ==='); out=''; ok=False
  try:
   if n in (1,2,3,4,11,12,13,14,15,16,17,18,19,20,21,22,23): vps.reset(shas); before=vps.hashes()
   if n==1:
    rc,out=wf('deploy-front',sha=shas['ok'],simulate='false'); check(rc==0,'deploy front falhou'); check('release-ok' in pathlib.Path('/opt/book-reviews/index.html').read_text(),'release-ok ausente'); backups=list(pathlib.Path('/opt').glob('book-reviews-backup-*')); check(backups,'backup ausente'); check((backups[-1]/'files/nginx.conf').is_file() and 'new\tassets/release-extra.txt' in (backups[-1]/'manifest').read_text(),'nginx.conf ou novo alvo ausente no backup'); check(vps.http(80,'/')==200,'HTTP 80')
   elif n==2:
    rc,out=wf('deploy-front',sha=shas['frontbad'],simulate='false'); check(rc!=0 and vps.hashes()==before and vps.http(80,'/')==200,'frontbad não isolado/restaurado')
   elif n==3:
    rc,out=wf('deploy-front',sha=shas['ok'],simulate='false'); check(rc==0,'deploy front falhou'); b=sorted(pathlib.Path('/opt').glob('book-reviews-backup-*'))[-1]; check(pathlib.Path('/opt/book-reviews/assets/release-extra.txt').is_file(),'novo alvo ausente'); r,o=wf('rollback-front',backup=str(b),simulate='false'); out+=o; check(r==0 and vps.hashes()==before and not pathlib.Path('/opt/book-reviews/assets/release-extra.txt').exists(),'rollback front não restaurou/removou novo alvo')
   elif n==4:
    for b in ('/etc/x','/opt/book-reviews-backup-inexistente'):
     rc,o=wf('rollback-front',backup=b,simulate='false'); out+=o; check(rc!=0 and vps.hashes()==before,'caminho inválido aceito')
   elif n in (5,6,7,9,10):
    vps.reset(shas); old=vps.container('book-reviews-backend')
    if n==10:vps.fail_once('run -d --name book-reviews-backend')
    sha=shas['back80'] if n==6 else shas['ok']; rc,out=wf('deploy-back',sha=sha,simulate='false'); cur=vps.container('book-reviews-backend')
    if n==5:
     prev=vps.containers('book-reviews-backend-previous-'); check(rc==0 and cur['id']!=old['id'] and sha in cur['image'],'deploy backend incorreto'); check(any(vps.container(x)['id']==old['id'] and not vps.container(x)['running'] for x in prev),'previous ausente'); check(vps.http(8000,'/api/reviews')==200 and vps.http(8000,'/api/auth/session')==401 and vps.http(80,'/api/reviews','livrinhos.shrimpdev.com')==200 and vps.http(80,'/api/auth/session','livrinhos.shrimpdev.com')==401,'HTTP pós deploy'); check(not list(pathlib.Path('/tmp').glob('back-*')),'temporários back')
    elif n==6: check(rc!=0 and cur['id']==old['id'] and cur['running'] and vps.containers('book-reviews-backend-failed-') and 'restaurado e saudável' in out,'auto rollback inválido'); check(vps.http(8000,'/api/reviews')==200 and vps.http(8000,'/api/auth/session')==401 and vps.http(80,'/api/reviews','livrinhos.shrimpdev.com')==200,'HTTP após falha')
    elif n in (7,9):
     check(rc==0,'deploy backend falhou'); prev=vps.containers('book-reviews-backend-previous-')[0]
     if n==9:
      current_before=vps.container('book-reviews-backend'); vps.fail_once(f'rename {prev} book-reviews-backend'); r,o=wf('rollback-back',container=prev,simulate='false'); out+=o; cur=vps.container('book-reviews-backend'); check(r!=0 and cur['id']==current_before['id'] and cur['running'] and prev in vps.containers('book-reviews-backend-previous-'),'falha rename no rollback não recuperada'); check(not pathlib.Path('/tmp/harness/fail-once').exists(),'marcador não consumido'); check(vps.http(8000,'/api/reviews')==200 and vps.http(80,'/api/reviews','livrinhos.shrimpdev.com')==200,'HTTP pós falha rollback')
     else:
      r,o=wf('rollback-back',container=prev,simulate='false'); out+=o; check(r==0 and vps.container('book-reviews-backend')['id']==old['id'] and any(vps.container(x)['id']!=old['id'] for x in vps.containers('book-reviews-backend-failed-')),'rollback backend incorreto'); check(vps.http(8000,'/api/reviews')==200 and vps.http(80,'/api/reviews','livrinhos.shrimpdev.com')==200,'HTTP rollback')
    else: check(rc!=0 and cur['id']==old['id'] and cur['running'] and vps.http(8000,'/api/reviews')==200 and vps.http(80,'/api/reviews','livrinhos.shrimpdev.com')==200 and not pathlib.Path('/tmp/harness/fail-once').exists(),'falha injetada não recuperada')
   elif n==8:
    vps.reset(shas); old=vps.container('book-reviews-backend')
    for val in ('qualquer-coisa','book-reviews-backend-previous-999'):
     rc,o=wf('rollback-back',container=val,simulate='false'); out+=o; cur=vps.container('book-reviews-backend'); check(rc!=0 and cur['id']==old['id'] and cur['started']==old['started'],'rollback inválido alterou estado')
   elif n==11:
    old=vps.container('book-reviews-backend'); rc,out=wf('deploy-front',sha=shas['noci'],simulate='false'); check(rc!=0 and 'CI sem sucesso' in out and vps.hashes()==before,'CI front não bloqueou'); rc,o=wf('deploy-back',sha=shas['noci'],simulate='false'); out+=o; cur=vps.container('book-reviews-backend'); check(rc!=0 and 'CI sem sucesso' in o and cur['id']==old['id'] and cur['started']==old['started'],'CI back não bloqueou')
   elif n==12:
    legacy=pathlib.Path('/opt/book-reviews/assets/legacy-opaque.bin'); legacy.write_bytes(b'leave intact'); legacy.chmod(0)
    rc,out=wf('deploy-front',sha=shas['ok'],simulate='false'); check(rc==0,'arquivo legado ilegível bloqueou deploy'); check(legacy.read_bytes()==b'leave intact' and legacy.stat().st_mode & 0o777==0,'arquivo legado foi alterado'); legacy.chmod(0o644)
    target=pathlib.Path('/opt/book-reviews/assets/app.js'); target.chmod(0); before_target=vps.hashes()
    rc,o=wf('deploy-front',sha=shas['ok'],simulate='false'); out+=o; check(rc!=0 and 'Alvo preexistente ilegível' in o and vps.hashes()==before_target,'alvo ilegível não foi recusado antes de alterações'); target.chmod(0o644)
    invalid=pathlib.Path('/opt/book-reviews-backup-invalid'); invalid.mkdir(); (invalid/'files').mkdir(); (invalid/'manifest').write_text('existing\tnginx.conf\n')
    before_rollback=vps.hashes(); rc,o=wf('rollback-front',backup=str(invalid),simulate='false'); out+=o; check(rc!=0 and 'Backup inválido' in o and vps.hashes()==before_rollback,'backup parcial aceito ou alterou docroot')
   elif n==13:
    harness_dir=pathlib.Path('/tmp/harness'); harness_dir.mkdir(parents=True,exist_ok=True); harness_dir.chmod(0o777)
    ops=pathlib.Path('/tmp/harness/docker-operations'); ops.write_text(''); ops.chmod(0o666); (pathlib.Path('/tmp/harness/record-docker-operations')).write_text('1')
    site_ops=pathlib.Path('/tmp/harness/site-operations'); site_ops.write_text(''); site_ops.chmod(0o666); (pathlib.Path('/tmp/harness/record-site-operations')).write_text('1')
    vps.fail_once('exec book-reviews-web nginx -s reload'); rc,out=wf('deploy-front',sha=shas['ok'],simulate='false'); check(rc!=0 and 'validando backup antes do restore automático' in out and vps.hashes()==before and vps.http(80,'/')==200,'falha real pós-escrita não restaurou integralmente'); check(any('nginx -s reload' in x for x in ops.read_text().splitlines()) and any(x.startswith('install ') or x.startswith('cat ') for x in site_ops.read_text().splitlines()),'controle positivo: operações de site/reload não registradas')
   elif n==14:
    # Fail the second backup copy; first copy is observable, docroot and nginx remain untouched.
    harness_dir=pathlib.Path('/tmp/harness'); harness_dir.mkdir(parents=True,exist_ok=True); harness_dir.chmod(0o777)
    marker=pathlib.Path('/tmp/harness/fail-copy-second'); marker.write_text('1'); marker.chmod(0o666)
    record=pathlib.Path('/tmp/harness/record-backup-copies'); record.write_text('1'); record.chmod(0o666)
    (pathlib.Path('/tmp/harness/copy-count')).unlink(missing_ok=True)
    (pathlib.Path('/tmp/harness/copy-success')).unlink(missing_ok=True)
    (pathlib.Path('/tmp/harness/docker-operations')).unlink(missing_ok=True)
    docker_operations=pathlib.Path('/tmp/harness/docker-operations'); docker_operations.write_text(''); docker_operations.chmod(0o666); (pathlib.Path('/tmp/harness/record-docker-operations')).write_text('1')
    site_operations=pathlib.Path('/tmp/harness/site-operations'); site_operations.write_text(''); site_operations.chmod(0o666); (pathlib.Path('/tmp/harness/record-site-operations')).write_text('1')
    old_web=vps.container('book-reviews-web')
    rc,out=wf('deploy-front',sha=shas['ok'],simulate='false')
    copies=pathlib.Path('/tmp/harness/copy-count').read_text().strip()
    check(rc!=0 and 'injected second backup copy failure' in out and copies=='2','falha da segunda cópia não foi injetada')
    successful=pathlib.Path('/tmp/harness/copy-success').read_text().splitlines()
    backups=sorted(pathlib.Path('/opt').glob('book-reviews-backup-*'))
    copied_dest=pathlib.Path(successful[0].split()[-1]) if successful else pathlib.Path('/nonexistent')
    check(len(successful)==1 and backups and copied_dest.is_file() and backups[-1] in copied_dest.parents,f'primeira cópia não observada; log={successful!r}; backups={[str(b) for b in backups]!r}')
    operations_path=pathlib.Path('/tmp/harness/docker-operations')
    check(operations_path.is_file(),'log de operações Docker ausente')
    operations=operations_path.read_text().splitlines()
    check(not any('nginx -s reload' in op for op in operations),'houve chamada de reload após falha do backup')
    check(site_operations.read_text()=='','houve comando de escrita na docroot após falha do backup')
    check(vps.hashes()==before,'falha no backup escreveu na docroot')
   elif n==15:
    import hashlib
    harness_dir=pathlib.Path('/tmp/harness'); harness_dir.mkdir(parents=True,exist_ok=True); harness_dir.chmod(0o777)
    ops=pathlib.Path('/tmp/harness/docker-operations'); ops.write_text(''); ops.chmod(0o666); (pathlib.Path('/tmp/harness/record-docker-operations')).write_text('1')
    siteops=pathlib.Path('/tmp/harness/site-operations'); siteops.write_text(''); siteops.chmod(0o666); (pathlib.Path('/tmp/harness/record-site-operations')).write_text('1')
    for variant in ('missing-ready','empty-manifest','truncated-manifest','corrupt-copy'):
     rc,o=wf('deploy-front',sha=shas['ok'],simulate='false'); out+=o; check(rc==0,'falha preparando backup v1')
     backup=sorted(pathlib.Path('/opt').glob('book-reviews-backup-*'))[-1]
     if variant=='missing-ready': (backup/'READY').unlink()
     elif variant=='empty-manifest': (backup/'manifest').write_text('');
     elif variant=='truncated-manifest':
      (backup/'manifest').write_text('existing\tnginx.conf\n'); digest=hashlib.sha256((backup/'manifest').read_bytes()).hexdigest(); (backup/'READY').write_text(f'version=1\ntotal=1\nmanifest_sha256={digest}\n')
     else:
      entry=next(line.split('\t') for line in (backup/'manifest').read_text().splitlines() if line.startswith('existing\t')); target=backup/'files'/entry[1]; target.write_bytes(target.read_bytes()+b'corrupt')
     before_invalid=vps.hashes()
     for simulate in ('true','false'):
      ops.write_text(''); siteops.write_text('')
      r,o=wf('rollback-front',backup=str(backup),simulate=simulate); out+=o
      reason=('READY' if variant=='missing-ready' else 'manifest' if variant in ('empty-manifest','truncated-manifest') else 'cópia')
      check(r!=0 and reason.lower() in o.lower() and vps.hashes()==before_invalid and ops.read_text()=='' and siteops.read_text()=='',f'{variant}/{simulate}: aceito, sem motivo claro ou alterou docroot/reload')
   elif n==16:
    import hashlib
    backup=pathlib.Path('/opt/book-reviews-release-backup-625213d0-20261230T130316Z')
    shutil=__import__('shutil'); shutil.rmtree(backup,ignore_errors=True); (backup/'files').mkdir(parents=True)
    files={'index.html':b'legacy index','nginx.conf':b'legacy nginx','robots.txt':b'User-agent: *\n'}
    for rel,data in files.items():
     dest=backup/'files'/rel; dest.parent.mkdir(parents=True,exist_ok=True); dest.write_bytes(data)
    sums=''.join(f'{hashlib.sha256(data).hexdigest()}  ./{rel}\n' for rel,data in sorted(files.items()))
    (backup/'SHA256SUMS').write_text(sums); (backup/'deployment-metadata.txt').write_text('legacy fixture\n')
    harness_dir=pathlib.Path('/tmp/harness'); harness_dir.mkdir(parents=True,exist_ok=True); harness_dir.chmod(0o777)
    ops=pathlib.Path('/tmp/harness/docker-operations'); ops.write_text(''); ops.chmod(0o666); (harness_dir/'record-docker-operations').write_text('1')
    siteops=pathlib.Path('/tmp/harness/site-operations'); siteops.write_text(''); siteops.chmod(0o666); (harness_dir/'record-site-operations').write_text('1')
    checksums=harness_dir/'legacy-checksums'; checksums.write_text(''); checksums.chmod(0o666); (harness_dir/'record-legacy-checksums').write_text('1')
    before_legacy=vps.hashes(); rc,out=wf('rollback-front',backup=str(backup),simulate='true'); check(rc==0 and 'LEGADO: simulação somente leitura' in out and 'SHA256SUMS conferidos' in out and vps.hashes()==before_legacy,'legacy simulation failed or mutated site')
    check(len(checksums.read_text().splitlines())==1 and ops.read_text()=='' and siteops.read_text()=='','valid legacy must verify checksums exactly once without site operations')
    print('  legacy intact: checksum checks=1; site writes=0; reloads=0')
    checksums.write_text('')
    # Benign extra inventory entry must fail before any checksum verification.
    extra=backup/'files/assets/unlisted.txt'; extra.parent.mkdir(); extra.write_text('benign inventory mismatch')
    rc_inventory,out_inventory=wf('rollback-front',backup=str(backup),simulate='true'); out+=out_inventory
    check(rc_inventory!=0 and 'Cobertura/arquivos extras' in out_inventory and checksums.read_text()=='' and ops.read_text()=='' and siteops.read_text()=='' and vps.hashes()==before_legacy,'invalid inventory verified checksums or wrote/reloaded')
    print('  legacy inventory mismatch: refused; checksum checks=0; site writes=0; reloads=0')
    extra.unlink(); extra.parent.rmdir()
    rc_real,out_real=wf('rollback-front',backup=str(backup),simulate='false'); out+=out_real; check(rc_real!=0 and ('somente em simulação' in out_real or 'Backup inválido' in out_real) and vps.hashes()==before_legacy and checksums.read_text()=='' and ops.read_text()=='' and siteops.read_text()=='','legacy real restore was not refused before operations')
    (backup/'files/nginx.conf').write_bytes(b'corrupt'); rc_bad,out_bad=wf('rollback-front',backup=str(backup),simulate='true'); out+=out_bad; check(rc_bad!=0 and 'Integridade do backup legado inválida' in out_bad and vps.hashes()==before_legacy and len(checksums.read_text().splitlines())==1,'corrupt legacy simulation accepted or changed site')
    check(ops.read_text()=='' and siteops.read_text()=='','legacy wrote/reloaded')
    (harness_dir/'record-legacy-checksums').unlink()
   elif n==17:
    import hashlib
    definitions=[]
    for name in ('deploy-front','rollback-front'):
     text=(ROOT/'.github/workflows'/f'{name}.yml').read_text()
     definitions.extend(re.findall(r'          validate_v1\(\) \{\n.*?^          \}\n',text,re.M|re.S))
    check(len(definitions)==3 and len(set(definitions))==1,'v1 preflight definitions diverge')
    harness_dir=pathlib.Path('/tmp/harness'); harness_dir.mkdir(parents=True,exist_ok=True); harness_dir.chmod(0o777)
    ops=harness_dir/'docker-operations'; ops.write_text(''); ops.chmod(0o666); (harness_dir/'record-docker-operations').write_text('1')
    siteops=harness_dir/'site-operations'; siteops.write_text(''); siteops.chmod(0o666); (harness_dir/'record-site-operations').write_text('1')
    parent=pathlib.Path('/opt/book-reviews/admin'); __import__('shutil').rmtree(parent,ignore_errors=True); parent.write_text('not a directory')
    before_parent=vps.hashes()
    rc,out=wf('deploy-front',sha=shas['ok'],simulate='false')
    check(rc!=0 and 'Pai' in out and not list(pathlib.Path('/opt').glob('book-reviews-backup-*/READY')) and ops.read_text()=='' and siteops.read_text()=='' and vps.hashes()==before_parent,'deploy parent accepted or wrote/armed')
    backup=pathlib.Path('/opt/book-reviews-backup-parent'); (backup/'files').mkdir(parents=True)
    manifest='new\tadmin/new.html\t-\n'; (backup/'manifest').write_text(manifest); (backup/'READY').write_text(f'version=1\ntotal=1\nmanifest_sha256={hashlib.sha256(manifest.encode()).hexdigest()}\n')
    for simulate in ('true','false'):
     rc,o=wf('rollback-front',backup=str(backup),simulate=simulate); out+=o
     check(rc!=0 and 'não diretório em pai' in o and ops.read_text()=='' and siteops.read_text()=='' and vps.hashes()==before_parent,'rollback mode parity failed')
   elif n==18:
    def snapshot(b): return {str(p.relative_to(b)):p.read_bytes() for p in b.rglob('*') if p.is_file()}
    rc,out=wf('deploy-front',sha=shas['ok'],simulate='false',_run_id='immutable1'); check(rc==0,'controle inicial falhou')
    backup=pathlib.Path('/opt')/f"book-reviews-backup-{shas['ok']}-immutable1"; saved=snapshot(backup)
    for injected in (False,True):
     if injected:
      marker=pathlib.Path('/tmp/harness/fail-copy-second'); marker.write_text('1'); marker.chmod(0o666)
     current=vps.hashes(); rc,o=wf('deploy-front',sha=shas['ok'],simulate='false',_run_id='immutable1'); out+=o
     check(rc!=0 and 'Backup já existe' in o and snapshot(backup)==saved and vps.hashes()==current,'rerun modificou ponto anterior/site')
     if injected: marker.unlink(missing_ok=True)
    print('  same SHA/run ID: original files/manifest/READY byte-identical; reruns refused, including injected failure')
   elif n==19:
    import shutil
    raw=fixture.run('git','--git-dir=/srv/origin.git','ls-tree','-r','--name-only',shas['ok'])
    candidates=sorted(p for p in raw.splitlines() if p=='nginx.conf' or ('/' not in p and p.endswith('.html')) or p.startswith(('assets/','admin/')))
    excluded=[p for p in raw.splitlines() if p.endswith('.html') and p not in candidates]
    check(excluded,'fixtures/prototypes ausentes')
    excluded.append('assets/legacy-not-versioned.txt'); saved={}
    for rel in excluded:
     p=pathlib.Path('/opt/book-reviews')/rel; p.parent.mkdir(parents=True,exist_ok=True); p.write_bytes(b'untouched outside candidate'); saved[rel]=p.read_bytes()
    baseline=vps.hashes(); rc,out=wf('deploy-front',sha=shas['ok'],simulate='false'); check(rc==0,'deploy scope failed')
    b=sorted(pathlib.Path('/opt').glob('book-reviews-backup-*'))[-1]
    check([line.split('\t')[1] for line in (b/'manifest').read_text().splitlines()]==candidates,'candidate/backup inventory mismatch')
    check(all((pathlib.Path('/opt/book-reviews')/p).read_bytes()==v for p,v in saved.items()),'out-of-scope write')
    rc,o=wf('rollback-front',backup=str(b),simulate='false'); out+=o
    check(rc==0 and vps.hashes()==baseline and all((pathlib.Path('/opt/book-reviews')/p).read_bytes()==v for p,v in saved.items()) and not pathlib.Path('/opt/book-reviews/assets/release-extra.txt').exists(),'out-of-scope restore/delete')
    print(f'  candidate inventory={len(candidates)}; untouched excluded={len(excluded)}; write/backup/restore parity')
   elif n==20:
    import hashlib
    h=pathlib.Path('/tmp/harness'); h.mkdir(exist_ok=True); h.chmod(0o777)
    ops=h/'docker-operations'; siteops=h/'site-operations'
    for p in (ops,siteops): p.write_text(''); p.chmod(0o666)
    (h/'record-docker-operations').write_text('1'); (h/'record-site-operations').write_text('1')
    rc,out=wf('deploy-front',sha=shas['ok'],simulate='false'); check(rc==0,'initial deploy failed')
    b=sorted(pathlib.Path('/opt').glob('book-reviews-backup-*'))[-1]; current=vps.hashes()
    for simulate in ('true','false'):
     ops.write_text(''); siteops.write_text(''); rc,o=wf('rollback-front',backup=str(b),simulate=simulate,_missing_source=True); out+=o
     check(rc!=0 and 'Fonte confiável' in o and ops.read_text()=='' and siteops.read_text()=='' and vps.hashes()==current,'missing source accepted/wrote/reloaded')
    manifest=(b/'manifest').read_text(); ready=(b/'READY').read_text()
    lines=manifest.splitlines(True); entry=next(l for l in lines if l.startswith('existing\t')); rel=entry.split('\t')[1]; p=b/'files'/rel; data=p.read_bytes(); p.unlink()
    reduced=''.join(l for l in lines if l!=entry); (b/'manifest').write_text(reduced); (b/'READY').write_text(f'version=1\ntotal={len(lines)-1}\nmanifest_sha256={hashlib.sha256(reduced.encode()).hexdigest()}\n')
    for simulate in ('true','false'):
     ops.write_text(''); siteops.write_text(''); rc,o=wf('rollback-front',backup=str(b),simulate=simulate); out+=o
     check(rc!=0 and 'não corresponde ao artefato' in o and ops.read_text()=='' and siteops.read_text()=='' and vps.hashes()==current,'coherent reduced inventory accepted/wrote/reloaded')
    p.write_bytes(data); (b/'manifest').write_text(manifest); (b/'READY').write_text(ready)
    ops.write_text(''); siteops.write_text(''); rc,o=wf('rollback-front',backup=str(b),simulate='false'); out+=o
    check(rc==0 and vps.hashes()==before and 'nginx -s reload' in ops.read_text() and siteops.read_text()!='','intact positive control failed')
    print('  missing/reduced trusted inventory: refused; writes=0 reloads=0; intact positive restores and reloads')
   elif n==21:
    import shutil
    h=pathlib.Path('/tmp/harness'); h.mkdir(exist_ok=True); h.chmod(0o777)
    ops=h/'docker-operations'; siteops=h/'site-operations'
    for p in (ops,siteops): p.write_text(''); p.chmod(0o666)
    (h/'record-docker-operations').write_text('1'); (h/'record-site-operations').write_text('1')
    parent=pathlib.Path('/opt/book-reviews/assets'); parent.chmod(0o600)
    probe=subprocess.run(['sudo','-u','ubuntu','bash','-c','test "$(id -u)" -ne 0 && test -d /opt/book-reviews/assets && ! test -x /opt/book-reviews/assets && ! test -e /opt/book-reviews/assets/app.js'],capture_output=True)
    check(probe.returncode==0,'nonprivileged inaccessible-parent fixture invalid')
    rc,out=wf('deploy-front',sha=shas['ok'],simulate='false')
    check(rc!=0 and 'Pai' in out and not list(pathlib.Path('/opt').glob('book-reviews-backup-*')) and ops.read_text()=='' and siteops.read_text()=='' and vps.hashes()==before,'inaccessible deploy mutated/created backup')
    print('  ubuntu uid!=0; existing parent lacks traversal; deploy refused; backups/READY=0 writes=0 reloads=0')
    parent.chmod(0o755)
    rc,o=wf('deploy-front',sha=shas['ok'],simulate='false'); out+=o; check(rc==0,'genuinely absent target positive deploy failed')
    b=sorted(pathlib.Path('/opt').glob('book-reviews-backup-*'))[-1]
    check('new\tassets/release-extra.txt\t-' in (b/'manifest').read_text(),'absent target not classified new')
    saved={str(p.relative_to(b)):p.read_bytes() for p in b.rglob('*') if p.is_file()}; current=vps.hashes()
    parent.chmod(0o600)
    for simulate in ('true','false'):
     ops.write_text(''); siteops.write_text(''); rc,o=wf('rollback-front',backup=str(b),simulate=simulate); out+=o
     check(rc!=0 and 'em pai' in o and ops.read_text()=='' and siteops.read_text()=='' and vps.hashes()==current,'manual inaccessible restore mutated/reloaded')
    text=(ROOT/'.github/workflows/deploy-front.yml').read_text()
    validator=re.search(r'          validate_v1\(\) \{\n.*?^          \}\n',text,re.M|re.S).group()
    recovery=re.search(r'          rollback\(\) \{\n.*?^          \}\n',text,re.M|re.S).group()
    stage=pathlib.Path('/tmp/ancestor-stage'); stage.mkdir(exist_ok=True); stage.chmod(0o777)
    targets=pathlib.Path(str(stage)+'-targets'); targets.write_text('\n'.join(line.split('\t')[1] for line in (b/'manifest').read_text().splitlines())+'\n')
    script=f'set -euo pipefail\nroot=/opt/book-reviews\nbackup={b}\nstage={stage}\nrollback_armed=1\n'+validator+recovery+'trap rollback EXIT\nexit 1\n'
    ops.write_text(''); siteops.write_text('')
    p=subprocess.run(['sudo','-u','ubuntu','env','PATH=/harness/shims:'+os.environ['PATH'],'bash','-c',script],capture_output=True,text=True); out+=p.stdout+p.stderr
    check(p.returncode!=0 and 'restore automático recusado' in p.stderr and siteops.read_text()=='' and ops.read_text()=='' and vps.hashes()==current,'automatic restore preflight mutated/reloaded')
    check(saved=={str(p.relative_to(b)):p.read_bytes() for p in b.rglob('*') if p.is_file()},'backup changed during refusals')
    parent.chmod(0o755); ops.write_text(''); siteops.write_text('')
    rc,o=wf('rollback-front',backup=str(b),simulate='false'); out+=o
    check(rc==0 and vps.hashes()==before and siteops.read_text()!='' and 'nginx -s reload' in ops.read_text(),'positive restore instrumentation failed')
    print('  manual simulate/restore and automatic restore refused: writes=0 reloads=0 backup byte-identical; absent-target positive deploy/restore succeeds')
   elif n==22:
    h=pathlib.Path('/tmp/harness'); h.mkdir(exist_ok=True); h.chmod(0o777)
    ops=h/'docker-operations'; siteops=h/'site-operations'
    for p in (ops,siteops): p.write_text(''); p.chmod(0o666)
    (h/'record-docker-operations').write_text('1'); (h/'record-site-operations').write_text('1')
    marker=h/'fail-backup-enumeration'; counter=h/'enumeration-count'
    def arm(k):
     marker.write_text(str(k)); marker.chmod(0o666); counter.write_text('0'); counter.chmod(0o666); ops.write_text(''); siteops.write_text('')
    def refused(rc,o,current):
     check(rc!=0 and 'injected backup enumeration read error' in o and 'Enumeração' in o and vps.hashes()==current and ops.read_text()=='' and siteops.read_text()=='','read error accepted or wrote/reloaded')
    for k in (1,2,3,4):
     arm(k); rc,o=wf('deploy-front',sha=shas['ok'],simulate='false'); out+=o
     refused(rc,o,before)
     check(not list(pathlib.Path('/opt').glob('book-reviews-backup-*/READY')),'READY published after read error')
    marker.unlink(); rc,o=wf('deploy-front',sha=shas['ok'],simulate='false'); out+=o; check(rc==0,'intact deploy control failed')
    b=sorted(pathlib.Path('/opt').glob('book-reviews-backup-*/READY'))[-1].parent; current=vps.hashes()
    saved={str(p.relative_to(b)):p.read_bytes() for p in b.rglob('*') if p.is_file()}
    for simulate in ('true','false'):
     for k in (1,2):
      arm(k); rc,o=wf('rollback-front',backup=str(b),simulate=simulate); out+=o; refused(rc,o,current)
    text=(ROOT/'.github/workflows/deploy-front.yml').read_text()
    validator=re.search(r'          validate_v1\(\) \{\n.*?^          \}\n',text,re.M|re.S).group()
    recovery=re.search(r'          rollback\(\) \{\n.*?^          \}\n',text,re.M|re.S).group()
    stage=pathlib.Path('/tmp/enumeration-stage'); stage.mkdir(exist_ok=True); stage.chmod(0o777)
    pathlib.Path(str(stage)+'-targets').write_text('\n'.join(line.split('\t')[1] for line in (b/'manifest').read_text().splitlines())+'\n')
    script=f'set -euo pipefail\nroot=/opt/book-reviews\nbackup={b}\nstage={stage}\nrollback_armed=1\n'+validator+recovery+'trap rollback EXIT\nexit 1\n'
    for k in (1,2):
     arm(k); stage.mkdir(exist_ok=True); stage.chmod(0o777)
     p=subprocess.run(['sudo','-u','ubuntu','env','PATH=/harness/shims:'+os.environ['PATH'],'bash','-c',script],capture_output=True,text=True)
     o=p.stdout+p.stderr; out+=o; refused(p.returncode,o,current)
     check('restore automático recusado' in o,'automatic refusal absent')
    check(saved=={str(p.relative_to(b)):p.read_bytes() for p in b.rglob('*') if p.is_file()},'read refusal changed backup')
    marker.unlink(); ops.write_text(''); siteops.write_text(''); rc,o=wf('rollback-front',backup=str(b),simulate='false'); out+=o
    check(rc==0 and vps.hashes()==before and siteops.read_text()!='' and 'nginx -s reload' in ops.read_text(),'intact restore control failed')
    print('  matching partial enumeration errors: 4 deploy + 4 manual + 2 automatic refusals; READY=0 before deploy; writes=0 reloads=0; intact controls succeed')
   elif n==23:
    h=pathlib.Path('/tmp/harness'); h.mkdir(exist_ok=True); h.chmod(0o777)
    ops=h/'docker-operations'; siteops=h/'site-operations'
    for p in (ops,siteops): p.write_text(''); p.chmod(0o666)
    (h/'record-docker-operations').write_text('1'); (h/'record-site-operations').write_text('1')
    marker=h/'fail-manifest-projection'; counter=h/'projection-count'
    def arm(k):
     marker.write_text(str(k)); marker.chmod(0o666); counter.write_text('0'); counter.chmod(0o666); ops.write_text(''); siteops.write_text('')
    def refused(rc,o,current):
     check(rc!=0 and ('injected manifest projection read error' in o or 'injected trusted source read error' in o)  and vps.hashes()==current and ops.read_text()=='' and siteops.read_text()=='','read error accepted or wrote/reloaded')
    for k in (1,2):
     arm(k); rc,o=wf('deploy-front',sha=shas['ok'],simulate='false'); out+=o
     refused(rc,o,before)
     if k==2: check('Projeção do manifesto falhou' in o,'validator projection status not checked')
     check(not list(pathlib.Path('/opt').glob('book-reviews-backup-*/READY')),'READY published after read error')
    marker.unlink(); marker=h/'fail-trusted-read'; counter=h/'trusted-count'
    for k in (1,):
     arm(k); rc,o=wf('deploy-front',sha=shas['ok'],simulate='false'); out+=o; refused(rc,o,before)
     check(not list(pathlib.Path('/opt').glob('book-reviews-backup-*/READY')),'READY published after trusted read error')
    marker.unlink(); marker=h/'fail-manifest-projection'; counter=h/'projection-count'
    rc,o=wf('deploy-front',sha=shas['ok'],simulate='false'); out+=o; check(rc==0,'intact deploy control failed')
    b=sorted(pathlib.Path('/opt').glob('book-reviews-backup-*/READY'))[-1].parent; current=vps.hashes()
    saved={str(p.relative_to(b)):p.read_bytes() for p in b.rglob('*') if p.is_file()}
    for simulate in ('true','false'):
     for k in (1,):
      arm(k); rc,o=wf('rollback-front',backup=str(b),simulate=simulate); out+=o; refused(rc,o,current)
    text=(ROOT/'.github/workflows/deploy-front.yml').read_text()
    validator=re.search(r'          validate_v1\(\) \{\n.*?^          \}\n',text,re.M|re.S).group()
    recovery=re.search(r'          rollback\(\) \{\n.*?^          \}\n',text,re.M|re.S).group()
    stage=pathlib.Path('/tmp/enumeration-stage'); stage.mkdir(exist_ok=True); stage.chmod(0o777)
    pathlib.Path(str(stage)+'-targets').write_text('\n'.join(line.split('\t')[1] for line in (b/'manifest').read_text().splitlines())+'\n')
    script=f'set -euo pipefail\nroot=/opt/book-reviews\nbackup={b}\nstage={stage}\nrollback_armed=1\n'+validator+recovery+'trap rollback EXIT\nexit 1\n'
    for k in (1,):
     arm(k); stage.mkdir(exist_ok=True); stage.chmod(0o777)
     p=subprocess.run(['sudo','-u','ubuntu','env','PATH=/harness/shims:'+os.environ['PATH'],'bash','-c',script],capture_output=True,text=True)
     o=p.stdout+p.stderr; out+=o; refused(p.returncode,o,current)
     check('restore automático recusado' in o,'automatic refusal absent')
    marker.unlink(); marker=h/'fail-trusted-read'; counter=h/'trusted-count'
    arm(1); stage.mkdir(exist_ok=True); stage.chmod(0o777)
    p=subprocess.run(['sudo','-u','ubuntu','env','PATH=/harness/shims:'+os.environ['PATH'],'bash','-c',script],capture_output=True,text=True)
    o=p.stdout+p.stderr; out+=o; refused(p.returncode,o,current)
    check('restore automático recusado' in o,'trusted read automatic refusal absent')
    for name in ('deploy-front','rollback-front'):
     validators=re.findall(r'          validate_v1\(\) \{\n.*?^          \}\n',(ROOT/'.github/workflows'/(name+'.yml')).read_text(),re.M|re.S)
     for v in validators:
      arm(1)
      direct=f'set -euo pipefail\nroot=/opt/book-reviews\nsource={b}\nartifact_targets={stage}-targets\n'+v+'validate_v1 || exit 74\n'
      p=subprocess.run(['sudo','-u','ubuntu','env','PATH=/harness/shims:'+os.environ['PATH'],'bash','-c',direct],capture_output=True,text=True)
      o=p.stdout+p.stderr; out+=o; refused(p.returncode,o,current)
    check(saved=={str(p.relative_to(b)):p.read_bytes() for p in b.rglob('*') if p.is_file()},'read refusal changed backup')
    marker.unlink(); ops.write_text(''); siteops.write_text(''); rc,o=wf('rollback-front',backup=str(b),simulate='false'); out+=o
    check(rc==0 and vps.hashes()==before and siteops.read_text()!='' and 'nginx -s reload' in ops.read_text(),'intact restore control failed')
    print('  matching-output exit 74: cut/cat 3 deploy, cut 2 manual + automatic, cat automatic + 3 validators refuse; READY=0 before deploy; writes=0 reloads=0; backup intact; controls succeed')
   ok=True; msg='PASS'
  except Exception as e: msg=f'FAIL: {e}'
  report=io.StringIO()
  with contextlib.redirect_stdout(report): vps.report()
  print(report.getvalue().rstrip()); print(msg)
  if not ok and out: print(out)
  passed.append((n,ok))
 req=[x for x in passed if x[0]<=8]; extra=[x for x in passed if x[0]>8]
 print(f"Obrigatórios: {sum(v for _,v in req)}/8; extras: {sum(v for _,v in extra)}/{len(extra)}")
 raise SystemExit(0 if all(v for _,v in passed) else 1)
if __name__=='__main__': main()