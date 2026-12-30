const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4173';

// Autor do livro (book_author) e autor da review (author_name) são campos
// distintos e não trocáveis.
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

async function serve(page, row) {
  await page.route('**/api/reviews/**', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify(row)
  }));
  await page.route('**/api/reviews?*', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0 })
  }));
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

test('review.html separa autor do livro e autor da review', async ({ page }) => {
  await serve(page, ROW);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + '/review.html?book=saboroso-cadaver');

  const bookAuthor = page.locator('[data-role="book-author"]');
  const reviewAuthor = page.locator('[data-role="review-author"]');
  await expect(bookAuthor).toHaveText('Autor do livro: Agustina Bazterrica');
  await expect(reviewAuthor).toHaveText('por Patrick');
  expect(await bookAuthor.count()).toBe(1);
  expect(await reviewAuthor.count()).toBe(1);
  const bookText = await bookAuthor.textContent();
  const reviewText = await reviewAuthor.textContent();
  expect(bookText).not.toBe(reviewText);
  expect(reviewText).toContain('por');
  expect(await page.locator('[data-review-text]').textContent()).not.toContain('por Patrick');
  expect(await page.locator('[data-review-text]').textContent()).not.toContain('Patrick');
  const metaLine = await page.locator('p.review-meta').first().textContent();
  expect(metaLine).toContain('Agustina Bazterrica');
  expect(metaLine).toContain('por Patrick');
});

for (const authorName of [null, '', '   ']) {
  test(`author_name=${JSON.stringify(authorName)} mostra aviso sem fallback`, async ({ page }) => {
    await serve(page, Object.assign({}, ROW, { author_name: authorName }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE + '/review.html?book=saboroso-cadaver');

    const reviewAuthor = page.locator('[data-role="review-author"]');
    await expect(reviewAuthor).toBeVisible();
    await expect(reviewAuthor).toHaveText('Autor da review não informado');
    const metaLine = await page.locator('p.review-meta').first().textContent();
    expect(metaLine).not.toContain('Patrick');
    expect(metaLine).not.toContain('por ');
    const bookAuthor = page.locator('[data-role="book-author"]');
    await expect(bookAuthor).toBeVisible();
    await expect(bookAuthor).toHaveText('Autor do livro: Agustina Bazterrica');
    await expect(reviewAuthor).not.toContainText('Agustina');
  });
}

for (const bookAuthorValue of [null, '']) {
  test(`book_author=${JSON.stringify(bookAuthorValue)} mostra estado neutro`, async ({ page }) => {
    await serve(page, Object.assign({}, ROW, { book_author: bookAuthorValue }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE + '/review.html?book=saboroso-cadaver');

    await expect(page.locator('[data-role="book-author"]')).toBeHidden();
    await expect(page.locator('[data-role="book-author"]')).toHaveAttribute('hidden', '');
    const neutral = page.locator('[data-role="book-author-neutral"]');
    await expect(neutral).toBeVisible();
    await expect(neutral).toHaveText('Autor do livro não informado');
    await expect(neutral).not.toContainText('Patrick');
    await expect(page.locator('[data-role="review-author"]')).toHaveText('por Patrick');
  });
}

for (const width of [360, 390, 768, 1280]) {
  test(`layout sem overflow em ${width}px com autores ausentes/presentes`, async ({ page }) => {
    await serve(page, Object.assign({}, ROW, { author_name: null, book_author: 'Agustina Bazterrica' }));
    await page.setViewportSize({ width, height: 844 });
    await page.goto(BASE + '/review.html?book=saboroso-cadaver');

    await expect(page.locator('[data-role="review-author"]')).toBeVisible();
    await expect(page.locator('[data-role="review-author"]')).toHaveText('Autor da review não informado');
    await expect(page.locator('[data-role="book-author"]')).toBeVisible();
    await expect(page.locator('[data-role="book-author"]')).toHaveText('Autor do livro: Agustina Bazterrica');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

test('home separa os dois nomes no card do livro', async ({ page }) => {
  await page.route('**/api/reviews?*', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ items: [ROW], total: 1 })
  }));
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + '/index.html');
  await expect(page.locator('.book-card')).toContainText('Saboroso Cadáver');
  await expect(page.locator('.book-card')).toContainText('Agustina Bazterrica');
  expect(errors).toEqual([]);
});
