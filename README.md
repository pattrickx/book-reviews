# Livrinho — protótipo

Site de reviews de livros em HTML, CSS e JavaScript, com backend de API.

## Rotas principais

- `/reviews` — lista pública de reviews.
- `/admin/reviews/new.html` — criar review (requer autenticação).
- `/admin/reviews/edit.html?book=<slug>` — editar review (requer autenticação).
- `/review.html?book=the-girls` — review de exemplo.

## Rodar localmente

Para servir o protótipo estático, execute na raiz do repositório:

```bash
python3 -m http.server 8081 --bind 127.0.0.1
```

Depois abra `http://127.0.0.1:8081/`.

## Testes

Instale as dependências Node e Chromium do Playwright uma vez:

```bash
npm ci
npx playwright install chromium
```

A suíte completa valida hashes, testes de scripts e E2E no servidor de teste:

```bash
npm test
```

O E2E de API usa backend local em memória e fixtures locais para extração; não conecta a serviços reais. Ele escolhe uma porta livre automaticamente. Para apontar ao Python do venv e também selecionar uma porta explicitamente livre:

```bash
LB_PYTHON=/caminho/do/venv/bin/python LB_E2E_PORT=PORTA_LIVRE npm run test:e2e:api
```

Substitua `PORTA_LIVRE` por uma porta disponível. O processo falha se a porta indicada já estiver ocupada. Nenhum desses comandos faz build.

## Notas

- Os hashes SHA-256 dos assets referenciados no HTML são verificados por `npm run check:assets`.
- A API de extração exige sessão administrativa; a publicação depende do status `verified`.
