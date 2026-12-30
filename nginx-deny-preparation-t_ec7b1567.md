# Preparação Nginx deny — t_ec7b1567

**Estado:** somente preparação; nada aplicado em produção. Host-alvo conhecido pelo histórico: `instance-20260610-1814` (`147.15.74.174`). Tentativa atual de acesso SSH read-only falhou com `Permission denied (publickey)` usando a identidade local indicada no projeto; portanto, não foi possível testar na rede Docker de produção.

## Arquivos
- `nginx.conf.proposed-t_ec7b1567`: configuração-alvo proposta (inclui upstream `book-reviews-backend`).
- `nginx.conf.pre-deny-t_ec7b1567.bak`: cópia byte a byte da configuração local preexistente para comparação/rollback. Não é backup atual da produção; há backup de produção prévio em `/home/ubuntu/backups/book-reviews/20261230T025537Z/production-site-config-and-exposed-files.tar.gz` no host.
- `nginx-deny-preparation-t_ec7b1567.diff`: diff local da config original para a proposta.

## Alteração proposta
1. Deny explícito para `/app/`, `.git`, `.env*`, compose YAML, Dockerfile, deploy/entrypoint, arquivos/configs Nginx e diretórios auxiliares (backups, docs, scripts, supabase, workspaces, QA/test artifacts/node_modules), mantendo o serviço estático e rotas permitidas.
2. Troca dos dois `proxy_pass` de `backend:8000` para `book-reviews-backend:8000`.

## Backup/rollback
A restauração futura no host só deve ocorrer após aprovação e backup do arquivo efetivamente instalado. Com backup timestampado no diretório da produção, rollback do arquivo+reload validado:

```sh
sudo cp -a /opt/book-reviews/nginx.conf.pre-deny-<timestamp>.bak /opt/book-reviews/nginx.conf && sudo docker exec book-reviews-web nginx -t && sudo docker exec book-reviews-web nginx -s reload
```

Se `nginx -t` falhar, não recarregar; restaurar backup e investigar. Nesta tarefa não houve reload, cópia ou edição no host.

## Allowlist, regressão e evidências (2026-12-30)
A configuração proposta usa allowlist de páginas/assets públicos explícitos; `/api/` continua proxyado. Não há fallback genérico para `/reviews/`: somente a rota exata `/reviews/` é pública. Qualquer outro caminho recebe 404, evitando exposição de arquivos futuros do repositório montado.

Executado `bash scripts/test-nginx-public-allowlist.sh` no host local `beelinkeq14`, sem acesso à rede Docker compartilhada: o harness cria e remove sua própria bridge network e backend fixture Nginx (`book-reviews-backend`) descartável; somente o proxy expõe porta em loopback e o repo é montado read-only. `nginx -t` passou. As 9 rotas públicas testadas retornaram 200 (`/`, `/index.html`, `/review.html`, `/login.html`, `/assets/app.js`, `/assets/style.css`, `/robots.txt`, `/sitemap.xml`, `/health`); `/api/reviews` retornou HTTP 200 e JSON array (0 registros) do fixture. Os 16 casos internos incluíram `/admin/`, `/api/admin/reviews.js`, `/prototipos/`, `/shots/`, `/.backup-t1708/`, `/.env`, `/docker-compose.yml`, `/nginx.conf`, `/app/`, `/docs/`, `/supabase/`, `/node_modules/`, `/package.json`, `/Makefile` e sentinela `/reviews/.internal-sentinel.txt`; todos retornaram 404. A rede e containers foram removidos pelo trap do script. Este teste comprova roteamento/API fixture, não funcionamento do backend de produção.

## Backup e rollback (pré-condição ainda bloqueada)
Backup de produção informado no histórico: `/home/ubuntu/backups/book-reviews/20261230T025537Z/production-site-config-and-exposed-files.tar.gz`. A validação read-only de existência, legibilidade e integridade no host não foi possível: SSH falhou com `Permission denied (publickey)`. O backup real permanece **não confirmado**; não promover/recarregar com base nesta proposta. O arquivo `.bak` local é apenas cópia comparativa e não substitui backup de produção.

Antes de qualquer rollout futuro, no host correto validar o arquivo de backup sem sobrescrevê-lo, checando existência/legibilidade e SHA-256 contra manifesto/fonte. Fazer snapshot novo com nome timestampado, sem reutilizar caminho existente, validar o backup da configuração ativa e registrar caminho/hash. Rollback somente após esse controle: restaurar o arquivo ativo do snapshot validado, executar `nginx -t`, e apenas se passar recarregar Nginx. Se o teste falhar, não recarregar. Nenhuma ação em produção/reload foi realizada nesta tarefa.

