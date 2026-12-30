# Guia: VPS `147.15.74.174` e deploy do Livrinho

O projeto vive em `~/projects/shrimpdev/book-reviews`, mas **essa pasta não é um repositório git**.
O git é a raiz `/home/hermes/projects`, que também contém outros projetos. Teste de escopo: use sempre `-- shrimpdev/book-reviews/`.

## Acesso
Chave: `/home/hermes/projects/credentials/gabriella_vps/ssh-key-2026-06-10.key` (modo 600, dono `hermes`).
```bash
ssh -i /home/hermes/projects/credentials/gabriella_vps/ssh-key-2026-06-10.key \
    -o IdentitiesOnly=yes -o BatchMode=yes ubuntu@147.15.74.174 'hostname'
# -> instance-20260610-1814
```
A outra chave (`patrick_vps/ssh-key-2026-06-09.key`) **não** entra nesse host. Não use senha, não copie a chave, não mostre a chave: ela já está em `credentials/`.

## Estado atual (verificado em 2026-12-30 UTC)
- `/opt/book-reviews` é o docroot do container `book-reviews-web` (nginx 1.31, portas 80/443). `nginx -t` OK.
- `book-reviews-backend`: imagem `sha256:a346234cbdba...`, porta 8000, rede `book-reviews_book-reviews-external`, restart `unless-stopped`, healthcheck `healthy`.
- HML (banco compartilhado): `book-reviews-web-hml` em `127.0.0.1:8091`, backend HML em `127.0.0.1:8090`.
- Disco: 185G livres em `/`. Memória: 23Gi, ~22Gi livres.
- **Cuidado:** o docroot tem HTML antigo apontando para os `?v=` novos, mas os assets com esses `?v=` ainda não estão lá. A próxima aplicação tem que ser a dos **11 arquivos** (assets antes, HTML por último), não só os HTMLs.

## Aplicar (ou conferir) o commit aprovado
`COMMIT=d21bb47775e0c0f02407d3f4a8f82b4608489ca4`. Crie primeiro a pasta de trabalho no host com os 11 arquivos:
```bash
cd ~/projects/shrimpdev/book-reviews
COMMIT=d21bb47775e0c0f02407d3f4a8f82b4608489ca4
KEY=~/projects/credentials/gabriella_vps/ssh-key-2026-06-10.key
HOST=ubuntu@147.15.74.174
TS=$(date -u +%Y%m%dT%H%M%SZ); B=/opt/book-reviews.bak-$TS
FILES="index.html review.html login.html admin/reviews/new.html assets/app.js assets/admin.js assets/data.js assets/review-meta.js assets/style.css assets/seo.js robots.txt"

# 1) backup integral antes de qualquer alteração
ssh -i "$KEY" -o BatchMode=yes "$HOST" "sudo cp -a /opt/book-reviews $B && SUDO_ASKPASS="$__hermes_sudo_dir/a" sudo "${__hermes_sudo_o[@]}" test -f $B/admin/reviews/new.html && echo BACKUP_OK"

# 2) assets e arquivos soltos (HTML por último)
for f in assets/admin.js assets/app.js assets/data.js assets/review-meta.js assets/style.css assets/seo.js robots.txt; do
  git -C /home/hermes/projects show "$COMMIT:shrimpdev/book-reviews/$f" \
   | ssh -i "$KEY" -o BatchMode=yes "$HOST" \
      "sudo tee /opt/book-reviews/$f >/dev/null && SUDO_ASKPASS="$__hermes_sudo_dir/a" sudo "${__hermes_sudo_o[@]}" chmod 644 /opt/book-reviews/$f && sha256sum /opt/book-reviews/$f"
done
# 3) HTML por último: escreve em .new e move (evita estado misto se falhar)
for f in index.html review.html login.html admin/reviews/new.html; do
  git -C /home/hermes/projects show "$COMMIT:shrimpdev/book-reviews/$f" \
   | ssh -i "$KEY" -o BatchMode=yes "$HOST" \
      "sudo tee /opt/book-reviews/$f.new >/dev/null && SUDO_ASKPASS="$__hermes_sudo_dir/a" sudo "${__hermes_sudo_o[@]}" chmod 644 /opt/book-reviews/$f.new && SUDO_ASKPASS="$__hermes_sudo_dir/a" sudo "${__hermes_sudo_o[@]}" mv /opt/book-reviews/$f.new /opt/book-reviews/$f && sha256sum /opt/book-reviews/$f"
done
# 4) nginx e reload
ssh -i "$KEY" -o BatchMode=yes "$HOST" 'sudo docker exec book-reviews-web nginx -t && sudo docker exec book-reviews-web nginx -s reload'
```
Ajuste `TS` no backup de reversão para o mesmo valor. Se algum passo falhar, pare: ainda não há HTML novo publicado (só assets) e o site continua funcionando com o HTML antigo, até o último arquivo.

## Verificação (com curl, nunca urllib)
O Cloudflare bloqueia `Python-urllib/...` com 403 (error code 1010). Use `curl -A 'curl/8.5.0'` ou Playwright.
```bash
BASE=https://livrinhos.shrimpdev.com
for p in / /review.html /login.html /admin/reviews/new.html \
         /assets/admin.js?v=5 /assets/app.js?v=15 /assets/data.js?v=4 \
         /assets/review-meta.js?v=3 /assets/style.css?v=8 /robots.txt \
         /api/reviews /api/auth/session /docker-compose.yml /deploy.sh \
         /app/tests/fixtures/6525922518.html; do
  printf '%-45s %s %s\n' "$p" \
    "$(curl -s -m 20 -A 'curl/8.5.0' -o /dev/null -w '%{http_code}' "$BASE$p")" \
    "$(curl -s -m 20 -A 'curl/8.5.0' -D - -o /dev/null "$BASE$p" | grep -iE '^(cf-cache-status|age)' | tr '\n' ' ')"
done
```
- 200 nos HTML/assets/robots e em `/api/reviews`; `401` em `/api/auth/session`; `404` em `/docker-compose.yml`, `/deploy.sh` e o fixture.
- Se `cf-cache-status: HIT` com `age` alto num arquivo que você acabou de mudar, pode ser cache antigo. Para validar a origem direto, use `Host: livrinhos.shrimpdev.com` e `http://127.0.0.1` no VPS (sem passar pelo Cloudflare).
- Teste no navegador (Playwright, `node_modules/playwright-core`, chromium-1260): `/admin/reviews/new.html` anônimo nos 4 viewports (360, 390, 768, 1280) deve terminar em `/login.html?next=%2Fadmin%2Freviews%2Fnew.html`, nunca em `/admin/reviews/login.html`.

## Reversão
```bash
ssh -i "$KEY" -o BatchMode=yes "$HOST" 'for f in index.html review.html login.html admin/reviews/new.html assets/admin.js assets/app.js assets/data.js assets/review-meta.js assets/style.css assets/seo.js robots.txt; do sudo cp -f /opt/book-reviews.bak-<TS>/$f /opt/book-reviews/$f; done; sudo docker exec book-reviews-web nginx -t && sudo docker exec book-reviews-web nginx -s reload'
```
O backup tem os arquivos anteriores (o backup de `12:30:57Z` foi verificado com `diff -qr`). Confirme o hash do backup antes de restaurar. Não use DNS, firewall, Cloudflare nem credenciais nesta operação.

## Erros já causados (para não repetir)
- `git diff cbd2cd9..<commit>` sem caminho inclui commits de outros projetos no monorepo. Sempre `-- shrimpdev/book-reviews`.
- `git archive` precisa do prefixo `shrimpdev/book-reviews/` quando o tar sai fora dessa pasta; comparar arquivos soltos sem o prefixo deu hashes errados.
- `ssh` sem `-i`/`IdentitiesOnly=yes` falha com `Permission denied (publickey)`, mesmo com a chave correta instalada; repita com a linha de acesso explicitada no comando.
- `urllib` sem User-Agent recebe 403 do Cloudflare e parece falha de deploy, mas o site está OK.
- URL com `?v=` antiga pode servir conteúdo velho; confira o `?v=` do HTML e o hash do asset, não só o `200`.
- `/opt/book-reviews.bak-*` e backups de `/home/ubuntu/backups/book-reviews/` são copiados de mão em mão: aprove o mesmo `TS` da operação.
