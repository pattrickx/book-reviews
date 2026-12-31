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
  for (const key of ['book_author', 'book_genre', 'book_year', 'book_isbn', 'image_url', 'price_current']) {
    expect(found[key] ?? null).toBeNull();
  }
});

test('A4: edita inline em /reviews e persiste após recarregar e no detalhe público', async ({ page }) => {
  await login(page);
  await page.goto(`${BASE}/reviews`);
  const row = page.locator('#painel tbody tr[data-slug]').first();
  await expect(row).toBeVisible();
  const slug = await row.getAttribute('data-slug');
  await row.locator('.col-review .editavel').click();
  const editor = row.locator('.col-review .editor input, .col-review .editor textarea');
  const updated = `Inline E2E ${Date.now()}`;
  await editor.fill(updated);
  await editor.press('Enter');
  await expect(row.locator('.col-review .editavel')).toContainText(updated);
  await page.reload();
  await expect(page.locator(`#painel tbody tr[data-slug="${slug}"] .col-review .editavel`)).toContainText(updated);
  await page.goto(`${BASE}/review.html?book=${slug}`);
  await expect(page.getByText(updated, { exact: false }).first()).toBeVisible();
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
