# Spec MVP — book-reviews.shrimpdev.com ("Livrinho")

**Status geral: BLOCKED** (2026-12-23). Credenciais e aprovações externas ainda não foram
confirmadas (Amazon Creators API/Associados, projeto Supabase, DNS/Cloudflare). O desenvolvimento
seguro sem credenciais pode e deve seguir (seção 8). Nenhuma credencial é registrada neste documento.

## 1. Escopo

Site de reviews de livros em pt-BR, MVP mínimo e publicável.

| Página | Conteúdo | Acesso |
|---|---|---|
| `/` | home: hero/carrossel, livros recentes, proposta, rodapé | público, indexável |
| `/reviews/<slug>/` | review completo: capa, nota do revisor, nota/votos Amazon, preço atual/original, % desconto, data de captura, texto, CTA de afiliado, livros próximos | público, indexável |
| `/admin/reviews/new` | criar review: link do livro, nota 0–5, título, texto, link afiliado, preview em tempo real | autenticado (admin) |
| `/404` | erro amigável com volta para a home | público |

Fora do MVP: contas de leitor, comentários, busca/filtros, login colaborativo, app mobile, páginas de
campanha e preço ao vivo.

## 2. Arquitetura e decisões

1. **Público = estático/SSG**, gerado no build a partir de reviews `published`. Sem SSR e sem banco
   exposto ao navegador. Cada review vira `reviews/<slug>/index.html`; `/` e `/404.html` também.
   O build lê o Supabase com chave de serviço **apenas no ambiente de build** — nunca no bundle.
2. **Auth/admin:** Supabase Auth (e-mail/senha ou magic link), sessão no navegador. Escrita direta no
   Supabase com a key pública (anon) sob RLS: só `authenticated` com papel `admin` insere/atualiza;
   leitura pública só de `status = 'published'`. `service_role` fica só no build/servidor.
3. **Publicação:** salvar rascunho não publica. "Publicar" = `status='published'` + rebuild/revisão do
   build (manual ou hook autorizado). Sem build, a review não existe publicamente (404). Sem CI no MVP,
   o deploy regenera as páginas.
4. **Preço/nota:** snapshots append-only (`price_rating_snapshots`). A página mostra o mais recente +
   `captured_at` e avisa "preço pode mudar". Não há preço ao vivo nem garantia de preço.
5. **Imagens:** capas no Supabase Storage (bucket público, widths responsivas), fallback = placeholder
   sem quebrar layout. Nenhum caminho privado exposto.
6. **Afiliado:** link com o tag do Associado, `rel="sponsored nofollow noopener"`, aviso de afiliação
   visível e nenhum link "naked" da Amazon.
7. **Slug:** derivado do título, único, imutável após publicar; alteração cria novo slug e redireciona
   o antigo (ou é bloqueada, escolhendo uma só na implementação).
8. **localStorage:** apenas rascunho temporário — chave `livrinho:rascunho:v1`, TTL 7 dias, por
   navegador, limpo após salvar/publicar, sem token/senha/PII. Não é fonte de verdade nem backup.
9. **Marca:** usar o sistema `brand-design` v2 (`tokens/tokens.json`, `css/tokens.css`,
   `assets/logo*.svg`, `favicon.svg`) como fonte única — tema escuro, Shrimp Orange, Syne / Source
   Serif 4 / JetBrains Mono, medida 68ch, largura máx. 1240px. O protótipo claro (rosinha/creme,
   Quicksand) é v1 e fica só como referência de tom. **Precisa de confirmação** (seção 5); default = v2.
10. **i18n:** apenas pt-BR, sem hreflang.

## 3. Modelo de dados (resumo — schema completo no cartão do back-end)

Entidades: `authors`, `books`, `reviews`, `affiliate_links`, `price_rating_snapshots`, imagens
(Storage + referência em `books.cover_url`).

Invariantes: review 1:1 com book no MVP (`reviews.book_id`); slug único; nota 0–5; preço com precisão
fixa e sempre positivo; histórico append-only (nunca sobrescrever snapshot); publicação só por transição
`draft → published`; dados anônimos (sem e-mail/nome de leitor).

## 4. Fluxo de criação/publicação

1. Admin abre `/admin/reviews/new`; sem sessão → login ou 401, nunca formulário.
2. Cola o link afiliado → adapter Creators API (título, capa, preço atual/anterior, desconto, nota/votos,
   ASIN) **ou** entrada manual.
3. Preenche nota do revisor, título e texto; preview em tempo real.
4. Valida: livro/ASIN, nota 0–5, texto mínimo, link afiliado com tag, slug único.
5. Salva rascunho no Supabase (opcional); o rascunho de formulário fica só no localStorage.
6. Publica → `published` → build → deploy → `/reviews/<slug>/`.
7. Fallback manual permitido, registrado como `fonte='manual'`; não substitui a API quando a conta está
   aprovada.
8. Despublicar = `draft` + rebuild (página sai do ar).

## 5. Pendências do usuário (bloqueiam lançamento, não o desenvolvimento)

| # | Pendência | Por que importa | Default até confirmar |
|---|---|---|---|
| 1 | Marca, logo, favicon e tom editorial | identidade e templates | existe `brand-design` v2 (escuro/laranja/Syne); confirmar se é essa ou a rosinha/creme do protótipo — default v2 |
| 2 | Política de autoria (só você publica? login colaborativo?) | permissões e RLS | 1 autor (você), sem login colaborativo |
| 3 | Livros iniciais e ASINs/links Amazon | conteúdo real e índice | 0 reais; fixtures com ASINs fictícios e `noindex` |
| 4 | Frequência de atualização de preço | custo, limites da API e regras do programa | snapshots diários; reviews manuais |
| 5 | Aprovação de dados públicos / cookies / analytics | transparência e LGPD | MVP sem cookies de terceiros; analytics só com consentimento e após aprovação |
| 6 | Aprovação da Amazon Creators API + Associate (conta/tag) | extração real e links afiliados | fallback manual |
| 7 | DNS/Cloudflare (autorização para criar o registro) | domínio `book-reviews.shrimpdev.com` e HTTPS | nenhum registro criado; testes locais |
| 8 | Confirmar projeto Supabase existente (não criar outro) | build, admin e deploy | usar o existente |

## 6. Dependências externas e status

| Dependência | Necessária para | Status |
|---|---|---|
| Amazon Creators API + conta Associate aprovada + tag | extração real e links afiliados | **PENDENTE / BLOCKED** |
| Projeto Supabase existente + chaves de build/admin | build, admin, RLS | **PENDENTE** (confirmar existente) |
| VPS (163.176.214.179, Ubuntu aarch64) + Docker | deploy | acesso documentado; validar na execução |
| DNS/Cloudflare + HTTPS | produção no domínio | **PENDENTE** (autorização) |
| Conteúdo (livros/reviews reais) | launch | **PENDENTE** |

**Overall: BLOCKED.** Só destrava com os itens da seção 5 confirmados.

## 7. Critérios de aceite

**Build/estático**
- AC-01 build limpo gera `/`, `/reviews/<slug>/index.html` para cada publicado e `/404.html`, sem erro;
  `node --check` OK nos JS.
- AC-02 HTTP 200 em `/` e em `/reviews/<slug>/`; rota inexistente retorna 404 real (não 200).
- AC-03 nenhum segredo no HTML/JS/CSS servido (grep por service_role, chave de API, token); no client
  só anon/publishable.
- AC-04 sitemap com só publicados; `robots.txt` disallows `/admin/`; demonstrações com `noindex`.

**Páginas**
- AC-05 home/review renderizam capa, título, autor, nota do revisor (0–5), nota/votos Amazon, preço
  original/atual, % desconto, data de captura, CTA com tag e `rel="sponsored nofollow noopener"`.
- AC-06 responsivo em 360/768/1280 sem overflow horizontal; capa não sticky no mobile; alvos ≥44px.
- AC-07 acessibilidade: teclado, foco visível, contraste ≥4.5:1, alt text, estrelas com texto
  alternativo (não só emoji), labels nos campos.
- AC-08 `/404` útil, com link para a home.

**Admin**
- AC-09 sem sessão → login/401; formulário não é exibido.
- AC-10 inválido → erros por campo e nada salvo; válido → 1 linha com slug e status conforme a ação.
- AC-11 rascunho só em localStorage, com TTL, limpo após publicar, sem token.
- AC-12 escrita por usuário não-admin bloqueada por RLS (teste com sessão não-admin + anon).
- AC-13 depois de publicar + build, a URL é servida e o conteúdo coincide com o banco (readback).

**Dados**
- AC-14 readback SQL: contagens de books/reviews/snapshots; constraints ativas (slug único, nota 0–5,
  preço > 0); histórico append-only.
- AC-15 capa pública carrega; fallback não quebra; nenhum caminho privado exposto.

**Extração/afiliado**
- AC-16 com credenciais: extração real de um ASIN retorna título/capa/preço atual/anterior/desconto/URL
  com tag; divergência vira snapshot; erros com backoff; sem segredo em log.
- AC-17 Crawl4AI nunca alimenta preço/nota (teste de contrato: fallback não pode marcar `fonte='creators'`).
- AC-18 link afiliado aponta para o ASIN correto e a tag, testado com 1 livro real quando houver conta.

**Deploy**
- AC-19 build arm64 (ou build na VPS) em Docker; nginx/Traefik serve HTTPS válido após DNS.
- AC-20 DNS aponta para o VPS; HTTPS válido; redirect http→https.
- AC-21 (sem credenciais) todos os AC acima validados com dados sintéticos em ambiente isolado.

## 8. Limites seguros sem credenciais

**Pode:** protótipo local em `:8081` com dados fictícios e `noindex`; fixtures de extração (JSON
gravado) + adapter com interface, sem chamada real; schema/migrations em ambiente não-prod ou Postgres
local (senão, SQL revisado + testes em Postgres local); admin com Supabase mockado para fluxo e
validação; build estático com catálogo fixture; compose/nginx, build arm64 e testes de container; RLS
com duas sessões em ambiente isolado.

**Não pode:** chamada real à Amazon/Associados, preço real ou link afiliado real antes da aprovação;
escrita no Supabase de produção; mudança de DNS; expor/commitar chave ou `.env`; remover `noindex` de
demonstração; publicar review falso/AI sem autor real; usar Crawl4AI como fonte de preço/nota.

## 9. Riscos e premissas

- Eletrabilidade da Creators API não é garantida; fallback manual é obrigatório no plano.
- O build precisa de leitura no Supabase na máquina/CI autorizada; sem isso as páginas não regeneram.
- VPS é aarch64: build x86-only não roda; usar buildx/linux/arm64 ou build na VPS.
- Regras do programa Associados (disponibilidade/preço, divulgação) mudam; confirmar contrato vigente.
- Google não garante rich result para review auto-serviço: dados estruturados são complemento, não promessa.
- Conteúdo: só review de leitor real; sem conteúdo real não há launch.

## 10. Ready / Done

- **Ready:** seção 5 respondida (ou defaults aceitos) + acesso ao projeto Supabase existente.
- **Done (produção):** todos os AC de conteúdo/extração/deploy verificados, credenciais em ambiente
  protegido, DNS/HTTPS ativos e smoke test real.
