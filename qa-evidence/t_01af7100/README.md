# Evidências QA — capa e layout de review.html (t_01af7100)

Ambiente: Chrome for Testing 156.0.8078.4 (headless, binário local ~/.cache/ms-playwright/chromium-1248), código do repo em c1a4e03.
Viewports: 390x2600 (≈iPhone 12/13/14) e 320x2600 (celular pequeno), largura CSS real, screenshot de página inteira.

| Arquivo | Ambiente | O que comprova |
|---|---|---|
| real_390_full.png | review.html servido estático, SEM API (/api/reviews/ indisponível) | Estado real sem dados: blocos de skeleton vazios no topo e "livro não carregado" não aparece; a página não tem conteúdo sem backend. |
| mock_390_full.png | Dados FICTÍCIOS via API simulada (/api/reviews/the-girls) | Capa mostra o texto "undefined" no lugar da imagem. Amazon box mostra "0.0 / 5 · 0 avaliações". Ordem: capa → nota do revisor → Amazon → preço → título → texto → CTA → "Mais livros recentes" → rodapé. Sem overflow horizontal visível. |
| mock_320_full.png | mesmo mock, 320px | Mesmos defeitos. "Escrever review" no cabeçalho quebra em 2 linhas. Sem overflow horizontal visível. |

Causa do defeito da capa (app.js, toReviewShape linhas ~75-95): o mapeamento da resposta da API não define `cover` nem `initials`; coverMarkup gera `src="undefined"`. amazonRating é fixo em 0.
Limites: o formato real do JSON da API não está no repo (o mock segue o que app.js consome); não foi testado em sessão real, nem com contraste medido por ferramenta, nem gravação de vídeo, nem em iOS/Safari real.
Dados de teste (mock) não foram gravados no repo nem no banco; o servidor de teste foi encerrado.
