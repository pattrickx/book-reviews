#!/usr/bin/env python3
"""Executor for workflows inside the isolated DIND harness."""
import contextlib, io, os, pathlib, re, secrets, subprocess, sys, tempfile, time
ROOT=pathlib.Path('/repo'); SCENARIOS={1:'deploy-front ok',2:'deploy-front frontbad',3:'deploy-front then rollback-front',4:'rollback-front invalid paths',5:'deploy-back ok',6:'deploy-back back80',7:'deploy-back then rollback-back',8:'rollback-back invalid names',9:'deploy-back fail rename rollback',10:'deploy-back fail run',11:'noci deploy front/back',12:'front unreadable-target guard and unrelated legacy file',13:'front rollback after post-write failure'}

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
  env=os.environ.copy(); env.update(HOME=str(home),RUNNER_TEMP=str(temp),GITHUB_REPOSITORY='fixture/book-reviews',GITHUB_RUN_ID=f'{int(time.time())}{secrets.token_hex(4)}',VPS_HOST='147.15.74.174',VPS_SSH_KEY='fake-key',PATH='/harness/shims:'+env.get('PATH',''))
  env.update({k:subst(v,inputs) for k,v in (job.get('env') or {}).items()}); out=[]
  for s in job.get('steps',[]):
   if s.get('uses'): continue
   cond=s.get('if','')
   if 'inputs.simulate' in cond and ((inputs.get('simulate')=='true') != ('!' not in cond)): continue
   if not s.get('run'): continue
   e=env.copy(); e.update({k:subst(v,inputs) for k,v in (s.get('env') or {}).items()})
   p=subprocess.run(['bash','-e','-c',s['run']],cwd=wd,env=e,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=240)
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
   if n in (1,2,3,4,11,12,13): vps.reset(shas); before=vps.hashes()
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
    legacy=pathlib.Path('/opt/book-reviews/legacy-opaque.bin'); legacy.write_bytes(b'leave intact'); legacy.chmod(0)
    rc,out=wf('deploy-front',sha=shas['ok'],simulate='false'); check(rc==0,'arquivo legado ilegível bloqueou deploy'); check(legacy.read_bytes()==b'leave intact' and legacy.stat().st_mode & 0o777==0,'arquivo legado foi alterado'); legacy.chmod(0o644)
    target=pathlib.Path('/opt/book-reviews/assets/app.js'); target.chmod(0); before_target=vps.hashes()
    rc,o=wf('deploy-front',sha=shas['ok'],simulate='false'); out+=o; check(rc!=0 and 'Alvo preexistente ilegível' in o and vps.hashes()==before_target,'alvo ilegível não foi recusado antes de alterações'); target.chmod(0o644)
    invalid=pathlib.Path('/opt/book-reviews-backup-invalid'); invalid.mkdir(); (invalid/'files').mkdir(); (invalid/'manifest').write_text('existing\tnginx.conf\n')
    before_rollback=vps.hashes(); rc,o=wf('rollback-front',backup=str(invalid),simulate='false'); out+=o; check(rc!=0 and 'Backup parcial/inválido: nginx.conf' in o and vps.hashes()==before_rollback,'backup parcial aceito ou alterou docroot')
   elif n==13:
    vps.fail_once('exec book-reviews-web nginx -s reload'); rc,out=wf('deploy-front',sha=shas['ok'],simulate='false'); check(rc!=0 and 'restaurando backup automático' in out and vps.hashes()==before and vps.http(80,'/')==200,'falha real pós-escrita não restaurou integralmente')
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
