# CI/CD do Livrinho (proposta — aguarda aprovação)

## Princípios
- Só o `main` fica em produção. Nada é publicado sem os testes verdes.
- QA-especialista aprova o commit exato antes do deploy (o gate de produção continua no chat).
- Deploy só pelo workflow no GitHub Actions (runner no VPS), nunca manual.
- Rollback pelo workflow, com backup automático. Sem migração destrutiva sem aprovação.

## Arquitetura
1. **push em `main`** → workflow CI.
   - Lint/compilação, `pytest app/tests`, build da imagem do backend, smoke do front com Playwright (360/390/768/1280), checagem de hashes e de que nenhum segredo vai para o repo/servido.
   - Aprovado só com tudo verde.
2. **deploy** → job depois do CI, em ambiente protegido `production`.
   - SSH no VPS (`147.15.74.174`) com chave de deploy guardada como secret do GitHub.
   - O VPS já tem acesso ao GitHub; o workflow faz `git fetch` do commit exato, `docker build` do backend com a imagem versionada pelo SHA, copia os 11 arquivos estáticos (assets antes, HTML por último) e o `nginx.conf`/compose para `/opt/book-reviews`, faz `nginx -t` + reload e recria o backend.
   - Health: `/health` 200, `/api/reviews` com `book_author`, `/api/auth/session` 401, os 4 HTML 200. Se algo falhar, o workflow volta ao SHA anterior e avisa.
3. **rollback** → workflow manual (dispensa `workflow_dispatch` + input do SHA anterior). Usa o backup do deploy e o container anterior.

## O que precisa existir antes
- `.github/workflows/ci.yml` e `deploy.yml` (o pipeline).
- Secret do GitHub: `VPS_SSH_KEY` (chave de deploy, restrita ao host) e `VPS_HOST`.
- Instalar o runner do GitHub no VPS (se usar runner hospedado, é só SSH; se usar self-hosted, instalar o serviço). Recomendo runner hospedado no início para não manter serviço novo.
- Registrar o commit de deploy e o hash no `DEPLOYMENT_REGISTRY.md` no fim de cada deploy.
- Corrigir, antes do primeiro pipeline:
  - `docker-compose.yml` do repo está diferente do que roda na VPS (rede/ports/volumes) e o `deploy.sh` aponta para outro IP; o repo precisa do layout que roda.
  - O `nginx.conf` do repo não é o endurecido da VPS (allowlist, `proxy_pass http://backend`, headers). Alinhar.
  - `.env` da VPS com `SESSION_SECRET`/`ADMIN_PASSWORD_HASH` como variáveis (hoje são literais no compose — credencial).
  - A imagem do backend na VPS não vem do repo (`hml-t2ddaf8b3`); o pipeline deve construir/buildar a versão aprovada.

## O que preciso de você para aprovar
1. Runner: **hospedado no GitHub** (mais simples) ou **self-hosted no VPS** (mais controle, mais manutenção)?
2. A chave de deploy no GitHub: criar chave nova (precisa que você autorize criar/rever) ou reusar a `gabriella_vps`?
3. Deploy do front e back no mesmo workflow, ou separado (back mais lento, front mais rápido)?
4. Aprovado = você diz que o plano está ok; a partir daí eu abro os cards de execução.
