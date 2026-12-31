const { test, expect } = require('@playwright/test');

const base = process.env.LB_BASE;
const larguras = [[360, 800], [390, 844], [768, 1024], [1280, 800]];
const largurasReviews = [320, 360, 390, 768, 1024, 1240, 1440];
const capa = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';
const review1 = {
  slug: 'fixture-book',
  book_title: 'Livro de Teste',
  review_title: 'Review de teste',
  review_body: 'Texto completo da resenha.',
  book_author: 'Autora do Livro',
  author_name: 'Pessoa Revisora',
  reviewer_rating: 4,
  image_url: capa,
  price_current: 39.9,
  price_previous: 49.9,
  discount_pct: 20,
  created_at: '2026-01-02T12:00:00.000Z',
  status: 'published',
  affiliate_url: 'https://www.amazon.com.br/dp/B000000001?tag=livrinho-20'
};
const review2 = {
  ...review1,
  slug: 'second-book',
  book_title: 'Segundo Livro',
  review_title: 'Segunda resenha',
  book_author: 'Segundo Autor',
  created_at: '2026-01-03T12:00:00.000Z'
};

async function expectNoOverflow(page, seletorEstado) {
  await expect(page.locator(seletorEstado).first()).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth <= document.documentElement.clientWidth
  )).toBe(true);
}

for (const [largura, altura] of larguras) {
  test.describe(`${largura}x${altura}`, () => {
    test.use({ viewport: { width: largura, height: altura } });
    const errosDaPagina = new WeakMap();

    test.beforeEach(async ({ page }) => {
      const erros = [];
      errosDaPagina.set(page, erros);
      page.on('pageerror', erro => erros.push(erro.message));
    });

    test.afterEach(async ({ page }) => {
      expect(errosDaPagina.get(page)).toEqual([]);
    });

    test('reviews: sete larguras, conteúdo da API e sem overflow', async ({ page }) => {
      await page.route('**/api/auth/session', rota => rota.fulfill({
        status: 401,
        json: { detail: 'Unauthorized' }
      }));
      const item = {
        slug: 'review-longa',
        book_title: 'Livro com título deliberadamente longo para testar quebra de linha sem overflow',
        review_title: 'Uma resenha cuja descrição de teste confirma o conteúdo carregado pela API',
        review_body: 'Texto de resenha longo usado como fixture de viewport.',
        book_author: 'Autora de exemplo',
        author_name: 'Pessoa revisora',
        reviewer_rating: 4,
        image_url: capa,
        price_current: 39.9,
        price_previous: 49.9,
        discount_pct: 20,
        created_at: '2026-01-02T12:00:00.000Z',
        status: 'published'
      };
      await page.route('**/api/reviews?**', rota => rota.fulfill({
        json: { items: [item], total: 1, page: 1, limit: 100, last_page: 1 }
      }));
      for (const largura of largurasReviews) {
        await page.setViewportSize({ width: largura, height: 900 });
        await page.goto(`${base}/reviews`);
        await expect(page.locator('#painel')).toBeVisible();
        await expect(page.getByText(item.book_title, { exact: true })).toBeVisible();
        await expect(page.getByText(item.review_title, { exact: true })).toBeVisible();
        await expect.poll(() => page.evaluate(() =>
          document.documentElement.scrollWidth <= document.documentElement.clientWidth
        )).toBe(true);
        if (largura <= 390) {
          const alvos = page.locator('#busca, #busca-limpar, .filtros button, .paginacao button');
          for (const alvo of await alvos.all()) {
            if (await alvo.isVisible()) {
              const box = await alvo.boundingBox();
              expect(box.height, `alvo ${await alvo.evaluate(el => el.id || el.className)}`).toBeGreaterThanOrEqual(44);
            }
          }
        }
      }
    });

    test('home: carregando', async ({ page }) => {
      let liberar;
      const resposta = new Promise(resolve => { liberar = resolve; });
      await page.route('**/api/reviews**', rota => resposta.then(() =>
        rota.fulfill({ json: { items: [review1, review2], total: 2 } })
      ));
      await page.goto(`${base}/`);
      await expectNoOverflow(page, '.estado');
      await expect(page.getByText('Carregando reviews…').first()).toBeVisible();
      liberar();
    });

    test('home: sucesso, vazio e erro', async ({ page }) => {
      await page.route('**/api/reviews**', rota => rota.fulfill({
        json: { items: [review1, review2], total: 2 }
      }));
      await page.goto(`${base}/`);
      await expectNoOverflow(page, '.book-card');
      await expect(page.locator('.book-card h3')).toContainText(['Segundo Livro', 'Livro de Teste']);
      await expect(page.locator('#carousel-slides .slide')).toHaveCount(2);
      await expect(page.locator('#carousel-slides .slide.ativo h3')).toHaveText('Segundo Livro');
      await page.locator('[data-action="next"]').click();
      await expect(page.locator('#carousel-slides .slide.ativo h3')).toHaveText('Livro de Teste');
      await page.unroute('**/api/reviews**');
      await page.route('**/api/reviews**', rota => rota.fulfill({ json: { items: [], total: 0 } }));
      await page.reload();
      await expectNoOverflow(page, '.estado');
      await expect(page.getByText('Nenhuma review publicada ainda').first()).toBeVisible();
      await page.unroute('**/api/reviews**');
      await page.route('**/api/reviews**', rota => rota.fulfill({ status: 500, json: {} }));
      await page.reload();
      await expectNoOverflow(page, '.estado');
      await expect(page.getByText('Não foi possível carregar as reviews agora.').first()).toBeVisible();
    });

    test('review: sucesso, 404 e erro', async ({ page }) => {
      await page.route('**/api/reviews?**', rota => rota.fulfill({
        json: { items: [review2, review1], total: 2 }
      }));
      await page.route('**/api/reviews/fixture-book', rota => rota.fulfill({ json: review1 }));
      await page.goto(`${base}/review.html?book=fixture-book`);
      await expectNoOverflow(page, '[data-review-title]');
      await expect(page.locator('[data-review-title]')).toHaveText(review1.review_title);
      await expect(page.locator('[data-review-author]')).toHaveText(`por ${review1.author_name}`);
      await expect(page.locator('[data-book-author]')).toHaveText(`Autor do livro: ${review1.book_author}`);
      await expect(page.locator('[data-cta]')).toHaveAttribute('href', review1.affiliate_url);
      await expect(page.locator('[data-price-box]')).toContainText('R$ 39,90');
      await expect(page.locator('[data-sidebar]')).toContainText(review2.book_title);
      await page.unroute('**/api/reviews/fixture-book');
      await page.route('**/api/reviews/fixture-book', rota => rota.fulfill({ status: 404, json: {} }));
      await page.reload();
      await expectNoOverflow(page, '[data-review-title]');
      await expect(page.getByText('Este livro não está entre as reviews publicadas.')).toBeVisible();
      await page.unroute('**/api/reviews/fixture-book');
      await page.route('**/api/reviews/fixture-book', rota => rota.fulfill({ status: 500, json: {} }));
      await page.reload();
      await expectNoOverflow(page, '[data-review-title]');
      await expect(page.getByText('Verifique sua conexão e tente novamente.')).toBeVisible();
    });

    test('login: formulário, senha inválida e sucesso', async ({ page }) => {
      let autenticado = false;
      const sessoes = [];
      await page.route('**/api/auth/session', rota => {
        sessoes.push(autenticado ? 200 : 401);
        return rota.fulfill({ status: autenticado ? 200 : 401, json: { authenticated: autenticado, role: 'admin' } });
      });
      await page.goto(`${base}/login.html`);
      await expectNoOverflow(page, '#login-form');
      await expect.poll(() => sessoes.length).toBeGreaterThan(0);
      expect(sessoes[0]).toBe(401);
      await expect(page.locator('#login-form')).toBeVisible();
      const respostaSessaoInicial = await page.evaluate(async () => {
        const resposta = await fetch('/api/auth/session');
        return resposta.status;
      });
      await page.route('**/api/auth/login', rota => rota.fulfill({ status: 401, json: {} }));
      const senhaEfemera = `pw-${require('node:crypto').randomBytes(24).toString('hex')}`;
      await page.locator('#login-pass').fill(senhaEfemera);
      await page.locator('#login-form button[type=submit]').click();
      await expect(page.locator('#login-error')).toContainText('Usuário ou senha inválidos.');
      await expect(page).toHaveURL(`${base}/login.html`);
      await expectNoOverflow(page, '#login-form');
      await page.unroute('**/api/auth/login');
      await page.route('**/api/auth/login', async rota => {
        autenticado = true;
        await rota.fulfill({ status: 200, json: {} });
      });
      await page.locator('#login-form button[type=submit]').click();
      await expect(page).toHaveURL(`${base}/admin/reviews/new.html`);
      await expectNoOverflow(page, '#review-form');
      expect(respostaSessaoInicial).toBe(401);
      expect(sessoes).toEqual([401, 401, 200]);
    });

    test('editor: autenticado, erro de sessão e redirecionamento anônimo', async ({ page }) => {
      await page.route('**/api/auth/session', rota => rota.fulfill({
        status: 200,
        json: { authenticated: true, role: 'admin' }
      }));
      await page.goto(`${base}/admin/reviews/new.html`);
      await expectNoOverflow(page, '#editor-form');
      await page.locator('#book-title').fill('Livro de teste');
      await page.locator('#review-title').fill('Título de prévia');
      await expect(page.locator('#preview')).toContainText('Título de prévia');
      await page.unroute('**/api/auth/session');
      await page.route('**/api/auth/session', rota => rota.fulfill({ status: 500, json: {} }));
      await page.reload();
      await expectNoOverflow(page, '#state-error');
      await page.unroute('**/api/auth/session');
      await page.route('**/api/auth/session', rota => rota.fulfill({ status: 401, json: {} }));
      await page.goto(`${base}/admin/reviews/new.html`);
      await expect(page).toHaveURL(`${base}/login.html?next=%2Fadmin%2Freviews%2Fnew.html`);
      await expectNoOverflow(page, '#login-form');
    });
  });
}
