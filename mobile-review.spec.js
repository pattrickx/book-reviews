const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4173';

for (const viewport of [{width:360,height:800},{width:390,height:844},{width:768,height:1024}]) {
  test(`review cover layout ${viewport.width}x${viewport.height}`, async ({page}, testInfo) => {
    await page.route('**/api/reviews/teste-capa', route => route.fulfill({
      contentType:'application/json',
      body: JSON.stringify({slug:'teste-capa',book_title:'Livro de teste responsivo',review_title:'Uma review para validar a capa',review_body:'Primeiro parágrafo da review.\n\nSegundo parágrafo da review.',reviewer_rating:4,status:'published',price_current:39.9,price_previous:49.9,affiliate_url:'https://www.amazon.com.br/dp/exemplo',image_url:'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="600" height="900"%3E%3Crect width="600" height="900" fill="%23f2a7b8"/%3E%3Ctext x="300" y="450" text-anchor="middle" font-size="48" fill="%235a3942"%3ECAPA%3C/text%3E%3C/svg%3E'})
    }));
    await page.setViewportSize(viewport);
    await page.goto(BASE + '/review.html?book=teste-capa');
    await expect(page.locator('[data-review-title]')).toContainText('Uma review');
    const metrics = await page.evaluate(() => {
      const cover = document.querySelector('[data-book-cover] .cover-wrap');
      const img = document.querySelector('[data-book-cover] img');
      return {
        documentScrollWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
        coverBox: cover ? cover.getBoundingClientRect().toJSON() : null,
        imgNatural: img ? [img.naturalWidth,img.naturalHeight] : null,
        imgDisplay: img ? [img.getBoundingClientRect().width,img.getBoundingClientRect().height] : null,
        imgErrorClass: cover ? cover.closest('.cover-wrap')?.classList.contains('img-erro') : null,
        h1Count: document.querySelectorAll('h1').length,
        unlabeledLinks: Array.from(document.querySelectorAll('a')).filter(a => !a.textContent.trim() && !a.getAttribute('aria-label')).length,
        imagesWithoutAlt: Array.from(document.queryAll ? document.queryAll('img') : document.querySelectorAll('img')).filter(i => !i.hasAttribute('alt')).length
      };
    });
    console.log(JSON.stringify({viewport,metrics}));
    await page.screenshot({path:testInfo.outputPath(`mobile-review-${viewport.width}.png`),fullPage:true});
    expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth);
  });
}

test('editor cover preview at 360px', async ({page}, testInfo) => {
  await page.route('**/api/auth/session', route => route.fulfill({
    contentType:'application/json',
    body: JSON.stringify({authenticated:true,role:'admin'})
  }));
  await page.setViewportSize({width:360,height:800});
  await page.route('**/api/affiliate/extract', route => route.fulfill({
    contentType:'application/json',
    body: JSON.stringify({status:'verified',asin:'B000000001',product:{asin:'B000000001',name:'Livro Editor Responsivo',image_url:'https://images.example.test/capa.jpg',current_price:39.9,previous_price:49.9,book_author:'Autora do Livro',book_year:2020,book_isbn:'9788535911111',book_genre:'Ficção'}})
  }));
  await page.route('https://images.example.test/capa.jpg', route => route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180"><rect width="120" height="180" fill="purple"/></svg>'}));
  await page.goto(BASE + '/admin/reviews/new.html');
  await expect(page.locator('#form')).toBeVisible();
  await page.fill('#affiliate_url','https://www.amazon.com.br/dp/B000000001?tag=livrinho-20');
  await page.click('#buscar');
  await expect(page.locator('#capa img')).toBeVisible();
  await expect(page.locator('#capa')).not.toHaveClass(/img-erro/);
  const metrics = await page.evaluate(() => {
    const cover = document.querySelector('#capa');
    const img = document.querySelector('#capa img');
    return {
      documentScrollWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      coverBox: cover ? cover.getBoundingClientRect().toJSON() : null,
      imgNatural: img ? [img.naturalWidth,img.naturalHeight] : null,
      imgDisplay: img ? [img.getBoundingClientRect().width,img.getBoundingClientRect().height] : null
    };
  });
  console.log(JSON.stringify({viewport:{width:360,height:800},metrics}));
  await page.screenshot({path:testInfo.outputPath('mobile-editor-cover-360.png'),fullPage:true});
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth);
});
