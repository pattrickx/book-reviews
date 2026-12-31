const { test, expect } = require('@playwright/test');
const fs = require('node:fs');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4317';
const rows = Array.from({ length: 45 }, (_, i) => ({
  id: `a11-${i}`, slug: `a11-${i}`, book_title: `Livro A11 ${String(i + 1).padStart(2, '0')}`,
  book_author: 'Autora fixture', review_title: `Review A11 ${String(i + 1).padStart(2, '0')}`,
  review_body: 'Texto fixture.', book_genre: 'Ficção', reviewer_rating: 4, book_year: 2020,
  status: 'published', created_at: '2025-01-01T00:00:00Z'
}));
const cases = [false, true].flatMap(logged => [390, 1280].flatMap(width => ['Enter', 'Space'].map(key => ({ logged, width, key, buttonName: width === 390 ? 'Próxima' : 'Página 2' }))));
cases.push(...['Enter', 'Space'].map(key => ({ logged: false, width: 1280, key, buttonName: 'Próxima' })));

for (const { logged, width, key, buttonName } of cases) {
  test(`A11 teclado ${logged ? 'logado' : 'visitante'} ${width}px botão ${buttonName} ${key}`, async ({ page }, testInfo) => {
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

    const next = page.getByRole('button', { name: buttonName });
    await expect(next).toBeVisible();
    let reached = false;
    for (let i = 0; i < 500; i++) {
      await page.keyboard.press('Tab');
      if (await next.evaluate(el => el === document.activeElement)) { reached = true; break; }
    }
    expect(reached, 'Tab sequencial deve chegar ao botão Próxima').toBe(true);
    await expect(next).toBeFocused();
    const before = await page.evaluate(() => ({ activeElement: document.activeElement?.id || '', scrollY }));
    // Capture a bounded post-focus window; resolve only after the full window.
    await page.evaluate(() => {
      window.__a11FocusFrames = [];
      window.__a11FocusCapture = new Promise(resolve => {
        let started = false, listener;
        const sample = () => {
          const el = document.getElementById('resumo');
          const style = getComputedStyle(el), rect = el.getBoundingClientRect();
          const outlineWidth = Number.parseFloat(style.outlineWidth) || 0;
          const outlineOffset = Number.parseFloat(style.outlineOffset) || 0;
          const colorVisible = value => {
            if (value === 'transparent' || value === 'none') return false;
            const match = value.match(/rgba?\(([^)]+)\)/);
            return !match || match[1].split(',').length < 4 || Number.parseFloat(match[1].split(',')[3]) > 0;
          };
          const outlineVisible = style.outlineStyle !== 'none' && outlineWidth > 0 && colorVisible(style.outlineColor);
          const reach = outlineWidth ? outlineWidth + outlineOffset : 0;
          return {
            activeElement: document.activeElement?.id || '', focusVisible: el.matches(':focus-visible'),
            visible: outlineVisible, outlineWidth, outlineOffset, outlineColor: style.outlineColor,
            rect: { top:rect.top-reach,right:rect.right+reach,bottom:rect.bottom+reach,left:rect.left-reach },
            geometry: { top:rect.top,right:rect.right,bottom:rect.bottom,left:rect.left },
            scrollY, documentTop: document.documentElement.getBoundingClientRect().top,
            client: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
            sticky: [...document.querySelectorAll('header,.barra')].map(node => {
              const r = node.getBoundingClientRect(); return { top:r.top,bottom:r.bottom,left:r.left,right:r.right };
            })
          };
        };
        listener = event => {
          if (started || event.target?.id !== 'resumo') return;
          started = true;
          const deadline = performance.now() + 450;
          const frame = () => {
            window.__a11FocusFrames.push(sample());
            if (performance.now() < deadline) requestAnimationFrame(frame);
            else { document.removeEventListener('focusin', listener); resolve(window.__a11FocusFrames); }
          };
          requestAnimationFrame(frame);
        };
        document.addEventListener('focusin', listener);
      });
    });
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

    const frames = await page.evaluate(() => window.__a11FocusCapture);
    const firstFrame = frames[0];
    const stableFrames = frames.slice(-3);
    const stableGeometry = stableFrames.length === 3 && stableFrames.every(frame =>
      JSON.stringify(frame.geometry) === JSON.stringify(stableFrames[0].geometry) &&
      frame.scrollY === stableFrames[0].scrollY && frame.documentTop === stableFrames[0].documentTop);
    const evidence = await page.evaluate(before => {
      const el = document.getElementById('resumo');
      return {
        viewport: { width: innerWidth, height: innerHeight, clientWidth: document.documentElement.clientWidth, clientHeight: document.documentElement.clientHeight }, url: location.href,
        before,
        after: { activeElement: document.activeElement?.id || '', scrollY },
        rows: [...document.querySelectorAll('#painel tbody tr')].map(row => row.getAttribute('data-slug')),
        summary: el.textContent, role: el.getAttribute('role'), ariaLive: el.getAttribute('aria-live')
      };
    }, before);
    const artifact = { scenario: { logged, width, key }, frames, stableFrames, stableGeometry, firstFrame, ...evidence };
    const jsonPath = testInfo.outputPath('a11-evidence.json');
    const screenshotPath = testInfo.outputPath('a11-resumo-viewport.png');
    fs.writeFileSync(jsonPath, JSON.stringify(artifact, null, 2) + '\n');
    await page.screenshot({ path: screenshotPath, fullPage: false });
    await testInfo.attach('prova viewport do resumo', { path: screenshotPath, contentType: 'image/png' });

    expect(firstFrame?.focusVisible, 'resumo deve estar em :focus-visible no primeiro rAF').toBe(true);
    expect(firstFrame?.visible, 'indicador deve existir já no primeiro rAF').toBe(true);
    expect(frames.length).toBeGreaterThan(10);
    expect(stableGeometry, 'geometria final deve estabilizar em três frames consecutivos').toBe(true);
    for (const frame of frames) {
      expect(frame.activeElement).toBe('resumo');
      expect(frame.focusVisible).toBe(true);
      expect(frame.visible, `indicador deve permanecer visível em cada frame: ${JSON.stringify({ outlineWidth: frame.outlineWidth, outlineOffset: frame.outlineOffset, outlineColor: frame.outlineColor })}`).toBe(true);
      expect(frame.outlineWidth).toBeGreaterThan(0);
      expect(frame.outlineOffset).toBeGreaterThan(0);
      expect(frame.rect.left).toBeGreaterThanOrEqual(0);
      expect(frame.rect.top).toBeGreaterThanOrEqual(0);
      expect(frame.rect.right).toBeLessThanOrEqual(frame.client.width);
      expect(frame.rect.bottom).toBeLessThanOrEqual(frame.client.height);
      for (const h of frame.sticky) expect(frame.rect.bottom <= h.top || frame.rect.top >= h.bottom || frame.rect.right <= h.left || frame.rect.left >= h.right, `anel do resumo sobreposto pelo header/sticky: anel=${JSON.stringify(frame.rect)} elemento=${JSON.stringify(h)} viewport=${JSON.stringify(frame.client)}`).toBe(true);
    }

    await page.keyboard.press('Tab');
    const nextInOrder = width === 390 ? page.locator('#painel tbody tr').first().locator('.livro-link') : page.locator('[data-ordem="livro"]');
    await expect(nextInOrder).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    const previousInOrder = width === 390 ? page.locator('#direcao') : page.locator('input[name="em"][value="tudo"]');
    await expect(previousInOrder).toBeFocused();
  });
}
