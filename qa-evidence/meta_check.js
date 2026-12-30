const fs = require('fs');
const js = fs.readFileSync(process.argv[2], 'utf8');
const sandbox = { window: {}, console };
const fn = new Function('window', 'globalThis', 'console', js + '; return window.LivrinhoMeta;');
const m = fn(sandbox.window, sandbox.window, sandbox.console);
const r = m.normalize({
  slug: 'saboroso', book_title: 'O Saboroso Cadáver',
  book_author: 'Agustina Bazterrica', author_name: 'Patrick',
  price_current: 47.59, price_previous: 74.9, discount_pct: 36.5,
  review_title: 'Título', review_body: 'Texto',
  book_year: 2022, book_isbn: '9786555981889', book_genre: 'Distópico',
  status: 'published'
});
console.log('COM CAMPOS:', JSON.stringify(r, null, 1));
const r2 = m.normalize({ slug: 'x', book_title: 'X', author_name: 'Patrick', reviewer_rating: 5, status: 'published' });
console.log('SEM book_author:', JSON.stringify(r2, null, 1));
