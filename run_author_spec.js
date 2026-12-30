const { chromium } = require('playwright-core');

// t_04e09210 — runner dos testes de autor (repo sem playwright.config).
// Uso: PLAYWRIGHT_BROWSERS_PATH=$HOME/.cache/ms-playwright node run_author_spec.js
const BIN = process.env.CHROME_BIN ||
  '/home/hermes/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome';
const BASE = process.env.LB_BASE || 'http://127.0.0.1:4173';

const ROW = {
  slug: 'saboroso-cadaver',
  book_title: 'Saboroso Cadáver',
  review_title: 'Saboroso Cadáver: review',
  review_body: 'Corpo da resenha.',
  book_author: 'Agustina Bazterrica',
  author_name: 'Patrick',
  reviewer_rating: 3,
  image_url: 'https://m.media-amazon.com/images/I/710-G01oyrL.jpg',
  created_at: '2026-12-29T04:03:22.486172+00:00',
  affiliate_url: 'https://www.amazon.com.br/dp/6555981881?tag=pattrickx-20',
  status: 'published'
};

async function open(page, url, routes) {
  for (const [pattern, body] of routes) {
    await page.route(pattern, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }));
  }
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-role="review-author"], .book-card', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return errors;
}

async function run() {
  const profile = process.env.LB_CHROME_PROFILE || '/tmp/lb-chrome-profile-' + process.pid;
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: BIN,
    headless: true,
    viewport: { width: 390, height: 844 },
    timeout: 30000
  });
  const browser = null;
  const page = await ctx.newPage();
  let failed = 0;
  const check = (name, cond, detail) => {
    if (cond) console.log('PASS ' + name);
    else { failed++; console.log('FAIL ' + name + ' :: ' + detail); }
  };

  // 1. dois nomes distintos
  await open(page, BASE + '/review.html?book=saboroso-cadaver', [
    ['**/api/reviews/**', ROW],
    ['**/api/reviews?*', { items: [], total: 0 }]
  ]);
  const bookAuthor = await page.locator('[data-role="book-author"]').textContent().catch(() => null);
  const reviewAuthor = await page.locator('[data-role="review-author"]').textContent().catch(() => null);
  check('book_author renderiza Agustina Bazterrica', bookAuthor === 'Autor do livro: Agustina Bazterrica', 'got=' + JSON.stringify(bookAuthor));
  check('author_name renderiza por Patrick', reviewAuthor === 'por Patrick', 'got=' + JSON.stringify(reviewAuthor));
  // O nome do revisor vive SÓ no elemento data-role="review-author"; o corpo
  // da resenha não pode receber "por <autor>" (nem hardcoded).
  const bodyText = await page.locator('[data-review-text]').textContent().catch(() => '');
  check('sem nome fixo no corpo da resenha', !bodyText.includes('por Patrick'), 'body tem "por Patrick"');
  const metaText = await page.locator('p.review-meta').first().textContent().catch(() => '');
  check('linha de metadados separa os dois nomes',
    metaText.includes('por Patrick') && metaText.includes('Agustina Bazterrica') && metaText !== 'por Patrick',
    'meta=' + JSON.stringify(metaText));

  // 2. author_name nulo/vazio
  for (const authorName of [null, '']) {
    await page.goto('about:blank');
    await open(page, BASE + '/review.html?book=saboroso-cadaver', [
      ['**/api/reviews/**', Object.assign({}, ROW, { author_name: authorName })],
      ['**/api/reviews?*', { items: [], total: 0 }]
    ]);
    const ra = page.locator('[data-role="review-author"]');
    const hidden = await ra.evaluate(el => el.hidden);
    const txt = await ra.textContent().catch(() => '');
    const meta = await page.locator('p.review-meta').first().textContent().catch(() => '');
    const ba = await page.locator('[data-role="book-author"]').textContent().catch(() => '');
    check('author_name=' + JSON.stringify(authorName) + ' => aviso visível', !hidden && txt === 'Autor da review não informado', 'hidden=' + hidden + ' txt=' + JSON.stringify(txt));
    check('author_name=' + JSON.stringify(authorName) + ' => nada de Patrick/por na linha', !meta.includes('Patrick') && !meta.includes('por '), 'meta=' + JSON.stringify(meta));
    check('book_author continua separado', ba === 'Autor do livro: Agustina Bazterrica', 'got=' + JSON.stringify(ba));
  }

  // 3. book_author ausente => estado neutro
  await page.goto('about:blank');
  await open(page, BASE + '/review.html?book=saboroso-cadaver', [
    ['**/api/reviews/**', Object.assign({}, ROW, { book_author: null })],
    ['**/api/reviews?*', { items: [], total: 0 }]
  ]);
  const noteHidden = await page.locator('[data-role="book-author-neutral"]').evaluate(el => el.hidden).catch(() => true);
  const noteText = await page.locator('[data-role="book-author-neutral"]').textContent().catch(() => '');
  check('book_author ausente => aviso neutro visível', !noteHidden && /Autor do livro não informado/.test(noteText), 'hidden=' + noteHidden + ' txt=' + JSON.stringify(noteText));
  check('book_author ausente => review-author continua por Patrick',
    (await page.locator('[data-role="review-author"]').textContent().catch(() => '')) === 'por Patrick', 'review-author não preenchido');

  // 4. home: card mostra autor do livro
  await page.goto('about:blank');
  const errs = await open(page, BASE + '/index.html', [
    ['**/api/reviews?*', { items: [ROW], total: 1 }]
  ]);
  const bookCardText = await page.locator('.book-card').first().textContent().catch(() => '');
  check('home card mostra autor do livro', /Agustina Bazterrica/.test(bookCardText), 'card=' + JSON.stringify(bookCardText.slice(0, 140)));
  check('home card não mostra autor da review como autor do livro',
    !/Patrick/.test(bookCardText) || bookCardText.includes('Agustina Bazterrica'),
    'card=' + JSON.stringify(bookCardText.slice(0, 140)));
  check('home sem erro de console', errs.length === 0, 'errors=' + JSON.stringify(errs.slice(0, 2)));

  // Evidência visual (390 celular + 1280).
  const shotDir = process.env.LB_SHOT_DIR;
  if (shotDir) {
    require('fs').mkdirSync(shotDir, { recursive: true });
    await page.setViewportSize({ width: 390, height: 900 });
    await open(page, BASE + '/review.html?book=saboroso-cadaver', [
      ['**/api/reviews/**', ROW], ['**/api/reviews?*', { items: [], total: 0 }]
    ]);
    await page.screenshot({ path: shotDir + '/review-authors-390.png', fullPage: true });
    await open(page, BASE + '/review.html?book=saboroso-cadaver', [
      ['**/api/reviews/**', Object.assign({}, ROW, { author_name: null })],
      ['**/api/reviews?*', { items: [], total: 0 }]
    ]);
    await page.screenshot({ path: shotDir + '/review-no-review-author-390.png', fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, BASE + '/index.html', [['**/api/reviews?*', { items: [ROW], total: 1 }]]);
    await page.screenshot({ path: shotDir + '/home-authors-1280.png', fullPage: true });
    console.log('SHOTS=' + shotDir);
  }

  await ctx.close();
  console.log(failed === 0 ? 'ALL_SPECS_PASS' : 'FAILURES=' + failed);
  process.exit(failed === 0 ? 0 : 1);
}
run().catch(e => { console.error(e); process.exit(1); });
