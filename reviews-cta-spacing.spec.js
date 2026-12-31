const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4317';
const rows = [{
  id: 'cta-1',
  slug: 'cta-1',
  book_title: 'Livro fixture',
  book_author: 'Autora fixture',
  review_title: 'Review fixture',
  review_body: 'Texto válido de fixture.',
  book_genre: 'Ficção',
  reviewer_rating: 4,
  book_year: 2020,
  status: 'published',
  created_at: '2025-01-01T00:00:00Z',
}];

async function measureCta(page, logged, width) {
  await page.setViewportSize({ width, height: 900 });
  await page.route('**/api/auth/session', route => route.fulfill({
    status: logged ? 200 : 401,
    contentType: 'application/json',
    body: JSON.stringify(logged
      ? { authenticated: true, role: 'admin' }
      : { detail: 'Não autenticado' }),
  }));
  await page.route('**/api/reviews?**', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ items: rows, total: 1, page: 1, limit: 20, last_page: 1 }),
  }));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  await page.goto(BASE + '/reviews');
  await expect(page.locator('#painel')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#painel tbody tr')).toHaveCount(1);
  await expect(page.locator(logged ? '[data-sair]' : '[data-entrar]')).toBeVisible();

  const link = page.locator('.nav-link[href="/admin/reviews/new.html"]');
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', '/admin/reviews/new.html');
  await expect(link).toHaveAccessibleName('Escrever review');
  const cta = await link.evaluate(el => {
    const spans = [...el.querySelectorAll('span')];
    const iconText = spans.find(span => span.getAttribute('aria-hidden') === 'true');
    const labelText = el.querySelector('.nav-extra');
    const iconWord = iconText?.firstChild;
    const labelWord = labelText?.firstChild;
    const rangeRect = node => {
      if (!node || !node.textContent.trim()) return null;
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const iconRect = rangeRect(iconWord);
    const labelRect = rangeRect(labelWord);
    const labelRange = document.createRange();
    if (labelWord) labelRange.selectNodeContents(labelWord);
    return {
      icon: iconText?.textContent.trim(),
      label: labelText?.textContent.trim(),
      hidden: labelText ? getComputedStyle(labelText).display === 'none' : null,
      gap: iconRect && labelRect ? labelRect.left - iconRect.right : null,
      sameLine: iconRect && labelRect ? Math.abs(iconRect.top - labelRect.top) < 1 : false,
      labelRects: labelWord
        ? [...labelRange.getClientRects()].map(rect => ({ width: rect.width }))
        : [],
    };
  });
  expect(cta.icon).toContain('Escrever');
  expect(cta.label).toContain('review');
  const spans = link.locator('span');
  await expect(spans.nth(0)).toBeVisible();
  await expect(spans.nth(0)).toContainText('Escrever');

  await link.focus();
  await expect(link).toBeFocused();
  expect(await link.evaluate(el => el.matches(':focus-visible'))).toBe(true);
  expect(await link.evaluate(el => {
    const style = getComputedStyle(el);
    return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
  })).toBe(true);
  const box = await link.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);

  if (width === 390) {
    expect(cta.hidden).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const sort = page.getByLabel('Ordenar por');
    await expect(sort).toBeVisible();
    const selected = await sort.locator('option:checked').textContent();
    console.log(`Mobile sorter selected (${logged ? 'logged' : 'visitor'}): ${selected.trim()}`);
    if (process.env.CTA_EVIDENCE && !logged) {
      await page.screenshot({ path: `${process.env.CTA_EVIDENCE}/cta-visitor-390.png`, fullPage: false });
    }
  } else {
    expect(cta.hidden).toBe(false);
    expect(cta.labelRects.length).toBeGreaterThan(0);
    expect(cta.labelRects.every(rect => rect.width > 0)).toBe(true);
    expect(cta.sameLine).toBe(true);
    console.log(`CTA ${logged ? 'logged' : 'visitor'} ${width}px: gap=${cta.gap.toFixed(2)} CSS px`);
    if (process.env.CTA_EVIDENCE && !logged) {
      await page.screenshot({ path: `${process.env.CTA_EVIDENCE}/cta-visitor-1280.png`, fullPage: false });
    }
    expect(cta.gap).toBeGreaterThanOrEqual(2);
  }
}

for (const logged of [false, true]) {
  for (const width of [1280, 390]) {
    test(`CTA ${logged ? 'logado' : 'visitante'} ${width}px`, async ({ page }) => {
      await measureCta(page, logged, width);
    });
  }
}
