# Plano de implementação: lista, escrita e edição de reviews

Projeto: `/home/hermes/projects/shrimpdev/book-reviews` (caminhos abaixo são relativos a ele, salvo indicação).
Referência visual e de comportamento: `prototipos/v2/`. Estado levantado em 2026-12-29, commit `175d8e7`.

**Antes deste plano, executar [PRE-PLANO-KANBAN.md](PRE-PLANO-KANBAN.md).** Ele publica o que já está pronto; depois dele, produção e repositório ficam iguais, e a base deste plano passa a ser o commit da release.

**Quem recebe este plano é o `project-manager`.** Ele começa pela seção 0, cria os cards da seção 8 e avalia as entregas. As seções 1 a 7 são o contrato que os especialistas seguem.

## 0. Guia do project-manager

### 0.1 Agentes e modelos

Lido das SOULs e dos `config.yaml` em 2026-12-30. "Uso real" são as sessões principais dos três dias anteriores.

| Agente | Modelo principal | Subagentes | Uso real recente | Papel neste plano |
|---|---|---|---|---|
| `project-manager` | `claude-opus-5.6` | `gpt-6-luna` | quase tudo em `claude-haiku-5.5` | Cria os cards, avalia, decide. Não programa nem publica |
| `back-end-specialist` | `claude-opus-5.6` | `gpt-6-luna` | `claude-haiku-5.5` e `claude-sonnet-5.6` | Planeja a API e delega o código |
| `front-end-specialist` | `claude-opus-5.6` | `gpt-6-luna` | `mai-code-2-flash` e modelos gratuitos | Planeja as telas e delega o código |
| `devops-specialist` | `gpt-6-luna` | não usar | `gpt-6-luna` e `claude-haiku-5.5` | nginx, scripts e publicação. O único que publica |
| `qa-specialist` | `gpt-6-luna` | não usar | `claude-haiku-5.5` e `gpt-6-luna` | Testa e dá o veredito. Não corrige nem escreve os testes do projeto |
| `security-specialist` | `gpt-6-luna` | não usar | `claude-haiku-5.5` e `gpt-6-luna` | Revisa. Achado alto ou crítico impede a publicação |
| `google-seo` | `gemini-4-neon` | não tem | modelos locais e gratuitos | Revisão curta de SEO |
| `bibliotecario` | `gpt-5.4-mini` | não usar | modelos gratuitos e locais | Registro final |

Todos os principais usam a mesma cota do Copilot. Quando ela acaba, o agente continua em modelo gratuito ou local **sem avisar no card**.

### 0.2 O que isso muda na delegação

1. **Back-end e front-end são planejadores.** A SOUL deles manda delegar o código e avaliar. O card traz objetivo, contrato e aceite; as "fatias" são sugestão, e a divisão final é deles.
2. **Esse formato ainda não foi usado num card real.** Entrou em 2026-12-29, 22:54, e só passou por um teste que criou um arquivo de 10 bytes. Por isso BE-1 e FE-1 começam por uma fatia piloto pequena.
3. **`gpt-6-luna` precisa de tarefa fechada.** Uma fatia = poucos arquivos, um comportamento e um comando de teste. Para portar tela, mandar copiar o arquivo do protótipo e editar, nunca reescrever de memória.
4. **Em card, `action continue` não funciona.** A SOUL manda devolver a correção ao mesmo subagente, mas o Hermes recusa isso em sessões do kanban. Para corrigir, abrir **outro** subagente com o contexto completo, o diff atual e o que falhou. A regra de replanejar após duas reprovações continua.
5. **Subagente não delega, não pergunta e não aprova comando perigoso.** Evitar `rm -rf`; usar pasta temporária nova. Em paralelo, só fatias sem arquivo em comum.
6. **QA, segurança e devops executam sozinhos em `gpt-6-luna`.** Os cards deles trazem passo a passo e veredito objetivo.
7. **O visual é o do protótipo.** A SOUL do front manda seguir `shrimpdev/brand-design`, que é escuro e laranja. O Livrinho tem identidade própria, rosa e creme: aqui vale `assets/style.css` com `prototipos/v2/`.
8. **Uma fila por agente.** FE-1, FE-2 e FE-3 são em série, para não haver dois planejadores mexendo nos mesmos arquivos e para poupar cota.

### 0.3 Preparação

Fazer uma vez, depois de cumprida a seção 12 do pré-plano:

```bash
P=/home/hermes/projects; B=shrimpdev/book-reviews; W=/home/hermes/worktrees/livrinho
git -C $P worktree add $W -b feat/livrinho-reviews-v2 HEAD     # HEAD já com os commits do pré-plano
cd $P/$B
# Arquivos usados pelos cards que nunca foram versionados, ou têm mudança sem commit
FALTAM="assets/seo.js assets/favicon.svg assets/og-default.png validate.sh docker-compose.ci.yml nginx-zones.conf \
  README.md SPEC-MVP.md docs/rollback-runbook-hml.md capa-cover-binding.spec.js home-render-race.spec.js \
  lb_authz.spec.js meta-render-regression.spec.js mobile-review.spec.js"
tar c $FALTAM | tar x -C $W/$B
cd $W/$B && git add $FALTAM && git commit -m "chore(livrinho): versiona arquivos usados pela entrega v2"
ln -s $P/$B/node_modules node_modules
(cd app && $P/$B/.venv-test/bin/python -m pytest -q -p no:cacheprovider)   # 187 passed
git rev-parse HEAD                                             # anotar: é a BASE da entrega
```

Trocar `<BASE>` por esse hash no card SEC-1.

Depois, criar os cards com o script da seção 8.1. Não usar decomposição automática nem `--skill`: pedir uma skill que o perfil não tem derruba o worker.

### 0.4 Durante a execução

Para saber qual modelo fez o trabalho e se o worker está andando:

```bash
modelo() { python3 - "$1" "$2" <<'PY'
import datetime, os, re, sqlite3, sys
card, perfil = sys.argv[1:]
h = os.path.expanduser("~/.hermes")
log = open(f"{h}/kanban/boards/livrinho-book-reviews/logs/{card}.log").read()
db = sqlite3.connect(f"file:{h}/profiles/{perfil}/state.db?mode=ro", uri=True)
sid = re.findall(r"Session: (\S+)", log)[-1]
print("principal:", db.execute("select model from sessions where id=?", (sid,)).fetchone()[0])
print("subagentes:", db.execute("select model, count(*) from sessions where parent_session_id=? group by 1", (sid,)).fetchall())
t = db.execute("select max(timestamp) from messages where session_id=? or session_id in (select id from sessions where parent_session_id=?)", (sid, sid)).fetchone()[0]
print("última atividade:", datetime.datetime.fromtimestamp(t) if t else "-")
PY
}
modelo <card> <perfil>
```

| Situação | O que fazer |
|---|---|
| Principal ou subagente em modelo gratuito ou local (`solar`, `nemotron`, `Qwen`) em BE, FE, NG, IN, QA, SEC, HM ou PR | Conferir a cota. Com cota: `reclaim`. Sem cota: `schedule` nos cards e avisar o Patrick, porque resolver pode gerar custo |
| Mais de 20 minutos sem atividade, com o card "em execução" | O sinal de vida não prova progresso. Ler o log e usar `reclaim` |
| Duas quedas seguidas | Não insistir. Ler `~/.hermes/profiles/<perfil>/logs/managed-worker.log` |
| Reprovado por QA, segurança ou SEO | O revisor bloqueia com o motivo. O PM cria a correção para o dono do arquivo, liga como pai (`link <correção> <card>`) e usa `unblock`: o card espera e volta sozinho |
| Relato que contradiz o plano | Conferir no git antes de aceitar. Em 30/12, um worker em modelo local afirmou que `assets/admin.js` não estava no commit: tinha esquecido o prefixo `shrimpdev/` |

Para cada entrega, o PM confere antes de liberar o próximo card: commit existe, só mudou arquivo do dono, saída dos testes está no card e o modelo foi o esperado. `delegate_task` do PM serve para resumir log e juntar prova, não para substituir especialista.

**Autorização.** A SOUL de todos diz que o Patrick já autorizou deploy e commit, com APROVADO do QA. Não perguntar de novo. As skills `livrinho-book-reviews-ops` e `livrinho-vps-deploy` ainda pedem um "sim" por deploy; para não haver dúvida, o Patrick envia junto com este plano:

> Autorizo a entrega do `PLANO-IMPLEMENTACAO.md` em homologação e produção, depois do APROVADO do QA e da segurança. Não autorizo apagar dados, rodar migração, mudar DNS, rede ou credenciais.

O PM cola a frase em NG-3, HM-1 e PR-1.

## 1. O que será entregue

| # | Requisito | Onde |
|---|---|---|
| R1 | Página pública com todos os reviews, em tabela | `/reviews` |
| R2 | Busca por livro (título e autor), por título do review ou em tudo, sem diferenciar acentos | `/reviews` |
| R3 | Ordenação por livro, autor, review, gênero, nota, ano, preço, desconto e publicação | `/reviews` |
| R4 | Paginação: 20 por padrão; opções 10, 20, 30, 50 e 100 | `/reviews` |
| R5 | Logado: editar título do review, gênero e nota na própria tabela | `/reviews` |
| R6 | Coluna "Review" com título, primeiras linhas e, para logado, o link "Editar review" | `/reviews` |
| R7 | Página de edição parecida com a página pública, com tudo editável: texto, nota, autor do review, título, autor, gênero, ano, ISBN, capa, preços e link | `/admin/reviews/edit.html?book=<slug>` |
| R8 | Escrever e editar usam o mesmo formulário | `/admin/reviews/new.html` e `edit.html` |
| R9 | "Buscar informações do livro" abaixo do link de afiliado nas duas páginas, preenchendo os campos do livro | as duas |
| R10 | Dados do livro que não vierem podem ser preenchidos à mão ou ficar em branco. Só o título do livro é obrigatório | as duas |
| R11 | Controles de edição só aparecem para quem está logado, e o servidor recusa edição sem sessão | todas |
| R12 | **Sem login, "Escrever review" leva ao login; depois de entrar, a pessoa cai na página de escrever review** | todas |

Fora do escopo: contas de leitor, upload de capa, rascunhos no servidor, histórico de versões e rotas `/reviews/<slug>/`.

### Onde o produto difere do protótipo

O protótipo simula o servidor. Nestes pontos, siga este plano:

1. **"Escrever review" fica visível para todos.** O protótipo esconde o link do visitante (`data-so-logado`).
2. **Visitante em página de admin é redirecionado para o login.** O protótipo mostra um quadro "Entre para...". Não portar esse quadro.
3. **Rascunho fica no `localStorage` por 7 dias**, como no site atual. O protótipo usa `sessionStorage`.
4. **Não portar:** `exemplo.js`, a faixa `.proto`, `data-proto`, `data-link`, `data-restaurar` e as chaves `livrinho-proto-*`.

## 2. Estado atual que afeta o trabalho

Verificado no código, nos testes e por requisições GET ao site público:

| Fato | Consequência |
|---|---|
| Não existe endpoint para editar review | Criar `PATCH /api/reviews/{slug}` |
| `POST /api/reviews` sempre grava `status: "draft"`; `assets/admin.js` nunca chama `/publish` | Hoje o botão "Publicar" cria um rascunho e mostra sucesso. Corrigir com `publish: true` no POST |
| `POST /api/affiliate/extract` já grava preço, capa e metadados em `books` | Numa edição, só clicar em "Buscar" mudaria o site publicado, e "Desfazer" não reverteria. A extração deve parar de gravar os dados visíveis |
| Não existe endpoint de logout; "Sair" só troca de página | A sessão continua válida por até 8 h. Criar `POST /api/auth/logout` |
| O redirecionamento para o login com `?next=` já existe em `assets/admin.js` | Preservar no editor novo (R12) |
| A validação de `next` em `assets/app.js` aceita `/\evil.com` | O navegador lê isso como outro site. Corrigir junto com R12 |
| A lista da API não tem `order` | Reviews podem se repetir ou sumir entre páginas |
| Em `assets/review-meta.js`, "Ver review" abre a Amazon quando há link de afiliado | Corrigir: deve abrir o review |
| Produção está atrás do repositório: `/assets/review-meta.js` dá 404 e a API não devolve metadados do livro | Publicar o frontend inteiro da lista da seção 6, não só os arquivos novos |
| O nginx de produção serve a pasta do projeto inteira: `/docker-compose.yml`, `/app/db.py` e `/PLANO.md` respondem 200 | Trocar por lista de permitidos no `nginx.conf` |
| `books.extracted_at` existe, mas nunca é preenchido | Passar a gravar |

Linha de base dos testes:
- Backend: **187 passed**.
- Navegador: **25 passed, 1 failed**. A falha é em `lb_authz.spec.js:6`, porque o servidor estático não responde 401 em `/api/auth/session`.

### Banco

Tabelas envolvidas: `reviews`, `books` (ligada por `book_id` ou, na falta dele, por `asin`) e `authors`.

**Nenhuma migração nova é necessária.** As colunas vêm da `0007` (`review_title`, `review_body`) e da `0008` (`book_author`, `book_year`, `book_isbn`, `book_genre`). As duas já estão aplicadas: a `0008` foi confirmada na tarefa `t_6403e3e6`, e a API de homologação devolve os quatro campos preenchidos.

## 3. Backend

### 3.1 Contrato da API

| Método e rota | Sessão | Mudança |
|---|---|---|
| `GET /api/reviews?page&limit&excerpt` | não | Ordem fixa; `excerpt=true` corta `review_body` em 240 caracteres |
| `GET /api/reviews/{slug}` | não | Sem mudança |
| `POST /api/reviews` | sim | Aceita `publish`, `author_name`, `price_current`, `price_previous` |
| `PATCH /api/reviews/{slug}` | sim | **Novo** |
| `POST /api/affiliate/extract` | sim | Mesma resposta; deixa de gravar os dados visíveis do livro |
| `GET /api/auth/session` | sim | Sem mudança |
| `POST /api/auth/logout` | não | **Novo** |

Regras do `PATCH`:
- Campo ausente não muda. `null` limpa o campo.
- Podem ser limpos: `book_author`, `book_year`, `book_isbn`, `book_genre`, `image_url`, `price_current`, `price_previous`, `author_name`.
- `null` dá 422 em: `book_title`, `review_title`, `review_body`, `reviewer_rating`, `affiliate_url`.
- Campo desconhecido dá 422 (`extra="forbid"`). `asin`, `affiliate_tag`, `discount_pct`, `slug` e `status` nunca vêm do cliente.
- O slug não muda quando o título do livro muda; links existentes continuam valendo.
- A resposta é o review na mesma projeção pública do GET.

Erros:

| Código | Quando | Corpo |
|---|---|---|
| 401 | sem sessão ou expirada | `{"detail": "Não autenticado"}` |
| 404 | slug não existe | `{"detail": "Review não encontrada"}` |
| 409 | título de livro já usado (POST) | `{"detail": "Já existe review com este título (slug)"}` |
| 409 | não pode ser publicado | `{"detail": {"detail": "...", "reasons": [...]}}` (formato atual do `/publish`) |
| 422 | campo inválido | `{"detail": [{"loc", "msg", "type"}]}` ou `{"detail": "texto"}` |
| 503 | falha ao gravar | `{"detail": "..."}` sem detalhe interno |

### 3.2 Alterações por arquivo

#### `app/schemas.py`
1. Criar `BookInput(BookMetadata)` e mover para ela, de `ReviewCreate`, os campos do livro, `image_url` e os validadores `blank_is_null`, `isbn_format` e `image_url_https`.
2. Acrescentar em `BookInput`: `price_current` e `price_previous`, `Optional[float]`, `ge=0`, `le=99999999.99`.
3. `ReviewCreate(ReviewBase, BookInput)`: acrescentar `author_name: Optional[str]` (máx. 120) e `publish: bool = False`. Manter o validador de `affiliate_url`.
4. Criar `ReviewUpdate(BookInput)` com `model_config = {"extra": "forbid"}` e tudo opcional:
   - `book_title` (1 a 200), `review_title` (1 a 200), `review_body` (até 20000), `reviewer_rating` (1 a 5), `affiliate_url` (até 2048), `author_name` (até 120);
   - o mesmo validador de `affiliate_url` do `ReviewCreate`, extraído para uma função compartilhada;
   - um `model_validator(mode="after")` que recusa `None` explícito nos campos que não podem ser limpos, consultando `model_fields_set`.

#### `app/publication.py`
1. Manter `publication_blockers` como está; os testes atuais dependem dela.
2. Criar `content_blockers(review) -> list[str]` com três códigos: `rating_missing` (nota menor que 1), `review_title_missing` e `review_body_short` (menos de 200 caracteres sem espaços nas pontas). Usar no `POST` com `publish=true` e no `PATCH` de review publicado, sempre sobre o estado final.

#### `app/books_store.py`
1. Em `upsert_verified_book`, gravar **somente** `asin`, `title`, `extraction_status="verified"` e `extracted_at` (UTC, ISO 8601). `books.title` não aparece no site; o título público é `reviews.book_title`.
2. `save_manual_book_data` já aceita `None` nos valores e serve ao `PATCH`. Atualizar a docstring, que hoje diz "só campos não nulos".
3. Criar `discount_pct(current, previous) -> Optional[float]`: `round((previous - current) / previous * 100, 1)` quando `previous > current`; senão `None`.

#### `app/authors_store.py` (novo)
`resolve_author_id(name) -> Optional[str]`:
- `None` ou vazio devolve `None`;
- procura `authors.name` igual e devolve o `id`;
- se não achar, insere e devolve o novo `id`.

Nunca renomear uma linha existente: outros reviews podem usá-la.

#### `app/api/routers/reviews.py`

**`list_reviews`**
- Trocar a contagem para `select("id", count="exact")`.
- Na busca da página, usar `.order("created_at", desc=True).order("id", desc=True)` antes de `.range(...)`.
- Manter duas consultas. Pedir `count="exact"` junto com `range` faz o PostgREST responder 416 quando a página passa do fim.
- Novo parâmetro `excerpt: bool = False`, que corta `review_body` em 240 caracteres depois da projeção.

**`create_review`**
- Incluir preços e `discount_pct` em `book_data`. Se `price_previous` vier e não for maior que `price_current`, responder 422.
- Resolver `author_name` com `resolve_author_id` e gravar `author_id`.
- Com `publish=true`, antes de gravar qualquer coisa:
  - conferir se o ASIN do link (`normalize_amazon_link`) é igual a `review.asin`; se não for, 422;
  - juntar `publication_blockers(payload, livro)` e `content_blockers(payload)`; se houver razões, 409 no formato do `/publish`;
  - gravar com `status="published"` e `book_id` do livro encontrado.
- Com `publish=false`, o comportamento atual não muda.

**`update_review`** (novo, `PATCH /{slug}`, `dependencies=[Depends(require_session)]`)

```text
1. mudancas = body.model_dump(exclude_unset=True); vazio -> 422
2. review = _find_review_any_status(slug)                       # 404
3. affiliate_url mudou:
     asin = normalize_amazon_link(url).asin; affiliate_tag = parse_tag(url)
4. livro = _find_book_by_asin(asin final)
     ASIN mudou -> book_id = livro["id"] se houver, senão None
5. separar mudancas em dados de reviews e dados de books
     author_name -> author_id
6. preços: calcular o estado final (livro atual + mudanças)
     previous presente e não maior que current -> 422
     algum preço mudou -> recalcular discount_pct
7. review publicado: publication_blockers(final, livro) se o link mudou,
     mais content_blockers(final) se nota, título ou texto mudaram   # 409
8. gravar books, depois reviews
9. devolver _public_with_metadata([linha])[0]
```

- Dados de livro exigem ASIN de 10 caracteres, como no POST; senão 422.
- São duas gravações sem transação. Se a de `reviews` falhar, restaurar em `books` os valores anteriores dos campos alterados e responder 503. No log, só o tipo da exceção.
- Editar só a nota ou só o gênero não pode ser bloqueado por um problema antigo em outro campo. Por isso, o passo 7 valida apenas o que mudou.

#### `app/api/routers/auth.py`
`POST /api/auth/logout`: `response.delete_cookie(SESSION_COOKIE_NAME, path="/", secure=True, httponly=True, samesite="strict")` e `{"ok": true}`. Não exige sessão, para funcionar também com ela expirada.

#### Sem mudança
`app/main.py`, `app/db.py`, `app/auth.py`, `app/settings.py`, `app/affiliate/*`, `app/api/routers/affiliate.py`, `app/api/routers/books.py`, `app/requirements.txt`.

### 3.3 Testes do backend

| Arquivo | Alteração |
|---|---|
| `app/tests/test_public_read.py`, `test_publication.py`, `test_review_capa.py`, `test_cta_affiliate_url.py`, `test_auth_reviews.py` | Acrescentar `order(self, *a, **k)` devolvendo `self` nos fakes que passam pela lista |
| `app/tests/test_lb16_books_slug.py` | `test_verified_extract_writes_books_row`: esperar `verified` e `extracted_at`, e **ausência** de `price_current` |
| `app/tests/test_book_metadata.py` | `test_reextraction_without_metadata_keeps_saved_values`: reextrair não altera nenhum metadado salvo, nem o ISBN |
| `app/tests/fakes.py` (novo) | `MemoryTable` com `select, eq, in_, order, range, insert, update, upsert, delete, execute` |
| `app/tests/test_update_review.py` (novo) | Casos abaixo |
| `app/tests/test_create_publish.py` (novo) | Casos abaixo |
| `app/tests/test_list_order_excerpt.py` (novo) | Ordem estável com datas iguais; página além do fim devolve lista vazia; `excerpt` corta em 240; sem `excerpt` o texto vem inteiro |
| `app/tests/test_logout.py` (novo) | Cookie removido com os mesmos atributos; funciona sem sessão |

`test_update_review.py`:
- sem sessão, sessão forjada e expirada: 401 e nada gravado;
- editar só nota, só gênero e só título: o resto fica intacto;
- `null` limpa gênero e preço; `null` em `book_title` dá 422; campo desconhecido dá 422;
- mudar o título do livro não muda o slug;
- mudar preço recalcula o desconto; preço anterior menor que o atual dá 422, inclusive quando só um dos dois é enviado;
- trocar o link por outro livro sem extração verificada dá 409; com extração verificada, atualiza `asin`, `affiliate_tag` e `book_id`;
- autor novo cria linha em `authors`; autor existente reaproveita;
- falha ao gravar `reviews` restaura `books` e responde 503 sem detalhe interno.

`test_create_publish.py`:
- `publish=true` válido grava `published` e aparece na lista;
- só título do livro, link, nota, título e texto preenchidos: publica (R10);
- livro não verificado, nota 0 ou texto curto: 409 e **nenhuma** linha criada;
- ASIN diferente do link: 422;
- título repetido: 409;
- `publish` ausente continua criando rascunho.

```bash
cd app && ../.venv-test/bin/python -m pytest -q
```

## 4. Frontend

O site é HTML, CSS e JavaScript puros, sem build. Manter assim.

### 4.1 De protótipo para produto

| Protótipo (`prototipos/v2/`) | Produto | Observação |
|---|---|---|
| `lista-reviews.html` (HTML) | `reviews.html` | Página pública |
| `lista-reviews.html` (`<style>`) | `assets/reviews-list.css` | |
| `lista-reviews.html` (`<script>`) | `assets/reviews-list.js` | Trocar `Exemplo` pela API |
| `escrever-review.html` | `admin/reviews/new.html` | Substitui o formulário atual |
| `editar-review.html` | `admin/reviews/edit.html` | |
| `editor.css` | `assets/review-editor.css` | |
| `editor.js` | `assets/review-editor.js` | Substitui `assets/admin.js` |
| `comum.css` | `assets/comum.css` | Sem o bloco `.proto` |
| `toast()` de `exemplo.js` | `assets/comum.js` | |

Usar caminhos absolutos (`/assets/...`) nas páginas novas.

### 4.2 Arquivos novos

#### `assets/comum.js`
Expor `window.LivrinhoComum`:

- `temSessao()`: `GET /api/auth/session`. Devolve `"logado"` (200), `"visitante"` (401) ou `"erro"` (resto e falha de rede).
- `urlLogin(destino)`: `/login.html?next=` + `encodeURIComponent(destino)`.
- `nextSeguro(valor, padrao)`:

```js
function nextSeguro(valor, padrao) {
  if (!valor) return padrao;
  try {
    const u = new URL(valor, location.origin);
    const login = /^\/login(\.html)?\/?$/.test(u.pathname);
    return u.origin === location.origin && !login ? u.href : padrao;
  } catch (e) { return padrao; }
}
```

  Devolver `u.href`, e não `u.pathname`: `/.//evil.com` vira o caminho `//evil.com`, que o navegador trataria como outro site.
- `sair()`: `POST /api/auth/logout` e depois `/reviews`. Se a chamada falhar, avisar e não fingir que saiu.
- `toast(texto, botao, acao, falhou)`: portar do protótipo.
- `api(metodo, caminho, corpo)`: `fetch` com `credentials: "include"` e `cache: "no-store"`. Em erro, lança objeto com `status`, `detail` e `reasons` já normalizados para os três formatos da seção 3.1.

#### `reviews.html` e `assets/reviews-list.js`
1. Metas: `index, follow`, `canonical` fixo em `https://livrinhos.shrimpdev.com/reviews` e descrição própria. Um só `<h1>`.
2. Carregar em paralelo a sessão e os reviews. Buscar `/api/reviews?limit=100&excerpt=true&page=N` até `last_page` e só então mostrar a tabela.
3. Busca, ordenação e paginação rodam no navegador, sobre a lista completa. É o que permite destacar o trecho e ignorar acentos sem mudar o banco. **Limite dessa decisão:** acima de cerca de 1.000 reviews, levar isso para o servidor.
4. Se a verificação de sessão der `"erro"`, mostrar a lista em modo visitante.
5. Para logado, `<html class="logado">` liga os controles de edição. Eles só entram no HTML quando há sessão.
6. Edição na tabela: `PATCH` só com o campo alterado (`review_title`, `book_genre` ou `reviewer_rating`). Manter do protótipo:
   - Enter salva, Esc cancela e sair do campo salva;
   - "Desfazer" depois de salvar, por meio de outro `PATCH`;
   - em erro, o valor anterior volta e aparece "Tentar de novo";
   - a linha não muda de lugar até a próxima busca ou ordenação.
7. Gênero vazio não salva na tabela, como no protótipo. Para limpar, usar a página de edição.
8. Em 401 ao salvar: restaurar o valor e mostrar "Sua sessão terminou" com o botão "Entrar", que usa `urlLogin(location.pathname + location.search)`.
9. Manter `q`, `em`, `ordem`, `dir`, `por` e `pagina` na URL. Guardar a última busca em `sessionStorage` (`livrinho:lista:volta`) para o "Voltar para a lista".
10. Link do livro: `/review.html?book=<slug>`. "Editar review": `/admin/reviews/edit.html?book=<slug>`.
11. Calcular o desconto a partir dos dois preços, como em `descontoDe`. Arredondar `discount_pct` de novo transforma 36,46 em 37.

#### `admin/reviews/edit.html`
Casca igual à de `new.html`, com `<body data-modo="editar">`, `noindex, nofollow` e `<meta name="referrer" content="no-referrer">`.

#### `assets/review-editor.js`
Portar `editor.js` com estas trocas:

1. **Sessão primeiro.** `<main>` começa vazio.
   - `"visitante"`: `location.replace(urlLogin(location.pathname + location.search))`.
   - `"erro"`: mensagem com "Tentar de novo". Não mandar para o login.
   - `"logado"`: montar o formulário.
2. **Edição:** carregar com `GET /api/reviews/{slug}`. Em 404, "Review não encontrado". Sem `?book=`, a mesma mensagem.
3. **Busca:** `POST /api/affiliate/extract` com `{url}`. Converter a resposta:

   | API (`product`) | Campo |
   |---|---|
   | `name` | `book_title` |
   | `current_price` / `previous_price` | `price_current` / `price_previous` |
   | `image_url`, `book_author`, `book_year`, `book_isbn`, `book_genre` | mesmo nome |

   - O servidor pausa de 1 a 20 s, espera 1,5 s e dá até 15 s para a Amazon. Não usar timeout menor que 55 s.
   - `status: "pending"`, 503 e falha de rede: manter tudo o que foi digitado.
   - 422: mostrar o motivo no campo do link.
4. **Preenchimento:** manter as regras de `buscar()` do protótipo:
   - o dado encontrado substitui o atual;
   - o que foi digitado durante a busca prevalece;
   - livro diferente limpa os campos do anterior;
   - `price_previous` acompanha sempre a busca;
   - "Desfazer" restaura tudo, inclusive o ASIN buscado.
5. **Publicar:** um único `POST /api/reviews` com `publish: true`, `source: "manual"` e o ASIN lido do link. Não fazer POST seguido de `/publish`: se o segundo falhar, o slug fica preso num rascunho e a nova tentativa dá 409.
6. **Salvar edição:** `PATCH` com os campos alterados. **Se o ASIN mudou, enviar todos os campos do livro**, porque a linha do novo ASIN em `books` começa sem dados.
7. **Erros do servidor nos campos:**

   | Origem | Campo |
   |---|---|
   | 409 de título repetido | `book_title` |
   | `extraction_not_verified`, `asin_invalid`, `affiliate_*` | `affiliate_url` |
   | `rating_missing` | `reviewer_rating` |
   | `review_title_missing` / `review_body_short` | `review_title` / `review_body` |
   | 422 em lista | último item de `loc` |

8. **Capa:** remover a aceitação de `data:image/`, que só existe para as capas de exemplo. A API exige `https://`.
9. **Rascunho de escrita:** `localStorage`, chave `livrinho:rascunho:v2`, com `savedAt`, validade de 7 dias, `asinBuscado` e valores com os nomes da API. Limpar ao publicar.
   - Se existir `livrinho:rascunho:v1` ainda válido, converter uma vez e apagar: `affiliateLink`→`affiliate_url`, `reviewerRating`→`reviewer_rating`, `bookTitle`→`book_title`, `bookAuthor`→`book_author`, `bookYear`→`book_year`, `bookISBN`→`book_isbn`, `bookGenre`→`book_genre`, `bookCover`→`image_url`, `reviewTitle`→`review_title`, `reviewText`→`review_body`.
10. **401 ao salvar:** nada pode se perder. Na escrita, o rascunho já está guardado. Na edição, guardar os valores em `sessionStorage` (`livrinho:edicao:<slug>`), ir ao login e, na volta, restaurar e apagar. Desligar o aviso de saída (`beforeunload`) antes desse redirecionamento.
11. **Depois de publicar:** ir para `/reviews` com o aviso "Review de “X” publicado", passado por `sessionStorage`.
12. Lista de gêneros sugeridos: valores distintos de `GET /api/reviews?limit=100&excerpt=true`. Se falhar, o campo funciona sem sugestões.
13. O autor do review começa vazio. O protótipo usa "Livrinho" só como exemplo.

### 4.3 Arquivos alterados

| Arquivo | Alteração |
|---|---|
| `admin/reviews/new.html` | Trocar pelo HTML enxuto do protótipo, com `<body data-modo="novo">`. Manter `noindex` e `referrer`. Carregar `comum.js`, `review-meta.js` e `review-editor.js` |
| `index.html` | Menu: acrescentar "Reviews" (`/reviews`). Manter "Escrever review" visível, apontando para `/admin/reviews/new.html`. Subir `?v=` |
| `review.html` | Mesmo menu. Remover a segunda carga de `review-meta.js` (linha 84, `?v=1`). Subir `?v=` |
| `login.html` | Carregar `/assets/comum.js` antes de `app.js`. Trocar o texto "Peça as credenciais reais à equipe..." por "Entre para escrever e editar reviews." e remover a caixa técnica sobre `POST /api/auth/login`. Subir `?v=` |
| `assets/app.js` | Em `initLogin`: usar `nextSeguro(next, "/admin/reviews/new.html")` e `location.replace`, para o "voltar" não cair no login. Ao abrir já logado, ir direto ao destino. Diferenciar 401 (senha errada), 429 (muitas tentativas) e outros erros. Em `initLogoutButton`: usar `LivrinhoComum.sair()`. Em `renderOtherBooks`: o link abre o review, não a Amazon |
| `assets/review-meta.js` | Em `bookCard`, `slideMarkup` e `miniBookMarkup`: `href` sempre `/review.html?book=<slug>`, sem `target` nem `rel` de afiliado. Em `hasDiscountPct`: calcular pelos dois preços e usar `discountPct` só na falta deles |
| `assets/style.css` | Só o necessário para o novo item de menu em telas de até 640 px |
| `assets/admin.js` | Remover do repositório quando `new.html` não o usar mais. No servidor, manter até o fim da observação, por causa do rollback |

Subir a versão (`?v=`) de todo CSS e JS alterado, em **todas** as páginas que o carregam. O Cloudflare guarda `/assets/` por 4 horas.

Os botões de compra em `review.html` continuam levando à Amazon com `rel="sponsored nofollow noopener"`.

### 4.4 Fluxo de login (R12)

```mermaid
flowchart TD
  A["Clique em Escrever review"] --> B["/admin/reviews/new.html"]
  B --> C{"Há sessão?"}
  C -- sim --> F["Formulário de escrever review"]
  C -- "não (401)" --> D["/login.html?next=/admin/reviews/new.html"]
  C -- "erro de rede ou 5xx" --> E["Mensagem com Tentar de novo"]
  D --> G{"Senha correta?"}
  G -- sim --> F
  G -- não --> D
```

O mesmo vale para `edit.html?book=<slug>`: depois do login, a pessoa volta ao review que ia editar. O formulário não pode aparecer, nem por um instante, antes da confirmação da sessão.

## 5. Servidor web e SEO

#### `nginx.conf` (usado em produção)
1. Rotas novas:

```nginx
location = /reviews {
    root /usr/share/nginx/html;
    try_files /reviews.html =404;
}
location = /reviews/ { return 301 /reviews; }
```

2. Trocar o `location /` genérico por uma lista de permitidos: `= /`, `= /index.html`, `= /review.html`, `= /reviews.html`, `= /login.html`, `^~ /assets/` e `^~ /admin/`, com `try_files $uri =404`. O resto responde 404. Manter os blocos de `robots.txt`, `sitemap.xml`, `/api/`, `/api/auth/login` e `/health`.
3. A cópia de trabalho tem um `location /reviews/` (com fallback para `index.html`) que não está em produção. Removê-lo: ele mostraria a home em `/reviews/<slug>/`.

#### `docker-entrypoint.sh` e `Dockerfile` (usados só no CI)
- `docker-entrypoint.sh`: as mesmas duas rotas, com `\$` escapado dentro do heredoc.
- `Dockerfile`: `COPY reviews.html /usr/share/nginx/html/`. Remover o `COPY SPEC-MVP.md`, que publica um documento interno.

#### `sitemap.xml`
Acrescentar `https://livrinhos.shrimpdev.com/reviews` **depois** da home, pois `ci_smoke.sh` confere a primeira entrada. Editar à mão: `scripts/generate-seo.sh` põe barra no fim de todo caminho.

#### Scripts de verificação
- `ci_smoke.sh`: incluir `/reviews`, `/admin/reviews/edit.html` e os assets novos na matriz de 200. Incluir `/docker-compose.yml`, `/app/db.py` e `/nginx.conf` nos casos que devem dar 404.
- `validate.sh`, linhas 93 e 126: procurar `Escrever review` e `data-modo="novo"` no lugar de `Novo review` e `affiliate-link`.

## 6. Publicação

> **Não usar `./deploy.sh vps` nem `make vps-deploy`.** O script aponta para outro servidor por padrão (`163.176.214.179`), roda `rsync --delete` e sobrescreve o `.env` remoto. O servidor correto é `147.15.74.174`. Seguir o processo já usado em `DEPLOYMENT_REGISTRY.md` e `docs/rollback-runbook-hml.md`.

Homologação e produção exigem APROVADO do QA e da segurança. A autorização do Patrick está na seção 0.4.

### 6.1 Antes de publicar
1. Banco: nada a aplicar. A `0008` já está em uso.
2. **A homologação usa o mesmo banco da produção** (confirmado em `t_6403e3e6`). Um review publicado em homologação aparece no site real.
3. Anotar imagem e digest dos backends em execução e os hashes dos arquivos servidos.

### 6.2 Homologação
1. **Backend:** construir a imagem **na VPS**, que é aarch64: imagem feita aqui, em x86_64, não roda lá. Usar o conteúdo do commit, sem `app/tests/`, porque o Dockerfile copia `app/` inteiro e levaria o servidor de teste. Tag: `book-reviews-backend:hml-<commit>`. Testar antes em `127.0.0.1:8011` e só então subir em `127.0.0.1:8090`, preservando o container atual com outro nome.
2. **Frontend:** depois do pré-plano, o container serve a pasta `site/`. Confirmar pelo hash (runbook, seção 0) antes de copiar.
3. Fazer backup da pasta servida (runbook, seção 2.1), copiar a lista da seção 6.4 e conferir os hashes por HTTP.
4. Ajustar o nginx da homologação com as rotas da seção 5, rodar `nginx -t` e recarregar.
5. Rodar o roteiro da seção 7.3.

### 6.3 Produção
Publicar backend e frontend na mesma janela, sem criar reviews no intervalo: o formulário antigo não envia preço, e o backend novo não o grava mais na extração.

1. Backup: `sudo cp -a /opt/book-reviews /opt/book-reviews.bak-<UTC>`.
2. Backend: promover a **mesma imagem aprovada**, sem reconstruir. Manter porta, rede, política de restart e variáveis. Renomear o container anterior para `book-reviews-backend-old-<UTC>`.
3. Conferir `/health`, `/api/reviews` e `/api/reviews/saboroso-cadaver`.
4. Frontend: copiar os arquivos da seção 6.4 **sobre** os existentes; HTML por último, para não apontar para asset que ainda não chegou.
5. `nginx.conf`: sobrescrever o conteúdo no lugar. Trocar o arquivo com `mv` muda o inode e o container continua lendo o antigo. Depois: `docker exec book-reviews-web nginx -t && docker exec book-reviews-web nginx -s reload`.
6. Rodar o smoke da seção 7.4.
7. Registrar em `DEPLOYMENT_REGISTRY.md`: commit, imagem, digest, backup, verificações e rollback.

**Depois da publicação, o Patrick faz o primeiro uso real:** entrar, abrir a edição de `saboroso-cadaver`, buscar as informações e salvar. Os agentes não têm a senha nem devem gravar em produção. Esse passo não segura o fechamento dos cards.

### 6.4 Lista de arquivos do frontend

```text
index.html  review.html  reviews.html  login.html
admin/reviews/new.html  admin/reviews/edit.html
assets/app.js  assets/comum.js  assets/reviews-list.js  assets/review-editor.js
assets/review-meta.js  assets/seo.js
assets/style.css  assets/comum.css  assets/reviews-list.css  assets/review-editor.css
assets/favicon.svg  sitemap.xml  nginx.conf
```

Não enviar `prototipos/`, `app/`, `docs/`, `qa-evidence/`, `backups/`, `*.bak` nem `*.spec.js`.

### 6.5 Rollback
Não há migração nova, então voltar o código basta.

1. **Frontend primeiro:** copiar de volta os arquivos do backup, por cima dos atuais, e recarregar o nginx. Não usar o `rm -rf /opt/book-reviews` que está no registro: recriar a pasta muda o inode, e o container segue preso à antiga.
2. **Backend depois:** `docker rm -f book-reviews-backend`, renomear `book-reviews-backend-old-<UTC>` de volta e `docker start book-reviews-backend`.

Voltar se: `/health` falhar, a home ou um review não abrir, o login não funcionar, houver 5xx repetido ou uma edição gravar dado errado.

## 7. QA

### 7.1 Ambiente de teste local
Criar `app/tests/e2e_server.py`: a aplicação real, com `get_reviews_table`, `get_books_table` e `get_authors_table` trocados por `MemoryTable`, `fetch_page` devolvendo as páginas salvas em `app/tests/fixtures/` e as pausas zeradas. O mesmo processo serve os arquivos estáticos e a rota `/reviews`. Assim os testes exercitam o backend de verdade sem tocar em banco nem na Amazon.

- O cookie de sessão é `Secure`. Abrir por `http://localhost:<porta>` e confirmar que o navegador o aceita; não afrouxar o cookie no código do produto.
- A porta 4173 já está ocupada por um `http.server` nesta máquina. Usar outra e passá-la por `LB_BASE`.
- Carga: pelo menos 45 reviews, um deles sem nenhum dado de livro.
- Login com uma senha só de teste, definida no próprio arquivo. Nenhum agente precisa da senha real.
- Quem cria é o back-end; front-end e QA usam.

### 7.2 Testes de navegador (Playwright)

Quem escreve e mantém estes arquivos é o front-end. O QA executa todos e acrescenta a própria verificação manual, sem editar o código.

| Arquivo | Alteração |
|---|---|
| `reviews-list.spec.js` (novo) | Busca com e sem acento nos três modos; as nove ordenações nos dois sentidos, com vazios no fim; 10, 20 e 100 por página; URL preservada ao recarregar; carregando, vazio e erro; HTML digitado aparece como texto |
| `reviews-inline-edit.spec.js` (novo) | Visitante não tem controles no HTML; título, gênero e nota salvam por mouse e teclado; desfazer; falha restaura o valor; 401 oferece login |
| `review-editor.spec.js` (novo) | Escrever e editar: busca completa, parcial, com falha e com o link alterado no meio; campos em branco publicam; troca de livro limpa e envia todos os dados; rascunho sobrevive a recarga; conversão do rascunho v1; 401 não perde texto |
| `login-next.spec.js` (novo) | Visitante em "Escrever review" → login → formulário; volta a `edit.html?book=x`; já logado pula o login; `//evil.com`, `/\evil.com`, `https://evil.com` e `javascript:` caem no destino padrão, e `/.//evil.com` nunca sai do site; depois de "Sair", a página de escrita pede login |
| `capa-cover-binding.spec.js` | Atualizar para os IDs novos (`#affiliate_url`, `#image_url`, `#buscar`, `#salvar`...). Capa vazia deixa de ser erro |
| `mobile-review.spec.js` | Atualizar a parte do formulário, a partir da linha 43 |
| `lb_authz.spec.js` | Responder 401 em `/api/auth/session` com `page.route`, em vez de depender do servidor |
| `home-render-race.spec.js`, `review-author.spec.js`, `meta-render-regression.spec.js` | Devem continuar passando sem alteração |

Alguns desses testes sobrescrevem `mobile-*.png` na raiz. Não incluir essas imagens no commit por acidente.

O roteiro do protótipo, com os casos já pensados, está em `/tmp/render-v2.js`. É um arquivo temporário: copiar para o projeto se for reaproveitar.

### 7.3 Critérios de aceite

| # | Critério |
|---|---|
| A1 | Visitante clica em "Escrever review", entra e chega ao formulário sem outro clique |
| A2 | Visitante não vê nenhum controle de edição, e `PATCH` e `POST` sem sessão respondem 401 |
| A3 | `/reviews` mostra 20 por página, e a busca encontra itens de qualquer página |
| A4 | Título, gênero e nota editados na tabela continuam iguais depois de recarregar e aparecem na página pública |
| A5 | Buscar informações na edição e sair sem salvar **não** altera o site |
| A6 | Review com autor, gênero, ano, ISBN, capa e preço em branco é publicado e aparece sem "0", "null" ou "undefined" |
| A7 | "Publicar" deixa o review visível na hora, em `/reviews` e na home |
| A8 | Falha na Amazon, na rede ou na sessão não apaga nada do que foi escrito |
| A9 | "Sair" encerra a sessão de verdade: `/api/auth/session` passa a responder 401 |
| A10 | Sem rolagem lateral em 320, 360, 390, 768, 1024, 1240 e 1440 px; alvos de toque de 44 px no celular |
| A11 | Tudo funciona só com teclado, com foco visível, rótulos nos campos e erros anunciados |
| A12 | "Ver review" abre o review; "Comprar na Amazon" abre a Amazon com a tag |
| A13 | `/docker-compose.yml`, `/app/db.py` e `/nginx.conf` respondem 404 |
| A14 | Nenhum erro no console, exceto o 401 esperado de `/api/auth/session` para visitante |

Comparar o visual com as imagens de `prototipos/v2/*.png` em 1280 e 390 px. Guardar evidências em `qa-evidence/<id-da-tarefa>/`.

**Homologação é só leitura.** O banco é o da produção. Tudo o que grava é testado no servidor local da seção 7.1.

### 7.4 Smoke de produção (só leitura)

```bash
H=https://livrinhos.shrimpdev.com
for p in / /reviews /review.html /login.html /admin/reviews/new.html /admin/reviews/edit.html \
         /assets/comum.js /assets/reviews-list.js /assets/review-editor.js /assets/review-meta.js \
         "/api/reviews?limit=1&excerpt=true" /sitemap.xml; do
  echo "$(curl -s -o /dev/null -w '%{http_code}' "$H$p") $p"      # esperado: 200
done
for p in /docker-compose.yml /app/db.py /nginx.conf /PLANO.md; do
  echo "$(curl -s -o /dev/null -w '%{http_code}' "$H$p") $p"      # esperado: 404
done
curl -s -o /dev/null -w '%{http_code}\n' "$H/api/auth/session"    # esperado: 401
curl -s -o /dev/null -w '%{http_code}\n' -X PATCH -H 'Content-Type: application/json' \
  -d '{"reviewer_rating":5}' "$H/api/reviews/nao-existe"          # esperado: 401
```

Depois, no navegador: home, lista, um review e o fluxo A1. Acompanhar os logs do backend em busca de `ERROR`, `Traceback` e 5xx.

## 8. Cards

```mermaid
flowchart LR
  NG1["NG-1<br/>devops: fechar arquivos"] --> NG2["NG-2<br/>QA"] --> NG3["NG-3<br/>devops: publicar"]
  BE1["BE-1<br/>back-end: API"] --> FE1["FE-1<br/>sessão e login"] --> FE2["FE-2<br/>lista"] --> FE3["FE-3<br/>formulário"] --> IN1["IN-1<br/>devops: rotas e scripts"]
  NG1 --> IN1
  IN1 --> SEC1["SEC-1"] & SEO1["SEO-1"] & QA1["QA-1<br/>fluxos"] & QA2["QA-2<br/>telas"]
  NG3 --> HM1
  SEC1 & SEO1 & QA1 & QA2 --> HM1["HM-1<br/>homologação"] --> QA3["QA-3"] --> PR1["PR-1<br/>produção"] --> QA4["QA-4"] --> DOC1["DOC-1"]
```

### 8.1 Criar todos de uma vez

O script lê os blocos da seção 8.2, junta o bloco `COMUM` a cada um e cria os cards com pais e pasta corretos. Rodar primeiro sem `--criar`: ele só mostra o que faria. Repetir não duplica.

```bash
python3 - --criar <<'PY'
import json, re, subprocess, sys
PLANO = "/home/hermes/projects/shrimpdev/book-reviews/prototipos/v2/PLANO-IMPLEMENTACAO.md"
PASTA = "dir:/home/hermes/worktrees/livrinho/shrimpdev/book-reviews"
blocos = re.findall(r'^```text card=(\S+)(?: perfil=(\S+) pais=(\S+) titulo="([^"]+)")?\n(.*?)^```', open(PLANO).read(), re.M | re.S)
comum = next(b[4] for b in blocos if b[0] == "COMUM")
ids = {}
for card, perfil, pais, titulo, corpo in blocos:
    if card == "COMUM":
        continue
    pais = [] if pais == "-" else pais.split(",")
    if "--criar" not in sys.argv:
        print(f"{card:6} {perfil:22} pais={pais} {titulo}")
        assert all(p in ids for p in pais), f"pai fora de ordem em {card}"
        ids[card] = card
        continue
    cmd = ["hermes", "kanban", "--board", "livrinho-book-reviews", "create", f"{card} · {titulo}", "--assignee", perfil,
           "--body-file", "-", "--workspace", PASTA, "--priority", "50", "--idempotency-key", f"livrinho-v2-{card}", "--json"]
    for p in pais:
        cmd += ["--parent", ids[p]]
    r = subprocess.run(cmd, input=corpo + "\n" + comum, text=True, capture_output=True, check=True)
    ids[card] = json.loads(r.stdout)["id"]
    print(card, ids[card], perfil)
PY
```

### 8.2 Textos dos cards

```text card=COMUM
--- REGRAS DESTE PLANO ---
PLANO (contrato; leia as seções citadas): /home/hermes/projects/shrimpdev/book-reviews/prototipos/v2/PLANO-IMPLEMENTACAO.md
PROTÓTIPO (só leitura): /home/hermes/projects/shrimpdev/book-reviews/prototipos/v2/
CÓDIGO: /home/hermes/worktrees/livrinho/shrimpdev/book-reviews, branch feat/livrinho-reviews-v2. É uma exceção combinada à
  regra de salvar em ~/projects. Evidências: /home/hermes/projects/shrimpdev/book-reviews/qa-evidence/<card>/.
GIT: no git, os caminhos começam com shrimpdev/book-reviews/. Adicione arquivo por arquivo. Nunca use add . , add -A, push,
  reset nem stash. Se aparecer index.lock, espere e repita.
TESTES: Python em /home/hermes/projects/shrimpdev/book-reviews/.venv-test/bin/python. node_modules é um link: não versionar.
  Não usar as portas 4173, 8080, 8088 nem 8090 a 8094 desta máquina.
SUBAGENTES: em card, action continue não funciona. Para corrigir, abra outro subagente com contexto completo e o diff atual.
LIMITES: só cards de publicação acessam a VPS. Ninguém grava no banco real. Só mexa nos arquivos do seu card.
FIM: complete exige prova: commit, arquivos, comandos e saída. Revisor que reprovar usa block com o motivo, nunca complete.
```

```text card=NG-1 perfil=devops-specialist pais=- titulo="nginx: servir só os arquivos públicos"
OBJETIVO: o site deixar de servir arquivos internos (docker-compose.yml, app/, nginx.conf, *.md). Sem publicar ainda.
CONTRATO: seção 5, nginx.conf, itens 2 e 3. As rotas /reviews NÃO entram aqui.
ARQUIVO: nginx.conf.
1. Trocar o location / genérico pela lista de permitidos. Não incluir o location /reviews/ da cópia antiga.
2. Testar num contêiner nginx:alpine descartável em 127.0.0.1:18200, com o checkout montado só para leitura e um host
   "backend" fictício (--add-host backend:127.0.0.1). Rodar nginx -t.
ACEITE: 200 em /, /index.html, /review.html, /login.html, /admin/reviews/new.html, /robots.txt, /sitemap.xml, /health e em
  todo asset citado nas páginas. 404 em /docker-compose.yml, /app/db.py, /nginx.conf, /PLANO.md, /.env e /admin/x.
ENTREGAR: commit e a tabela rota -> código.
```

```text card=NG-2 perfil=qa-specialist pais=NG-1 titulo="QA: lista de arquivos públicos do nginx"
OBJETIVO: confirmar o aceite de NG-1 a partir do commit, em contêiner próprio (porta 18201). Não editar nada.
1. Repetir a tabela rota -> código do NG-1.
2. Abrir home, review e login no navegador e conferir que nenhum arquivo próprio do site dá 404.
3. Tentar /assets/../app/db.py, /admin/../nginx.conf e /assets/admin.js.bak: nenhum pode devolver conteúdo interno.
VEREDITO: APROVADO ou REPROVADO, com o commit testado.
```

```text card=NG-3 perfil=devops-specialist pais=NG-2 titulo="Publicar o nginx.conf restrito"
PRÉ-CONDIÇÃO: NG-2 com APROVADO no texto.
ACESSO E SERVIDOR: os mesmos do card t_71061b7d e da seção 6. Publicar SÓ o nginx.conf do commit aprovado.
1. Homologação: aplicar as mesmas regras em nginx-hml.conf, com backup. nginx -t, reload, conferir.
2. Produção: backup de /opt/book-reviews/nginx.conf. Sobrescrever o conteúdo no lugar (nunca mv). nginx -t e reload em
   book-reviews-web. Se nginx -t falhar, restaurar sem recarregar.
3. Conferir em https://livrinhos.shrimpdev.com: páginas e assets 200; /docker-compose.yml, /app/db.py e /nginx.conf 404.
FALHOU: restaurar o backup e recarregar. ENTREGAR: tabela rota -> código, backup e comando de volta.
```

```text card=BE-1 perfil=back-end-specialist pais=- titulo="API: editar, publicar, ordenar, sair e servidor de teste"
OBJETIVO: entregar a API que as telas novas usam e o servidor local de teste.
CONTRATO: seções 3.1, 3.2, 3.3 e 7.1. Nenhuma migração. Divergência do contrato: pare e avise o project-manager.
ARQUIVOS: app/** (menos os listados em "Sem mudança" na 3.2).
FICAM COM VOCÊ: contrato, regra do que o PATCH valida, desfazer books quando reviews falha e revisão final.
FATIAS SUGERIDAS (a divisão é sua; reviews.py é sempre em série):
  a. PILOTO: logout em app/api/routers/auth.py + test_logout.py. Avalie o resultado antes de abrir as outras.
  b. app/schemas.py + app/publication.py. Em paralelo com c.
  c. app/books_store.py + app/authors_store.py + ajustes em test_lb16_books_slug.py e test_book_metadata.py.
  d. tests/fakes.py, order() nos fakes atuais e list_reviews (ordem e excerpt) + test_list_order_excerpt.py.
  e. create_review com publish + test_create_publish.py.
  f. update_review + test_update_review.py.
  g. tests/e2e_server.py.
ACEITE: suíte inteira passa, com todos os casos da 3.3; os testes antigos só mudam onde a 3.3 autoriza.
  Com o e2e_server em http://localhost:<porta>: login 200, lista, PATCH de nota, publish e logout funcionam no navegador.
ENTREGAR: commits, saída do pytest, como subir o e2e_server e a senha de teste. Isso libera o front-end.
```

```text card=FE-1 perfil=front-end-specialist pais=BE-1 titulo="Sessão, login, sair e menu"
OBJETIVO: clicar em "Escrever review" sem sessão leva ao login e, ao entrar, à página de escrever review.
CONTRATO: seções 4.2 (comum.js), 4.3 (index, review, login, app.js, review-meta.js, style.css) e 4.4.
VISUAL: o atual do site e o do protótipo. NÃO aplicar shrimpdev/brand-design.
ARQUIVOS: assets/comum.js, assets/comum.css, assets/app.js, assets/review-meta.js, assets/style.css, index.html, review.html,
  login.html, login-next.spec.js, lb_authz.spec.js.
FICAM COM VOCÊ: nextSeguro, o que mostrar quando a sessão não pode ser verificada e a revisão final.
FATIAS SUGERIDAS:
  a. PILOTO: comum.js e comum.css, copiando de prototipos/v2/comum.css e do toast() de exemplo.js.
  b. app.js e login.html (todo o app.js é desta fatia). c. index.html, review.html, review-meta.js, style.css.
  d. login-next.spec.js e lb_authz.spec.js.
ATENÇÃO: enquanto FE-3 não chega, /admin/reviews/new.html continua com admin.js. O fluxo já deve funcionar com ele.
ACEITE: login-next.spec.js passa contra o e2e_server, com todos os casos da 7.2; home-render-race, review-author e
  meta-render-regression passam sem alteração; "Ver review" abre o review.
```

```text card=FE-2 perfil=front-end-specialist pais=FE-1 titulo="Página /reviews: lista, busca, ordem, páginas e edição na tabela"
OBJETIVO: a lista do protótipo funcionando com a API real.
CONTRATO: seções 1 (R1 a R6), 4.1 e 4.2 (reviews.html e reviews-list.js). Visual: prototipos/v2/lista-*.png.
ARQUIVOS: reviews.html, assets/reviews-list.css, assets/reviews-list.js, reviews-list.spec.js, reviews-inline-edit.spec.js.
FICAM COM VOCÊ: estado na URL, comportamento em 401 e em erro, comparação com as imagens e revisão final.
FATIAS SUGERIDAS (reviews-list.js é em série):
  a. copiar lista-reviews.html e separar em HTML, CSS e JS, sem os itens "Não portar" da seção 1.
  b. trocar os dados de exemplo pela API; carregando, vazio e erro. c. edição na tabela com PATCH, desfazer e 401.
  d. os dois arquivos de teste.
ACEITE: os dois specs passam contra o e2e_server; visitante não recebe controle de edição no HTML; igual às imagens em
  1280 e 390 px; sem rolagem lateral nas larguras de A10.
```

```text card=FE-3 perfil=front-end-specialist pais=FE-2 titulo="Escrever e editar review no mesmo formulário"
OBJETIVO: as duas páginas com o mesmo formulário, busca do livro abaixo do link e publicação que publica de verdade.
CONTRATO: seções 1 (R7 a R12), 4.1, 4.2 (edit.html e review-editor.js) e 4.3 (new.html, admin.js).
ARQUIVOS: admin/reviews/new.html, admin/reviews/edit.html, assets/review-editor.css, assets/review-editor.js,
  assets/admin.js (remover), review-editor.spec.js, capa-cover-binding.spec.js, mobile-review.spec.js.
FICAM COM VOCÊ: regras de preenchimento da busca, rascunho e retorno do login sem perder texto, revisão final.
FATIAS SUGERIDAS (review-editor.js é em série):
  a. copiar as duas páginas, editor.css e editor.js; sessão primeiro; carregar o review na edição.
  b. busca pela API, com a conversão de campos. c. publicar, salvar e erros do servidor nos campos.
  d. rascunho v2, conversão do v1 e 401. e. testes.
ACEITE: review-editor.spec.js cobre os casos da 7.2 e passa; review com dados do livro em branco é publicado; buscar e sair
  sem salvar não altera nada; nenhuma página carrega mais admin.js; todos os *.spec.js do projeto passam.
```

```text card=IN-1 perfil=devops-specialist pais=FE-3,NG-1 titulo="Rotas, sitemap, Dockerfile e scripts"
OBJETIVO: /reviews servida pelo nginx e verificações atualizadas. Sem publicar.
CONTRATO: seção 5 inteira, menos o que NG-1 já fez.
ARQUIVOS: nginx.conf, docker-entrypoint.sh, Dockerfile, sitemap.xml, ci_smoke.sh, validate.sh.
1. Acrescentar /reviews, o redirecionamento de /reviews/ e /reviews.html na lista de permitidos.
2. Conferir que todo CSS e JS alterado no branch subiu de ?v= em todas as páginas: comparar com o primeiro commit do branch.
ACEITE: nginx -t em contêiner; ci_smoke.sh passa (escolher HOST_HTTP_PORT livre e derrubar o contêiner no fim); /reviews 200,
  /reviews/ 301 para /reviews, arquivos internos 404. ENTREGAR: commit final do branch, que passa a ser o CANDIDATO.
```

```text card=SEC-1 perfil=security-specialist pais=IN-1 titulo="Revisão de segurança do candidato"
OBJETIVO: revisar git diff <BASE>..<candidato>. Só leitura. O candidato é o commit entregue em IN-1.
RESPONDA CADA ITEM com arquivo e linha:
1. PATCH, POST e DELETE exigem sessão? O logout apaga o cookie com os mesmos atributos?
2. O PATCH recusa campo desconhecido, status, slug, asin e affiliate_tag?
3. nextSeguro resiste a //x, /\x, /.//x, https://x e javascript:?
4. Todo dado da API e da busca é escapado antes de ir para innerHTML, em reviews-list.js, review-editor.js e review-meta.js?
5. image_url e affiliate_url aceitam só https da origem esperada?
6. Erros e logs não expõem URL com tag, credencial nem detalhe interno? Há segredo em arquivo servido?
7. O nginx serve só o que é público? A imagem de produção fica sem app/tests (servidor e senha de teste)?
VEREDITO: APROVADO, ou achados com gravidade. Alto ou crítico: block com a correção sugerida.
```

```text card=SEO-1 perfil=google-seo pais=IN-1 titulo="Revisão de SEO de /reviews"
OBJETIVO: revisar no código do candidato. A página ainda não está publicada.
CONFERIR: title, description e canonical de /reviews; um h1; index na lista e noindex em admin e login; sitemap com a home
  primeiro e /reviews sem barra final; link interno da home e do review para /reviews; rel="sponsored nofollow" só nos links da
  Amazon; canonical sem parâmetros de busca. A lista é montada no navegador: diga se isso impede a indexação ou só a atrasa.
VEREDITO: APROVADO, ou até 5 correções concretas com arquivo. Melhorias futuras: listar à parte, sem reprovar.
```

```text card=QA-1 perfil=qa-specialist pais=IN-1 titulo="QA local: fluxos e dados"
OBJETIVO: aprovar o candidato quanto a A1 a A9, A12 e A13 (seção 7.3). Não corrigir nada.
1. git archive do candidato numa pasta temporária nova; testar a partir dela.
2. pytest completo. Todos os *.spec.js contra o e2e_server em porta livre, com LB_BASE em http://localhost.
3. À mão, no navegador, com a senha de teste: visitante -> login -> escrever -> buscar -> publicar -> aparece na lista;
   editar na tabela e recarregar; editar tudo e salvar; buscar e sair sem salvar; sair e tentar editar.
4. Provocar: sessão expirada no meio da edição, busca que falha, título repetido, texto curto, preço anterior menor.
VEREDITO: uma linha por critério, com o comando ou os passos e o resultado. Critério não testado é NÃO TESTADO e impede APROVADO.
```

```text card=QA-2 perfil=qa-specialist pais=IN-1 titulo="QA local: telas, celular e teclado"
OBJETIVO: aprovar o candidato quanto a A10, A11 e A14 (seção 7.3) e ao visual. Não corrigir nada.
1. Subir o e2e_server do candidato em porta livre, diferente da usada em QA-1.
2. Capturar /reviews (visitante e logado), new.html e edit.html em 390 e 1280 px e comparar com prototipos/v2/*.png.
   Diferenças esperadas: seção 1, "Onde o produto difere do protótipo".
3. Medir rolagem lateral em 320, 360, 390, 768, 1024, 1240 e 1440 px, nas quatro telas.
4. Só com teclado: buscar, ordenar, trocar de página, editar título, gênero e nota, publicar. O foco nunca some.
5. Review sem dados de livro: nada de "0", "null" ou "undefined".
VEREDITO: uma linha por critério, com a imagem ou a medida. Imagens na pasta de evidências.
```

```text card=HM-1 perfil=devops-specialist pais=SEC-1,SEO-1,QA-1,QA-2,NG-3 titulo="Homologação do candidato"
PRÉ-CONDIÇÃO: SEC-1, SEO-1, QA-1 e QA-2 com APROVADO no texto e no MESMO commit candidato.
CONTRATO: seções 6.1, 6.2 e 6.4. Servidor e acesso: os do card t_71061b7d.
1. Gerar o manifesto (hash de cada arquivo da 6.4) a partir do commit candidato.
2. Backend: imagem construída na VPS sem app/tests, testada em 127.0.0.1:8011 e depois em 8090.
3. Frontend e nginx-hml.conf, com backup. nginx -t e reload.
4. Conferir: todos os hashes por HTTP iguais ao manifesto; /reviews 200; PATCH sem sessão 401; logs sem erro novo.
NÃO gravar dados: o banco é o da produção. FALHOU: voltar ao estado anterior e conferir.
ENTREGAR: commit, digest da imagem, manifesto, backups e comandos de volta.
```

```text card=QA-3 perfil=qa-specialist pais=HM-1 titulo="QA em homologação, só leitura"
ACESSO: túnel http://127.0.0.1:18091 com Host livrinhos.shrimpdev.com. Nenhum POST, PATCH ou DELETE com sessão.
1. Hashes servidos iguais ao manifesto de HM-1.
2. /reviews com o dado real: busca por "cadaver" sem acento, ordenação e página; o review abre; "Comprar" leva à Amazon com tag.
3. Visitante: sem controle de edição; "Escrever review" e edit.html?book=saboroso-cadaver levam ao login com next correto.
4. PATCH e POST sem sessão: 401. Arquivos internos: 404. Home e review sem regressão em 390 e 1280 px.
VEREDITO: APROVADO ou REPROVADO, com commit e digest.
```

```text card=PR-1 perfil=devops-specialist pais=QA-3 titulo="Produção"
PRÉ-CONDIÇÃO: QA-3 com APROVADO no texto, para o mesmo commit e digest.
CONTRATO: seções 6.3, 6.4 e 6.5. Mesma imagem de homologação, sem reconstruir.
Backend e frontend na mesma janela. Assets antes do HTML. nginx.conf sobrescrito no lugar, nunca com mv.
CONFERIR: smoke da seção 7.4, hashes na origem e no domínio público, logs sem erro novo.
Qualquer falha: rollback da 6.5 na hora, conferir e registrar. ENTREGAR: digest, hashes, backup, comandos de volta e horário.
```

```text card=QA-4 perfil=qa-specialist pais=PR-1 titulo="QA em produção, só leitura"
1. Repetir QA-3 em https://livrinhos.shrimpdev.com, usando as URLs com ?v= que as páginas pedem.
2. Rodar o smoke da seção 7.4 e conferir home, /reviews, review e login em 390 e 1280 px.
REPROVADO: block e pedido imediato de rollback ao devops-specialist.
```

```text card=DOC-1 perfil=bibliotecario pais=QA-4 titulo="Registro da entrega"
Só com provas dos cards. Atualizar, sem criar documento novo:
1. DEPLOYMENT_REGISTRY.md: commit, digest, manifesto, backups, verificações e rollback.
2. README.md: páginas /reviews, new.html e edit.html, e como subir o e2e_server.
3. SPEC-MVP.md: busca, lista e edição deixaram de estar fora do escopo.
Commit só desses três arquivos, no branch da entrega.
```

### 8.3 Fechamento

O PM encerra a entrega quando QA-4 e DOC-1 estiverem concluídos e avisa o Patrick com: o que subiu, como voltar atrás e o convite para o primeiro uso real (seção 6.3).

O branch `feat/livrinho-reviews-v2` fica pronto para integrar. A integração no branch principal do repositório é decisão do Patrick, porque ele tem mudanças de outros projetos.

### 8.4 Git
- O repositório é `/home/hermes/projects`, com muitas mudanças de outros projetos. O worktree isola o trabalho, mas a regra continua: **nunca usar `git add .` nem `git add -A`**.
- Só entra no worktree o que está versionado. A preparação (0.3) já copia os arquivos que faltavam; se um card sentir falta de outro, avisar o PM em vez de recriar o arquivo.
- `prototipos/` e `.venv-test/` ficam só na pasta original: usar pelo caminho absoluto.
- Um commit por fatia aprovada, com a mensagem citando o card.

## 9. Riscos

| Risco | Como tratar |
|---|---|
| Homologação grava no banco de produção | Homologação só leitura (seção 7.3) |
| Cota do Copilot acaba no meio e o trabalho cai para modelo fraco | Checagem de modelo da seção 0.4 em cada entrega |
| Planejador com subagentes nunca foi usado num card real | Fatia piloto em BE-1 e FE-1. Se falhar duas vezes, o PM fecha o card em partes menores |
| Amazon bloqueia ou demora | A escrita não depende dela; só publicar um livro novo exige uma busca que funcione |
| Dois reviews do mesmo ASIN compartilham a linha em `books` | Aceito: editar o gênero de um muda o outro. O modelo atual prevê um review por livro |
| A lista de permitidos do nginx bloqueia um arquivo legítimo | `ci_smoke.sh` e o smoke cobrem todas as páginas e assets |
| Navegador com JS antigo em cache | Subir `?v=` em todas as páginas |
