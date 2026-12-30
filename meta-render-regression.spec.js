const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4173';

// Regressão de ordem de scripts em review.html: antes, app.js rodava antes de
// review-meta.js e quebrava com "Cannot read properties of undefined
// (reading 'normalize')" em todos os viewports. Aqui o renderer é mockado
// (sem depender de API/publicação) e o contrato de ordem é verificado.
const REVIEW_ROW = {
  slug: 'teste-capa',
  book_title: 'Livro de Teste da Capa',
  review_title: 'Uma review',
  review_body: 'Texto de review para o teste de layout.',
  book_author: 'Autor de Teste',
  reviewer_rating: 4,
  image_url: 'https://m.media-amazon.com/images/I/71abcdefg._._.jpg',
  price_current: 39.9,
  price_previous: 49.9,
  created_at: '2026-12-01T10:00:00Z',
  affiliate_url: 'https://www.amazon.com.br/dp/TESTCOVER?tag=livrinho-20',
  status: 'published'
};

async function mockReview(page) {
  await page.route('**/api/reviews/**', route => {
    if (route.request().method() !== 'GET') return route.continue();
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(REVIEW_ROW)
    });
  });
  // catálogo da home/sidebar não deve depender do mock: devolve vazio mas ok.
  await page.route('**/api/reviews?*', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0 })
  }));
}

test('review.html renderiza a review em 360/390/768/1280 sem erro de console', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text())) errors.push(m.text()); });
  await mockReview(page);

  for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 },
                    { width: 768, height: 1024 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(vp);
    await page.goto(BASE + '/review.html?book=teste-capa');
    await expect(page.locator('[data-review-title]')).toContainText('Uma review', { timeout: 8000 });
    await expect(page.locator('[data-review-title]')).toHaveText('Uma review');
    const h1 = page.locator('h1[data-review-title]');
    expect(await h1.count()).toBe(1);
    await expect(page.locator('[data-book-cover] img')).toHaveCount(1);
    await expect(page.locator('[data-book-cover] img')).toHaveAttribute('src', REVIEW_ROW.image_url);
    await expect(page.locator('[data-author-score]')).toContainText('4');
    await expect(page.locator('[data-cta-row]')).toBeVisible();
    await expect(page.locator('a[data-cta]')).toHaveAttribute('href', REVIEW_ROW.affiliate_url);
  }
  // O page venha de /api/reviews/{slug} (mockado); 400 vem de /api/reviews
  // (lista) que este ambiente não tem — a sidebar mostra estado neutro, sem
  // erro de código.
  expect(errors.filter(function (e) { return !/status of 400/.test(e); })).toEqual([]);
});

test('review.html sem capa (image_url ausente) não inventa imagem', async ({ page }) => {
  await page.route('**/api/reviews/**', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify(Object.assign({}, REVIEW_ROW, { image_url: null }))
  }));
  await page.route('**/api/reviews?*', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0 })
  }));
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(BASE + '/review.html?book=teste-capa');
  await expect(page.locator('[data-review-title]')).toContainText('Uma review', { timeout: 8000 });
  await expect(page.locator('[data-book-cover] img')).toHaveCount(0);
  expect(errors).toEqual([]);
});