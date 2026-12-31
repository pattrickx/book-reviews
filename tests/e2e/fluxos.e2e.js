const { test, expect } = require('@playwright/test');

let BASE;
let PASSWORD;
const ASIN = '8535928359';
const affiliate = `https://www.amazon.com.br/dp/${ASIN}?tag=e2e-20`;

// Browser-originated traffic must stay on the local fixture server.
test.beforeEach(async ({ page }, testInfo) => {
  BASE = testInfo.project.use.baseURL;
  PASSWORD = testInfo.project.use.testPassword;
  const origin = new URL(BASE).origin;
  await page.route('**/*', route => {
    try {
      return new URL(route.request().url()).origin === origin ? route.fallback() : route.abort();
    } catch { return route.abort(); }
  });
});

async function login(page) {
  await page.goto(`${BASE}/admin/reviews/new.html`);
  await expect(page).toHaveURL(/\/login\.html\?next=/);
  await page.locator('#login-pass').fill(PASSWORD);
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(`${BASE}/admin/reviews/new.html`);
  await expect(page.locator('#form')).toBeVisible();
}

async function searchFixture(page) {
  await page.locator('#affiliate_url').fill(affiliate);
  await page.locator('#buscar').click();
  await expect(page.locator('#buscar')).toBeEnabled({ timeout: 60000 });
  await expect(page.locator('#book_title')).not.toHaveValue('', { timeout: 5000 });
}

async function fillReview(page, title) {
  await page.locator('#review_title').fill(title);
  await page.locator('#review_body').fill(('Texto de teste local, sem serviço externo. ').repeat(7));
  await page.locator('#book_title').fill(title);
  await page.getByRole('button', { name: '4 estrelas' }).click();
}

async function publicReviews(request) {
  const response = await request.get(`${BASE}/api/reviews?limit=100&excerpt=true`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()).items;
}

test('A1: visitante clica no link da home e chega ao formulário após login', async ({ page }) => {
  await page.goto(`${BASE}/`);
  await page.getByRole('link', { name: 'Escrever review', exact: true }).click();
  await expect(page).toHaveURL(/\/login\.html\?next=/);
  await page.locator('#login-pass').fill(PASSWORD);
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(`${BASE}/admin/reviews/new.html`);
  await expect(page.locator('#form')).toBeVisible();
});

test('A6/A7: publica só com os campos obrigatórios e aparece na lista e home', async ({ page }) => {
  await login(page);
  await searchFixture(page);
  await page.locator('#capa-trocar').click();
  for (const id of ['book_author', 'book_year', 'book_isbn', 'price_current', 'price_previous']) {
    await page.locator(`#${id}`).fill('');
  }
  await page.locator('#book_genre').fill('');
  await page.locator('#image_url').fill('');
  await page.getByRole('button', { name: 'Remover capa salva' }).click();
  const title = `E2E & “literal” ${Date.now()}`;
  await fillReview(page, title);
  await page.locator('#salvar').click();
  await expect(page).toHaveURL(`${BASE}/reviews`);
  const notice = page.locator('#toast[role="status"][aria-live="polite"][aria-atomic="true"]');
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText(`Review de “${title}” publicado.`, { useInnerText: true });
  const publishedRow = page.locator('#painel tbody tr').filter({ has: page.locator('.col-livro a', { hasText: title }) });
  await expect(publishedRow).toHaveCount(1);
  await expect(publishedRow).toBeVisible();
  // Recarrega enquanto o primeiro toast ainda estaria visível: prova o consumo único,
  // sem confundir o desaparecimento pelo temporizador de oito segundos.
  await page.reload();
  await expect(page.locator('#painel')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#painel tbody tr').filter({ has: page.locator('.col-livro a', { hasText: title }) })).toHaveCount(1);
  await expect(notice).toBeHidden();
  await expect(notice).toHaveText('');
  await page.goto(`${BASE}/`);
  await expect(page.getByText(title, { exact: false }).first()).toBeVisible();
  const found = (await publicReviews(page.request)).find(item => item.book_title === title);
  expect(found).toBeTruthy();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${BASE}/review.html?book=${encodeURIComponent(found.slug)}`);
  await expect(page.locator('[data-review-title]')).toHaveText(title);
  await expect(page.locator('[data-cta-row]')).toBeVisible();
  await expect(page.locator('[data-cta]')).toHaveAttribute('href', found.affiliate_url);
  for (const key of ['book_author', 'book_genre', 'book_year', 'book_isbn', 'image_url', 'price_current']) {
    expect(found[key] ?? null).toBeNull();
  }
});

test('A4: edita título, gênero e nota no mesmo slug; persiste e mostra no detalhe público', async ({ page, browser }) => {
  await login(page);
  await page.goto(`${BASE}/reviews`);
  const row = page.locator('#painel tbody tr[data-slug="review-e2e-27"]');
  await expect(row).toBeVisible();
  const slug = 'review-e2e-27';
  const title = `A4 persistido ${Date.now()}`;
  const marker = `A4-MARCADOR-<aventura>`;
  const longSegment = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789abcdefgh';
  const genre = `${marker} ${longSegment}`;
  expect(genre.length).toBeLessThanOrEqual(100);
  const titlePatch = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/reviews/${slug}` && r.status() === 200);
  await row.locator('.col-review .editavel').click();
  const titleEditor = row.locator('.col-review .editor input, .col-review .editor textarea');
  await titleEditor.fill(title); await titleEditor.press('Enter'); await titlePatch;
  const genrePatch = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/reviews/${slug}` && r.status() === 200);
  await row.locator('.col-genero .editavel').click();
  const genreEditor = row.locator('.col-genero .editor input');
  await genreEditor.fill(genre); await genreEditor.press('Enter'); await genrePatch;
  const ratingPatch = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/reviews/${slug}` && r.status() === 200);
  await row.locator('.col-nota .editavel').click();
  await page.locator('#nota-pop button[data-nota="5"]').click(); await ratingPatch;
  await page.reload();
  const persisted = page.locator(`#painel tbody tr[data-slug="${slug}"]`);
  await expect(persisted.locator('.col-review .editavel')).toContainText(title);
  await expect(persisted.locator('.col-genero .editavel')).toContainText(genre);
  await expect(persisted.locator('.col-nota .editavel')).toContainText('5');

  // Contexto novo: detalhe público sem sessão, e toda requisição externa bloqueada.
  const context = await browser.newContext();
  try {
    const publicPage = await context.newPage();
    const origin = new URL(BASE).origin;
    await publicPage.route('**/*', route => {
      try { return new URL(route.request().url()).origin === origin ? route.fallback() : route.abort(); }
      catch { return route.abort(); }
    });
    await publicPage.setViewportSize({ width: 375, height: 812 });
    await publicPage.goto(`${BASE}/review.html?book=${encodeURIComponent(slug)}`);
    await expect(publicPage.locator('[data-review-title]')).toHaveText(title);
    await expect(publicPage.locator('[data-author-score] .big-score')).toHaveText('5.0/5');
    const visibleGenre = publicPage.locator('[data-book-genre]');
    await expect(visibleGenre).toBeVisible();
    await expect(visibleGenre).toHaveText(`Gênero: ${genre}`);
    await expect(publicPage.locator('[data-cta-row]')).toBeHidden();
    await expect(publicPage.locator('[data-cta]')).not.toHaveAttribute('href', /.+/);
    expect(await visibleGenre.evaluate(el => el.innerHTML)).toContain('&lt;aventura&gt;');
    expect(await visibleGenre.innerText()).toContain(marker);
    expect(await visibleGenre.innerText()).toContain(longSegment);
    expect(await publicPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await publicPage.goto(`${BASE}/review.html?book=review-e2e-47`);
    await expect(publicPage.locator('[data-review-title]')).toHaveText('Review publicada 47');
    const missingGenre = publicPage.locator('[data-book-genre]');
    await expect(missingGenre).toBeHidden();
    await expect(missingGenre).toHaveText('');
  } finally {
    await context.close();
  }
});

test('A5: buscar na edição e sair sem salvar mantém a projeção pública idêntica', async ({ page }) => {
  await login(page);
  await page.goto(`${BASE}/admin/reviews/edit.html?book=review-e2e-00`);
  await expect(page.locator('#form')).toBeVisible();
  const before = await publicReviews(page.request);
  const original = before.find(value => value.slug === 'review-e2e-00');
  expect(original).toBeTruthy();
  await page.locator('#affiliate_url').fill(affiliate);
  await page.locator('#buscar').click();
  await expect(page.locator('#buscar')).toBeEnabled({ timeout: 60000 });
  await expect(page.locator('#book_title')).not.toHaveValue('', { timeout: 5000 });
  await expect(page.locator('#book_title')).not.toHaveValue(original.book_title);
  await expect(page.locator('#affiliate_url')).toHaveValue(affiliate);
  // Sair deliberadamente sem salvar: a busca usa fixture, nunca Amazon real.
  await page.goto(`${BASE}/reviews`);
  expect(await publicReviews(page.request)).toEqual(before);
});

test('A8: PATCH após limpar cookies retorna ao login e restaura rascunho no mesmo slug', async ({ page, context }) => {
  await login(page);
  const slug = 'review-e2e-00';
  await page.goto(`${BASE}/admin/reviews/edit.html?book=${slug}`);
  await expect(page.locator('#form')).toBeVisible();
  await page.locator('#review_title').fill(`Rascunho E2E ${Date.now()}`);
  const draft = await page.locator('#review_title').inputValue();
  await page.locator('#review_body').fill(('Texto válido de edição local. ').repeat(8));
  await context.clearCookies();
  await page.locator('#salvar').click();
  await expect(page).toHaveURL(new RegExp(`/login\\.html\\?next=.*${slug}`));
  await expect(page.locator('#login-pass')).toBeVisible();
  await page.locator('#login-pass').fill(PASSWORD);
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(new RegExp(`/admin/reviews/edit\\.html\\?book=${slug}`));
  await expect(page.locator('#review_title')).toHaveValue(draft);
});

test('A9: sair encerra a sessão e a API responde 401', async ({ page }) => {
  await login(page);
  const before = await page.evaluate(async () => (await fetch('/api/auth/session')).status);
  expect(before).toBe(200);
  const logout = page.waitForResponse(response =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/auth/logout'
  );
  await page.getByRole('button', { name: 'Sair' }).click();
  expect((await logout).status()).toBe(200);
  await expect(page).toHaveURL(`${BASE}/reviews`);
  const after = await page.evaluate(async () => (await fetch('/api/auth/session')).status);
  expect(after).toBe(401);
});
