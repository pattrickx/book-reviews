const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4173';
const XSS = '<img src=x onerror="window.__xss=1">';
const AMZ = 'https://www.amazon.com.br/dp/X?tag=livrinho-20';
const PAYLOAD = AMZ + '"><img src=x onerror="window.__xss=1">';
const SENTINEL = '<span data-sec-escape-sentinel>&lt;livrinho &amp; &quot;aspas&quot;&gt;</span>';

async function guard(page) {
  const dialogs = [];
  const errors = [];
  await page.addInitScript(() => { window.__xss = undefined; });
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
  page.on('pageerror', e => errors.push(String(e)));
  // Capa sintética e local ao browser: sem rede externa nem race de onerror.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lJ8AAAAASUVORK5CYII=', 'base64');
  await page.route('https://**/*', route => {
    if (/\.(?:png|jpe?g|webp|gif)(?:[?#]|$)/i.test(route.request().url()))
      return route.fulfill({ status: 200, contentType: 'image/png', body: png });
    return route.abort();
  });
  await page.route('http://**/*', route => {
    if (new URL(route.request().url()).origin !== new URL(BASE).origin) return route.abort();
    return route.continue();
  });
  return async () => {
    await page.waitForTimeout(350);
    expect(await page.evaluate(() => window.__xss), 'payload executável').toBeUndefined();
    expect(dialogs, 'dialogs inesperados').toEqual([]);
    expect(errors, 'pageerrors inesperados').toEqual([]);
  };
}

async function injectApp(page) {
  let matched = false;
  await page.route('**/assets/app.js*', async route => {
    const response = await route.fetch();
    let body = await response.text();
    const marker = '})();';
    const at = body.lastIndexOf(marker);
    if (at < 0) throw new Error('Não foi possível injetar exports de teste em app.js');
    body = body.slice(0, at) + 'window.__lbTest={affiliateMarkup:affiliateMarkup,initEditor:initEditor};\n' + body.slice(at);
    matched = true;
    await route.fulfill({ response, body });
  });
  page.on('close', () => { if (!matched) throw new Error('Interceptação de app.js não casou'); });
}

async function loginAsAdmin(page) {
  await page.route('**/api/auth/session', route => route.fulfill({
    contentType: 'application/json', body: JSON.stringify({ authenticated: true, role: 'admin' })
  }));
  await page.route('**/api/auth/logout', route => route.fulfill({ status: 204, body: '' }));
}

async function mockExtract(page, response) {
  await page.route('**/api/affiliate/extract', route => route.fulfill({
    contentType: 'application/json', body: JSON.stringify(response)
  }));
}

test('affiliateMarkup escapa aspas e markup em URL https', async ({ page }) => {
  const done = await guard(page); await injectApp(page);
  await page.goto(BASE + '/login.html');
  const urls = [PAYLOAD, AMZ + '" onmouseover="window.__xss=1', AMZ + "' onfocus='window.__xss=1"];
  const results = await page.evaluate(urls => urls.map(url => {
    const html = window.__lbTest.affiliateMarkup({ affiliate_url: url }, 'conteúdo', 'info-box');
    const box = document.createElement('div'); box.innerHTML = html;
    return { anchors: box.querySelectorAll('a').length, images: box.querySelectorAll('img').length,
      handlers: [...box.querySelectorAll('*')].some(e => [...e.attributes].some(a => /^on/i.test(a.name))),
      href: box.querySelector('a') && box.querySelector('a').getAttribute('href'), url };
  }), urls);
  for (const out of results) {
    expect(out.anchors).toBe(1); expect(out.images).toBe(0); expect(out.handlers).toBe(false); expect(out.href).toBe(out.url);
  }
  await done();
});

test('affiliateMarkup aceita apenas schemes http e https', async ({ page }) => {
  const done = await guard(page); await injectApp(page); await page.goto(BASE + '/login.html');
  const values = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<img>', 'vbscript:alert(1)', '//evil.example/x', ' javascript:alert(1)', 42, 'http://example.test/?a=1&b=2', 'https://example.test/?a=1&b=2'];
  const results = await page.evaluate(values => values.map(value => {
    const host = document.createElement('div');
    host.innerHTML = window.__lbTest.affiliateMarkup({ affiliate_url: value }, 'x');
    const a = host.querySelector('a'); return { value, anchors: host.querySelectorAll('a').length, href: a && a.getAttribute('href') };
  }), values);
  for (const r of results.slice(0, 7)) expect(r.anchors, String(r.value)).toBe(0);
  for (const r of results.slice(7)) { expect(r.anchors).toBe(1); expect(r.href).toBe(r.value); }
  await done();
});

test('editor do app.js trata extração e rascunho como texto', async ({ page }) => {
  const done = await guard(page); await injectApp(page);
  await page.goto(BASE + '/login.html');
  await page.evaluate(() => {
    document.body.innerHTML = `<input id="affiliate-link"><button id="fetch-book">Buscar</button><div id="fetch-status"></div><div id="fetched-book-card"></div><input id="review-title-input"><textarea id="review-text-input"></textarea><div id="stars-picker"></div><div id="preview"></div><div id="preview-book"></div>`;
    localStorage.setItem('livrinho-editor-draft', JSON.stringify({book:{title:'<img src=x onerror="window.__xss=1">',author:'<svg onload="window.__xss=1">',cover:'javascript:alert(1)',initials:'X',amazonRating:4,amazonRatings:'<img src=x onerror="window.__xss=1">',priceOriginal:'<img src=x onerror="window.__xss=1">',priceCurrent:'<img src=x onerror="window.__xss=1">',affiliate:'javascript:alert(1)'},title:'<img src=x onerror="window.__xss=1">',text:'<img src=x onerror="window.__xss=1">',reviewerRating:4}));
    window.__lbTest.initEditor();
  });
  const draft = await page.evaluate(() => ({ card: document.querySelector('#fetched-book-card').innerHTML, preview: document.querySelector('#preview').innerHTML }));
  expect(draft.card).toContain('&lt;img'); expect(draft.preview).toContain('&lt;img');
  await expect(page.locator('#fetched-book-card')).toContainText('<svg onload="window.__xss=1">');
  expect(await page.locator('#fetched-book-card svg, #preview svg').count()).toBe(0);
  expect(await page.locator('#fetched-book-card img:not(.cover)').count()).toBe(0);
  expect(await page.locator('#preview img:not(.cover)').count()).toBe(0);
  expect(await page.locator('#preview a').getAttribute('href')).toBe('#');
  await page.locator('#review-title-input').fill(XSS); await page.locator('#review-text-input').fill(XSS);
  const extract = { status:'verified', product:{ name:XSS, image_url:'javascript:alert(1)', affiliate_url:'javascript:alert(1)', current_price:39, previous_price:49 } };
  await mockExtract(page, extract);
  await page.locator('#affiliate-link').fill('https://www.amazon.com.br/dp/X?tag=t');
  await page.locator('#fetch-book').click();
  await expect(page.locator('#fetched-book-card')).toContainText(XSS);
  await expect(page.locator('#preview')).toContainText(XSS);
  expect(await page.locator('#fetched-book-card img:not(.cover)').count()).toBe(0);
  expect(await page.locator('#preview img:not(.cover)').count()).toBe(0);
  expect(await page.locator('#preview a').getAttribute('href')).toBe('#');
  await done();
});

test('admin preserva texto e URL literal, filtra scheme e ignora href da API', async ({ page }) => {
  const done = await guard(page); await loginAsAdmin(page);
  const marker = SENTINEL;
  const imageUrl = `https://example.test/cover.jpg?edition="quoted"&marker=${encodeURIComponent(marker)}`;
  const apiLink = 'https://example.test/book?ref="quoted"&source=api';
  await mockExtract(page, { status:'verified', asin:'ABCD123456', product:{ asin:'ABCD123456', name:marker, image_url:imageUrl, affiliate_url:apiLink, current_price:39, previous_price:49 } });
  await page.goto(BASE + '/admin/reviews/new.html');
  await page.locator('#affiliate_url').fill('https://www.amazon.com.br/dp/ABCD123456?tag=t');
  await page.locator('#buscar').click();
  await expect(page.locator('#book_title')).toHaveValue(marker);
  await expect(page.locator('#capa img')).toHaveAttribute('alt', 'Capa de ' + marker);
  const cover = page.locator('#capa img');
  await expect(cover).toHaveAttribute('src', imageUrl);
  await expect(cover).toHaveCount(1);
  expect((await cover.evaluate(img => [...img.attributes].map(attr => attr.name))).sort()).toEqual(['alt', 'src']);
  await expect(page.locator('#capa a, #preview a')).toHaveCount(0);
  await expect(page.locator('[data-sec-escape-sentinel]')).toHaveCount(0);
  await mockExtract(page, { status:'verified', product:{ asin:'ABCD123456', name:'Livro com capa inválida', image_url:'javascript:alert(1)', affiliate_url:apiLink } });
  await page.locator('#buscar').click();
  await expect(page.locator('#capa img')).toHaveCount(0);
  await done();
});

test('admin exibe razão de falha como texto inerte', async ({ page, context }) => {
  const failedPage = await context.newPage();
  const done = await guard(failedPage);
  await loginAsAdmin(failedPage);
  await mockExtract(failedPage, { status:'failed', reason:SENTINEL });
  await failedPage.goto(BASE + '/admin/reviews/new.html');
  await failedPage.locator('#affiliate_url').fill('https://www.amazon.com.br/dp/ABCD123456?tag=t');
  await failedPage.locator('#buscar').click();
  await expect(failedPage.locator('#busca-situacao')).toBeVisible();
  await expect(failedPage.locator('#busca-situacao')).toContainText(SENTINEL);
  await expect(failedPage.locator('[data-sec-escape-sentinel]')).toHaveCount(0);
  await expect(failedPage.locator('#capa img')).toHaveCount(0);
  await done();
});

for (const path of ['/index.html', '/review.html?book=x']) {
  test(`página pública ${path} escapa payload e URLs`, async ({ page }) => {
    const done = await guard(page);
    const evil = '<img src=x onerror="window.__xss=1">';
    const review = { slug:'x', book_title:evil, book_author:evil, author_name:evil, review_title:evil, review_body:evil,
      image_url:'https://example.test/c.jpg" onload="window.__xss=1', affiliate_url:'javascript:alert(1)', reviewer_rating:4, status:'published' };
    const quoted = {...review, slug:'quoted', book_title:'Livro aspas', affiliate_url:PAYLOAD};
    await page.route('**/api/reviews?limit=100*', route => route.fulfill({ contentType:'application/json', body:JSON.stringify({items:[review, {...review, slug:'other', book_title:'Outro livro', affiliate_url:'https://www.amazon.com.br/dp/OK?a=1&b=2'}, quoted]}) }));
    await page.route('**/api/reviews/x', route => route.fulfill({ contentType:'application/json', body:JSON.stringify(review) }));
    await page.goto(BASE + path);
    if (path.startsWith('/index')) {
      await expect(page.locator('#recent-grid .book-card')).toHaveCount(3);
      await expect(page.locator('#recent-grid')).toContainText(evil);
      await expect(page.locator('#recent-grid .book-card').filter({hasText:'Livro aspas'})).toHaveAttribute('href', '/review.html?book=quoted');
      expect(await page.locator('#recent-grid img:not(.cover)').count()).toBe(0);
      const srcs = await page.locator('#recent-grid img.cover').evaluateAll(els => els.map(e => e.getAttribute('src'))); expect(srcs).toEqual([review.image_url, review.image_url, review.image_url]);
      expect(await page.locator('#recent-grid .book-card').filter({hasText:'Livro aspas'}).locator('img:not(.cover)').count()).toBe(0);
      expect(await page.locator('#carousel-slides img:not(.cover)').count()).toBe(0);
      await expect(page.locator('[onload]')).toHaveCount(0);
    } else {
      await expect(page.locator('[data-review-title]')).toContainText(evil);
      await expect(page.locator('[data-review-text]')).toContainText(evil);
      await expect(page.locator('[data-review-author]')).toContainText(evil);
      await expect(page.locator('[onload]')).toHaveCount(0);
      await expect(page.locator('[data-book-cover] img.cover')).toHaveAttribute('src', review.image_url);
      await expect(page.locator('[data-sidebar]')).toContainText('Outro livro');
      await expect(page.locator('[data-sidebar] .mini-book').filter({hasText:'Livro aspas'})).toHaveAttribute('href', '/review.html?book=quoted');
      expect(await page.locator('[data-sidebar] .mini-book img:not(.cover)').count()).toBe(0);
      await expect(page.locator('[data-cta-row]')).toBeHidden();
      await expect(page.locator('a[data-cta][href], a[data-affiliate][href]')).toHaveCount(0);
      await page.route('**/api/reviews/x', route => route.fulfill({ contentType:'application/json', body:JSON.stringify({...review, affiliate_url:PAYLOAD}) }));
      await page.reload();
      await expect(page.locator('[data-cta-row]')).toBeVisible();
      await expect(page.locator('a[data-cta]')).toHaveAttribute('href', PAYLOAD);
      expect(await page.locator('[data-review-text] img').count()).toBe(0);
    }
    await done();
  });
}
