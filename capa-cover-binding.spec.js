const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4317';
const COVER = 'https://m.media-amazon.com/images/I/71abcdefg._._.jpg';
const MANUAL = 'https://cdn.exemplo.com/capa-manual.jpg';
const REVIEW = 'Este é um texto de review suficientemente longo para passar na validação de mínimo de caracteres. '.repeat(4);

async function editor(page) {
  await page.route('**/api/auth/session', route => route.fulfill({ status: 200, json: { authenticated: true, role: 'admin' } }));
  for (const url of [COVER, MANUAL]) {
    await page.route(url, route => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180"><rect width="120" height="180" fill="purple"/></svg>' }));
  }
  await page.goto(`${BASE}/admin/reviews/new.html`);
  await expect(page.locator('#form')).toBeVisible();
}
async function validFields(page) {
  await page.locator('#estrelas [data-nota="4"]').click();
  await page.fill('#book_title', 'Livro de Teste da Capa');
  await page.fill('#review_title', 'Review Teste da Capa');
  await page.fill('#review_body', REVIEW);
}
async function extract(page, image_url) {
  await page.route('**/api/affiliate/extract', route => route.fulfill({ json: {
    status: 'verified', asin: 'B000000001', product: {
      asin: 'B000000001', name: 'Livro de Teste da Capa', image_url,
      current_price: 39.9, previous_price: 49.9
    }
  } }));
  await page.fill('#affiliate_url', 'https://www.amazon.com.br/dp/B000000001?tag=livrinho-20');
  await page.locator('#buscar').click();
}
function capturePost(page) {
  const posts = [];
  page.on('request', request => {
    if (request.url().endsWith('/api/reviews') && request.method() === 'POST') posts.push(JSON.parse(request.postData()));
  });
  page.route('**/api/reviews', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { slug: 'review-teste-capa', status: 'published' } })
    : route.continue());
  return posts;
}

test('capa manual usa image_url no POST único de publicação', async ({ page }) => {
  await editor(page);
  const posts = capturePost(page);
  await extract(page, COVER);
  await expect(page.locator('#capa img')).toHaveAttribute('src', COVER);
  await page.locator('#capa-trocar').click();
  await page.fill('#image_url', MANUAL);
  await validFields(page);
  await page.fill('#affiliate_url', 'https://www.amazon.com.br/dp/B000000001?tag=livrinho-20');
  await page.locator('#salvar').click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].image_url).toBe(MANUAL);
  expect(posts[0].publish).toBe(true);
  expect(posts[0].book_cover).toBeUndefined();
});

test('capa extraída pode ser publicada sem override', async ({ page }) => {
  await editor(page);
  const posts = capturePost(page);
  await extract(page, COVER);
  await validFields(page);
  await page.fill('#affiliate_url', 'https://www.amazon.com.br/dp/B000000001?tag=livrinho-20');
  await page.locator('#salvar').click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].image_url).toBe(COVER);
  expect(posts[0].publish).toBe(true);
});

test('capa opcional: vazia não bloqueia publicação nem cria image_url inválida', async ({ page }) => {
  await editor(page);
  const posts = capturePost(page);
  await extract(page, null);
  await page.fill('#affiliate_url', 'https://www.amazon.com.br/dp/B000000001?tag=livrinho-20');
  await validFields(page);
  await page.locator('#salvar').click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].publish).toBe(true);
  expect(posts[0].image_url ?? null).toBeNull();
});

test('imagem http é recusada pelo campo de capa', async ({ page }) => {
  await editor(page);
  await page.locator('#capa-trocar').click();
  await page.fill('#image_url', 'http://exemplo.com/capa.jpg');
  await validFields(page);
  await page.fill('#affiliate_url', 'https://www.amazon.com.br/dp/B000000001?tag=livrinho-20');
  await page.locator('#salvar').click();
  await expect(page.locator('#erro-image_url')).toContainText(/https/i);
});
