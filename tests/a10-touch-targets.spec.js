const { test: base, expect: playwrightExpect } = require('@playwright/test');
const { installListMocks, measure, saveEvidence } = require('./helpers/a10');
const expect = playwrightExpect.configure({ timeout: 3000 });
const BASE = process.env.LB_BASE;
const widths = [320, 360, 390, 768, 1024, 1240, 1440];

for (const width of widths) {
  for (const logged of [false, true]) {
    const variant = logged ? 'list-logged' : 'list-visitor';
    base.describe(`${width}x844 ${variant}`, () => {
      base.use({ viewport: { width, height: 844 }, hasTouch: width <= 768, isMobile: width <= 768 });
      base('all list controls', async ({ page }, testInfo) => {
      testInfo.setTimeout(30000);
      await page.setViewportSize({ width, height: 844 });
      await installListMocks(page, logged);
      let evidence;
      try {
        await page.goto(`${BASE}/reviews`);
        await expect(page.locator('#painel')).toBeVisible();
        if (logged) await expect(page.locator('html')).toHaveClass(/logado/);
        await expect(page.locator('#busca')).toBeVisible();
        await expect(page.locator('tr[data-slug]').first()).toBeVisible();
        const search = page.locator('#busca');
        await search.fill('Livro 1');
        await expect(page.locator('#limpar')).toBeVisible();
        const clearMeasurement = await measure(page, variant, width, '#busca:enabled, #limpar:enabled');
        await expect(page.locator('#busca')).toHaveValue('Livro 1');
        await page.locator('#limpar').click();
        await expect(search).toHaveValue('');
        await expect(page.locator('tr[data-slug]').first()).toBeVisible();
        evidence = { targets: clearMeasurement.targets };
        evidence.auth = logged ? 'logged' : 'visitor';
        evidence.rows = await page.locator('tr[data-slug]').count();
        if (width <= 768) expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'mobile viewport requires coarse pointer').toBe(true);
        if (logged) {
          const transient = [];
          const measureOpen = async (stage, selector) => {
            const measured = await measure(page, variant, width, selector);
            expect(measured.targets.length, `${stage} has active controls`).toBeGreaterThan(0);
            expect(measured.viewport.scrollWidth, `${stage} horizontal overflow`).toBeLessThanOrEqual(measured.viewport.clientWidth);
            transient.push({ stage, targets: measured.targets });
          };
          const row = page.locator('tr[data-slug="a10-0"]');
          await row.locator('.col-review .editavel').click();
          const titleEditor = row.locator('.col-review .editor input, .col-review .editor textarea');
          await expect(titleEditor).toBeVisible();
          await measureOpen('title-editor', '.col-review .editor button:enabled, .col-review .editor input:enabled, .col-review .editor select:enabled, .col-review .editor textarea:enabled');
          await titleEditor.press('Escape');
          await row.locator('.col-genero .editavel').click();
          const genreEditor = row.locator('.col-genero .editor input');
          await expect(genreEditor).toBeVisible();
          await measureOpen('genre-editor', '.col-genero .editor button:enabled, .col-genero .editor input:enabled, .col-genero .editor select:enabled, .col-genero .editor textarea:enabled');
          await genreEditor.press('Escape');
          await row.locator('.col-nota .editavel').click();
          const rating = page.locator('#nota-pop');
          await expect.poll(() => rating.evaluate(el => el.matches(':popover-open'))).toBe(true);
          await measureOpen('rating-popover', '#nota-pop:popover-open button:enabled, #nota-pop:popover-open input:enabled, #nota-pop:popover-open select:enabled, #nota-pop:popover-open textarea:enabled');
          await page.keyboard.press('Escape');
          await expect.poll(() => rating.evaluate(el => el.matches(':popover-open'))).toBe(false);
          evidence.transient = transient;
        } else {
          let reachedLink = false;
          for (let tab = 0; tab < 60; tab++) {
            await page.keyboard.press('Tab');
            if (await page.evaluate(() => document.activeElement?.matches('a.livro-link[href]'))) { reachedLink = true; break; }
          }
          expect(reachedLink, 'Tab reaches the first link').toBe(true);
          const focusEvidence = await page.evaluate(() => {
            const el = document.activeElement, s = getComputedStyle(el), pseudo = getComputedStyle(el, '::after');
            el.scrollIntoView({ block: 'center', inline: 'nearest' });
            const r = el.getBoundingClientRect();
            const px = r.left + r.width / 2, py = r.top + r.height / 2, target = document.elementFromPoint(px, py);
            const hit = !!target && (target === el || el.contains(target));
            const samples = [{ x: Math.round(px*100)/100, y: Math.round(py*100)/100, hit, target: target ? `${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : ''}${typeof target.className === 'string' && target.className ? `.${target.className.trim().replace(/\\s+/g,'.')}` : ''}` : null }];
            return { focusVisible: el.matches(':focus-visible'), outlineWidth: s.outlineWidth, outlineStyle: s.outlineStyle, outlineOffset: s.outlineOffset, pseudoContent: pseudo.content, pseudoPointerEvents: pseudo.pointerEvents, pseudoOutlineStyle: pseudo.outlineStyle, pseudoOutlineWidth: pseudo.outlineWidth, pseudoOutlineOffset: pseudo.outlineOffset, hit, rect: {x:r.x,y:r.y,width:r.width,height:r.height}, samples };
          });
          expect(focusEvidence.focusVisible).toBe(true);
          expect(focusEvidence.pseudoOutlineStyle).not.toBe('none');
          expect(parseFloat(focusEvidence.pseudoOutlineWidth)).toBeGreaterThan(0);
          expect(focusEvidence.pseudoOutlineOffset).not.toBe('0px');
          expect(focusEvidence.hit, `first book-link hit test: ${JSON.stringify(focusEvidence)}`).toBe(true);
          evidence = { ...(evidence || {}), tabFocus: focusEvidence };
        }
        const tabFocus = evidence?.tabFocus;
        const transient = evidence?.transient;
        const auth = evidence.auth, rows = evidence.rows;
        evidence = await measure(page, variant, width);
        evidence.targets.push(...clearMeasurement.targets);
        evidence.auth = auth;
        evidence.rows = rows;
        if (tabFocus) evidence.tabFocus = tabFocus;
        if (transient) evidence.transient = transient;
      } catch (error) {
        evidence = { variant, width, error: String(error), url: page.url() };
        await saveEvidence(testInfo, evidence);
        throw error;
      }
      await saveEvidence(testInfo, evidence);
      expect(evidence.viewport.scrollWidth, 'page horizontal overflow').toBeLessThanOrEqual(evidence.viewport.clientWidth);
        const assertedTargets = [...evidence.targets, ...(evidence.transient || []).flatMap(stage => stage.targets)];
        const failures = assertedTargets.filter(t => t.clipped || !t.hit.every(Boolean) || (width <= 768 && (t.effectiveWidth + 0.01 < 44 || t.effectiveHeight + 0.01 < 44)));
        expect(failures.map(t => `${t.selector}: ${t.effectiveWidth.toFixed(1)}x${t.effectiveHeight.toFixed(1)}${t.clipped ? ' clipped' : ''}${t.hit.every(Boolean) ? '' : ` hit-miss ${JSON.stringify(t.samples?.filter(sample => !sample.hit))}`}`), 'all target samples must be hittable and unclipped; 44x44 applies only to coarse/mobile widths').toEqual([]);
      });
    });
  }
}
