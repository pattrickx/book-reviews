const { test, expect } = require('@playwright/test');

const BASE = process.env.LB_BASE || 'http://127.0.0.1:4173';

test.describe('Autenticação / next (admin.js)', () => {
  test('sem sessão: redirect absoluto para /login.html?next=/admin/reviews/new.html', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.route('**/api/auth/session', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({}) }));
    await page.goto(BASE + '/admin/reviews/new.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000);
    const url = page.url();
    console.log('URL final:', url);
    console.log('data-auth:', await page.evaluate(() => document.documentElement.getAttribute('data-auth')));
    console.log('form hidden:', await page.evaluate(() => {
      const f = document.getElementById('editor-form');
      return f ? f.hidden : 'n/a';
    }));
    console.log('errors:', errors.slice(0, 3));
    expect(url).toContain('/login.html');
    expect(url).toContain('next=%2Fadmin%2Freviews%2Fnew.html');
    expect(errors).toEqual([]);
  });

  test('next relativo externo não é aceito (same-origin)', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.route('**/api/auth/session', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({}) }));
    await page.goto(BASE + '/admin/reviews/new.html?next=https://evil.example/phish', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    console.log('URL (com next externo):', page.url());
    console.log('errors:', errors.slice(0, 3));
    expect(new URL(page.url()).origin).toBe(new URL(BASE).origin);
    expect(errors).toEqual([]);
  });

  for (const next of ['//evil.example/x', '/\\evil.example/x', 'https://evil.example/x']) {
    test(`next externo bloqueado: ${next}`, async ({ page }) => {
      let logged = false;
      let evilAttempts = 0;
      await page.route('**/api/auth/session', route => route.fulfill({
        status: logged ? 200 : 401,
        contentType: 'application/json',
        body: JSON.stringify(logged ? { authenticated: true, role: 'admin' } : {})
      }));
      await page.route('**/api/auth/login', route => {
        logged = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
      });
      await page.route(url => url.hostname === 'evil.example', route => {
        evilAttempts++;
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>blocked</title>' });
      });
      await page.goto(BASE + '/login.html?next=' + encodeURIComponent(next));
      await page.fill('#login-pass', 'valor-ficticio');
      await page.click('#login-submit');
      await expect(page).toHaveURL(BASE + '/admin/reviews/new.html');
      await expect(page.locator('#review-form')).toBeVisible();
      expect(evilAttempts).toBe(0);
    });
  }
});
