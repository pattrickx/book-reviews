const { test, expect } = require('@playwright/test');
const BASE = process.env.LB_BASE;
const ephemeralPassword = `pw-${require('node:crypto').randomBytes(24).toString('hex')}`;
const editFixture = {
  slug: 'slug-do-plano', asin: 'B000000001', affiliate_url: 'https://www.amazon.com.br/dp/B000000001?tag=teste-20',
  book_title: 'Livro de teste', book_author: 'Autora', book_genre: 'Ficção', book_year: 2020,
  book_isbn: '9781234567890', image_url: null, price_current: 20, price_previous: 30,
  reviewer_rating: 4, review_title: 'Review de teste', review_body: 'Texto de teste suficientemente longo.', author_name: 'Leitora'
};

test.beforeEach(async ({ page }) => {
  const localOrigin = new URL(BASE).origin;
  await page.route('**/*', route => new URL(route.request().url()).origin === localOrigin ? route.fallback() : route.abort());
});

test('home: 401, login e confirmação 200 antes do formulário real', async ({ page }) => {
  let logged = false;
  const sessionStatuses = [];
  const loginMethods = [];
  await page.route('**/api/auth/session', route => {
    const status = logged ? 200 : 401;
    sessionStatuses.push(status);
    return route.fulfill({ status, json: logged ? { authenticated: true, role: 'admin' } : {} });
  });
  await page.route('**/api/auth/login', async route => {
    loginMethods.push(route.request().method());
    expect(route.request().method()).toBe('POST');
    expect(typeof JSON.parse(route.request().postData()).password === 'string').toBe(true);
    logged = true;
    await route.fulfill({ status: 200, json: {} });
  });
  await page.goto(`${BASE}/index.html`);
  await page.getByRole('link', { name: 'Escrever review', exact: true }).click();
  await expect(page).toHaveURL(/\/login\.html\?next=/);
  await expect(page.locator('#login-pass')).toBeVisible();
  await page.locator('#login-pass').fill(ephemeralPassword);
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(`${BASE}/admin/reviews/new.html`);
  await expect(page.locator('#form')).toBeVisible();
  expect(sessionStatuses).toEqual([401, 401, 200]);
  expect(loginMethods).toEqual(['POST']);
});

test('visitante completa login e edita o slug pedido no editor real', async ({ page }) => {
  let logged = false;
  let posts = 0;
  const editPath = '/admin/reviews/edit.html?book=slug-do-plano';
  await page.route('**/api/auth/session', route => route.fulfill({ status: logged ? 200 : 401, json: logged ? { authenticated: true, role: 'admin' } : {} }));
  await page.route('**/api/reviews/slug-do-plano', route => route.fulfill({ status: 200, json: editFixture }));
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [editFixture], total: 1, page: 1, limit: 100 } }));
  await page.route('**/api/auth/login', async route => {
    posts++;
    expect(route.request().method()).toBe('POST');
    expect(typeof JSON.parse(route.request().postData()).password === 'string').toBe(true);
    logged = true;
    await route.fulfill({ status: 200, json: {} });
  });
  await page.goto(`${BASE}/login.html?next=${encodeURIComponent(editPath)}`);
  await expect(page.locator('#login-pass')).toBeVisible();
  await page.locator('#login-pass').fill(ephemeralPassword);
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(`${BASE}${editPath}`);
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#book_title')).toHaveValue('Livro de teste');
  expect(posts).toBe(1);
});

test('destino de edição preserva slug e já logado usa editor real sem POST', async ({ page }) => {
  let posts = 0;
  const editPath = '/admin/reviews/edit.html?book=slug-do-plano';
  await page.route('**/api/auth/session', route => route.fulfill({ status: 200, json: { authenticated: true, role: 'admin' } }));
  await page.route('**/api/auth/login', route => { posts++; return route.fulfill({ status: 500, json: {} }); });
  await page.route('**/api/reviews/slug-do-plano', route => route.fulfill({ status: 200, json: editFixture }));
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [editFixture], total: 1, page: 1, limit: 100 } }));
  await page.goto(`${BASE}/login.html?next=${encodeURIComponent(editPath)}`);
  await expect(page).toHaveURL(`${BASE}${editPath}`);
  expect(new URL(page.url()).pathname).toBe('/admin/reviews/edit.html');
  expect(new URL(page.url()).search).toBe('?book=slug-do-plano');
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#book_title')).toHaveValue('Livro de teste');
  expect(posts).toBe(0);
});

test('destinos inertes redirecionam sessão autenticada apenas para caminhos locais', async ({ page }) => {
  const baseOrigin = new URL(BASE).origin;
  const mockedPaths = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseOrigin) return route.abort();
    if (url.pathname === '/api/auth/session') return route.fulfill({ status: 200, json: { authenticated: true, role: 'admin' } });
    if (url.pathname === '/login.html' || url.pathname.startsWith('/assets/')) return route.fallback();
    if (route.request().isNavigationRequest()) {
      mockedPaths.push(url.pathname);
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>mock local</title>' });
    }
    return route.fallback();
  });
  await page.goto(`${BASE}/login.html?next=${encodeURIComponent('javascript:')}`);
  await page.waitForURL(url => url.origin === baseOrigin && url.pathname === '/admin/reviews/new.html');
  expect(new URL(page.url()).origin).toBe(baseOrigin);
  await page.goto(`${BASE}/login.html?next=${encodeURIComponent('/.//evil.example')}`);
  await page.waitForURL(url => url.origin === baseOrigin && url.pathname !== '/login.html');
  const localUrl = new URL(page.url());
  expect(localUrl.origin).toBe(baseOrigin);
  expect(mockedPaths).toContain('/admin/reviews/new.html');
  expect(mockedPaths).toContain('//evil.example');
});

test('retry de sessão 503 mantém formulário oculto enquanto aguarda e abre em 200', async ({ page }) => {
  const sessionStatuses = [];
  let reviewQueries = 0;
  let releaseSecond;
  const secondResponse = new Promise(resolve => { releaseSecond = resolve; });
  await page.route('**/api/auth/session', async route => {
    const check = sessionStatuses.length + 1;
    sessionStatuses.push(check);
    if (check === 1) return route.fulfill({ status: 503, json: {} });
    await secondResponse;
    return route.fulfill({ status: 200, json: { authenticated: true, role: 'admin' } });
  });
  await page.route('**/api/reviews?*', route => {
    reviewQueries++;
    return route.fulfill({ status: 200, json: { items: [], total: 0, page: 1, limit: 100 } });
  });
  const originalUrl = `${BASE}/admin/reviews/new.html?source=retry`;
  await page.goto(originalUrl);
  await expect(page.locator('#form')).toHaveCount(0);
  await expect(page.locator('#retry-auth')).toBeVisible();
  const retry = page.locator('#retry-auth');
  await retry.click();
  await expect(page.locator('#form')).toHaveCount(0);
  await expect.poll(() => sessionStatuses.length).toBe(2);
  expect(reviewQueries).toBe(0);
  releaseSecond();
  await expect(page.locator('#form')).toBeVisible();
  await expect.poll(() => reviewQueries).toBe(1);
  expect(page.url()).toBe(originalUrl);
  expect(sessionStatuses).toEqual([1, 2]);
});

test('503 de sessão oferece retry; login distingue 401, 429 e erro inesperado', async ({ page }) => {
  let checks = 0;
  await page.route('**/api/auth/session', route => {
    checks++;
    return route.fulfill({ status: checks === 1 ? 503 : 401, json: {} });
  });
  await page.goto(`${BASE}/login.html`);
  await expect(page.locator('#login-retry')).toBeVisible();
  await page.locator('#login-retry').click();
  await expect(page.locator('#login-pass')).toBeVisible();
  const outcomes = [
    [401, 'Usuário ou senha inválidos.'],
    [429, 'Muitas tentativas. Aguarde antes de tentar novamente.'],
    [503, 'Não foi possível entrar. Tente novamente.']
  ];
  for (const [status, message] of outcomes) {
    await page.route('**/api/auth/login', route => route.fulfill({ status, json: {} }));
    await page.locator('#login-pass').fill(ephemeralPassword);
    await page.locator('#login-submit').click();
    await expect(page.locator('#login-error')).toHaveText(message);
    await expect(page).toHaveURL(`${BASE}/login.html`);
  }
});
