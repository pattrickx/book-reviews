const { test, expect } = require('@playwright/test');

let base, password;
test.beforeEach(async ({ page }, info) => {
  base = info.project.use.baseURL;
  password = info.project.use.testPassword;
  const origin = new URL(base).origin;
  await page.route('**/*', route => {
    try { return new URL(route.request().url()).origin === origin ? route.fallback() : route.abort(); }
    catch { return route.abort(); }
  });
});
async function login(page) {
  await page.goto(`${base}/admin/reviews/new.html`);
  await page.locator('#login-pass').fill(password);
  await page.locator('#login-submit').click();
  await expect(page.locator('#form')).toBeVisible();
}
async function gateWrite(page, method, urlPattern, status = 200) {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let seen;
  let count = 0;
  const arrived = new Promise(resolve => { seen = resolve; });
  await page.route(urlPattern, async route => {
    if (route.request().method() !== method) return route.fallback();
    count += 1;
    seen(route.request().url());
    await held;
    if (status === 200) return route.fallback();
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ detail: 'fixture failure' }) });
  });
  return { arrived, release, get count() { return count; } };
}
async function tabToSave(page) {
  for (let i = 0; i < 50; i += 1) {
    if (await page.evaluate(() => document.activeElement.id === 'salvar')) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Tab não alcançou o botão salvar');
}
async function focusVisible(page, selector) {
  return page.locator(selector).evaluate(el => ({
    focused: document.activeElement === el,
    visible: el.matches(':focus-visible'),
    outline: getComputedStyle(el).outlineStyle,
    rect: (() => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, viewport: innerHeight }; })(),
    header: document.querySelector('.site-header')?.getBoundingClientRect().bottom || 0
  }));
}

test('A11 salvar: foco e anel antes/durante/depois, HTTP 200 e persistência após reload', async ({ page }) => {
  await login(page);
  await page.goto(`${base}/admin/reviews/edit.html?book=review-e2e-00`);
  await expect(page.locator('#form')).toBeVisible();
  await page.locator('#review_title').fill(`A11 foco ${Date.now()}`);
  const title = await page.locator('#review_title').inputValue();
  await tabToSave(page);
  expect(await focusVisible(page, '#salvar')).toMatchObject({ focused: true, visible: true, outline: 'solid' });
  const gate = await gateWrite(page, 'PATCH', '**/api/reviews/review-e2e-00');
  await page.keyboard.press('Enter');
  const requestUrl = await gate.arrived;
  const during = await focusVisible(page, '#situacao');
  expect(during).toMatchObject({ focused: true, visible: true, outline: 'solid' });
  expect(during.rect.top).toBeGreaterThanOrEqual(during.header);
  expect(during.rect.bottom).toBeLessThanOrEqual(during.rect.viewport);
  const responsePromise = page.waitForResponse(r => r.url() === requestUrl && r.request().method() === 'PATCH');
  gate.release();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expect(page.locator('#situacao')).toHaveText('Review salvo.');
  expect(await focusVisible(page, '#situacao')).toMatchObject({ focused: true, visible: true, outline: 'solid' });
  await page.reload();
  await expect(page.locator('#review_title')).toHaveValue(title);
});

test('A11 publicar: foco durante POST e foco no h1 somente ao consumir aviso', async ({ page }) => {
  await login(page);
  await page.locator('#affiliate_url').fill('https://www.amazon.com.br/dp/8535928359?tag=e2e-20');
  await page.locator('#buscar').click();
  await expect(page.locator('#buscar')).toBeEnabled({ timeout: 60000 });
  await page.locator('#review_title').fill(`A11 publicação ${Date.now()}`);
  await page.locator('#review_body').fill('Texto local válido para publicação. '.repeat(8));
  const bookTitle = `Livro A11 ${Date.now()}`;
  await page.locator('#book_title').fill(bookTitle);
  await page.getByRole('button', { name: '4 estrelas' }).click();
  await tabToSave(page);
  expect(await focusVisible(page, '#salvar')).toMatchObject({ focused: true, visible: true, outline: 'solid' });
  const gate = await gateWrite(page, 'POST', '**/api/reviews');
  await page.keyboard.press('Enter');
  const requestUrl = await gate.arrived;
  await expect(page).toHaveURL(`${base}/admin/reviews/new.html`);
  expect(await focusVisible(page, '#situacao')).toMatchObject({ focused: true, visible: true, outline: 'solid' });
  const responsePromise = page.waitForResponse(r => r.url() === requestUrl && r.request().method() === 'POST');
  gate.release();
  const response = await responsePromise;
  expect(response.status()).toBe(201);
  await expect(page).toHaveURL(`${base}/reviews`);
  await expect(page.locator('#painel')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#painel tbody tr').filter({ has: page.locator('.col-livro a', { hasText: bookTitle }) })).toBeVisible();
  expect(await page.evaluate(() => {
    const h1 = document.querySelector('h1[tabindex="-1"]');
    const r = h1.getBoundingClientRect();
    return {
      focused: document.activeElement === h1,
      visible: document.activeElement.matches(':focus-visible'),
      outline: getComputedStyle(h1).outlineStyle,
      inViewport: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
    };
  })).toMatchObject({ focused: true, visible: true, outline: 'solid', inViewport: true });
  await page.reload();
  expect(await page.evaluate(() => document.activeElement.matches('h1[tabindex="-1"]'))).toBe(false);
});

test('A11 PATCH 503: foco visível no status após resposta, mensagem e título preservados', async ({ page }) => {
  await login(page);
  await page.goto(`${base}/admin/reviews/edit.html?book=review-e2e-00`);
  await page.locator('#review_title').fill(`A11 erro ${Date.now()}`);
  const title = await page.locator('#review_title').inputValue();
  const gate = await gateWrite(page, 'PATCH', '**/api/reviews/review-e2e-00', 503);
  await tabToSave(page);
  await page.keyboard.press('Enter');
  const requestUrl = await gate.arrived;
  expect(await focusVisible(page, '#situacao')).toMatchObject({ focused: true, visible: true, outline: 'solid' });
  expect(await page.evaluate(() => location.pathname)).toBe('/admin/reviews/edit.html');
  await expect(page.locator('#review_title')).toHaveValue(title);
  const responsePromise = page.waitForResponse(r => r.url() === requestUrl && r.request().method() === 'PATCH');
  gate.release();
  const response = await responsePromise;
  expect(response.status()).toBe(503);
  await expect(page.locator('#toast')).toContainText('Tentar de novo');
  await expect(page.locator('#review_title')).toHaveValue(title);
  await expect(page.locator('#salvar')).toBeEnabled();
  expect(await focusVisible(page, '#situacao')).toMatchObject({ focused: true, visible: true, outline: 'solid' });
});

test('A11 publicar com falha: um POST, anúncio recuperável e foco não roubado após Tab', async ({ page }) => {
  await login(page);
  await page.locator('#affiliate_url').fill('https://www.amazon.com.br/dp/8535928359?tag=e2e-20');
  await page.locator('#buscar').click();
  await expect(page.locator('#buscar')).toBeEnabled({ timeout: 60000 });
  await page.locator('#review_title').fill(`A11 falha publicação ${Date.now()}`);
  await page.locator('#review_body').fill('Texto local válido para publicação. '.repeat(8));
  await page.locator('#book_title').fill(`Livro falha A11 ${Date.now()}`);
  await page.getByRole('button', { name: '4 estrelas' }).click();
  const gate = await gateWrite(page, 'POST', '**/api/reviews', 503);
  await tabToSave(page);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const requestUrl = await gate.arrived;
  const during = await focusVisible(page, '#situacao');
  expect(during).toMatchObject({ focused: true, visible: true, outline: 'solid' });
  await page.keyboard.press('Shift+Tab');
  for (let i = 0; i < 30; i += 1) {
    const usefulOutsideForm = await page.evaluate(() => {
      const el = document.activeElement;
      return el instanceof HTMLElement && el !== document.body && !el.closest('#form') && el.matches('a, button, input, select, textarea, [tabindex]:not([tabindex="-1"])') && el.getClientRects().length > 0;
    });
    if (usefulOutsideForm) break;
    await page.keyboard.press('Shift+Tab');
  }
  const destination = await page.evaluate(() => {
    const el = document.activeElement;
    return {
      tag: el.tagName.toLowerCase(),
      selector: el.id ? `#${el.id}` : el.classList?.length ? `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}` : el.tagName.toLowerCase(),
      insideForm: Boolean(el.closest('#form')),
      visible: el.getClientRects().length > 0,
      focused: el === document.activeElement,
      focusVisible: el.matches(':focus-visible'),
      outline: getComputedStyle(el).outlineStyle
    };
  });
  expect(destination.tag).not.toBe('body');
  expect(destination.insideForm).toBe(false);
  expect(destination.visible).toBe(true);
  expect(destination.focused).toBe(true);
  expect(destination.focusVisible).toBe(true);
  expect(destination.outline).toBe('solid');
  const destinationHandle = await page.evaluateHandle(() => document.activeElement);
  expect(await page.evaluate(el => el === document.activeElement, destinationHandle)).toBe(true);
  console.log(`A11 POST 503 focus target: ${destination.selector} (${destination.tag}), outline=${destination.outline}`);
  const responsePromise = page.waitForResponse(r => r.url() === requestUrl && r.request().method() === 'POST');
  gate.release();
  const response = await responsePromise;
  expect(response.status()).toBe(503);
  expect(gate.count).toBe(1);
  await expect(page.locator('#toast')).toContainText('Tentar de novo');
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#review_title')).toHaveValue(/A11 falha publicação/);
  await expect(page.locator('#salvar')).toBeEnabled();
  expect(await page.evaluate(el => el === document.activeElement, destinationHandle)).toBe(true);
  expect(await page.evaluate(el => ({ focusVisible: el.matches(':focus-visible'), outline: getComputedStyle(el).outlineStyle }), destinationHandle)).toMatchObject({ focusVisible: true, outline: 'solid' });
  await destinationHandle.dispose();
  expect(await page.evaluate(() => location.pathname)).toBe('/admin/reviews/new.html');
});

test('A11 validação local é anunciada e foca o campo sem enviar', async ({ page }) => {
  await login(page);
  const writes = [];
  page.on('request', request => {
    if (['POST', 'PATCH'].includes(request.method()) && /\/api\/reviews/.test(request.url())) writes.push(request.method());
  });
  await page.locator('#review_title').fill('Tentativa inválida');
  await tabToSave(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#situacao[role="status"]')).toContainText('Nada foi publicado.');
  await expect(page.locator('#affiliate_url')).toHaveAttribute('aria-invalid', 'true');
  expect(await focusVisible(page, '#affiliate_url')).toMatchObject({ focused: true, visible: true, outline: 'solid' });
  expect(writes).toEqual([]);
});
