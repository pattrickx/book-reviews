# QA móvel — capa de review.html

## Ambiente
- Navegador: Chromium (Playwright 1.66.1)
- Teste: emulação responsiva em navegador headless real
- Commit validado: 88cd88a
- Servidor local: http://127.0.0.1:4173
- Viewports: 360×800, 390×844 e 768×1024
- Cenário: mock da API `GET /api/reviews/teste-capa` com `cover_url` SVG 600×900

## Passos
1. Iniciar servidor estático na porta 4173.
2. Abrir `review.html?book=teste-capa`.
3. Interceptar a resposta de `GET /api/reviews/teste-capa` com dados de teste.
4. Renderizar em 360×800, 390×844 e 768×1024.
5. Capturar largura do documento, caixa da capa, estado da imagem, títulos e nomes acessíveis.
6. Executar `npx playwright test mobile-review.spec.js --reporter=line --workers=1`.

## Resultados por viewport
| Item | 360×800 | 390×844 | 768×1024 |
|---|---|---|---|
| Capa visível | Sim | Sim | Sim |
| Caixa da capa | 156×234 px | 156×234 px | 156×234 px |
| Imagem natural | 600×900 px | 600×900 px | 600×900 px |
| Estado `img-erro` | Não | Não | Não |
| Scroll horizontal | Não (`scrollWidth=clientWidth`) | Não | Não |
| Imagens sem `alt` | 0 | 0 | 0 |
| Links sem nome visível ou `aria-label` | 0 | 0 | 0 |
| Hierarquia principal | 1 `h1` | 1 `h1` | 1 `h1` |

## Evidências visuais
- `/home/hermes/projects/shrimpdev/book-reviews/mobile-review-360.png`
- `/home/hermes/projects/shrimpdev/book-reviews/mobile-review-390.png`
- `/home/hermes/projects/shrimpdev/book-reviews/mobile-review-768.png`
- `/home/hermes/projects/shrimpdev/book-reviews/mobile-editor-cover-360.png`
- `/home/hermes/projects/shrimpdev/book-reviews/mobile-review-fallback-360.png`

## Build e testes
- Playwright: **4 passed**.
- `node --check assets/app.js`: passa.
- `node --check assets/admin.js`: passa.
- `validate_static.sh`: resultado conhecido do card anterior, mas não repetido nesta rodada.

## Contraste e acessibilidade
- Correção aplicada no CSS: `.btn-primary` usa agora o gradiente fechado `#b04a66` → `#9c3c56` em `assets/style.css:170-174`.
- Contraste calculado: branco sobre `#b04a66` **≈5,22:1** e branco sobre `#9c3c56` **≈6,56:1**, ambos acima do mínimo WCAG 2.1 AA de 4,5:1 para texto normal.
- O botão continua com texto branco, peso 700 e 15,68px; a correção passou no critério de contraste dos dois extremos do gradiente.
- Esta rodada não encontrou overflow horizontal nem imagens sem texto alternativo.
- Não foi realizada inspeção em Safari/iOS físico, apenas emulação Chromium responsiva.

## Veredito desta rodada
- **Capa em review.html:** aprovado nos três viewports testados.
- **Layout responsivo:** aprovado, sem overflow horizontal observado.
- **Acessibilidade básica:** aprovado para nomes de links, `alt`, `h1` e contraste do botão `.btn-primary`.
- Esta documentação não substitui teste em dispositivo real. Pode-se concluir o card após a revisão final do QA.
