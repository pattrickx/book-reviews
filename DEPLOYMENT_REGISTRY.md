# book-reviews — Deployment Registry

## V2 publicada via Actions — 2026-12-31T17:48:34.466015+00:00 (PR-1)

- SHA publicado: `f05bf9d52be37ffcda6897ccfd07d5a1a91d9a1d` (PR #26), conteúdo idêntico ao head aprovado `66d30dae795431daf694e8c3c6da19a5feb4dedd`; quatro pareceres APROVADO e dois required checks verdes antes do merge.
- Host SSH: instance-20260610-1814, ARM64, origem /opt/book-reviews, https://livrinhos.shrimpdev.com; preflight 185G livres, variáveis obrigatórias presentes. Nenhuma escrita manual, migração, mudança de banco, DNS, rede ou credenciais.
- Backend: imagem `book-reviews-backend:f05bf9d52be37ffcda6897ccfd07d5a1a91d9a1d`, ID local `sha256:507f7b8fba23aaddf6aec0eeef1357885b8d7fdae81147f71e813433b602308b`, StartedAt 2026-12-31T17:46:54.348035483Z. Web mantido `sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8`. Ambos healthy, zero restarts.
- Backend anterior preservado: `book-reviews-backend-previous-53011087831`, imagem existente `sha256:26b77b380e586d85c672492ff1fca42daff3c00d46a2286760465ad4cf1303f1`. Backup front v1 READY, 20 alvos, inventário exato e todos os hashes de cópias existentes verificados.
- `python3 ../evidencias/PR-1/verify.py`: exit 0, 19/19 públicos com Git = disco = HTTP público; nginx.conf Git = disco, nginx -t OK. Smoke 20/20 conforme esperado, somente GET; PATCH omitido. Zero ERROR/Traceback/5xx novos detectados desde o início do backend.
- Navegador anônimo: home abriu, lista renderizou review real, detalhe abriu; new.html redirecionou para login.html?next=%2Fadmin%2Freviews%2Fnew.html. Sem login real ou gravação. QA-3 fará a validação independente completa. Rollback real não executado em site saudável.
- Este PR é somente registro; não publicar seu SHA.

### Runs (todos success no SHA publicado)

- [53010643549](https://github.com/pattrickx/book-reviews/actions/runs/53010643549)
- [53010643660](https://github.com/pattrickx/book-reviews/actions/runs/53010643660)
- [53011003672](https://github.com/pattrickx/book-reviews/actions/runs/53011003672)
- [53011039793](https://github.com/pattrickx/book-reviews/actions/runs/53011039793)
- [53011087831](https://github.com/pattrickx/book-reviews/actions/runs/53011087831)
- [53011216167](https://github.com/pattrickx/book-reviews/actions/runs/53011216167)

### Rollback: front primeiro, depois back

```bash
gh workflow run rollback-front.yml -R pattrickx/book-reviews --ref main -f backup=/opt/book-reviews-backup-f05bf9d52be37ffcda6897ccfd07d5a1a91d9a1d-53011216167 -f simulate=false
gh workflow run rollback-back.yml -R pattrickx/book-reviews --ref main -f container=book-reviews-backend-previous-53011087831 -f simulate=false
```

Aguardar cada run; conferir health, rotas e logs. Não repetir às cegas.

### Arquivos conferidos

| Arquivo | URL (200) ou configuração | SHA-256 Git/disco/público |
|---|---|---|
| `admin/reviews/edit.html` | /admin/reviews/edit.html?5dfdb59d93b2 | `5dfdb59d93b209089aa2fb819b07cc35f43ba12559b321f6bc8259bbc2af40d9` |
| `admin/reviews/new.html` | /admin/reviews/new.html?25dfb61d38f1 | `25dfb61d38f1706d22b1baba6e0650b5506e47adda81bb38c4227851fcff9fe9` |
| `assets/app.js` | /assets/app.js?aa6d82b1e30d | `aa6d82b1e30d766bea7e4cb207ce4e1f1dc59f2a90dfb7e257cfd14c645a3b50` |
| `assets/comum.css` | /assets/comum.css?9e8a7ca4ee29 | `9e8a7ca4ee29249ccbdf6b6c1e5b4222b179bcc61757112f1507bc32a3b11590` |
| `assets/comum.js` | /assets/comum.js?21bded27754b | `21bded27754bc58ff7bce442bead5fdce0d5797f1602482b625deff3d4e6ae8f` |
| `assets/favicon.svg` | /assets/favicon.svg?30f0337ea163 | `30f0337ea1634912bcb58df62101fc71bb422fb75dcee8edba385cc03ac848b0` |
| `assets/og-default.png` | /assets/og-default.png?b9fdda996865 | `b9fdda9968656d37d07545a293616284a90ee1ac701288cccaf560fb7d558f7f` |
| `assets/review-editor.css` | /assets/review-editor.css?17f796913514 | `17f796913514b9cbd4092262bcd0c1a46e39ee0e4c3ade112e5bb59745ee947f` |
| `assets/review-editor.js` | /assets/review-editor.js?328117df7151 | `328117df71516a4673710284d59b333cf43dbcac5814d70788726d63c56f2caa` |
| `assets/review-meta.js` | /assets/review-meta.js?dab3edcec1c2 | `dab3edcec1c2d55d873ce93f67f19f67e0cdfbd7d2236296d0a06f01bfaf849a` |
| `assets/reviews-list.css` | /assets/reviews-list.css?53c24f19d2f1 | `53c24f19d2f12b3725715f9f50975709d5b69a6fb0842a125580973bc1d53e74` |
| `assets/reviews-list.js` | /assets/reviews-list.js?c8a798ca144a | `c8a798ca144a3b02fcb53ed93822593601abf4f7b691ef315bfb8ed0367323ad` |
| `assets/seo.js` | /assets/seo.js?1bb4662168c5 | `1bb4662168c593ec949aad3b6ea37a3aaab16bd21537534b2134d2eaf7b0b9ce` |
| `assets/sitemap.xml` | /sitemap.xml?87a60aff4419 | `87a60aff4419150b821d0419539b80ac38af1b9dc9ca480d38885ef2f42f225b` |
| `assets/style.css` | /assets/style.css?3b354df1d11e | `3b354df1d11efdf6b85a9b4761a3a15efca3390771b60e113f1e1d4d125605b2` |
| `index.html` | /?9476894242fc | `9476894242fcd92801cfef5f5e7e144e29cc03adeafd57bc8ded149e17f6e2e3` |
| `login.html` | /login.html?51b1385535d0 | `51b1385535d0bd4daa52d1d76d060693167463b43593cd785dcbcb74fafc4d6c` |
| `nginx.conf` | Somente disco; não servido | `faa7bc517383a50567fa86063c4bbc3578edd283f2c692abf1882fc69a1de5e1` |
| `review.html` | /review.html?a898d10723c6 | `a898d10723c648ccd758fee42bc1b41a38427a422d48defbd0a4f4d94e782e6c` |
| `reviews.html` | /reviews?4330557fc7d6 | `4330557fc7d6cecb3f56eff6c043c5de487f9220eb7880c8050066969d964e20` |


## Release via GitHub Actions — 2026-12-31 UTC (t_08bc2f81)

- SHA **publicado**: `d6f6a7c40fddaecdaa5dcb67300177e9b3673b37` (merge PR #24). Este PR de documentação não é a versão publicada.
- Gates: recibo nativo positivo em t_e88c6cd2 no head d866966b99b443b8f1da7c7b3d91408e086b7852; QA t_f479c321 e Segurança t_c5ab5430 APROVADO no merge; liberação PM às 04:27 UTC.
- Host confirmado por SSH: `instance-20260610-1814`, VPS `147.15.74.174`, ARM64; origem `/opt/book-reviews`, Host `livrinhos.shrimpdev.com`. Disco antes: 185G livres.
- Backend: [run 52901605425](https://github.com/pattrickx/book-reviews/actions/runs/52901605425) success; imagem `book-reviews-backend:d6f6a7c40fddaecdaa5dcb67300177e9b3673b37`, ID/digest local `sha256:26b77b380e586d85c672492ff1fca42daff3c00d46a2286760465ad4cf1303f1`, StartedAt `2026-12-31T04:29:50.399772746Z`, healthy, 0 restarts.
- Front: [run 52901742585](https://github.com/pattrickx/book-reviews/actions/runs/52901742585) success; 13/13 arquivos do manifesto iguais ao Git na origem; HTML e assets (URLs com e sem query do HTML) iguais também no domínio público, HTTP 200. `nginx.conf` conferido no disco, não publicado por HTTP.
- Web mantido: `sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8`, StartedAt `2026-12-24T19:13:14.786140862Z`, healthy, 0 restarts. Front usa bind mount, não nova imagem nginx.
- Verificação independente: `/health` 200 em 8000; `/api/reviews` 200 com book_author em todos os items; `/api/auth/session` 401. Na origem e público: `/`, `/login.html`, `/review.html`, `/admin/reviews/new.html` e reviews 200, sessão 401. `nginx -t` OK; zero linhas ERROR/Traceback/Exception ou severidades nginx error/crit/alert/emerg desde 04:29:50 UTC.
- Segredos: somente presença de SESSION_SECRET/ADMIN_PASSWORD_HASH conferida; Actions usa VPS_HOST/VPS_SSH_KEY. Nenhum valor registrado, credencial/banco/DNS/rede alterado.
- Reversão backend: container preservado `book-reviews-backend-previous-52901605425`, imagem existente `sha256:a98e3f7c5a5d1ebe9d154924c716bb9bab7bce75d1acfcd7b421d975d8745992` (SHA anterior 63a3e28178681380dc38dde1009a99dd1d765af2). Seu status health armazenado aparece unhealthy enquanto parado; não foi iniciado como teste.
- Reversão front: `/opt/book-reviews-backup-d6f6a7c40fddaecdaa5dcb67300177e9b3673b37-52901742585`, READY v1 total=13, manifesto SHA-256 `b09e2f5dcbebf2df851c49759e4dd1bcd70cbae6af0611518ad365038a13256e`; 13 existing, inventário idêntico ao artefato, cada cópia conferida pelo hash do manifesto.
- Rollback real não executado em site saudável; cobertura pela suíte DIND 23/23 e simulações aprovadas 52896998166/52897104201. Simulações precedentes não usaram este novo backup v1. QA pós-produção t_46395519 valida o SHA publicado, não o commit desta documentação.

### Comandos de reversão (somente DevOps, em necessidade real)

```bash
gh workflow run rollback-back.yml -R pattrickx/book-reviews --ref main -f container=book-reviews-backend-previous-52901605425 -f simulate=false
gh workflow run rollback-front.yml -R pattrickx/book-reviews --ref main -f backup=/opt/book-reviews-backup-d6f6a7c40fddaecdaa5dcb67300177e9b3673b37-52901742585 -f simulate=false
```

Aguardar conclusão do run e conferir recuperação, health, rotas e hashes. Nunca copiar à mão, alterar permissões ou usar backup legado parcial. Não repetir deploy/rollback às cegas.

### Manifesto publicado

Todos os hashes abaixo são SHA-256: esperado no Git = disco da origem = HTTP da origem = HTTP público, salvo nginx.conf (somente Git/disco). HTTP 200 nas URLs listadas. URLs de assets com query correspondem exatamente às referências do HTML.

| Path | URL exata | SHA-256 esperado/servido |
|---|---|---|
| `admin/reviews/new.html` | https://livrinhos.shrimpdev.com/admin/reviews/new.html | `af9c23a245328fc21a16883fbcfb777926de47561e699ff98826bc52742a124c` |
| `assets/admin.js` | https://livrinhos.shrimpdev.com/assets/admin.js | `ab020ee43b978df0891b371678befa3528b304241f5b3bd3acc5313b5f6ba59f` |
| `assets/admin.js` | https://livrinhos.shrimpdev.com/assets/admin.js?ab020ee43b97 | `ab020ee43b978df0891b371678befa3528b304241f5b3bd3acc5313b5f6ba59f` |
| `assets/app.js` | https://livrinhos.shrimpdev.com/assets/app.js | `816d4fc1999b31ef5d614e04ab920e5e48588db65afb4cee12f8dbc75d1c71a5` |
| `assets/app.js` | https://livrinhos.shrimpdev.com/assets/app.js?816d4fc1999b | `816d4fc1999b31ef5d614e04ab920e5e48588db65afb4cee12f8dbc75d1c71a5` |
| `assets/data.js` | https://livrinhos.shrimpdev.com/assets/data.js | `56b4dc0787be1582163f96181f552ea956470a6bd8a080f7871602c7d16c3eb5` |
| `assets/data.js` | https://livrinhos.shrimpdev.com/assets/data.js?56b4dc0787be | `56b4dc0787be1582163f96181f552ea956470a6bd8a080f7871602c7d16c3eb5` |
| `assets/favicon.svg` | https://livrinhos.shrimpdev.com/assets/favicon.svg | `30f0337ea1634912bcb58df62101fc71bb422fb75dcee8edba385cc03ac848b0` |
| `assets/favicon.svg` | https://livrinhos.shrimpdev.com/assets/favicon.svg?30f0337ea163 | `30f0337ea1634912bcb58df62101fc71bb422fb75dcee8edba385cc03ac848b0` |
| `assets/og-default.png` | https://livrinhos.shrimpdev.com/assets/og-default.png | `b9fdda9968656d37d07545a293616284a90ee1ac701288cccaf560fb7d558f7f` |
| `assets/review-meta.js` | https://livrinhos.shrimpdev.com/assets/review-meta.js | `69cc78c99eb08c4d96233315fd0c0d68f934a150e3626987057d027a3bfab741` |
| `assets/review-meta.js` | https://livrinhos.shrimpdev.com/assets/review-meta.js?69cc78c99eb0 | `69cc78c99eb08c4d96233315fd0c0d68f934a150e3626987057d027a3bfab741` |
| `assets/seo.js` | https://livrinhos.shrimpdev.com/assets/seo.js | `1bb4662168c593ec949aad3b6ea37a3aaab16bd21537534b2134d2eaf7b0b9ce` |
| `assets/seo.js` | https://livrinhos.shrimpdev.com/assets/seo.js?1bb4662168c5 | `1bb4662168c593ec949aad3b6ea37a3aaab16bd21537534b2134d2eaf7b0b9ce` |
| `assets/style.css` | https://livrinhos.shrimpdev.com/assets/style.css | `26ff5a1e37c769750abdeb3960527323db7212fc8167f68c87c7b8c615e6c320` |
| `assets/style.css` | https://livrinhos.shrimpdev.com/assets/style.css?26ff5a1e37c7 | `26ff5a1e37c769750abdeb3960527323db7212fc8167f68c87c7b8c615e6c320` |
| `index.html` | https://livrinhos.shrimpdev.com/ | `6f3758118aa061262c704c74161eadd152c1479372af7a9b745cfb0a13248503` |
| `login.html` | https://livrinhos.shrimpdev.com/login.html | `8d4899dd4fd313bf3356b6c1dbd4ad7e65231bcedc130b28b2509fa6efcb4f79` |
| `nginx.conf` | não servido (configuração) | `4d56c4314b2b934a4992030e79dea2424ef259d617e3b7713daf538f00a1e853` |
| `review.html` | https://livrinhos.shrimpdev.com/review.html | `455c953c82817f9d1b259154f33f137911e85c1481e4339e63ce87ff67224735` |

## Histórico anterior (não representa o estado atual)

## SEO indexável em produção (2026-12-28, t_fe88fd7b — decisão Patrick)
- **Commit:** `eb7f7dc` (repo `/home/hermes/projects`, pathspec `shrimpdev/book-reviews/`: robots.txt, sitemap.xml, nginx.conf, docker-entrypoint.sh, ci_smoke.sh).
- **O que subiu:** VPS 147.15.74.174, `/opt/book-reviews/` — `nginx.conf`, `robots.txt`, `sitemap.xml`, `docker-entrypoint.sh`, `ci_smoke.sh` (scp), depois `docker exec book-reviews-web nginx -s reload` (container web = bind mount do diretório; sem rebuild de imagem).
- **Estado publicado:** `robots.txt` = `User-agent: *` / `Allow: /` / `Sitemap: https://livrinhos.shrimpdev.com/sitemap.xml` (200); `sitemap.xml` 200 XML só com `https://livrinhos.shrimpdev.com/`; `/sitemap-book-reviews.xml` 404 (location explícito no nginx.conf + entrypoint HTTPS).
- **Verificado (curl produção, 2026-12-28):** robots 200 Allow+Sitemap; sitemap 200 XML loc próprio; sitemap-book-reviews 404; `book-reviews.shrimpdev.com` não resolve (DNS removido).
- **Testes:** `test-generate-seo` PASS; `ci_smoke` 26 passed / 0 failed (PASS).
- **Reversão:** `git revert eb7f7dc` + re-publicar os 5 arquivos anteriores (ou reverter só o `location = /sitemap-book-reviews.xml { return 404; }` do nginx.conf/entrypoint) e `nginx -s reload` no container web.

## Homologation image (build, NOT deployed)
- **Task:** t_6a946e67 (maxmem t_775e7470 + DELETE /api/books/{asin} t_e2d0ced5)
- **Image:** `book-reviews-backend:hml-028b62c0` (built on this host, devops-specialist)
- **Digest:** `sha256:0644063971b31548fef1da327336daeac27892a6f5606568e93a296edd951e96`
- **Source:** working tree on top of commit `f95789d` (changes uncommitted; tag suffix = sha256 of app/*.py, excluding tests)
- **Verified:** build OK; in image `auth.py` has `_SCRYPT_MAXMEM = 128 MiB`; `api/routers/books.py` has `@router.delete` for ASIN.
- **Not verified:** runtime healthcheck and pytest inside the image; deploy to homologation (VPS 147.15.74.174) not done.
- **Previous homologation image (rollback target):** `book-reviews-backend:hml-6260bcf9`
- **Production:** untouched.

## Last Local Build
- **Image:** `book-reviews-backend:latest`
- **Digest:** `sha256:b4a944c478de636821ce025ee2722dfdfed5cbd3ea634bea4018cb241ee7d4ac`
- **Build Date:** 2026-12-27
- **Dockerfile:** `app/Dockerfile.fastapi`
- **Compose File:** `docker-compose.yml`
- **Compose Project Name:** `book-reviews`

## Environment Variables (from .env, chmod 600)

The following sensitive variables are stored in `.env` (permissions 600, never committed):

- `SESSION_SECRET` — used by FastAPI for signed cookies
- `ADMIN_PASSWORD_HASH` — hashed password for admin access
- `DOMAIN` — `livrinhos.shrimpdev.com`
- `CERTBOT_EMAIL` — `admin@shrimpdev.com`
- `CERTBOT_STAGING` — `0` (production)
- `SUPABASE_URL` — Supabase project URL
- `SUPABASE_ANON_KEY` — Supabase anonymous key
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key

## Services

### Backend (FastAPI)
- **Port:** `8000` (host: `8000`)
- **Health:** `/health` endpoint
- **Environment:** See `.env` for all variables
- **Image:** `book-reviews-backend:latest` (`sha256:b4a944c478de636821ce025ee2722dfdfed5cbd3ea634bea4018cb241ee7d4ac`)

### Web (Nginx)

- **Ports:** `80`/`443` (host)
- **Document Root:** `/usr/share/nginx/html`
- **Config:** `nginx.conf` mounted ro, zones in `conf.d/00-zones.conf`
- **Certbot:** webroot mode, `CERTBOT_STAGING` controlled

## Deployment Commands

### Local Build & Run

```bash
docker compose build
docker compose up -d
```

### VPS Deployment

```bash
# Requires SSH key and .env on VPS
./deploy.sh vps
```

### Validation

```bash
./validate.sh https://livrinhos.shrimpdev.com
```

## Rollback
```bash
# Rollback to previous VPS image (66f3b268e84f)
ssh -i ~/projects/credentials/patrick_vps/ssh-key-2026-06-09.key ubuntu@147.15.74.174 "cd /opt/book-reviews && docker compose down && docker compose up -d"

# Or rollback to local known-good image
docker compose down
docker compose up -d
```

## Phase 2 Integration

When backend API is added:

1. Add `backend` service to `docker-compose.yml`
2. Update `nginx.conf` with `/api/` proxy to backend
3. Add Supabase env vars to `.env`
4. Update `editor.html` JS to call real `/api/affiliate/extract` and `/api/auth/login`
5. Implement draft persistence in Supabase
6. Add database migration volume/init for Supabase schema

## Homologação (2026-12-28, t_2b379a74)
- **Host:** VPS 147.15.74.174 (instance-20260610-1814), usuário ubuntu, acesso só via 127.0.0.1 (túnel SSH). Produção pública NÃO alterada.
- **Snapshot:** hml_snapshot.tgz sha256 6260bcf976246951... (81 arquivos, sem .env). Diretório na VPS: ~/book-reviews-hml.
- **Commit:** não criado. A pasta book-reviews está não rastreada no repo ~/projects; falta a lista de 38 arquivos do QA.
- **Imagem hml:** book-reviews-backend:hml-6260bcf9 (sha256:6abdccd63ba693dec3ef50c87f3538556dd244c4fb093c69b46d3819010ff54e).
- **Containers:** book-reviews-backend-hml (127.0.0.1:8090, healthy), book-reviews-web-hml (127.0.0.1:8091, nginx; /api/ -> backend). Rede: hml-net. Env: /opt/book-reviews/.env (lido por --env-file, não copiado).
- **Rollback da homologação:** parar e remover os containers book-reviews-web-hml e book-reviews-backend-hml, depois a rede hml-net. Produção não muda.
- **Rollback de produção (não aplicado):** imagem fcbc4c609b39 (book-reviews-backend:latest, em execução).
- **Verificado:** /health 200 (8090); rotas 200 (/, /review.html, /editor.html, /login.html, /assets/app.js, /assets/style.css, /robots.txt, /sitemap.xml, /health); link de 705 chars aceito no schema e 2105 rejeitado (no container).
- **Não verificado:** 409 de duplicata e sitemap nos dois domínios, por exigirem sessão/Supabase; reteste t_7b401db5.