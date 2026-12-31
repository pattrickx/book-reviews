const { test, expect } = require('@playwright/test');
const BASE = process.env.LB_BASE || 'http://127.0.0.1:4317';
const ITEM = {
  id: 'review-1', slug: 'slug-1', book_title: 'Livro de teste', book_author: 'Autora',
  review_title: 'Título original', review_body: 'Texto', book_genre: 'Ficção', reviewer_rating: 4,
  book_year: 2020, price_current: 20, price_previous: 30, created_at: '2025-01-01T00:00:00Z', status: 'published'
};
function payload(item = ITEM) { return { items: [item], total: 1, page: 1, last_page: 1 }; }
async function stub(page, { session = 401, patchStatus = 200 } = {}) {
  const calls = [];
  await page.route('**/api/auth/session', r => r.fulfill({ status: session, contentType: 'application/json', body: JSON.stringify({ detail: 'Não autenticado' }) }));
  await page.route('**/api/reviews?**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(payload()) }));
  await page.route('**/api/reviews/slug-1', async r => {
    calls.push({ method: r.request().method(), body: r.request().postDataJSON() });
    if (r.request().method() === 'PATCH') return r.fulfill({ status: patchStatus, contentType: 'application/json', body: JSON.stringify(patchStatus === 200 ? { ...ITEM, ...r.request().postDataJSON() } : { detail: 'Falha ao gravar' }) });
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(ITEM) });
  });
  return calls;
}
async function ready(page) {
  await page.goto(BASE + '/reviews');
  await expect(page.locator('.livro-link', { hasText: 'Livro de teste' })).toBeVisible();
}

test('visitante e sessão 503 não recebem controles de edição no DOM; HTML inicial não embute editores', async ({ page }) => {
  await stub(page, { session: 401 });
  const response = await page.goto(BASE + '/reviews');
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).not.toMatch(/<textarea|<input[^>]+(?:review_title|book_genre)|class=["'][^"']*editor/);
  await expect(page.locator('.editavel, [data-editar], .editor, .nota-pop')).toHaveCount(0);
  await page.reload();
  await stub(page, { session: 503 });
  await expect(page.locator('.editavel, [data-editar], .editor')).toHaveCount(0);
});

test('logged-in title, genre and rating edits send exact one-field PATCH bodies; undo reverses them', async ({ page }) => {
  const calls = await stub(page, { session: 200 }); await ready(page);
  await expect(page.locator('html')).toHaveClass(/logado/);
  const title = page.locator('td.col-review .editavel');
  await title.click();
  const titleEditor = page.locator('.col-review .editor input, .col-review .editor textarea');
  await titleEditor.fill('Título novo'); await titleEditor.press('Enter');
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toEqual({ method: 'PATCH', body: { review_title: 'Título novo' } });
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1]).toEqual({ method: 'PATCH', body: { review_title: 'Título original' } });

  await page.locator('.col-genero .editavel').click();
  const genre = page.locator('.col-genero .editor input');
  await genre.fill('Fantasia'); await genre.press('Enter');
  await expect.poll(() => calls.length).toBe(3);
  expect(calls[2]).toEqual({ method: 'PATCH', body: { book_genre: 'Fantasia' } });

  await page.locator('.col-nota .editavel').click();
  const ratingPicker = page.locator('#nota-pop');
  await expect(ratingPicker).toHaveAttribute('popover', 'auto');
  await expect.poll(() => ratingPicker.evaluate(el => el.matches(':popover-open'))).toBe(true);
  const fiveStars = ratingPicker.locator('button[data-nota="5"]');
  await expect(fiveStars).toHaveAttribute('aria-label', '5 estrelas');
  await fiveStars.click();
  await expect.poll(() => calls.length).toBe(4);
  expect(calls[3]).toEqual({ method: 'PATCH', body: { reviewer_rating: 5 } });
});

test('mouse blur saves and Escape cancels; row remains where it started during edits', async ({ page }) => {
  const items = [ITEM, { ...ITEM, id: 'review-2', slug: 'slug-2', book_title: 'Outro livro', review_title: 'Outro título' }];
  await page.route('**/api/auth/session', r => r.fulfill({ status: 200, body: '{}' }));
  await page.route('**/api/reviews?**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ items, total: 2, page: 1, last_page: 1 }) }));
  const calls = [];
  await page.route('**/api/reviews/**', r => { calls.push(r.request().postDataJSON()); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...ITEM, ...r.request().postDataJSON() }) }); });
  await ready(page);
  const rows = page.locator('#painel tbody tr');
  const before = await rows.locator('.livro-link').allTextContents();
  await page.locator('.col-review .editavel').first().click();
  const input = page.locator('.col-review .editor input, .col-review .editor textarea');
  await input.fill('cancelar'); await input.press('Escape');
  expect(calls).toHaveLength(0);
  await page.locator('.col-review .editavel').first().click();
  await page.locator('.col-review .editor input, .col-review .editor textarea').fill('salvar no blur');
  await page.locator('h1').click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toEqual({ review_title: 'salvar no blur' });
  expect(await rows.locator('.livro-link').allTextContents()).toEqual(before);
});

test('503 restores value, exposes retry; retry sends changed value again', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/auth/session', r => r.fulfill({ status: 200, body: '{}' }));
  await page.route('**/api/reviews?**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(payload()) }));
  await page.route('**/api/reviews/slug-1', r => {
    if (r.request().method() !== 'PATCH') return r.fulfill({ contentType: 'application/json', body: JSON.stringify(ITEM) });
    attempts++;
    if (attempts === 1) return r.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Falha"}' });
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...ITEM, ...r.request().postDataJSON() }) });
  });
  await ready(page); await page.locator('td.col-review .editavel').click();
  const input = page.locator('.col-review .editor input, .col-review .editor textarea');
  await input.fill('novo'); await input.press('Enter');
  await expect(page.locator('td.col-review .editavel')).toContainText('Título original');
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect.poll(() => attempts).toBe(2);
  await expect(page.locator('td.col-review .editavel')).toContainText('novo');
});


test('rating popover Escape cancels and keyboard arrows plus Enter select a rating', async ({ page }) => {
  const calls = await stub(page, { session: 200 }); await ready(page);
  const trigger = page.locator('.col-nota .editavel');
  await trigger.click();
  const picker = page.locator('#nota-pop');
  await expect.poll(() => picker.evaluate(el => el.matches(':popover-open'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => picker.evaluate(el => el.matches(':popover-open'))).toBe(false);
  await expect(trigger).toBeFocused();
  expect(calls).toHaveLength(0);

  await trigger.click();
  const four = picker.getByRole('button', { name: '4 estrelas' });
  await four.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(picker.getByRole('button', { name: '3 estrelas' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toEqual({ method: 'PATCH', body: { reviewer_rating: 3 } });
});

test('401 restores edit and login link preserves the full list filters in next', async ({ page }) => {
  await page.route('**/api/auth/session', r => r.fulfill({ status: 200, body: '{}' }));
  await page.route('**/api/reviews?**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(payload()) }));
  await page.route('**/api/reviews/slug-1', r => r.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Não autenticado"}' }));
  await ready(page);
  await page.locator('.col-review .editavel').first().click();
  const editor = page.locator('.col-review .editor input, .col-review .editor textarea');
  await editor.fill('rascunho'); await editor.press('Enter');
  const login = page.getByRole('link', { name: 'Entrar' });
  await expect(login).toHaveAttribute('href', /next=/);
  expect(decodeURIComponent(await login.getAttribute('href'))).toContain('/reviews');
});
