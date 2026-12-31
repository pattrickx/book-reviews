const { test, expect } = require('@playwright/test');
const fs = require('node:fs');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4317';
const rows = Array.from({ length: 45 }, (_, i) => ({
  id: `a11-${i}`, slug: `a11-${i}`, book_title: `Livro A11 ${String(i + 1).padStart(2, '0')}`,
  book_author: 'Autora fixture', review_title: `Review A11 ${String(i + 1).padStart(2, '0')}`,
  review_body: 'Texto fixture.', book_genre: 'Ficção', reviewer_rating: 4, book_year: 2020,
  status: 'published', created_at: '2025-01-01T00:00:00Z'
}));
const cases = [false, true].flatMap(logged => [390, 1280].flatMap(width => ['Enter', 'Space'].map(key => ({ logged, width, key }))));

for (const { logged, width, key } of cases) {
  test(`A11 teclado ${logged ? 'logado' : 'visitante'} ${width}px ${key}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/api/auth/session', route => route.fulfill({
      status: logged ? 200 : 401, contentType: 'application/json',
      body: JSON.stringify(logged ? { authenticated: true, role: 'admin' } : { detail: 'Não autenticado' })
    }));
    await page.route('**/api/reviews?**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      items: rows, total: rows.length, page: 1, limit: 100, last_page: 1
    }) }));
    await page.goto(`${BASE}/reviews?por=20&ordem=livro&dir=asc`);
    await expect(page.locator('#painel')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#painel tbody tr')).toHaveCount(20);
    await expect(page.locator('#resumo')).toContainText('1–20 de 45');
    if (logged) await expect(page.locator('[data-sair]')).toBeVisible();
    else await expect(page.locator('[data-entrar]')).toBeVisible();

    const next = page.getByRole('button', { name: 'Próxima' });
    await expect(next).toBeVisible();
    let reached = false;
    for (let i = 0; i < 500; i++) {
      await page.keyboard.press('Tab');
      if (await next.evaluate(el => el === document.activeElement)) { reached = true; break; }
    }
    expect(reached, 'Tab sequencial deve chegar ao botão Próxima').toBe(true);
    await expect(next).toBeFocused();
    const before = await page.evaluate(() => ({ activeElement: document.activeElement?.id || '', scrollY }));
    await page.keyboard.press(key === 'Space' ? ' ' : 'Enter');

    await expect(page.locator('.numero[aria-current="page"]')).toHaveText('2');
    await expect(page).toHaveURL(/pagina=2/);
    await expect(page.locator('#painel')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#painel tbody tr')).toHaveCount(20);
    await expect(page.locator('#painel tbody tr').first()).toContainText('Livro A11 21');
    await expect(page.locator('#resumo')).toContainText('21–40 de 45');
    await expect(page.locator('#resumo')).toHaveAttribute('role', 'status');
    await expect(page.locator('#resumo')).toHaveAttribute('aria-live', 'polite');
    await expect(page.locator('#resumo')).toBeFocused();

    const evidence = await page.evaluate(before => {
      const el = document.getElementById('resumo'), style = getComputedStyle(el), r = el.getBoundingClientRect();
      const colorVisible = value => {
        if (value === 'transparent' || value === 'none') return false;
        const m = value.match(/rgba?\(([^)]+)\)/);
        return !m || m[1].split(',').length < 4 || Number.parseFloat(m[1].split(',')[3]) > 0;
      };
      const outlineWidth = Number.parseFloat(style.outlineWidth) || 0;
      const hasIndicator = outlineWidth > 0 && style.outlineStyle !== 'none' && colorVisible(style.outlineColor) || style.boxShadow !== 'none' && colorVisible(style.boxShadow);
      const sticky = [...document.querySelectorAll('header,.barra')].map(node => { const x = node.getBoundingClientRect(); return { top:x.top,bottom:x.bottom,left:x.left,right:x.right }; });
      return {
        viewport: { width: innerWidth, height: innerHeight }, url: location.href,
        before,
        after: { activeElement: document.activeElement?.id || '', scrollY },
        rows: [...document.querySelectorAll('#painel tbody tr')].map(row => row.getAttribute('data-slug')),
        summary: el.textContent, role: el.getAttribute('role'), ariaLive: el.getAttribute('aria-live'),
        focusVisible: el.matches(':focus-visible'), style: { outline: style.outline, outlineWidth: style.outlineWidth, outlineStyle: style.outlineStyle, outlineColor: style.outlineColor, boxShadow: style.boxShadow },
        rect: { top:r.top,right:r.right,bottom:r.bottom,left:r.left }, sticky, hasIndicator
      };
    }, before);
    const artifact = { scenario: { logged, width, key }, ...evidence };
    const jsonPath = testInfo.outputPath('a11-evidence.json');
    const screenshotPath = testInfo.outputPath('a11-resumo-viewport.png');
    fs.writeFileSync(jsonPath, JSON.stringify(artifact, null, 2) + '\n');
    await page.screenshot({ path: screenshotPath, fullPage: false });
    await testInfo.attach('prova viewport do resumo', { path: screenshotPath, contentType: 'image/png' });

    expect(evidence.focusVisible, 'resumo deve estar em :focus-visible').toBe(true);
    expect(evidence.hasIndicator, 'resumo deve ter indicador perceptível').toBe(true);
    expect(evidence.rect.left).toBeGreaterThanOrEqual(0);
    expect(evidence.rect.top).toBeGreaterThanOrEqual(0);
    expect(evidence.rect.right).toBeLessThanOrEqual(width);
    expect(evidence.rect.bottom).toBeLessThanOrEqual(844);
    for (const h of evidence.sticky) expect(evidence.rect.bottom <= h.top || evidence.rect.top >= h.bottom || evidence.rect.right <= h.left || evidence.rect.left >= h.right).toBe(true);

    await page.keyboard.press('Tab');
    const nextInOrder = width === 390 ? page.locator('#painel tbody tr').first().locator('.livro-link') : page.locator('[data-ordem="livro"]');
    await expect(nextInOrder).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    const previousInOrder = width === 390 ? page.locator('#direcao') : page.locator('input[name="em"][value="tudo"]');
    await expect(previousInOrder).toBeFocused();
  });
}
