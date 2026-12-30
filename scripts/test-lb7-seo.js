#!/usr/bin/env node
/*
 * LB-7 — teste dos metadados on-page da página de review.
 *
 * Requer o site servido em BASE_URL (default http://localhost:8123) e um
 * data.js com pelo menos dois livros:
 *   - um com verified=true / demo=false  -> deve ter canonical+JSON-LD e index
 *   - um com demo=true                   -> NÃO deve ter canonical nem JSON-LD, noindex
 *
 * Uso:
 *   BASE_URL=http://localhost:8123 node scripts/test-lb7-seo.js [data.js]
 *
 * O teste injeta o data.js fornecido no servidor via ?data= (se o servidor
 * suportar) ou compara com o que já estiver servido. Para o protótipo local,
 * sirva uma pasta que contenha esse data.js.
 *
 * Exit 0 = tudo passou; 1 = falha.
 */
const { chromium } = require('/home/hermes/.local/share/livrinho-tools/node_modules/playwright');
const URL_BASE = process.env.BASE_URL || 'http://localhost:8123';

let failures = 0;
function check(cond, label) {
  if (cond) {
    console.log('  OK   ' + label);
  } else {
    console.log('  FAIL ' + label);
    failures++;
  }
}

const VERIFIED_BOOK = process.env.VERIFIED_BOOK || 'test-verified';
const DEMO_BOOK = process.env.DEMO_BOOK || 'test-demo';
const MISSING_BOOK = 'book-nao-existe-lb7';

async function pageState(pg, book, path) {
  const url = path || ('/review.html?book=' + encodeURIComponent(book));
  await pg.goto(URL_BASE + url, { waitUntil: 'networkidle' });
  await pg.waitForTimeout(400);
  return pg.evaluate(() => {
    const meta = (sel, attr) => {
      const el = document.querySelector(sel);
      return el ? el.getAttribute(attr || 'content') : null;
    };
    const ld = (id) => {
      const el = document.querySelector('script[type="application/ld+json"][data-ld="' + id + '"]');
      return el ? JSON.parse(el.textContent) : null;
    };
    return {
      title: document.title,
      canonical: meta('link[rel="canonical"]', 'href'),
      robots: meta('meta[name="robots"]'),
      ogTitle: meta('meta[property="og:title"]', 'content'),
      ogDescription: meta('meta[property="og:description"]', 'content'),
      ogUrl: meta('meta[property="og:url"]', 'content'),
      ogImage: meta('meta[property="og:image"]', 'content'),
      ogType: meta('meta[property="og:type"]', 'content'),
      ogSite: meta('meta[property="og:site_name"]', 'content'),
      twCard: meta('meta[name="twitter:card"]'),
      twTitle: meta('meta[name="twitter:title"]'),
      twImage: meta('meta[name="twitter:image"]'),
      favicon: (document.querySelector('link[rel="icon"]') || {}).getAttribute
        ? document.querySelector('link[rel="icon"]').getAttribute('href')
        : null,
      h1: document.querySelector('[data-review-title]')?.textContent || null,
      book: ld('book'),
      review: ld('review'),
      breadcrumb: ld('breadcrumb'),
      indexable: document.documentElement.getAttribute('data-seo-indexable'),
      ctaRel: document.querySelector('[data-cta]')?.getAttribute('rel') || null,
      affiliateRels: [...document.querySelectorAll('[data-affiliate]')].map(a => a.getAttribute('rel')),
      ctaHref: document.querySelector('[data-cta]')?.getAttribute('href') || null
    };
  });
}

function assertJsonLdShape(st, label) {
  check(!!st.book, label + ' — JSON-LD Book presente');
  check(!!st.review, label + ' — JSON-LD Review presente');
  check(!!st.breadcrumb, label + ' — JSON-LD BreadcrumbList presente');
  check(st.book['@type'] === 'Book', label + ' — Book é @type Book');
  check(st.review['@type'] === 'Review', label + ' — Review é @type Review');
  check(st.breadcrumb['@type'] === 'BreadcrumbList', label + ' — Breadcrumb é @type BreadcrumbList');
  const all = JSON.stringify([st.book, st.review, st.breadcrumb]);
  check(!/AggregateRating/i.test(all), label + ' — sem AggregateRating');
  check(st.review.itemReviewed && st.review.itemReviewed['@id'] === st.book['@id'],
    label + ' — Review.itemReviewed aponta para o Book @id');
  check(/^https:\/\/livrinhos\.shrimpdev\.com\//.test(st.book['@id']),
    label + ' — @id no domínio canônico');
  check(!!st.book.image && /^https:\/\//.test(st.book.image), label + ' — Book.image absoluta');
  check(!!st.review.reviewRating && st.review.reviewRating.bestRating === 5,
    label + ' — reviewRating com bestRating 5 (não agregado)');
}

async function main() {
  const b = await chromium.launch();
  const pg = await b.newPage();
  const errors = [];
  pg.on('pageerror', e => errors.push(e.message));

  console.log('== protótipo ?book= (mesmo verificado): NÃO indexável / sem canonical ==');
  const proto = await pageState(pg, VERIFIED_BOOK);
  check(proto.robots === 'noindex, nofollow', 'robots = noindex, nofollow (protótipo ?book=)');
  check(proto.canonical === null, 'sem canonical em ?book= (evita duplicar query)');
  check(proto.indexable === 'no', 'data-seo-indexable=no');
  check(proto.book === null && proto.review === null && proto.breadcrumb === null,
    'sem JSON-LD em ?book= (sem rota canônica)');
  check(!!proto.ogTitle && !!proto.ogDescription, 'og: title/description ainda presentes para compartilhamento');
  check(!!proto.favicon, 'favicon presente');
  check(!/AggregateRating/i.test(JSON.stringify([proto.book, proto.review, proto.breadcrumb])),
    'sem AggregateRating');

  console.log('== rota canônica /reviews/<slug>/ verificada: indexável + canonical ==');
  const canon = await pageState(pg, VERIFIED_BOOK, '/reviews/' + VERIFIED_BOOK + '/');
  check(canon.robots === 'index, follow', 'robots = index, follow');
  check(!!canon.canonical, 'canonical presente');
  check(/^https:\/\/livrinhos\.shrimpdev\.com\/reviews\//.test(canon.canonical || ''),
    'canonical na rota /reviews/<slug>/ do domínio canônico');
  check(canon.canonical.indexOf('/reviews/' + VERIFIED_BOOK + '/') !== -1, 'canonical = self-referente do slug');
  check(canon.indexable === 'yes', 'data-seo-indexable=yes');
  assertJsonLdShape(canon, 'slug verificada');
  check(canon.ctaRel === 'sponsored nofollow noopener', 'CTA com rel sponsored/nofollow/noopener');
  check(canon.affiliateRels.length > 0 && canon.affiliateRels.every(r => r === 'sponsored nofollow noopener'),
    'todos os blocos de afiliado com rel correto');
  check(!!canon.ctaHref && /^https:\/\//.test(canon.ctaHref), 'CTA com link absoluto');

  console.log('== review DEMO / não publicada (deve ficar noindex) ==');
  const demo = await pageState(pg, DEMO_BOOK, '/reviews/' + DEMO_BOOK + '/');
  check(demo.robots === 'noindex, nofollow', 'robots = noindex, nofollow');
  check(demo.canonical === null, 'sem canonical em demo');
  check(demo.book === null && demo.review === null && demo.breadcrumb === null,
    'sem JSON-LD em demo');
  check(demo.indexable === 'no', 'data-seo-indexable=no');
  check(!/AggregateRating/i.test(JSON.stringify([demo.book, demo.review, demo.breadcrumb])),
    'sem AggregateRating em demo');

  console.log('== livro inexistente (sem vazar metadados) ==');
  const nf = await pageState(pg, MISSING_BOOK);
  check(nf.robots === 'noindex, nofollow', 'robots = noindex, nofollow');
  check(nf.canonical === null, 'sem canonical em livro inexistente');
  check(nf.book === null && nf.review === null, 'sem JSON-LD em livro inexistente');
  check(nf.h1 === 'Livro não encontrado', 'h1 = Livro não encontrado (sem fallback)');
  check(nf.indexable === 'no', 'data-seo-indexable=no');

  check(errors.length === 0, 'sem pageerrors: ' + (errors.join(' | ') || 'nenhum'));

  await b.close();
  console.log('');
  if (failures === 0) {
    console.log('LB-7 SEO: PASS');
    process.exit(0);
  } else {
    console.log('LB-7 SEO: FAIL (' + failures + ')');
    process.exit(1);
  }
}

main().catch(e => { console.error('ERRO FATAL:', e.message); process.exit(1); });