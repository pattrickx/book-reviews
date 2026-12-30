# Livrinho — protótipo

Site de reviews de livros com visual rosinha/creme pastel. Protótipo estático em HTML, CSS e JavaScript puro.

## Acessos (máquina 192.168.0.15)

- **Home:** http://192.168.0.15:8081/
- **Escrever review:** http://192.168.0.15:8081/editor.html
- **Review de exemplo:** http://192.168.0.15:8081/review.html?book=the-girls
- Outros exemplos: `?book=silent-patient` e `?book=crawdads`

Se estiver acessando pela Tailscale: http://100.101.247.40:8081/

## Estrutura

```
book-reviews/
├── index.html          # home com carrossel e livros recentes
├── editor.html         # formulário de review + pré-visualização (protegido por login de protótipo)
├── login.html          # entrada de protótipo do editor
├── review.html         # página de review (capa fixa, notas, preços, afiliado)
├── PLANO.md            # plano e critérios
└── assets/
    ├── data.js         # livros e textos de exemplo
    ├── app.js          # carrossel, renderização e interações
    └── style.css       # design system rosinha/creme
```

## Rodar localmente

```bash
cd ~/projects/shrimpdev/book-reviews
python3 -m http.server 8081 --bind 0.0.0.0
```

Depois abra `http://192.168.0.15:8081/`.

## Testes do front

```bash
npm ci
npx playwright install --with-deps chromium
npm test
```

Os testes usam um servidor local e API simulada; não acessam a API real. Se `check:assets` falhar, atualize no HTML o hash que o script imprime.

## Observações

- Área administrativa protegida por sessão. O livro é carregado pela URL completa de afiliado usando `POST /api/affiliate/extract`; publicação bloqueada enquanto o status não for `verified`.
- Para o domínio `book-reviews.shrimpdev.com`, é preciso apontar o DNS/proxy para esta máquina e servir em 80/443 com HTTPS; a seguir é só apontar o subdominio para o host e ajustar o servidor web.