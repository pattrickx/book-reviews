# book-reviews — Deployment Registry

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