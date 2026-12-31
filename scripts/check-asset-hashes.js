#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const pages = ['index.html', 'review.html', 'login.html', 'reviews.html', 'admin/reviews/new.html', 'admin/reviews/edit.html'];
const problems = [];
let references = 0;

for (const html of pages) {
  const file = path.join(root, html);
  if (!fs.existsSync(file)) {
    problems.push(`${html}: HTML inexistente`);
    continue;
  }
  const source = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const attrs = [...source.matchAll(/\b(src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)];
  let pageAssets = 0;
  let hasSeo = false;
  const base = new URL(`http://local/${html}`);
  for (const match of attrs) {
    const value = match[2] ?? match[3];
    let url;
    try { url = new URL(value, base); } catch { continue; }
    if (url.origin !== base.origin || !url.pathname.startsWith('/assets/')) continue;
    pageAssets++;
    references++;
    if (html === 'review.html' && url.pathname === '/assets/seo.js') hasSeo = true;
    const asset = url.pathname.slice('/'.length);
    const disk = path.join(root, asset);
    if (!fs.existsSync(disk) || !fs.statSync(disk).isFile()) {
      problems.push(`${html}: ${value}: arquivo inexistente`);
      continue;
    }
    const expected = crypto.createHash('sha256').update(fs.readFileSync(disk)).digest('hex').slice(0, 12);
    const found = url.search ? url.search.slice(1) : '';
    if (!found) problems.push(`${html}: ${value}: hash ausente; esperado ${expected}`);
    else if (!/^[0-9a-f]{12}$/.test(found)) problems.push(`${html}: ${value}: formato diferente; encontrado ${found}; esperado ${expected}`);
    else if (found !== expected) problems.push(`${html}: ${value}: hash errado; encontrado ${found}; esperado ${expected}`);
    else console.log(`${html}: ${value} OK (${expected})`);
  }
  if (!pageAssets) problems.push(`${html}: HTML sem nenhum asset`);
  if (html === 'review.html' && !hasSeo) problems.push(`${html}: sem referência a /assets/seo.js`);
}

if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exitCode = 1;
} else console.log(`Total: ${references} referências verificadas.`);
