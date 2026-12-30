# Evidência — t_0e5e1c7c: carousel da home mostra autor do livro e autor da review; correções de locator no spec

Ambiente: Chrome for Testing 1260 (headless), servidor estático local
`http://127.0.0.1:4173` (repo `~/projects/shrimpdev/book-reviews`), API **mockada no
browser** (`page.route`) com `book_author` (autor do LIVRO) e `author_name` (autor da
REVIEW) distintos. Nenhuma escrita no Supabase, nenhum deploy, nenhuma mudança de nginx.

## Antes (bug reportado pelo QA, 390px)

Carousel renderizava só `book.author` (`assets/app.js:195-214`): saída medida
`LDReview mais recente Livro da Corrida Patrick ★★★★★ Ver review R$ 39,90` — o
`book_author` aparecia só no card recente (`bookCard`), não no carousel. Os dois nomes
viam em elementos diferentes no card, mas no carousel o autor do livro era omitido.

## Depois (medição real)

`/tmp/lb-carousel-profile` + runner `_home_carousel_probe.js` (390×844), API mockada:

| Verificação | Antes | Depois |
|---|---|---|
| carousel mostra `Autor do Livro` | não | PASS |
| carousel mostra `Resenha por Patrick` | sim | PASS |
| carousel: `.author-book` e `.author` como linhas distintas (1/1) | não | PASS |
| rótulo `Autor do livro:` no carousel | não | PASS |
| card recente: autor do livro e autor da review rotulados | sim | PASS |
| overflow horizontal 390 (`scroll <= client`) | ok | PASS (390/390) |
| bundle `app.js` sem texto "por Patrick" fixo (só comentário de guarda) | ok | PASS |
| CSS tem estilos `.author-book` (slide + card) | não | PASS |

Resultado: `ALL_SPECS_PASS` (10 checks do runner custom, incluindo overflow e detecção
de hardcode no bundle servido).

## Specs corrigidos (locators apontados pelo QA)

`review-author.spec.js`:

- linha antiga 56 usava `.review-body` (wrapper invisível/no-op) → agora
  `[data-review-text]`, que é o container do corpo da resenha; além do "por Patrick",
  agora verifica que nenhum "Patrick" aparece no corpo (o nome do revisor não vaza para
  fora da linha de metadados).
- linha antiga 67 usava `.review-meta` sem escopo → strict mode violation (2 elementos,
  o segundo sendo o neutro oculto `[data-role="book-author-neutral"]`). Agora
  `p.review-meta.first()` — a linha de metadados real — e o neutro é testado pelo seu
  próprio `data-role`.

Comando e saída real:

```
node_modules/.bin/playwright test review-author.spec.js home-render-race.spec.js \
  meta-render-regression.spec.js mobile-review.spec.js
→ 17 passed (13.3s)

TMPDIR=/tmp node run_author_spec.js   (runner custom, 12 checks)
→ ALL_SPECS_PASS
```

## Escopo da correção (minimal / revisável)

| Arquivo | Mudança |
|---|---|
| `assets/app.js` | `bookCard()`: autor do livro em `<p class="author-book">Autor do livro: …</p>` e autor da review em `<p class="author">Resenha por …</p>` (ou neutro "Autor da review não informado"), sem fallback e sem hardcode. Carousel (`slide-info`): mesmo par de linhas, antes só `book.author`. |
| `assets/style.css` | estilos `.slide-info .author-book` / `.author.author-neutral` (justificação e tamanho) e `.book-card-body .author-book`, para os dois nomes ficarem visualmente distintos (autor do livro emoço/negrito, resenha em mudo). |
| `index.html`, `review.html` | `assets/app.js?v=10` → `?v=11` (invalida cache do bundle mudado). |
| `review-author.spec.js` | 2 locators corrigidos + asserção de que o corpo não contém o nome do revisor. |

Não alterados: `assets/review-meta.js` (renderer compartilhado), `assets/admin.js`
(página admin, sem relação com carousel), `assets/data.js`, HTML de review (já tinha
`data-role`), API/backend.

## O que não foi verificado

- Nenhum deploy/publicação em HML ou produção (fora do escopo deste card e bloqueado pelo
  gate de QA aprovado). O artefato local acima não substitui a integração em HML.
- Safari/iOS real e impressão; só Chromium headless.
- Contraste medido por ferramenta (mudança é tipográfica/marcação, não cor nova; tokens
  inalterados).

## Rollback

Reverter `assets/app.js` (par de autor no carousel e no card), `assets/style.css`
(blocos `.author-book`), `?v=11` nos dois HTML, e o diff de `review-author.spec.js`.
Backup/artefato: o commit fixado de referência continua sendo `3e9e9f9` para o front.
