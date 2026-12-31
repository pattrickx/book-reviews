const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.resolve(__dirname, '..');
const porta = Number(process.env.LB_PORT || 4317);
const paginas = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/review.html', 'review.html'],
  ['/reviews', 'reviews.html'],
  ['/reviews/', 'reviews.html'],
  ['/reviews.html', 'reviews.html'],
  ['/login.html', 'login.html'],
  ['/admin/reviews/new.html', 'admin/reviews/new.html'],
  ['/admin/reviews/edit.html', 'admin/reviews/edit.html'],
  ['/robots.txt', 'robots.txt'],
  ['/sitemap.xml', 'assets/sitemap.xml']
]);
const tipos = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

function responder(resposta, status, corpo, tipo) {
  resposta.writeHead(status, {
    'Content-Type': tipo,
    'Cache-Control': 'no-store'
  });
  resposta.end(corpo);
}

http.createServer((requisicao, resposta) => {
  let caminho;
  try {
    caminho = decodeURIComponent(new URL(requisicao.url, 'http://127.0.0.1').pathname);
  } catch {
    return responder(resposta, 400, 'Bad Request', 'text/plain');
  }

  if (caminho.startsWith('/api/')) {
    if (caminho === '/api/auth/session' && requisicao.method === 'GET') {
      return responder(
        resposta,
        401,
        JSON.stringify({ detail: 'Unauthorized' }),
        'application/json; charset=utf-8'
      );
    }
    if (caminho === '/api/reviews' && requisicao.method === 'GET') {
      return responder(
        resposta,
        200,
        JSON.stringify({ items: [], total: 0 }),
        'application/json; charset=utf-8'
      );
    }
    return responder(
      resposta,
      404,
      JSON.stringify({ detail: 'Not found' }),
      'application/json; charset=utf-8'
    );
  }

  if (!['GET', 'HEAD'].includes(requisicao.method)) {
    return responder(resposta, 405, 'Method Not Allowed', 'text/plain; charset=utf-8');
  }

  let relativo = paginas.get(caminho);
  if (!relativo && caminho.startsWith('/assets/')) {
    relativo = caminho.slice(1);
  }
  if (!relativo || relativo.split('/').includes('..')) {
    return responder(resposta, 404, 'Not Found', 'text/plain; charset=utf-8');
  }

  const arquivo = path.resolve(raiz, relativo);
  if (
    !arquivo.startsWith(raiz + path.sep) ||
    !fs.existsSync(arquivo) ||
    !fs.statSync(arquivo).isFile()
  ) {
    return responder(resposta, 404, 'Not Found', 'text/plain; charset=utf-8');
  }

  resposta.writeHead(200, {
    'Content-Type': tipos[path.extname(arquivo)] || 'application/octet-stream',
    'Cache-Control': 'no-store'
  });
  if (requisicao.method === 'HEAD') {
    return resposta.end();
  }
  fs.createReadStream(arquivo).pipe(resposta);
}).listen(porta, '127.0.0.1');
