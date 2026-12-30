const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4173';

// Review publicada com TODOS os metadados opcionais (image_url inclui).
const REVIEW_ROW = {
  slug: 'race-l1',
  book_title: 'Livro da Corrida',
  review_title: 'Review rápido',
  review_body: 'Primeiro parágrafo do review.\n\nSegundo parágrafo do review.',
  book_author: 'Autor da Review',
  reviewer_rating: 4,
  image_url: 'https://m.media-amazon.com/images/I/71race.png',
  price_current: 39.9,
  price_previous: 49.9,
  discount_pct: 20,
  created_at: '2026-12-20T10:00:00Z',
  status: 'published',
  affiliate_url: 'https://www.amazon.com.br/dp/RACE?tag=livrinho-20'
};

function mockList(page, delayMs) {
  // delayMs = 0 reponde imediatamente (200 com items); >0 atrasa a mesma
  // resposta para 120 ms. Mesmo payload nos dois casos: só o tempo muda.
  return page.route('**/api/reviews?limit=100*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ items: [REVIEW_ROW], total: 1 })
    });
  });
}

async function counts(page) {
  return page.evaluate(() => ({
    cards: document.querySelectorAll('#recent-grid .book-card').length,
    slides: document.querySelectorAll('#carousel-slides .slide').length,
    text: document.getElementById('recent-grid').textContent.trim().slice(0, 120)
  }));
}

test.describe('Home: lista renderiza mesmo com GET imediato (race de ordem)', () => {
  test('resposta imediata (0 ms) mostra 1 card, não o erro de indisponibilidade', async ({ page }) => {
    await mockList(page, 0);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(BASE + '/index.html');
    await expect(page.locator('#recent-grid .book-card')).toHaveCount(1, { timeout: 10000 });
    const state = await counts(page);
    expect(state.cards).toBe(1);
    expect(state.slides).toBe(1);
    // Não pode aparecer a mensagem de erro do race.
    expect(state.text).not.toContain('indisponíveis');
    expect(errors).toEqual([]);
  });

  test('resposta atrasada (120 ms) mostra 1 card', async ({ page }) => {
    await mockList(page, 120);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(BASE + '/index.html');
    await expect(page.locator('#recent-grid .book-card')).toHaveCount(1, { timeout: 10000 });
    const state = await counts(page);
    expect(state.cards).toBe(1);
    expect(state.text).not.toContain('indisponíveis');
    expect(errors).toEqual([]);
  });

  test('imediato e atrasado chegam ao mesmo estado final (mesmo conteúdo)', async ({ page }) => {
    async function render(delayMs) {
      await mockList(page, delayMs);
      await page.goto(BASE + '/index.html');
      await expect(page.locator('#recent-grid .book-card')).toHaveCount(1, { timeout: 10000 });
      const html = await page.locator('#recent-grid').innerHTML();
      await expect(page.locator('#carousel-slides .slide')).toHaveCount(1);
      return html;
    }
    const immediate = await render(0);
    const delayed = await render(120);
    expect(delayed).toBe(immediate);
  });

  test('sem mock: 500 mostra estado de erro (nunca card), e retry tenta de novo', async ({ page }) => {
    await page.route('**/api/reviews?limit=100*', route => route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'boom' })
    }));
    await page.goto(BASE + '/index.html');
    await expect(page.locator('#recent-grid .estado')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#recent-grid .book-card')).toHaveCount(0);
    await expect(page.locator('#recent-grid')).toContainText('Não foi possível carregar as reviews agora.');

    // retry: a API volta a responder 200 com a review publicada.
    await mockList(page, 0);
    await page.click('#recent-grid [data-retry]');
    await expect(page.locator('#recent-grid .book-card')).toHaveCount(1, { timeout: 10000 });
    await expect(page.locator('#recent-grid .estado')).toHaveCount(0);
  });

  test('metadados da review aparecem na home (capa image_url, autor, nota, preço)', async ({ page }) => {
    await mockList(page, 0);
    await page.goto(BASE + '/index.html');
    const card = page.locator('#recent-grid .book-card');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('Livro da Corrida');
    await expect(card).toContainText('Autor da Review');
    await expect(card.locator('img.cover')).toHaveAttribute('src', REVIEW_ROW.image_url);
    await expect(card).toContainText('4.0/5');
    await expect(card).toContainText('R$ 39,90');
  });

  test('sem camp opcional: não inventa nota/preço/capa', async ({ page }) => {
    await page.route('**/api/reviews?limit=100*', route => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: [Object.assign({}, REVIEW_ROW, {
          image_url: null,
          price_current: null,
          price_previous: null,
          book_author: null,
          reviewer_rating: null
        })],
        total: 1
      })
    }));
    await page.goto(BASE + '/index.html');
    await expect(page.locator('#recent-grid .book-card')).toHaveCount(1, { timeout: 10000 });
    const card = page.locator('#recent-grid .book-card');
    await expect(card.locator('img.cover')).toHaveCount(0);
    await expect(card).toContainText('Autor da review não informado');
    await expect(card).toContainText('Nota do revisor não informada');
    await expect(card).not.toContainText('R$');
    await expect(card).not.toContainText('0.0/5');
  });

  test('mobile: 1 card e sem overflow horizontal (360 e 390)', async ({ page }) => {
    await mockList(page, 0);
    for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await page.goto(BASE + '/index.html');
      await expect(page.locator('#recent-grid .book-card')).toHaveCount(1, { timeout: 10000 });
      const metrics = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth
      }));
      expect(metrics.scroll).toBeLessThanOrEqual(metrics.client);
    }
  });
});