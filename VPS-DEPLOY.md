# Guia: VPS `147.15.74.174` e deploy do Livrinho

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


Repositório atual: `https://github.com/pattrickx/book-reviews`; use clone isolado e Actions na main com SHA explícito aprovado. Não use comandos manuais dos registros históricos abaixo para esta release.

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