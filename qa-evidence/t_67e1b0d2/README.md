# QA visual reteste: `t_67e1b0d2`

Data de verificação: 2026-12-29 (UTC). Alvo: `https://livrinhos.shrimpdev.com/review.html?book=saboroso-cadaver`. Nenhum dado foi criado/alterado.

## Resultado

**REPROVADO — a página pública não renderiza a review publicada.** A API retorna a review real (GET `/api/reviews/saboroso-cadaver` = 200, `status=published`, título/corpo preenchidos), mas o navegador mostra `Livro não encontrado`, sem capa e sem texto da review em todos os viewports. A resposta continua em `noindex, nofollow`.

## Medições do Chromium real

| Viewport | HTTP | innerWidth / scrollWidth | H1/render | Capa | Page errors |
|---:|---:|---:|---|---|---:|
| 360 | 200 | 360 / 360 | `Livro não encontrado`; texto de fallback | sem imagem; box 128×103 | 0 |
| 390 | 200 | 390 / 390 | `Livro não encontrado`; texto de fallback | sem imagem; box 128×103 | 0 |
| 640 | 200 | 640 / 640 | `Livro não encontrado`; texto de fallback | sem imagem; box 128×103 | 0 |
| 900 | 200 | 900 / 900 | `Livro não encontrado`; texto de fallback | sem imagem; box 128×103 | 0 |
| 1366 | 200 | 1366 / 1366 | `Livro não encontrado`; texto de fallback | sem imagem; box 320×90 | 0 |

Capturas: `review-360.jpg`, `review-390.jpg`, `review-640.jpg`, `review-900.jpg`, `review-1366.jpg` neste diretório.

## Evidência API/versão

- GET público `/api/reviews/saboroso-cadaver`: 200 e review publicada com `review_title`/`review_body` (dados confirmados via GET somente leitura).
- `/api/reviews`: 200.
- `/health`: 200.
- `assets/app.js` servido publicamente sha256 prefixo `aa082748115dd3ec`; arquivo local prefixo `512ddb605f67325b`.
- A resposta pública da página não fez requisição `/api/reviews/saboroso-cadaver`; o bundle servido ainda não liga a query `?book=` à API publicada. O código local contém uma versão mais recente que precisa ser validada/deployada sob os gates normais.
- A página pública ainda tem `<meta name="robots" content="noindex, nofollow">`.

## Comandos principais

- Playwright/Chromium headless, viewport 360/390/640/900/1366, página de produção; `pageerror=0`, `scrollWidth=innerWidth` em todos.
- `curl -A 'Mozilla/5.0 QA' https://livrinhos.shrimpdev.com/api/reviews/saboroso-cadaver` → HTTP 200.
- `curl -A 'Mozilla/5.0 QA' https://livrinhos.shrimpdev.com/health` → HTTP 200.

## Falha e responsável

- **Passos:** abrir a URL de review acima nos cinco tamanhos.
- **Esperado:** título, corpo e capa da review publicada `Saboroso Cadáver` carregam.
- **Obtido:** estado `Livro não encontrado`, sem capa/texto da review apesar da API retornar a review.
- **Gravidade:** alta (conteúdo publicado não fica visível ao leitor).
- **Responsável:** @front-end-specialist (ligar a página de review à API e mapear os campos; depois @devops-specialist publica após aprovação QA).
