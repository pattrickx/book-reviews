# Runbook — Rollback HML (árvore estática + backend) — book-reviews

Task `t_3f921e7a` | Autor: bibliotecario | Data de verificação: 2026-12-29 ~20:20–20:40 UTC
Correção fail-fast §2.1/§2.2: tarefa `t_8da063d0` (bibliotecario, 2026-12-29 ~21:00 UTC) — substitui a checagem `find -exec cmp` que dava falso-pass.
Host HML: `ubuntu@147.15.74.174` (hostname `instance-20260610-1814`). Acesso SSH: chave `~/projects/credentials/gabriella_vps/ssh-key-2026-06-10.key` (informar o caminho; nunca copiar o conteúdo da chave para docs/chat).
Tunnel de verificação HTTP (operador): `http://127.0.0.1:18091` com header `Host: livrinhos.shrimpdev.com` → frontend HML (nginx `book-reviews-web-hml`, porta 8091). Backend HML: `127.0.0.1:8090` no host.

**Quem executa rollback:** somente devops-specialist, com APROVADO do qa-specialist. Este runbook é guia read-only; nada aqui autoriza escrita em produção. Produção (`book-reviews-backend`, `book-reviews-web`, `/opt/book-reviews`) NÃO é tocada pelos procedimentos abaixo.

---

## 0. AVISO CRÍTICO: armadilha do inode do docroot (verificado nesta task)

O `docker inspect book-reviews-web-hml` mostra `Source=/home/ubuntu/book-reviews-hml/site`, mas o container REALMENTE serve o conteúdo do inode `2359378`, que hoje se chama `site-postdeploy-failed-20261229T170545Z/`. O diretório `site/` (inode `2379517`) contém outra árvore (hashes distintos).

Consequência: copiar arquivos para `site/` NÃO altera o que é servido. Antes de qualquer publicação ou rollback, identifique o docroot efetivo por HASH servido (não pelo path do inspect):

```bash
# no host HML (read-only):
stat -c '%i %n' /home/ubuntu/book-reviews-hml/site /home/ubuntu/book-reviews-hml/site-postdeploy-failed-20261229T170545Z
# via tunnel (operador):
curl -s -H 'Host: livrinhos.shrimpdev.com' http://127.0.0.1:18091/ | sha256sum
# compare com os hashes dos diretórios candidatos; o vencedor é o docroot efetivo.
```

Estado verificado 2026-12-29: os 5 hashes servidos = hashes do diretório `site-postdeploy-failed-20261229T170545Z/` (5/5). Portanto o docroot efetivo atual é esse diretório.

## 1. Estado atual verificado (prova desta task)

### Frontend servido (baseline atual — alvo de rollback da árvore estática)

| Path servido | SHA-256 (verificado via tunnel + disco do docroot efetivo) |
|---|---|
| `/` (index.html) | `0f4565b178d9fc79e26e5a26357c85b1d3dfafb56acca485f5440d0662da2054` |
| `/review.html` | `ad1c43c367a92abadf089535e73d1ce3e4f59e9188caad6713d2df0339b3823d` |
| `/assets/app.js` | `c233a8c1a45189a2046a13a1ce65d48115f7abc1e2773255329315486231611b` |
| `/assets/review-meta.js` | `6ff1b5987ae82d33bcb7cb40b04e8bc9583dc98305eb36e9bf8fd8259cef9070` |
| `/assets/style.css` | `c898e7d8cccc6d6f96c5e74a1378b5ef69f7367ad26723c367501a960991e8dd` |

Todos HTTP 200 (verificado nesta task via tunnel).

### Backend HML (verificado via SSH read-only nesta task)

| Item | Valor |
|---|---|
| Container ativo | `book-reviews-backend-hml` — `book-reviews-backend:hml-t2ddaf8b3`, `sha256:d8904dc9d5093a93870d23bc12084031e7515c6ef7348f353bfd46b837c95c76`, Up (healthy) |
| Container de rollback | `book-reviews-backend-hml-rollback-tc35dd429` — `book-reviews-backend:hml-tc35dd429`, `sha256:a346234cbdba47dedb9370bc89fa051c95443cc5d686ce53012948ca744a7e35`, Exited (0) |
| Bind | `127.0.0.1:8090->8000`, rede `hml-net`, restart `unless-stopped` |
| Env | container de rollback já foi criado com seu próprio env; rename+start preserva o env (não recriar com env-file, salvo fallback §3.3) |
| `/health` no backend | 200 (verificado nesta task) |

### Backups existentes (estado verificado)

| Backup | Onde | SHA-256 | O que restaura |
|---|---|---|---|
| `book-reviews-hml-site-20261229T170507Z.tar.gz` (31.131 B) | host HML `/home/ubuntu/backups/` | `f788082dcf4a46aef701bc2c04d3e655307f66a7b44af2da8218a50f2f1446df` (re-verificado nesta task) | a árvore do diretório `site/` ATUAL do host (15 arquivos; index `4d1eca66…`). **NÃO é o docroot servido** — não usar para restaurar o HML servido. |
| `hml-predeploy-20261229T195900Z/hml-site-tree-20261229T195900Z.tar.gz` (32.418 B, 11 membros) | host local `~/projects/shrimpdev/book-reviews/backups/` | `bbbda3b6a1c79e57a6181bf9923bc967d381b76448fbfa1f13f1360de3dbe8ae` (checksum OK re-verificado) | o checkout candidato `225e4d8`. **NÃO usar como restore do HML servido** (QA `t_65bd731d`/comentário neste card: só 6/11 arquivos coincidem com o HML servido; os 5 alvos diferem). Serve apenas para restaurar o tree do checkout candidato. |
| `hml-frontend-20261229T171000Z/...tar.gz` (31.578 B) | host local, mesmo backup dir | `de1764f8…3468a` (registrado) | árvore de origem local da whitelist (commit `51edb58`). Mesmo escopo: não é o docroot servido. |

**Conclusão:** para a árvore estática servida, NÃO existe hoje um backup fresco validado do docroot efetivo. O runbook §2 exige criá-lo antes de qualquer publicação (tarefa `t_65bd731d`, devops-specialist).

---

## 2. Rollback da árvore estática (frontend HML)

### 2.1 Backup fresco do docroot efetivo (OBRIGATÓRIO antes de publicar — executado pelo devops no host HML)

```bash
# identificar o docroot efetivo (ver §0) e criar backup FORA da árvore servida:
TS=$(date -u +%Y%m%dT%H%M%SZ)
ROOT=/home/ubuntu/book-reviews-hml/site-postdeploy-failed-20261229T170545Z   # <- docroot efetivo verificado; reconfirme com §0
BACKUP="/home/ubuntu/backups/hml-served-tree-${TS}.tar.gz"
mkdir -p /home/ubuntu/backups
tar -C "$ROOT" -czf "$BACKUP" .
sha256sum "$BACKUP" | tee "${BACKUP%.tar.gz}.sha256"

# (1) checksum EXPLÍCITO do tar — sha256sum -c deve imprimir OK e sair 0:
( cd /home/ubuntu/backups && sha256sum -c "hml-served-tree-${TS}.sha256" ) || { echo 'FAIL checksum'; exit 1; }

# (2) Verificação fail-fast da extração (SUBSTITUI a antiga `find -exec cmp`,
#     que retornava 0 do find mesmo quando cmp falhava — falso-pass):
VERIFY="/tmp/verify-${TS}"
mkdir -p "$VERIFY"
tar xzf "$BACKUP" -C "$VERIFY"

fail=0
n_src=$(find "$ROOT" -type f | wc -l)
n_ver=$(find "$VERIFY" -type f | wc -l)
[ "$n_src" -eq "$n_ver" ] || { echo "FAIL contagem: src=$n_src verify=$n_ver"; fail=1; }
while IFS= read -r f; do
  rel="${f#"$ROOT"/}"
  cmp -s "$f" "$VERIFY/$rel" || { echo "FAIL divergente/ausente: $rel"; fail=1; }
done < <(find "$ROOT" -type f)
[ "$fail" -eq 0 ] || exit 1
echo "OK: $n_src arquivos idênticos"
rm -rf "$VERIFY"
```

**Resultado esperado:** tar criado; `sha256sum -c` imprime `<arquivo>: OK` (exit 0); verificação imprime `OK: N arquivos idênticos` (exit 0). Qualquer `FAIL ...` ou exit não-zero = backup INVÁLIDO → não publicar, escale. Registre path + SHA no card do Kanban.

**Evidência da correção (sandbox local em `/tmp`, tarefa `t_8da063d0`, 2026-12-29 ~21:00 UTC; nenhuma escrita em HML):**
- Rotina ANTIGA reproduzida: arquivo divergente → `cmp` exit 1, mas `find` exit **0** (falso-pass confirmado); arquivo ausente → `cmp: No such file or directory`, `find` ainda exit 0.
- Rotina DOCUMENTADA (§2.1), árvore correta (5 arquivos): `sha256sum -c ... OK`; `OK: 5 arquivos idênticos`; exit **0**.
- Rotina DOCUMENTADA (§2.1), backup divergente do docroot (restore corrompido: 1 divergente + 3 ausentes): `FAIL contagem: src=5 verify=2`; `FAIL divergente/ausente: assets/app.js`, `FAIL divergente/ausente: assets/review-meta.js`, `FAIL divergente/ausente: assets/style.css`, `FAIL divergente/ausente: review.html`; exit **1**.
- `sha256sum -c` com `.sha256` adulterado: `FAILED` + `sha256sum: WARNING: 1 computed checksum did NOT match`; exit **1**.
- §2.2 (checagem fail-fast dos 5 hashes): conteúdo correto → 5× `OK <path> <sha>`, exit **0**; divergência → 5× `FAIL ... obtido=... esperado=...` + `STOP: hashes divergentes — não re-publicar, escale`, exit **1**.
- Sintaxe dos blocos bash documentados (§2.1 e §2.2): `bash -n` OK.

### 2.2 Restauração (se uma publicação corromper o docroot servido)

```bash
# restaura DENTRO do diretório que o container realmente monta (inode do §0), não no path "site/":
tar xzf "/home/ubuntu/backups/hml-served-tree-<TS>.tar.gz" -C "$ROOT"
# re-verifique os 5 hashes servidos (§1 tabela) via tunnel com Host explícito — fail-fast:
declare -A EXPECT=(
  [/]="0f4565b178d9fc79e26e5a26357c85b1d3dfafb56acca485f5440d0662da2054"
  [/review.html]="ad1c43c367a92abadf089535e73d1ce3e4f59e9188caad6713d2df0339b3823d"
  [/assets/app.js]="c233a8c1a45189a2046a13a1ce65d48115f7abc1e2773255329315486231611b"
  [/assets/review-meta.js]="6ff1b5987ae82d33bcb7cb40b04e8bc9583dc98305eb36e9bf8fd8259cef9070"
  [/assets/style.css]="c898e7d8cccc6d6f96c5e74a1378b5ef69f7367ad26723c367501a960991e8dd"
)
fail=0
for p in / /review.html /assets/app.js /assets/review-meta.js /assets/style.css; do
  h=$(curl -s -H 'Host: livrinhos.shrimpdev.com' "http://127.0.0.1:18091$p" | sha256sum | cut -d' ' -f1)
  if [ "$h" = "${EXPECT[$p]}" ]; then echo "OK $p $h"; else echo "FAIL $p obtido=$h esperado=${EXPECT[$p]}"; fail=1; fi
done
[ "$fail" -eq 0 ] || { echo 'STOP: hashes divergentes — não re-publicar, escale'; exit 1; }
```

**Resultado esperado:** 5 linhas `OK <path> <sha>` e exit 0. Qualquer `FAIL` → Pare e escale (não re-publicar).

### 2.3 Observações

- `docker restart book-reviews-web-hml` NÃO resolve a armadilha do inode (restart reusa o mesmo mount). Para o mount voltar a resolver para `site/` seria preciso RECRIAR o container web — isso alteraria o que é servido para a árvore `site/` atual; é decisão separada que exige APROVADO do QA. Não faça isso no rollback.
- `/sitemap-book-reviews.xml` vaza no docroot servido (alerta registrado em `t_d676143e`); fora do escopo deste runbook.

---

## 3. Rollback do backend HML (imagem/digest)

### 3.1 Comando exato (container de rollback já existe, verificado nesta task)

```bash
docker rm -f book-reviews-backend-hml
docker rename book-reviews-backend-hml-rollback-tc35dd429 book-reviews-backend-hml
docker start book-reviews-backend-hml
docker inspect book-reviews-backend-hml --format '{{.Config.Image}} {{.Image}} {{.State.Status}} {{.State.Health.Status}}'
```

**Resultado esperado:** `book-reviews-backend:hml-tc35dd429 sha256:a346234cbdba47dedb9370bc89fa051c95443cc5d686ce53012948ca744a7e35 running healthy`. Downtime: segundos. Containers de produção não são tocados.

### 3.2 Verificação pós-rollback

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8090/health          # esperado: 200
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8090/openapi.json     # esperado: 200
curl -s http://127.0.0.1:8090/api/reviews | head -c 200                        # esperado: 200 + JSON com book_author/book_year
docker logs --since 2m book-reviews-backend-hml 2>&1 | grep -Ei 'ERROR|Traceback|Exception|Critical'  # esperado: sem matches
```

### 3.3 Fallback (se o container de rollback foi removido)

```bash
docker run -d --name book-reviews-backend-hml --restart unless-stopped --network hml-net \
  -p 127.0.0.1:8090:8000 \
  --env-file /home/ubuntu/book-reviews-hml/hml-backend.env \
  book-reviews-backend:hml-tc35dd429
```

O env-file existe no host (modo 600). **Não** registre valores de env em docs/chat/logs. Depois rode §3.2.

---

## 4. Confirmar site + APIs saudáveis após rollback (checklist final)

Via tunnel (operador, `Host: livrinhos.shrimpdev.com`):

| Check | Esperado |
|---|---|
| `GET /` | 200 + SHA `0f4565b1…2054` |
| `GET /review.html` | 200 + SHA `ad1c43c3…823d` |
| `GET /assets/app.js` | 200 + SHA `c233a8c1…1611b` |
| `GET /assets/review-meta.js` | 200 + SHA `6ff1b598…f9070` |
| `GET /assets/style.css` | 200 + SHA `c898e7d8…e8dd` |
| `GET /api/reviews` | 200, JSON inclui `book_author`, `book_year`, `book_isbn`, `book_genre` |
| `GET /api/reviews/saboroso-cadaver` | 200 |
| `GET /api/health` (via proxy web) | 404 — endpoint NÃO existe no proxy; usar `/health` no backend `127.0.0.1:8090` (esperado 200) |

No host HML: `docker ps` → `book-reviews-backend-hml` e `book-reviews-web-hml` Up; `docker inspect book-reviews-backend-hml` → `running healthy`.

Se qualquer check falhar: Pare, registre o card, escale para qa-specialist. Não tente segundo rollback sem diagnóstico.

---

## 5. Evidência desta execução (o que foi verificado)

- Tunnel read-only: 5 paths frontend = 200, hashes = tabela §1; `/api/reviews` 200 com metadados; `/api/reviews/saboroso-cadaver` 200.
- SSH read-only (chave gabriella_vps): snapshot remoto `170507Z` SHA `f788082d…` confere com registro; `docker ps -a` completo; backend ativo digest `d8904dc9…` running/healthy; rollback container `hml-tc35dd429` digest `a346234c…` Exited(0); `/health` backend 200; hashes 5/5 do diretório `site-postdeploy-failed-20261229T170545Z` = hashes servidos; inodes 2379517 (`site/`) vs 2359378 (servido).
- Local: `sha256sum -c` do tar `195900Z` OK; 11 membros; os 5 hashes do tar = hashes-fonte do candidato `225e4d8` (diferem do servido) → confirma a nota do QA.
- Não verificado nesta task: conteúdo do env dos containers; estado do QA gate `t_b689eeb5`; qualquer escrita em produção.