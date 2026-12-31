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

const EDIT_COVER = 'https://cover.fixture.invalid/real-image.png';
const EDIT_REVIEW = { slug: 'capa-regressao', asin: 'B000000001', affiliate_url: 'https://www.amazon.com.br/dp/B000000001?tag=teste-20', book_title: 'Livro com capa', image_url: EDIT_COVER, book_author: 'Autora', book_year: 2020, book_isbn: '9781234567890', book_genre: 'Ficção', price_current: 20, price_previous: 30, reviewer_rating: 4, review_title: 'Review existente', review_body: REVIEW, author_name: 'Leitora' };
const EDIT_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL+nAAAAABJRU5ErkJggg==', 'base64');
async function abrirEdicaoCapa(page, patchFn) {
  await page.route('**/api/auth/session', route => route.fulfill({ status: 200, json: { authenticated: true } }));
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/reviews/capa-regressao', async route => {
    if (route.request().method() === 'PATCH') return patchFn(route);
    return route.fulfill({ status: 200, json: EDIT_REVIEW });
  });
  // Synthetic HTTPS host, answered wholly by Playwright; no external request.
  await page.route('https://cover.fixture.invalid/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: EDIT_PNG }));
  await page.goto(`${BASE}/admin/reviews/edit.html?book=capa-regressao`);
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#capa img')).toHaveAttribute('src', EDIT_COVER);
  await expect.poll(() => page.locator('#capa img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
}
async function limparCapaSalva(page) {
  const cover = page.locator('#capa img');
  await expect(cover).toBeVisible();
  await page.getByRole('button', { name: 'Remover capa salva' }).click();
  await expect(page.locator('#capa img')).toHaveCount(0);
  await expect(page.locator('#capa .cover-fallback')).toBeVisible();
  await expect(page.locator('#capa-trocar')).toBeFocused();
}

test('editar: remover capa muda a prévia na hora, PATCH null e mantém placeholder após salvar; recolocar capa salva a URL', async ({ page }) => {
  const patches = [];
  await abrirEdicaoCapa(page, async route => {
    const body = route.request().postDataJSON(); patches.push(body);
    await route.fulfill({ status: 200, json: { ...EDIT_REVIEW, ...body, image_url: body.image_url ?? null } });
  });
  await limparCapaSalva(page);
  await page.locator('#salvar').click();
  await expect(page.locator('#salvar')).toBeDisabled();
  await expect(page.locator('#form')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toContainText(/salv|atualiz/i);
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toHaveProperty('image_url', null);
  await expect(page.locator('#capa img')).toHaveCount(0);
  await expect(page.locator('#capa .cover-fallback')).toBeVisible();

  await page.locator('#capa-trocar').click();
  await page.locator('#image_url').fill(EDIT_COVER);
  await expect(page.locator('#capa img')).toHaveAttribute('src', EDIT_COVER);
  await expect.poll(() => page.locator('#capa img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.locator('#salvar').click();
  await expect(page.locator('#salvar')).toBeDisabled();
  await expect(page.locator('#form')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toContainText(/salv|atualiz/i);
  await expect.poll(() => patches.length).toBe(2);
  expect(patches[1]).toHaveProperty('image_url', EDIT_COVER);
  await expect(page.locator('#capa img')).toHaveAttribute('src', EDIT_COVER);
  await expect.poll(() => page.locator('#capa img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
});

test('editar: remover capa e descartar restaura imagem salva; desfazer descarte volta à ausência explícita', async ({ page }) => {
  await abrirEdicaoCapa(page, async route => route.fulfill({ status: 200, json: { ...EDIT_REVIEW, ...route.request().postDataJSON() } }));
  await limparCapaSalva(page);
  await page.locator('#descartar').click();
  await expect(page.locator('#capa img')).toHaveAttribute('src', EDIT_COVER);
  await expect.poll(() => page.locator('#capa img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.locator('#toast').getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('#capa img')).toHaveCount(0);
  await expect(page.locator('#capa .cover-fallback')).toBeVisible();
});

test('editar: busca que troca a capa e Desfazer repõe a capa anterior carregada', async ({ page }) => {
  const changedCover = 'https://cover.fixture.invalid/replacement.png';
  await page.route(changedCover, route => route.fulfill({ status: 200, contentType: 'image/png', body: EDIT_PNG }));
  await abrirEdicaoCapa(page, async route => route.fulfill({ status: 200, json: { ...EDIT_REVIEW, ...route.request().postDataJSON() } }));
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 200, json: { status: 'verified', asin: 'B000000001', product: { name: 'Livro com capa', image_url: changedCover } } }));
  await page.locator('#affiliate_url').fill(EDIT_REVIEW.affiliate_url);
  await page.locator('#buscar').click();
  await expect(page.locator('#capa img')).toHaveAttribute('src', changedCover);
  await expect.poll(() => page.locator('#capa img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.locator('#busca-desfazer').click();
  await expect(page.locator('#capa img')).toHaveAttribute('src', EDIT_COVER);
  await expect.poll(() => page.locator('#capa img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
});

test('editar: busca após remoção explícita e Desfazer restaura ausência, sem salvar a capa antiga', async ({ page }) => {
  const changedCover = 'https://cover.fixture.invalid/replacement.png';
  await page.route(changedCover, route => route.fulfill({ status: 200, contentType: 'image/png', body: EDIT_PNG }));
  await abrirEdicaoCapa(page, async route => route.fulfill({ status: 200, json: { ...EDIT_REVIEW, ...route.request().postDataJSON(), image_url: route.request().postDataJSON().image_url ?? null } }));
  await limparCapaSalva(page);
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 200, json: { status: 'verified', asin: 'B000000001', product: { name: 'Livro com capa', image_url: changedCover } } }));
  await page.locator('#affiliate_url').fill(EDIT_REVIEW.affiliate_url);
  await page.locator('#buscar').click();
  await expect(page.locator('#busca-situacao')).toContainText('Preenchemos');
  await expect(page.locator('#capa img')).toHaveAttribute('src', changedCover);
  await expect.poll(() => page.locator('#capa img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.locator('#busca-desfazer').click();
  await expect(page.locator('#capa img')).toHaveCount(0);
  await expect(page.locator('#capa .cover-fallback')).toBeVisible();
  let patch;
  await page.route('**/api/reviews/capa-regressao', route => route.request().method() === 'PATCH'
    ? (patch = route.request().postDataJSON(), route.fulfill({ status: 200, json: { ...EDIT_REVIEW, ...patch, image_url: patch.image_url ?? null } }))
    : route.fulfill({ status: 200, json: EDIT_REVIEW }));
  await page.locator('#salvar').click();
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toContainText(/salv|atualiz/i);
  await expect.poll(() => patch).toBeTruthy();
  expect(patch).toHaveProperty('image_url', null);
  await expect(page.locator('#capa img')).toHaveCount(0);
  await expect(page.locator('#capa .cover-fallback')).toBeVisible();
});