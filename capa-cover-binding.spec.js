const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4173';

// Contrato do backend (app/schemas.py): ReviewCreate aceita image_url (https)
// e NÃO aceita book_cover. O frontend tem que mandar image_url.
const EXTRACTED_COVER = 'https://m.media-amazon.com/images/I/71abcdefg._._.jpg';
const MANUAL_COVER = 'https://cdn.exemplo.com/capa-manual.jpg';

function bodyOf(request) {
  try { return JSON.parse(request.postData() || '{}'); } catch (e) { return {}; }
}

async function loginAsAdmin(page) {
  await page.route('**/api/auth/session', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ authenticated: true, role: 'admin' })
  }));
  await page.route('**/api/auth/logout', route => route.fulfill({ status: 204, body: '' }));
}

async function mockExtract(page, image_url) {
  await page.route('**/api/affiliate/extract', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      status: 'verified',
      asin: 'TESTCOVER',
      source: 'creators',
      product: {
        asin: 'TESTCOVER',
        name: 'Livro de Teste da Capa',
        image_url,
        current_price: 39.9,
        previous_price: 49.9,
        discount_pct: 20,
        affiliate_url: 'https://www.amazon.com.br/dp/TESTCOVER?tag=livrinho-20'
      }
    })
  }));
}

async function capturePost(page) {
  const posts = [];
  await page.route('**/api/reviews', route => {
    if (route.request().method() !== 'POST') return route.continue();
    posts.push(bodyOf(route.request()));
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'test-id',
        slug: 'review-teste-capa',
        status: 'draft',
        book_title: 'Livro de Teste da Capa',
        image_url: posts[0].image_url || null,
        book_author: posts[0].book_author || null,
        book_year: posts[0].book_year || null,
        book_isbn: posts[0].book_isbn || null,
        book_genre: posts[0].book_genre || null
      })
    });
  });
  return posts;
}

const VALID_BOOK = {
  author: 'Autor de Teste',
  year: '2020',
  isbn: '9788535911111',
  genre: 'Ficção'
};

const VALID_REVIEW_BODY = 'Este é um texto de review suficientemente longo para passar na validação de mínimo de caracteres.'.repeat(4);

async function fillForm(page, book, cover) {
  await page.evaluate(() => {
    // dispara o seletor de estrelas via evento de clique no botão 4
    const star = document.querySelector('#stars-picker .star-btn[data-value="4"]');
    if (star) star.click();
  });
  await page.fill('#book-author', book.author);
  await page.fill('#book-year', book.year);
  await page.fill('#book-isbn', book.isbn);
  await page.fill('#book-genre', book.genre);
  await page.fill('#book-title', 'Livro de Teste da Capa');
  await page.fill('#review-title', 'Review Teste da Capa');
  await page.fill('#review-text', VALID_REVIEW_BODY);
  if (cover !== undefined) await page.fill('#book-cover', cover);
}

async function submitSave(page) {
  await page.click('#publish-btn');
  await expect(page.locator('#success-panel')).toBeVisible({ timeout: 10000 });
}

test('Salvar rascunho não envia POST (fica só no navegador)', async ({ page }) => {
  await loginAsAdmin(page);
  await mockExtract(page, EXTRACTED_COVER);
  const posts = await capturePost(page);
  await page.goto(BASE + '/admin/reviews/new.html');

  await page.fill('#affiliate-link', 'https://www.amazon.com.br/dp/TESTCOVER?tag=livrinho-20');
  await page.click('#fetch-book');
  await expect(page.locator('#fetched-book-card')).toContainText('Livro de Teste da Capa');

  await fillForm(page, VALID_BOOK, MANUAL_COVER);
  await page.click('#submit-btn');
  await page.waitForTimeout(800);
  expect(posts.length, 'Salvar rascunho não deve POSTar').toBe(0);
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('livrinho:rascunho:v1') || 'null'));
  expect(draft && draft.bookCover, 'rascunho local deve guardar a capa').toBe(MANUAL_COVER);
});

// ---------------------------------------------------------------------------
// 1) Campo manual → payload image_url
// ---------------------------------------------------------------------------
test('capa manual vai para o payload como image_url (não book_cover)', async ({ page }) => {
  await loginAsAdmin(page);
  await mockExtract(page, EXTRACTED_COVER);
  const posts = await capturePost(page);
  await page.goto(BASE + '/admin/reviews/new.html');

  await page.fill('#affiliate-link', 'https://www.amazon.com.br/dp/TESTCOVER?tag=livrinho-20');
  await page.click('#fetch-book');
  await expect(page.locator('#fetched-book-card')).toContainText('Livro de Teste da Capa');

  await fillForm(page, VALID_BOOK, MANUAL_COVER);
  await submitSave(page);

  expect(posts.length).toBe(1);
  const payload = posts[0];
  expect(payload.image_url, 'payload.image_url deve ser a capa manual').toBe(MANUAL_COVER);
  expect(payload.book_cover, 'payload NÃO pode conter book_cover').toBeUndefined();
  expect(Object.keys(payload)).not.toContain('book_cover');
  // Campos do livro seguem no contrato
  expect(payload.book_author).toBe(VALID_BOOK.author);
  expect(payload.book_year).toBe(Number(VALID_BOOK.year));
  expect(payload.book_isbn).toBe(VALID_BOOK.isbn);
  expect(payload.book_genre).toBe(VALID_BOOK.genre);
});

// ---------------------------------------------------------------------------
// 2) Auto-preenchimento da capa extraída (sem digitar nada)
// ---------------------------------------------------------------------------
test('capa extraída do link é usada no payload quando não há override', async ({ page }) => {
  await loginAsAdmin(page);
  await mockExtract(page, EXTRACTED_COVER);
  const posts = await capturePost(page);
  await page.goto(BASE + '/admin/reviews/new.html');

  await page.fill('#affiliate-link', 'https://www.amazon.com.br/dp/TESTCOVER?tag=livrinho-20');
  await page.click('#fetch-book');
  await expect(page.locator('#fetched-book-card')).toContainText('Livro de Teste da Capa');

  // O campo de capa deve estar preenchido com a capa extraída
  await expect(page.locator('#book-cover')).toHaveValue(EXTRACTED_COVER);

  await fillForm(page, VALID_BOOK, undefined); // não toca em #book-cover
  await submitSave(page);

  expect(posts.length).toBe(1);
  expect(posts[0].image_url).toBe(EXTRACTED_COVER);
  expect(posts[0].book_cover).toBeUndefined();
});

// ---------------------------------------------------------------------------
// 3) Round-trip do draft (localStorage) inclui a capa
// ---------------------------------------------------------------------------
test('draft salvo e restaurado inclui a capa', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto(BASE + '/admin/reviews/new.html');

  await fillForm(page, VALID_BOOK, MANUAL_COVER);
  // força escrita de rascunho (input event -> scheduleDraftSave, 400ms)
  await page.locator('#book-cover').fill(MANUAL_COVER);
  await page.waitForTimeout(900);

  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('livrinho:rascunho:v1') || 'null'));
  expect(draft, 'rascunho deve existir').toBeTruthy();
  expect(draft.bookCover).toBe(MANUAL_COVER);

  // recarrega: restoreDraft deve repopular o campo
  await page.reload();
  await page.waitForTimeout(600);
  await expect(page.locator('#book-cover')).toHaveValue(MANUAL_COVER);
  await expect(page.locator('#draft-banner')).toBeVisible();
});

// ---------------------------------------------------------------------------
// 4) Capa obrigatória no submit (nem manual nem extraída) → erro e nada enviado
// ---------------------------------------------------------------------------
test('submit sem capa (nem manual nem extraída) é bloqueado e não envia POST', async ({ page }) => {
  await loginAsAdmin(page);
  // extração que NÃO entra com produto: não há capa extraída
  await page.route('**/api/affiliate/extract', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ status: 'failed', reason: 'Sem dados' })
  }));
  const posts = await capturePost(page);
  await page.goto(BASE + '/admin/reviews/new.html');

  await page.fill('#affiliate-link', 'https://www.amazon.com.br/dp/TESTCOVER?tag=livrinho-20');
  await page.click('#fetch-book');
  await expect(page.locator('#fetched-book-card')).toContainText('Falha');
  // capa vazia: nem manual, nem extraída
  await page.locator('#book-cover').fill('');
  await fillForm(page, VALID_BOOK, '');

  await page.click('#submit-btn');
  await expect(page.locator('#error-book-cover')).toBeVisible();
  await expect(page.locator('#error-book-cover')).toContainText(/capa/i);
  await page.waitForTimeout(500);
  expect(posts.length, 'nenhum POST deve sair').toBe(0);
});

// ---------------------------------------------------------------------------
// 5) Capa em http:// ou sem esquema é recusada
// ---------------------------------------------------------------------------
test('capa inválida (http://) é recusada no cliente', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto(BASE + '/admin/reviews/new.html');
  await page.locator('#book-cover').fill('http://exemplo.com/capa.jpg');
  await fillForm(page, VALID_BOOK, 'http://exemplo.com/capa.jpg');
  await page.click('#submit-btn');
  await expect(page.locator('#error-book-cover')).toBeVisible();
  await expect(page.locator('#error-book-cover')).toContainText(/https/i);
});

// ---------------------------------------------------------------------------
// 6) Detalhe: manual sobrescreve a extraída no payload
// ---------------------------------------------------------------------------
test('override manual vence a capa extraída no payload', async ({ page }) => {
  await loginAsAdmin(page);
  await mockExtract(page, EXTRACTED_COVER);
  const posts = await capturePost(page);
  await page.goto(BASE + '/admin/reviews/new.html');
  await page.fill('#affiliate-link', 'https://www.amazon.com.br/dp/TESTCOVER?tag=livrinho-20');
  await page.click('#fetch-book');
  await expect(page.locator('#book-cover')).toHaveValue(EXTRACTED_COVER);
  await page.locator('#book-cover').fill(MANUAL_COVER);
  await fillForm(page, VALID_BOOK, MANUAL_COVER);
  await submitSave(page);
  expect(posts[0].image_url).toBe(MANUAL_COVER);
  expect(posts[0].book_cover).toBeUndefined();
});

test('prévia mostra título + capa manual sem extrair produto (360px)', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error));
  await page.setViewportSize({ width: 360, height: 800 });
  await loginAsAdmin(page);
  await page.route(MANUAL_COVER, route => route.fulfill({
    status: 200,
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180"><rect width="120" height="180" fill="purple"/></svg>'
  }));
  await page.goto(BASE + '/admin/reviews/new.html');
  await expect(page.locator('#editor-form')).toBeVisible();
  const title = 'Livro da Prévia';
  await page.fill('#book-title', title);
  await page.fill('#book-cover', MANUAL_COVER);

  const image = page.locator('#preview .cover-wrap img');
  await expect(image).toHaveCount(1);
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('src', MANUAL_COVER);
  await expect(image).toHaveAttribute('alt', 'Capa de ' + title);
  await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('#preview .cover-wrap')).not.toHaveClass(/img-erro/);
  expect(pageErrors).toEqual([]);
});