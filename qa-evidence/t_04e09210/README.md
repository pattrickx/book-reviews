# Evidência — separação autor do livro × autor da review (t_04e09210)

Ambiente: Chrome for Testing 1260 (headless, binário `~/.cache/ms-playwright/chromium-1260`),
servidor estático local `http://127.0.0.1:4173` (repo `~/projects/shrimpdev/book-reviews`).
Payload da API **mockado no browser** (page.route) com os campos do contrato local
(`app/schemas.py`): `book_author` = autor do LIVRO, `author_name` = autor da REVIEW.
Nenhuma escrita Supabase, nenhum deploy, nenhuma mudança de nginx.

## Testes (runner `run_author_spec.js`, spec `review-author.spec.js`)

Comando: `TMPDIR=/tmp LB_SHOT_DIR=$PWD/qa-evidence/t_04e09210 PLAYWRIGHT_BROWSERS_PATH=$HOME/.cache/ms-playwright node run_author_spec.js`

Resultado real (12/12 PASS, `ALL_SPECS_PASS`):

| # | Verificação | Resultado |
|---|---|---|
| 1 | `[data-role="book-author"]` = `Agustina Bazterrica` | PASS |
| 2 | `[data-role="review-author"]` = `por Patrick` | PASS |
| 3 | corpo da resenha não recebe "por Patrick" (nada hardcoded) | PASS |
| 4 | linha de metadados contém os dois nomes, separados | PASS |
| 5 | `author_name=null` → review-author oculto e vazio | PASS |
| 6 | `author_name=null` → nada de "Patrick"/"por" na linha | PASS |
| 7 | `author_name=null` → autor do livro continua no próprio elemento | PASS |
| 8 | `book_author` ausente → aviso neutro "Autor do livro não informado" | PASS |
| 9 | `book_author` ausente → autor da review não é usado como fallback | PASS |
| 10 | home: card mostra `Agustina Bazterrica` | PASS |
| 11 | home: card não troca autor da review pelo autor do livro | PASS |
| 12 | home sem erro de console | PASS |

`node --check`: `assets/app.js`, `assets/review-meta.js`, `review-author.spec.js`, `run_author_spec.js` → OK.

## Screenshots (viewport 390×900 celular; home 1280)

| Arquivo | O que mostra |
|---|---|
| review-authors-390.png | review.html com `book_author=Agustina Bazterrica` + `author_name=Patrick`: os dois nomes em elementos distintos (`data-role="book-author"` / `data-role="review-author"`). |
| review-no-review-author-390.png | `author_name=null`: linha do autor da reviewsome, autor do livro permanece, nenhum nome inventado. |
| home-authors-1280.png | card da home com "Autor do livro: Agustina Bazterrica" e "Resenha por Patrick". |

## Contrato do back-end verificado localmente

`app/.venv-test/bin/python -m pytest tests/test_review_metadados.py -q` → **6 passed**.
O GET público projeta `book_author` (de `books`) e `author_name` (de `authors`), ausente = `null`.

## Limites / o que NÃO foi verificado

- **HML ainda não reflete esta correção.** Medido agora (read-only):
  - `GET https://livrinhos.shrimpdev.com/api/reviews/saboroso-cadaver` e `?limit=3` NÃO retornam
    `book_author` nem `author_name` (0 ocorrências de cada chave no JSON) — a API em produção é
    versão anterior ao contrato local.
  - `GET /assets/review-meta.js` em produção → **404**; `assets/app.js?v=10` em produção não tem
    `data-role` (0 ocorrências). Ou seja, o front em produção é anterior a este fix.
  - Portanto a evidência HML só existe depois que o DevOps integrar back-end + front.
- Dados usados nos testes são mock (rotas do browser), não gravados no repo nem no banco.
- Não testado em Safari/iOS real, nem com contraste medido por ferramenta, nem vídeo.

## Hashes (SHA-256 / MD5) dos arquivos entregues

| Arquivo | SHA-256 | MD5 |
|---|---|---|
| assets/app.js | d75b0254deb31cfa253fd2dcbb7d6409408623ae149a82a0885c48913edd9373 | d5173ea66bfe9eeaadeb2c80b15b4b4c |
| assets/review-meta.js | 69cc78c99eb08c4d96233315fd0c0d68f934a150e3626987057d027a3bfab741 | 894ae15eb2c7f8dd24541b0f6779fb02 |
| assets/style.css | ba8470cc48053651817fbfcbd101a1d9ff05e362ea974073ce5663e7bab58cb5 | 1b9f00cf38dc3082d8c36cac26ea3f45 |
| review.html | e673d9c5fb995c1ec886e3188c39bbc0dc4e972240eee8296def917347e58f94 | c50d8606b2c1255491c3ba7a95021362 |
| index.html | 766a9fbc6f8fae0b1d1867276005e1871d234a41fab2dc51de42ba0f7e211300 | 5e03858ff352ee3eb368e91faf1a2fb0 |
| review-author.spec.js | 2a3ec3539efcd61251c9d081522ac410d0e023a3701acdfb52ac9236e8351111 | — |
| run_author_spec.js | 8ae1a2e34b2bcac2e4f8e1bb001ccc06affc7ad409ad14898faa2ba8407e21db | — |

Rollback: reverter `review.html` (remover `data-role`/parágrafo neutro), `assets/app.js`
(blocos de autor), `assets/review-meta.js` (linhas `author-book`/`Resenha por`) e os `?v=` nos HTML.
