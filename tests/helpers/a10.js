const fs = require('node:fs');
const path = require('node:path');

const rows = Array.from({ length: 24 }, (_, i) => ({
  id: `a10-${i}`, slug: `a10-${i}`, book_title: `Livro ${i + 1}`, book_author: 'Autora',
  review_title: `Título da resenha ${i + 1}`, review_body: 'Texto de teste.', book_genre: 'Ficção',
  reviewer_rating: 4, book_year: 2020, created_at: '2025-01-01T00:00:00Z', status: 'published'
}));

async function installListMocks(page, logged) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort();
    if (url.pathname === '/api/auth/session') return route.fulfill({ status: logged ? 200 : 401, json: logged ? { authenticated: true, role: 'admin' } : { detail: 'Não autenticado' } });
    if (url.pathname === '/api/reviews' && route.request().method() === 'GET') return route.fulfill({ json: { items: rows, total: rows.length, page: 1, limit: 100, last_page: 1 } });
    return route.continue();
  });
}

async function measure(page, variant, width, selector) {
  return page.evaluate(({ variant, width, selector }) => {
    const nodes = [...document.querySelectorAll(selector || 'button:enabled,input:enabled,select:enabled,textarea:enabled,a[href]')];
    const shown = el => el.checkVisibility({ checkOpacity: el.type !== 'radio', checkVisibilityCSS: true });
    const targets = nodes.filter(shown).map(el => {
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      const row = el.closest('tr[data-slug]');
      const after = getComputedStyle(el, '::after');
      const rowHitTarget = el.matches('a.livro-link') && row && after.content !== 'none' && after.content !== 'normal' && after.pointerEvents !== 'none';
      const bounds = rowHitTarget ? row.getBoundingClientRect() : r;
      const x0 = Math.max(0, bounds.left), x1 = Math.min(innerWidth, bounds.right), y0 = Math.max(0, bounds.top), y1 = Math.min(innerHeight, bounds.bottom);
      const w = Math.max(0, x1 - x0), h = Math.max(0, y1 - y0), inset = Math.min(2, w / 4, h / 4);
      const pts = [[(x0+x1)/2,(y0+y1)/2],[x0+w/2,y0+inset],[x0+w/2,y1-inset],[x0+inset,y0+h/2],[x1-inset,y0+h/2],[x0+w*.25,y0+h*.25],[x0+w*.75,y0+h*.25],[x0+w*.25,y0+h*.75],[x0+w*.75,y0+h*.75]];
      const samples = pts.map(([x,y]) => {
        const got = document.elementFromPoint(x,y);
        const hit = !!got && (got === el || el.contains(got));
        const describe = node => node ? `${node.localName}${node.id ? `#${node.id}` : ''}${node.classList.length ? `.${Array.from(node.classList).join('.')}` : ''}` : null;
        return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, hit, interceptedBy: hit ? null : describe(got) };
      });
      const hit = samples.map(sample => sample.hit);
      return { selector: el.id || el.name || el.getAttribute('aria-label') || el.textContent.trim().slice(0,50) || el.tagName.toLowerCase(), tag: el.tagName.toLowerCase(), width:r.width,height:r.height,effectiveWidth:w,effectiveHeight:h,clipped:bounds.left<0||bounds.right>innerWidth||bounds.top<0||bounds.bottom>innerHeight, rect:{x:bounds.x,y:bounds.y}, display:s.display,opacity:s.opacity, radio:el.type==='radio', row:row?.dataset.slug, hit, samples, focus:{outline:s.outline, outlineWidth:s.outlineWidth, outlineStyle:s.outlineStyle} };
    });
    return { variant,width,height:innerHeight, viewport:{scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth},targets };
  }, { variant, width, selector });
}

async function saveEvidence(testInfo, value) {
  const json = JSON.stringify(value, null, 2);
  await testInfo.attach('a10-list-evidence.json', { body: json, contentType: 'application/json' });
  if (process.env.A10_EVIDENCE) {
    const dir = path.resolve(process.env.A10_EVIDENCE);
    fs.mkdirSync(dir, { recursive: true });
    const name = `${testInfo.titlePath.join('-').replace(/[^a-z0-9-]+/gi, '-')}-${testInfo.project.name || 'default'}.json`;
    fs.writeFileSync(path.join(dir, name), json + '\n');
  }
}
module.exports = { installListMocks, measure, saveEvidence };
