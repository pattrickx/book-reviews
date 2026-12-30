# Plano — site de reviews de livros (Livrinho)

Protótipo construído em `~/projects/shrimpdev/book-reviews`, servido na porta **8081**.

## Páginas principais

### 1. Home — `index.html`
- Cabeçalho fofo com logo e navegação (Início / Escrever review).
- Hero com texto de apresentação e **carrossel automático** de livros (capa, título, autor, nota do revisor, preço e botão “Ver review”). Controles manual e dots; pausa ao passar o mouse.
- Seção “Livros recentes” com cards em grid: capa, título, autor, nota e link para a página de review.
- Faixa descontraída com a proposta do site.
- Rodapé.

### 2. Escrever review — `editor.html`
- Área administrativa protegida por sessão. O livro é carregado pela URL completa de afiliado usando `POST /api/affiliate/extract`; publicação bloqueada enquanto o status não for `verified`.
- **Link afilhado da Amazon** (input).
- **Nota de 0 a 5 com estrelinhas clicáveis** (0 = sem nota).
- **Título do review** e **Texto** (textarea).
- **Pré-visualização da página de review abaixo do formulário**, atualizada em tempo real: capa, nota do revisor, nota/avaliações da Amazon, preço/desconto e o texto digitado.
- Botões “Restaurar exemplo” e “Abrir página de exemplo”.
- Aviso de que é protótipo e que a tag de afiliado precisa ser trocada.

### 3. Página de review — `review.html?book=<id>`
- **Capa do livro à esquerda, fixa durante o rolagem** (sticky em desktop).
- Abaixo da capa: **nota do autor do review** (0–5) com estrelinhas.
- **Nota da Amazon + número de avaliações**.
- **Preço original e atual** com **% de desconto**; quando não há diferença, mostra apenas o preço original.
- **Qualquer informação clica no link de afiliado** da Amazon (capa, nota do revisor, nota da Amazon e preço).
- Ao lado/da direita: **outros livros mais recentes** apenas com capa e nota, cada um levando à sua página de review.
- Texto do review com título, autor/por, data, tempo de leitura, blockquote e CTA “Comprar na Amazon”.

## Design pedido
- Tema **rosinha e creme**, tons pastéis (rosa claro, lilás, menta) e visual fofo/arredondado.
- Fonte Quicksand, cartões brancos com bordas rosa suaves, sombras leves e detalhes decorativos.
- Responsivo: uma coluna no mobile; a capa deixa de ser sticky.

## Dados reais
- Catálogo público inicia vazio até haver dados extraídos e verificados pela API.
- Preços, capa e desconto exibidos vêm exclusivamente da resposta `verified` da extração.

## Mapa de publicação (bloqueio)

Formato obrigatório por livro, antes de remover exemplos ou tirar `noindex`:

- `id` e `title`
- `short_code` — código do link curto (não é ASIN)
- `asin` — ASIN real de 10 caracteres
- `affiliate_link` — link completo de afiliado
- `verification_status` — `pending`, `verified` ou `failed`
- `source` — `short_link`, `dp_link` ou `open_library`


Copy aprovada para o estado real:
- falha: `Link não reconhecido — livro não carregado.`
- demo: `Link de exemplo — não publicar`

Se criar `/robots.txt`, usar `User-agent: *` + `Allow: /` e só incluir `Sitemap` quando o domínio real estiver no ar; não apontar para `192.168.0.15:8081`.

## Validação já feita
- Servidor respondendo em `http://192.168.0.15:8081/` (HTTP 200 nas três páginas e arquivos).
- Carrossel, cards, editor e pré-visualização testados no navegador.
- Login de protótipo e carregamento por link afiliado testados (links por livro carregam o livro correto).
- Falha de extração reseta card/preview/rascunho para “livro não carregado”; input mantém o link tentado.
- Status de falha idêntico ao preview (`Link não reconhecido — livro não carregado.`), sem substituir por outra mensagem.
- Marcador `Link de exemplo — não publicar` no card, no preview e na página de review dos livros demo.
- Livro inválido em `review.html?book=...` mostra “Livro não encontrado” (sem fallback para outro livro; sidebar/CTA limpos). O servidor estático ainda responde 200 — 404 de verdade exige rota/prerender; a página fica no `noindex` no protótipo.
- `404` do endpoint de extração é tratado como “link/ASIN não encontrado” → status de falha; `501`/`X-Implemented: false` continua como “endpoint não implementado” (mock permitido).
- Build alinhado: hash do `assets/app.js` servido no 8081 = hash do repositório (versão `?v=6`).
- Home com carrossel/recente (3/3) e editor carregam; `initReview` só executa em URL com `?book=`, evitando “Livro não encontrado” fora da página de review.
- Info-boxes de review com `rel="sponsored nofollow noopener"`; `node --check` OK.
- Troca de livro, estrelas (incluindo 0), título e texto atualizam o preview.
- Capas carregando; links de afiliado apontando para o livro correto.
- Sem overflow horizontal no viewport testado (780 px).

## Gate v6 — validado
- @qa-specialist e @back-end-specialist validaram v6: status/preview unificados, marcador de demo, build hash igual, 404 do extract → falha e 501 → mock com marcador, home/review intactos e livro inválido com “Livro não encontrado” + `noindex` (HTTP 200 palativo).
- Próximo gate é o mapa real da cliente (livro → `short_code` → ASIN → link afiliado + `verification_status`). Sem mapa, exemplos e `noindex` permanecem; não há remoção global nem exposição de catálogo.
- Mobile 390×844: demo, falha e livro inválido sem overflow horizontal; o marcador de demo não quebra o layout no celular.
- Migração para prerender/slug: `/reviews/<slug>/` com 404 real para slug inexistente, canonical self e sitemap só com páginas `verified` (`lastmod` da review, não do preço); canonical de `?book` para o slug ou `noindex`; remoção de `noindex` por página somente após `verified`.

## Pendências para produção
- Apontar `book-reviews.shrimpdev.com` para este servidor (DNS/Cloudflare ou proxy) e servir em 80/443 com HTTPS.
- Substituir dados fictícios por reviews reais e por uma base de livros (API/JSON).
- Substituir o link de exemplo pelo link real da cliente e validar as regras do link Amazon.
- Revisão de acessibilidade (foco, contraste, textos alternativos) e teste em telas maiores.
- SEO: meta tags, sitemap, dados estruturados (Review/Book) e perfis sociais.