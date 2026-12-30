# book-reviews — Deployment Notes

## CI/CD implementation record (2026-12-30)
- Front deploy and rollback workflows merged: PRs [#5](https://github.com/pattrickx/book-reviews/pull/5), [#6](https://github.com/pattrickx/book-reviews/pull/6), [#7](https://github.com/pattrickx/book-reviews/pull/7), [#8](https://github.com/pattrickx/book-reviews/pull/8). Final workflow changes are in main; front/back CI passed on the PRs and main pushes.
- Production was **not deployed**. `simulate=true` succeeded: [deploy simulation](https://github.com/pattrickx/book-reviews/actions/runs/52773694782) and [rollback simulation](https://github.com/pattrickx/book-reviews/actions/runs/52773952042).
- Invalid SHA was rejected before SSH: [run](https://github.com/pattrickx/book-reviews/actions/runs/52773823711).
- VPS frontend file hashes were identical before/after simulations (126 files; `.env` excluded). Rollback simulation validated the archived backup at `/opt/book-reviews-release-backup-625213d0-20261230T130316Z`.
- Details: `.github/workflows/deploy-front.yml` and `.github/workflows/rollback-front.yml`; deploy concurrency group is `producao`. Production deployment remains gated on separate security and QA approvals.

## Architecture Decision Records

### ADR-001: Static Site with Nginx (No Backend in MVP)
**Date:** 2026-12-23  
**Status:** Accepted  
**Context:** The book-reviews MVP is a static/SSG site with client-side JavaScript. No backend API is required for the initial launch — the Amazon extraction and admin review creation will be added in Phase 2.  
**Decision:** Deploy as a pure static site served by Nginx in Docker. No application server, no database, no backend container.  
**Consequences:** Simpler deployment, lower resource usage, no API surface to secure. Phase 2 will add a backend service (FastAPI/Node) with Supabase integration.

### ADR-002: Let's Encrypt via Certbot (Webroot Mode)
**Date:** 2026-12-23  
**Status:** Accepted  
**Context:** Need automated HTTPS for book-reviews.shrimpdev.com on VPS.  
**Decision:** Use certbot in webroot mode (`--webroot -w /var/www/certbot`) with nginx serving ACME challenges. Certificate renewal via daily cron.  
**Consequences:** No need for Cloudflare DNS API credentials. Works with any DNS provider as long as A record points to VPS. Staging mode available for testing (`CERTBOT_STAGING=1`).

### ADR-003: No localStorage for Drafts in MVP
**Date:** 2026-12-23  
**Status:** Accepted  
**Context:** The prototype used localStorage for editor drafts (`livrinho-editor-draft`).  
**Decision:** Remove localStorage persistence in MVP. Drafts live only in memory (lost on page reload/close).  
**Rationale:** 
- MVP has no backend to persist drafts server-side
- localStorage creates privacy/compliance concerns (client-side data storage)
- Simpler implementation, no risk of stale/corrupt drafts
- Phase 2 (with Supabase backend) will implement proper draft persistence

### ADR-004: Environment Variables via .env (Not in Image)
**Date:** 2026-12-23  
**Status:** Accepted  
**Context:** Domain, email, and certbot staging flag are deployment-specific.  
**Decision:** Use docker-compose `.env` file on VPS (chmod 600). Never bake secrets into Docker image.  
**Variables:**
- `DOMAIN` — Target domain (book-reviews.shrimpdev.com)
- `CERTBOT_EMAIL` — Let's Encrypt registration email
- `CERTBOT_STAGING` — 1 for staging, 0 for production

### ADR-005: Docker Compose on VPS (No CI/CD Pipeline Yet)
**Date:** 2026-12-23  
**Status:** Accepted  
**Context:** Need simple, reproducible deployment to Oracle Cloud VPS (aarch64).  
**Decision:** Build locally, rsync to VPS, `docker compose up -d` on VPS. No GitHub Actions, no GHCR.  
**Consequences:** 
- Single-command deploy via `./deploy.sh vps`
- Local build ensures same image runs locally and on VPS
- Phase 2 can add CI/CD when team/review process exists

### ADR-006: Security Hardening (Nginx + Container)
**Date:** 2026-12-23  
**Status:** Accepted  
**Decision:** 
- Nginx: rate limiting, security headers, bad bot blocking, hidden version
- Container: read-only rootfs, dropped capabilities, no-new-privileges, tmpfs for writable dirs
- Health checks on `/health` endpoint
- Resource limits (256MB RAM, 0.5 CPU)

---

## Deployment Checklist

### Pre-deployment (Local)
- [ ] Copy `.env.example` to `.env` and fill values
- [ ] Verify `DOMAIN` DNS A record points to VPS IP (163.176.214.179)
- [ ] Test local build: `./deploy.sh local`
- [ ] Verify all pages load locally

### VPS Preparation (One-time)
- [ ] SSH key access configured (`ssh -i key ubuntu@163.176.214.179`)
- [ ] Docker + Docker Compose installed on VPS
- [ ] UFW allows 80/443: `sudo ufw allow 80/tcp && sudo ufw allow 443/tcp`
- [ ] Directory `/opt/book-reviews` exists and owned by ubuntu

### Deployment
- [ ] Run `./deploy.sh vps`
- [ ] Verify health: `curl https://book-reviews.shrimpdev.com/health`
- [ ] Run validation: `./validate.sh https://book-reviews.shrimpdev.com`

### Post-deployment Validation (All Must Pass)
- [ ] Node.js environment check
- [ ] DNS resolution (A record)
- [ ] HTTPS accessible, HTTP redirects to HTTPS
- [ ] All pages return HTTP 200: `/`, `/review.html?book=the-girls`, `/editor.html`, `/login.html`
- [ ] Static assets load: `app.js`, `style.css`, `data.js`
- [ ] SSL certificate valid, matches domain, TLS 1.2+
- [ ] Security headers present (CSP, X-Frame-Options, etc.)
- [ ] Content validation (carousel, grid, affiliate rel=sponsored, forms)
- [ ] Response time < 5s, gzip enabled
- [ ] Viewport meta tag for responsive design

---

## Rollback Procedure

```bash
# On VPS
cd /opt/book-reviews
docker compose down
# Restore previous image tag if using tags, or rebuild from known-good commit
docker compose up -d
```

---

## Phase 2 Integration Points (Documented for Future)

When backend is added:
1. Add `backend` service to `docker-compose.yml`
2. Update `nginx.conf` with `/api/` proxy to backend
3. Add Supabase env vars to `.env` (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE)
4. Update `editor.html` JS to call real `/api/affiliate/extract` and `/api/auth/login`
5. Implement draft persistence in Supabase (replaces in-memory draft)
6. Add database migration volume/init for Supabase schema

---

## Troubleshooting

| Issue | Check |
|-------|-------|
| Certbot fails | DNS A record propagated? Port 80 open? `CERTBOT_STAGING=1` for testing |
| HTTPS not working | Certificate exists in `/etc/letsencrypt/live/$DOMAIN/`? Nginx reloaded after cert? |
| 502 Bad Gateway | Backend not running (Phase 2)? Check `docker compose ps` |
| Assets 404 | Check `/assets/` location in nginx.conf, verify files in `/usr/share/nginx/html/assets/` |
| Health check fails | Container port 80 exposed? `curl http://localhost/health` from inside container |

---

## Credentials (NEVER in this file)

Required for deployment (stored in VPS `.env` chmod 600):
- `DOMAIN` — book-reviews.shrimpdev.com
- `CERTBOT_EMAIL` — admin@shrimpdev.com
- SSH key: `~/projects/credentials/patrick_vps/ssh-key-2026-06-09.key`

Required for Phase 2 (Amazon/Supabase — NOT in VPS .env, in backend .env):
- Amazon: CREDENTIAL_ID, CREDENTIAL_SECRET, VERSION, PARTNER_TAG
- Supabase: URL, ANON_KEY, SERVICE_ROLE_KEY