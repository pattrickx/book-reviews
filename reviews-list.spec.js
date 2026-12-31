const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4317';
const fields = ['livro', 'autor', 'review', 'genero', 'nota', 'ano', 'preco', 'desconto', 'data'];
function row(i, patch = {}) {
  return {
    id: `id-${i}`, slug: `slug-${i}`, book_title: `Livro ${String(i).padStart(3, '0')}`,
    book_author: `Autor ${String(i).padStart(3, '0')}`, review_title: `Review ${String(i).padStart(3, '0')}`,
    review_body: `Texto seguro ${i}`, book_genre: 'Ficção', reviewer_rating: (i % 5) + 1,
    book_year: 2000 + (i % 25), price_current: 10 + i, price_previous: 20 + i,
    created_at: new Date(Date.UTC(2020, 0, 1 + i)).toISOString(), status: 'published', ...patch
  };
}
function envelope(items, page = 1, total = items.length, limit = 100) {
  return { items, total, page, last_page: Math.max(1, Math.ceil(total / limit)) };
}
async function api(page, rows, { session = 401, failPage, gatePage } = {}) {
  let released;
  const gate = new Promise(resolve => { released = resolve; });
  const requests = [];
  await page.route('**/api/auth/session', r => r.fulfill({ status: session, contentType: 'application/json', body: JSON.stringify({ detail: 'Não autenticado' }) }));
  await page.route('**/api/reviews?**', async route => {
    const u = new URL(route.request().url()), n = Number(u.searchParams.get('page') || 1), limit = Number(u.searchParams.get('limit') || 100);
    requests.push({ page: n, limit, excerpt: u.searchParams.get('excerpt') });
    if (gatePage === n) await gate;
    if (failPage === n) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"indisponível"}' });
    const slice = rows.slice((n - 1) * limit, n * limit);
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(envelope(slice, n, rows.length, limit)) });
  });
  return { requests, release: released };
}
async function open(page, data, url = '/reviews') {
  await data;
  await page.goto(BASE + url);
  await expect(page.locator('#painel')).not.toHaveAttribute('aria-busy', 'true');
}

test('loads every API page before exposing complete list; exact paged envelope and last item searchable', async ({ page }) => {
  const rows = Array.from({ length: 205 }, (_, i) => row(i));
  const apiState = await api(page, rows);
  await page.goto(BASE + '/reviews');
  await expect(page.getByRole('link', { name: /Livro 204/ })).toBeVisible();
  expect(apiState.requests.map(x => x.page)).toEqual([1, 2, 3]);
  expect(apiState.requests.every(x => x.limit === 100 && x.excerpt === 'true')).toBe(true);
  await page.getByRole('searchbox', { name: 'Buscar reviews' }).fill('Autor 204');
  await expect(page.getByRole('link', { name: /Livro 204/ })).toBeVisible();
  await expect(page.locator('#resumo')).toContainText('1 review');
});

test('does not expose partial records while a later API page is loading', async ({ page }) => {
  const rows = Array.from({ length: 150 }, (_, i) => row(i));
  let resume; const wait = new Promise(r => { resume = r; });
  const state = await api(page, rows, { gatePage: 2 });
  await page.goto(BASE + '/reviews');
  await expect(page.locator('#resumo')).toContainText('Carregando');
  await expect(page.locator('#painel')).not.toContainText('Livro 000');
  state.release(); resume();
  await expect(page.getByRole('link', { name: /Livro 149/ })).toBeVisible();
});

for (const mode of ['tudo', 'livro', 'review']) for (const [needle, expected] of [['cadaver', 'Cadáver'], ['Título', 'Título']]) {
  test(`accent-insensitive ${mode} search: ${needle}`, async ({ page }) => {
    const r = row(0, { book_title: 'Saboroso Cadáver', book_author: 'João da Silva', review_title: 'Título Único' });
    await api(page, [r]); await page.goto(BASE + '/reviews');
    await page.getByRole('radio', { name: mode === 'tudo' ? 'Tudo' : mode === 'livro' ? 'Livro' : 'Título do review' }).check();
    await page.getByRole('searchbox', { name: 'Buscar reviews' }).fill(needle);
    const matchesBook = needle.toLowerCase() === 'cadaver';
    const shouldMatch = mode === 'tudo' || (mode === 'livro' ? matchesBook : !matchesBook);
    if (shouldMatch) await expect(page.locator('#painel')).toContainText(matchesBook ? expected : 'Título Único');
    else await expect(page.locator('#resumo')).toContainText('Nenhum review encontrado');
  });
}

test('all nine sort columns keep required empty values last in both directions', async ({ page }) => {
  const records = [
    row(0, { book_title: 'Zulu', book_author: 'Zed', review_title: 'Z review', book_genre: 'Z', reviewer_rating: 5, book_year: 2020, price_current: 30, price_previous: 40, created_at: '2022-01-01T00:00:00Z' }),
    row(1, { book_title: 'Alpha', book_author: 'Ana', review_title: 'A review', book_genre: 'A', reviewer_rating: 1, book_year: 1990, price_current: 5, price_previous: 10, created_at: '2020-01-01T00:00:00Z' }),
    row(2, { book_title: 'Meio', book_author: null, review_title: 'M review', book_genre: null, reviewer_rating: 3, book_year: 2000, price_current: 15, price_previous: 30, created_at: '2021-01-01T00:00:00Z' })
  ];
  await api(page, records);
  for (const key of fields) for (const dir of ['asc', 'desc']) {
    await page.goto(BASE + `/reviews?ordem=${key}&dir=${dir}`);
    await expect(page.locator('#painel tbody tr')).toHaveCount(3);
    const titles = await page.locator('#painel .livro-link').allTextContents();
    const expected = {
      livro: { asc: ['Alpha', 'Meio', 'Zulu'], desc: ['Zulu', 'Meio', 'Alpha'] },
      autor: { asc: ['Alpha', 'Zulu', 'Meio'], desc: ['Zulu', 'Alpha', 'Meio'] },
      review: { asc: ['Alpha', 'Meio', 'Zulu'], desc: ['Zulu', 'Meio', 'Alpha'] },
      genero: { asc: ['Alpha', 'Zulu', 'Meio'], desc: ['Zulu', 'Alpha', 'Meio'] },
      nota: { asc: ['Alpha', 'Meio', 'Zulu'], desc: ['Zulu', 'Meio', 'Alpha'] },
      ano: { asc: ['Alpha', 'Meio', 'Zulu'], desc: ['Zulu', 'Meio', 'Alpha'] },
      preco: { asc: ['Alpha', 'Meio', 'Zulu'], desc: ['Zulu', 'Meio', 'Alpha'] },
      desconto: { asc: ['Zulu', 'Alpha', 'Meio'], desc: ['Alpha', 'Meio', 'Zulu'] },
      data: { asc: ['Alpha', 'Meio', 'Zulu'], desc: ['Zulu', 'Meio', 'Alpha'] }
    };
    expect(titles).toEqual(expected[key][dir]);
    if (['autor', 'genero'].includes(key)) expect(titles.at(-1)).toBe('Meio');
  }
});

test('empty, no-results and escaped API text are distinct', async ({ page }) => {
  await api(page, []); await page.goto(BASE + '/reviews');
  await expect(page.locator('#painel')).toContainText('Nenhum review publicado ainda');
  await page.route('**/api/reviews?**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(envelope([row(0, { book_title: '<img src=x onerror=alert(1)>', review_title: '<script>bad()</script>' })])) }));
  await page.reload();
  await expect(page.locator('#painel')).toContainText('<img src=x onerror=alert(1)>');
  await expect(page.locator('#painel img[src="x"]')).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Buscar reviews' }).fill('nao existe');
  await expect(page.locator('#painel')).toContainText('Nada encontrado');
});

test('page-size choices, URL reload on page >1 and return state', async ({ page }) => {
  const rows = Array.from({ length: 105 }, (_, i) => row(i));
  await api(page, rows); await page.goto(BASE + '/reviews');
  const size = page.getByLabel('Mostrar');
  for (const n of ['10', '20', '30', '50', '100']) {
    await size.selectOption(n);
    await expect(size).toHaveValue(n);
  }
  await size.selectOption('10');
  await page.getByRole('button', { name: 'Página 2' }).click();
  await expect(page).toHaveURL(/pagina=2/);
  await page.getByRole('radio', { name: 'Livro' }).check();
  await page.getByRole('searchbox', { name: 'Buscar reviews' }).fill('Autor');
  const saved = await page.evaluate(() => sessionStorage.getItem('livrinho:lista:volta'));
  await page.reload();
  await expect(size).toHaveValue('10');
  await expect(page.getByRole('radio', { name: 'Livro' })).toBeChecked();
  expect(saved).toContain('em=livro');
});

test('loading and page-two failure show retry instead of partial list', async ({ page }) => {
  const rows = Array.from({ length: 150 }, (_, i) => row(i));
  await api(page, rows, { failPage: 2 }); await page.goto(BASE + '/reviews');
  await expect(page.getByRole('heading', { name: 'Não foi possível carregar os reviews' })).toBeVisible();
  await expect(page.locator('#painel .lista')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
});
