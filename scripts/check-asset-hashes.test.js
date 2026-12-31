'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const script = path.join(__dirname, 'check-asset-hashes.js');
const pages = ['index.html', 'review.html', 'login.html', 'reviews.html', 'admin/reviews/new.html', 'admin/reviews/edit.html'];

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asset-hashes-'));
  for (const page of pages) {
    const dest = path.join(dir, page);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(root, page), dest);
  }
  fs.cpSync(path.join(root, 'assets'), path.join(dir, 'assets'), { recursive: true });
  // Keep fixtures valid independently of pending production HTML hash updates.
  for (const page of pages) {
    const file = path.join(dir, page);
    let html = fs.readFileSync(file, 'utf8');
    html = html.replace(/\b(src|href)=(['\"])([^'\"]+)(['\"])/gi, (whole, attr, quote, value) => {
      let url;
      try { url = new URL(value, `http://local/${page}`); } catch { return whole; }
      if (url.origin !== 'http://local' || !url.pathname.startsWith('/assets/')) return whole;
      const asset = path.join(dir, url.pathname.slice(1));
      if (!fs.existsSync(asset) || !fs.statSync(asset).isFile()) return whole;
      return `${attr}=${quote}${url.pathname}?${hash12(asset)}${quote}`;
    });
    fs.writeFileSync(file, html);
  }
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.copyFileSync(script, path.join(dir, 'scripts/check-asset-hashes.js'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function run(dir) {
  return spawnSync(process.execPath, [path.join(dir, 'scripts/check-asset-hashes.js')], { encoding: 'utf8' });
}
function hash12(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
}
function ref(dir, page, asset) {
  const text = fs.readFileSync(path.join(dir, page), 'utf8');
  const pattern = asset === 'app.js' ? /app\.js\?([0-9a-f]{12})/ : /assets\/seo\.js\?([0-9a-f]{12})/;
  const match = text.match(pattern);
  assert.ok(match, `${page} precisa referenciar ${asset} com hash SHA-256 de 12 dígitos`);
  return match[1];
}
function edit(dir, page, before, after) {
  const file = path.join(dir, page);
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.includes(before), `fixture lacks ${before}`);
  fs.writeFileSync(file, text.replace(before, after));
}
function replaceAssetHashInAllPages(dir, asset, hash) {
  const pattern = asset === 'app.js' ? /(app\.js\?)[0-9a-f]{12}/g : /(assets\/seo\.js\?)[0-9a-f]{12}/g;
  for (const page of pages) {
    const file = path.join(dir, page);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.replace(pattern, `$1${hash}`));
  }
}

test('repo atual passa e fixtures usam o hash real dos assets', t => {
  const dir = fixture(t);
  for (const [asset, file, pattern] of [
    ['app.js', 'assets/app.js', /app\.js\?([0-9a-f]{12})/g],
    ['assets/seo.js', 'assets/seo.js', /assets\/seo\.js\?([0-9a-f]{12})/g],
  ]) {
    const actual = hash12(path.join(dir, file));
    let found = 0;
    for (const page of pages) {
      const text = fs.readFileSync(path.join(dir, page), 'utf8');
      for (const match of text.matchAll(pattern)) {
        found++;
        assert.equal(match[1], actual, `${page}: hash desatualizado para ${asset}`);
      }
    }
    assert.ok(found > 0, `nenhuma referência com hash encontrada para ${asset}`);
  }
  const result = run(dir);
  assert.equal(result.status, 0, result.stderr);
});
test('hash errado de app.js informa hash esperado', t => {
  const dir = fixture(t); edit(dir, 'index.html', `app.js?${ref(dir, 'index.html', 'app.js')}`, 'app.js?000000000000');
  const result = run(dir);
  assert.equal(result.status, 1); assert.match(result.stderr, /hash errado/); assert.match(result.stderr, /esperado [0-9a-f]{12}/);
});
test('seo.js alterado sem atualizar HTML falha', t => {
  const dir = fixture(t); fs.appendFileSync(path.join(dir, 'assets/seo.js'), '\n// changed\n');
  const result = run(dir);
  assert.equal(result.status, 1); assert.match(result.stderr, /seo\.js.*hash errado/);
});
test('hash ausente falha', t => {
  const dir = fixture(t); edit(dir, 'index.html', `app.js?${ref(dir, 'index.html', 'app.js')}`, 'app.js');
  const result = run(dir);
  assert.equal(result.status, 1); assert.match(result.stderr, /hash ausente/);
});
test('?v=8 falha como formato diferente', t => {
  const dir = fixture(t); edit(dir, 'index.html', `app.js?${ref(dir, 'index.html', 'app.js')}`, 'app.js?v=8');
  const result = run(dir);
  assert.equal(result.status, 1); assert.match(result.stderr, /formato diferente/);
});
test('arquivo inexistente falha', t => {
  const dir = fixture(t); edit(dir, 'index.html', `app.js?${ref(dir, 'index.html', 'app.js')}`, `missing.js?${ref(dir, 'index.html', 'app.js')}`);
  const result = run(dir);
  assert.equal(result.status, 1); assert.match(result.stderr, /arquivo inexistente/);
});
test('remover seo.js da referência em review falha', t => {
  const dir = fixture(t);
  const seoHash = hash12(path.join(dir, 'assets/seo.js'));
  const appHash = ref(dir, 'review.html', 'app.js');
  edit(dir, 'review.html', `<script src="/assets/seo.js?${seoHash}"`, `<script src="/assets/app.js?${appHash}"`);
  const result = run(dir);
  assert.equal(result.status, 1); assert.match(result.stderr, /review\.html.*sem referência a \/assets\/seo\.js/);
});
test('app.js alterado e todos os HTMLs atualizados com o novo hash passa', t => {
  const dir = fixture(t);
  fs.appendFileSync(path.join(dir, 'assets/app.js'), '\n// changed byte\n');
  const updatedHash = hash12(path.join(dir, 'assets/app.js'));
  replaceAssetHashInAllPages(dir, 'app.js', updatedHash);
  const result = run(dir);
  assert.equal(result.status, 0, result.stderr);
});
