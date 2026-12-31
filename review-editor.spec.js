const { test, expect } = require('@playwright/test');
const { randomBytes } = require('node:crypto');

const LINK_A = 'https://www.amazon.com.br/dp/B000000001?tag=teste-20';
const LINK_B = 'https://www.amazon.com.br/dp/B000000002?tag=teste-20';
const BODY = 'Texto de avaliação suficientemente longo para atender ao contrato de publicação. '.repeat(4);
const registro = (extra = {}) => ({
  slug: 'livro-exemplo', asin: 'B000000001', affiliate_url: LINK_A,
  book_title: 'Livro A', book_author: 'Autora A', book_genre: 'Ficção', book_year: 2020,
  book_isbn: '9781234567890', image_url: 'https://127.0.0.1/capa.jpg',
  price_current: 20, price_previous: 30, reviewer_rating: 4,
  review_title: 'Review A', review_body: BODY, author_name: 'Leitora', ...extra
});
const achado = (extra = {}) => ({ status: 'verified', asin: 'B000000001', product: {
  name: 'Livro A encontrado', current_price: 18.5, previous_price: 29.9,
  image_url: 'https://127.0.0.1/nova-capa.jpg', book_author: 'Autor encontrado',
  book_year: 2024, book_isbn: '9781234567890', book_genre: 'Fantasia', ...extra
} });

async function mockSessao(page, status = 200) {
  await page.route('**/api/auth/session', route => route.fulfill({ status, json: status === 200 ? { authenticated: true } : { detail: 'Não autenticado' } }));
}
async function abrirEdicao(page, row = registro()) {
  await mockSessao(page);
  await page.route('**/api/reviews/livro-exemplo', route => route.fulfill({ status: 200, json: row }));
  await page.goto('/admin/reviews/edit.html?book=livro-exemplo');
  await expect(page.locator('#form')).toBeVisible();
}
async function preencherMinimo(page, link = LINK_A) {
  await page.locator('#affiliate_url').fill(link);
  await page.locator('#review_title').fill('Review publicado');
  await page.locator('#review_body').fill(BODY);
  await page.locator('#book_title').fill('Livro publicado');
  await page.locator('#estrelas [data-nota="5"]').click();
}

// Contratos observáveis: requests HTTP e campos renderizados, não estado interno JS.
test('edição confirma sessão antes do GET; erro de sessão oferece retry', async ({ page }) => {
  const ordem = [];
  let sessao = 503;
  await page.route('**/api/auth/session', route => { ordem.push('session'); return route.fulfill({ status: sessao, json: {} }); });
  await page.route('**/api/reviews/livro-exemplo', route => { ordem.push('review'); return route.fulfill({ status: 200, json: registro() }); });
  await page.goto('/admin/reviews/edit.html?book=livro-exemplo');
  await expect(page.getByRole('button', { name: /tentar novamente/i })).toBeVisible();
  expect(ordem).toEqual(['session']);
  sessao = 200;
  await page.getByRole('button', { name: /tentar novamente/i }).click();
  await expect(page.locator('#form')).toBeVisible();
  expect(ordem).toEqual(['session', 'session', 'review']);
});

test('sem book e GET 404 mostram não encontrado sem formulario', async ({ page }) => {
  await mockSessao(page);
  await page.goto('/admin/reviews/edit.html');
  await expect(page.getByText(/review não encontrado/i)).toBeVisible();
  await expect(page.locator('#form')).toBeHidden();
  await page.route('**/api/reviews/inexistente', route => route.fulfill({ status: 404, json: { detail: 'Review não encontrada' } }));
  await page.goto('/admin/reviews/edit.html?book=inexistente');
  await expect(page.getByText(/review não encontrado/i)).toBeVisible();
});

test('busca completa converte produto; desfazer restaura campos e ASIN', async ({ page }) => {
  await abrirEdicao(page);
  await page.route('**/api/affiliate/extract', async route => {
    expect(route.request().postDataJSON()).toEqual({ url: LINK_B });
    await route.fulfill({ status: 200, json: achado({ name: '<em>Marca inerte</em>' }) });
  });
  await page.locator('#affiliate_url').fill(LINK_B);
  await page.locator('#buscar').click();
  await expect(page.locator('#book_title')).toHaveValue('<em>Marca inerte</em>');
  await expect(page.locator('#busca-situacao')).toContainText('Preenchemos');
  await expect(page.locator('#busca-situacao')).toContainText('título');
  await expect(page.locator('#busca-situacao')).not.toContainText('<b>');
  await expect(page.locator('#price_current')).toHaveValue(/18,5/);
  await expect(page.locator('#book_author')).toHaveValue('Autor encontrado');
  await page.locator('#busca-desfazer').click();
  await expect(page.locator('#book_title')).toHaveValue('Livro A');
  await page.locator('#salvar').click();
  await expect(page.locator('#erro-affiliate_url')).toBeVisible();
});

test('busca parcial limpa preço anterior e preserva o que foi digitado durante a busca', async ({ page }) => {
  await abrirEdicao(page);
  let resolver;
  await page.route('**/api/affiliate/extract', route => new Promise(resolve => { resolver = async () => { await route.fulfill({ status: 200, json: achado({ previous_price: null, book_author: null }) }); resolve(); }; }));
  await page.locator('#affiliate_url').fill(LINK_B);
  const pending = page.locator('#buscar').click();
  await expect.poll(() => Boolean(resolver)).toBeTruthy();
  await page.locator('#book_title').fill('Título manual durante busca');
  await resolver(); await pending;
  await expect(page.locator('#book_title')).toHaveValue('Título manual durante busca');
  await expect(page.locator('#price_previous')).toHaveValue('');
});

test('pending, 503 e falha de rede mantêm o conteúdo digitado', async ({ page }) => {
  for (const modo of ['pending', '503', 'rede']) {
    await abrirEdicao(page);
    await page.locator('#review_body').fill('Conteúdo preservado ' + modo);
    await page.locator('#affiliate_url').fill(LINK_A);
    if (modo === 'rede') await page.route('**/api/affiliate/extract', route => route.abort());
    else await page.route('**/api/affiliate/extract', route => route.fulfill({ status: modo === '503' ? 503 : 200, json: modo === 'pending' ? { status: 'pending' } : { detail: 'indisponível' } }));
    await page.locator('#buscar').click();
    await expect(page.locator('#review_body')).toHaveValue('Conteúdo preservado ' + modo);
    await page.unrouteAll();
  }
});

test('422 da busca aponta para o link; link trocado durante busca ignora resposta, mesmo ASIN', async ({ page }) => {
  await abrirEdicao(page);
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 422, json: { detail: [{ loc: ['body', 'url'], msg: 'link inválido' }] } }));
  await page.locator('#affiliate_url').fill(LINK_A); await page.locator('#buscar').click();
  await expect(page.locator('#erro-affiliate_url')).toBeVisible();
  await page.unroute('**/api/affiliate/extract');
  let resolver;
  await page.route('**/api/affiliate/extract', route => new Promise(resolve => { resolver = () => route.fulfill({ status: 200, json: achado({ name: 'Resposta obsoleta' }) }).then(resolve); }));
  await page.locator('#buscar').click();
  await expect.poll(() => Boolean(resolver)).toBeTruthy();
  await page.locator('#affiliate_url').fill(LINK_A.replace('tag=teste-20', 'tag=outro-20'));
  await resolver();
  await expect(page.locator('#busca-situacao')).toHaveText('O link mudou durante a busca. Busque de novo para usar o link atual.');
  await expect(page.locator('#book_title')).not.toHaveValue('Resposta obsoleta');
});

test('401 lançado pela busca retorna pelo login real e restaura valores crus após novo GET', async ({ page }) => {
  let autenticada = true;
  let getsEdicao = 0;
  const senha = randomBytes(24).toString('hex');
  await page.route('**/api/auth/session', route => route.fulfill({ status: autenticada ? 200 : 401, json: autenticada ? { authenticated: true } : { detail: 'Não autenticado' } }));
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/reviews/livro-exemplo', route => { if (route.request().method() === 'GET') { getsEdicao++; return route.fulfill({ status: 200, json: registro() }); } return route.continue(); });
  await page.route('**/api/affiliate/extract', async route => { autenticada = false; await route.fulfill({ status: 401, json: { detail: 'Não autenticado' } }); });
  await page.route('**/api/auth/login', async route => { autenticada = true; await route.fulfill({ status: 200, json: { ok: true } }); });
  await page.goto('/admin/reviews/edit.html?book=livro-exemplo');
  await expect(page.locator('#form')).toBeVisible();
  const cru = '  título ainda não normalizado  ';
  await page.locator('#review_title').fill(cru);
  await page.locator('#review_body').fill(BODY + '   ');
  await page.locator('#affiliate_url').fill(LINK_B);
  const postBusca401 = page.waitForResponse(response => {
    const request = response.request();
    return new URL(response.url()).pathname === '/api/affiliate/extract' && request.method() === 'POST' && response.status() === 401;
  });
  await page.locator('#buscar').click();
  await postBusca401;
  await expect(page).toHaveURL(/login\.html\?next=/);
  const next = new URL(page.url()).searchParams.get('next');
  expect(next).toBe('/admin/reviews/edit.html?book=livro-exemplo');
  await expect(page.locator('#login-form')).toBeVisible();
  await page.locator('#login-pass').fill(senha);
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(/admin\/reviews\/edit\.html\?book=livro-exemplo/);
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#review_title')).toHaveValue(cru);
  await expect(page.locator('#review_body')).toHaveValue(BODY + '   ');
  await expect(page.locator('#affiliate_url')).toHaveValue(LINK_B);
  expect(getsEdicao).toBe(2);
});

test('401 de busca com storage indisponível mostra aviso ao lado da busca e preserva tela e valores', async ({ page }) => {
  await mockSessao(page);
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/reviews/livro-exemplo', route => route.fulfill({ status: 200, json: registro() }));
  await page.addInitScript(() => { Storage.prototype.setItem = function () { throw new DOMException('bloqueado', 'SecurityError'); }; });
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 401, json: { detail: 'Não autenticado' } }));
  await page.goto('/admin/reviews/edit.html?book=livro-exemplo');
  await expect(page.locator('#form')).toBeVisible();
  await page.locator('#review_title').fill('Título intacto');
  await page.locator('#review_body').fill(BODY + '   ');
  await page.locator('#affiliate_url').fill(LINK_B);
  const busca401 = page.waitForResponse(response => {
    const request = response.request();
    return new URL(response.url()).pathname === '/api/affiliate/extract' && request.method() === 'POST' && response.status() === 401;
  });
  await page.locator('#buscar').click();
  await busca401;
  await expect(page.locator('#busca-situacao')).toHaveText('Não foi possível guardar suas alterações. Esta página continua aberta.');
  await expect(page).toHaveURL(/edit\.html\?book=livro-exemplo/);
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#review_title')).toHaveValue('Título intacto');
  await expect(page.locator('#review_body')).toHaveValue(BODY + '   ');
  await expect(page.locator('#affiliate_url')).toHaveValue(LINK_B);
  await expect(page.locator('#buscar')).toBeEnabled();
});

test('edição concorrente durante busca prevalece; PATCH envia todos campos ao mudar ASIN', async ({ page }) => {
  await abrirEdicao(page);
  let resolver;
  await page.route('**/api/affiliate/extract', route => new Promise(resolve => { resolver = async () => { await route.fulfill({ status: 200, json: achado({ name: 'Livro B', book_author: null, book_year: null, book_isbn: null, book_genre: null, image_url: null, current_price: null, previous_price: null }) }); resolve(); }; }));
  await page.locator('#affiliate_url').fill(LINK_B); const busca = page.locator('#buscar').click();
  await expect.poll(() => Boolean(resolver)).toBeTruthy();
  await page.locator('#review_title').fill('Alterado enquanto busca'); await resolver(); await busca;
  await expect(page.locator('#review_title')).toHaveValue('Alterado enquanto busca');
  let patch;
  await page.route('**/api/reviews/livro-exemplo', async route => { if (route.request().method() === 'PATCH') { patch = route.request().postDataJSON(); await route.fulfill({ status: 200, json: registro({ ...patch, asin: 'B000000002' }) }); } else await route.continue(); });
  await page.locator('#book_title').fill('Livro B manual'); await page.locator('#salvar').click();
  await expect.poll(() => patch).toBeTruthy();
  for (const campo of ['book_title','book_author','book_year','book_isbn','book_genre','image_url','price_current','price_previous']) expect(patch).toHaveProperty(campo);
});

test('publicação é um POST único publish true com opcionais vazios', async ({ page }) => {
  await mockSessao(page);
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 200, json: achado() }));
  let posts = [];
  await page.route('**/api/reviews', async route => { if (route.request().method() === 'POST') { posts.push(route.request().postDataJSON()); await route.fulfill({ status: 201, json: registro({ slug: 'novo' }) }); } else await route.continue(); });
  await page.goto('/admin/reviews/new.html'); await expect(page.locator('#form')).toBeVisible();
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 200, json: achado({ name: 'Livro publicado', current_price: null, previous_price: null, book_author: null, book_year: null, book_isbn: null, book_genre: null, image_url: null }) }));
  await page.locator('#affiliate_url').fill(LINK_A); await page.locator('#buscar').click();
  await expect(page.locator('#book_title')).toHaveValue('Livro publicado');
  await preencherMinimo(page);
  await page.locator('#salvar').click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({ publish: true, source: 'manual', asin: 'B000000001', book_author: null, book_year: null, book_isbn: null, book_genre: null, image_url: null, price_current: null, price_previous: null });
});

test('erros 409/422 marcam campo e mantêm texto; 401 preserva edição e não avisa beforeunload', async ({ page }) => {
  await abrirEdicao(page);
  const textoConflito = 'Texto que não pode sumir. '.repeat(12);
  await page.locator('#review_body').fill(textoConflito);
  await page.route('**/api/reviews/livro-exemplo', route => route.fulfill({ status: 409, json: { detail: { reasons: ['review_title_missing'] } } }));
  await page.locator('#salvar').click();
  await expect(page.locator('#review_body')).toHaveValue(textoConflito);
  await expect(page.locator('#erro-review_title')).toHaveText('Escreva o título do review.');
  await page.unroute('**/api/reviews/livro-exemplo');
  const textoPreservado = 'Texto que não pode sumir. '.repeat(12);
  await page.locator('#review_body').fill(textoPreservado);
  await page.locator('#review_title').fill('Review atualizado');
  let beforeUnload = false;
  page.on('dialog', dialog => { if (dialog.type() === 'beforeunload') beforeUnload = true; dialog.dismiss(); });
  let patch401 = false;
  await page.route('**/api/reviews/livro-exemplo', route => {
    if (route.request().method() === 'PATCH') { patch401 = true; return route.fulfill({ status: 401, json: { detail: 'Não autenticado' } }); }
    return route.continue();
  });
  await page.route('**/api/auth/session', route => route.fulfill({ status: 401, json: { detail: 'Não autenticado' } }));
  await page.locator('#salvar').click();
  await expect.poll(() => patch401).toBe(true);
  await expect(page.locator('#login-pass')).toBeVisible();
  const loginUrl = new URL(page.url());
  expect([...loginUrl.searchParams.values()].some(value => decodeURIComponent(value).includes('/admin/reviews/edit.html?book=livro-exemplo'))).toBe(true);
  expect(textoPreservado.length).toBeGreaterThan(200);
  expect(beforeUnload).toBe(false);
});

test('POST 409 reasons marca campos acessíveis e preserva conteúdo válido', async ({ page }) => {
  await mockSessao(page);
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 200, json: achado() }));
  let post;
  await page.route('**/api/reviews', async route => {
    if (route.request().method() === 'POST') { post = route.request().postDataJSON(); await route.fulfill({ status: 409, json: { detail: { reasons: ['rating_missing'] } } }); }
    else await route.continue();
  });
  await page.goto('/admin/reviews/new.html');
  await expect(page.locator('#form')).toBeVisible();
  await page.locator('#affiliate_url').fill(LINK_A);
  await page.locator('#buscar').click();
  await expect(page.locator('#book_title')).toHaveValue('Livro A encontrado');
  await preencherMinimo(page);
  await page.locator('#salvar').click();
  const nota = page.locator('#estrelas [data-nota="1"]');
  await expect.poll(() => post).toBeTruthy();
  expect(post.review_body.trim()).toBe(BODY.trim());
  await expect(nota).toBeFocused();
  await expect(nota).toHaveAttribute('aria-invalid', 'true');
  await expect(nota).toHaveAttribute('aria-describedby', 'erro-reviewer_rating');
  await expect(page.locator('#erro-reviewer_rating')).toHaveText('Escolha uma nota.');
  await expect(page.locator('#situacao')).toHaveAttribute('role', 'status');
  await expect(page.locator('#situacao')).toContainText('Nada foi publicado');
  await expect(page.locator('#review_body')).toHaveValue(BODY);
});

test('POST 409 de título e 422 de preço marcam controles mantendo conteúdo válido', async ({ page }) => {
  await mockSessao(page);
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 200, json: achado({ name: 'Livro publicado', current_price: 20, previous_price: null, book_author: null, book_year: null, book_isbn: null, book_genre: null, image_url: null }) }));
  await page.route('**/api/reviews', route => route.fulfill({ status: 409, json: { detail: 'Já existe review com este título (livro-exemplo)' } }));
  await page.goto('/admin/reviews/new.html');
  await expect(page.locator('#form')).toBeVisible();
  await page.locator('#affiliate_url').fill(LINK_A); await page.locator('#buscar').click();
  await expect(page.locator('#book_title')).toHaveValue('Livro publicado');
  await preencherMinimo(page);
  await page.locator('#salvar').click();
  await expect(page.locator('#erro-book_title')).toBeVisible();
  await expect(page.locator('#review_body')).toHaveValue(BODY);
  await expect(page.locator('#book_title')).toHaveAttribute('aria-invalid', 'true');
  await page.unroute('**/api/reviews');
  await page.route('**/api/reviews', route => route.fulfill({ status: 422, json: { detail: [{ loc: ['body', 'price_previous'], msg: 'Preço anterior precisa ser maior', type: 'value_error' }] } }));
  await page.locator('#price_current').fill('20,00');
  await page.locator('#price_previous').fill('25,00');
  await page.locator('#salvar').click();
  await expect(page.locator('#erro-price_previous')).toHaveText('Preço anterior precisa ser maior');
  await expect(page.locator('#review_body')).toHaveValue(BODY);
  await expect(page.locator('#situacao')).toContainText('Nada foi publicado');
});

test('401 em escrita retorna após login e restaura valores brutos; bloqueio de storage mantém formulário', async ({ page }) => {
  let expired = false;
  await page.route('**/api/auth/session', route => route.fulfill({ status: expired ? 401 : 200, json: expired ? { detail: 'Não autenticado' } : { authenticated: true } }));
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/reviews', route => { expired = true; return route.fulfill({ status: 401, json: { detail: 'Não autenticado' } }); });
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 200, json: achado({ name: 'Livro publicado', current_price: 20, previous_price: null, book_author: null, book_year: null, book_isbn: null, book_genre: null, image_url: null }) }));
  await page.route('**/api/auth/login', async route => { expired = false; await route.fulfill({ status: 200, json: { ok: true } }); });
  await page.goto('/admin/reviews/new.html');
  await expect(page.locator('#form')).toBeVisible();
  await page.locator('#affiliate_url').fill(LINK_A);
  await page.locator('#buscar').click();
  await expect(page.locator('#book_title')).toHaveValue('Livro publicado');
  await page.locator('#review_title').fill('Título cru');
  await page.locator('#review_body').fill(BODY + '   ');
  await page.locator('#book_title').fill('Livro publicado');
  await page.locator('#estrelas [data-nota="5"]').click();
  await page.locator('#salvar').click();
  await expect(page).toHaveURL(/login/);
  await expect(page.locator('#login-form')).toBeVisible();
  await page.locator('#login-pass').fill('fixture-password');
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(/admin\/reviews\/new\.html/);
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#review_title')).toHaveValue('Título cru');
  await expect(page.locator('#review_body')).toHaveValue(BODY + '   ');
});

test('401 de escrita com armazenamento bloqueado mantém formulário aberto', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = function () { throw new DOMException('bloqueado', 'SecurityError'); }; });
  await mockSessao(page);
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/reviews', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 401, json: { detail: 'Não autenticado' } })
    : route.continue());
  await page.route('**/api/affiliate/extract', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 200, json: achado({ name: 'Livro publicado', current_price: 20, previous_price: null, book_author: null, book_year: null, book_isbn: null, book_genre: null, image_url: null }) })
    : route.continue());
  await page.goto('/admin/reviews/new.html');
  await expect(page.locator('#form')).toBeVisible();
  await page.locator('#affiliate_url').fill(LINK_A); await page.locator('#buscar').click();
  await expect(page.locator('#book_title')).toHaveValue('Livro publicado');
  const tituloCru = '  Título cru  ';
  const textoCru = BODY + '   ';
  await page.locator('#review_title').fill(tituloCru); await page.locator('#review_body').fill(textoCru);
  await page.locator('#estrelas [data-nota="5"]').click();
  const post401 = page.waitForResponse(response => {
    const request = response.request();
    return new URL(response.url()).pathname === '/api/reviews' && request.method() === 'POST' && response.status() === 401;
  });
  await page.locator('#salvar').click();
  await post401;
  await expect(page).toHaveURL(/admin\/reviews\/new\.html/);
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Não foi possível guardar');
  await expect(page.locator('#review_title')).toHaveValue(tituloCru);
  await expect(page.locator('#review_body')).toHaveValue(textoCru);
  await expect(page.locator('#affiliate_url')).toHaveValue(LINK_A);
  await expect(page.locator('#estrelas [data-nota="5"]')).toHaveAttribute('aria-pressed', 'true');
});

test('401 em edição retorna após login com texto bruto restaurado', async ({ page }) => {
  let expired = false;
  await page.route('**/api/auth/session', route => route.fulfill({ status: expired ? 401 : 200, json: expired ? { detail: 'Não autenticado' } : { authenticated: true } }));
  await page.route('**/api/auth/login', async route => { expired = false; await route.fulfill({ status: 200, json: { ok: true } }); });
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/reviews/livro-exemplo', route => {
    if (route.request().method() === 'PATCH') { expired = true; return route.fulfill({ status: 401, json: { detail: 'Não autenticado' } }); }
    return route.fulfill({ status: 200, json: registro() });
  });
  await page.goto('/admin/reviews/edit.html?book=livro-exemplo');
  await expect(page.locator('#form')).toBeVisible();
  const cru = '  título editado  ';
  await page.locator('#review_title').fill(cru);
  await page.locator('#review_body').fill(BODY + '   ');
  await page.locator('#salvar').click();
  await expect(page).toHaveURL(/login/);
  await page.locator('#login-pass').fill('fixture-password');
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(/admin\/reviews\/edit\.html\?book=livro-exemplo/);
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#review_title')).toHaveValue(cru);
  await expect(page.locator('#review_body')).toHaveValue(BODY + '   ');
  let beforeUnload = 0;
  page.on('dialog', async dialog => { expect(dialog.type()).toBe('beforeunload'); beforeUnload++; await dialog.accept(); });
  await page.reload();
  await expect(page.locator('#review_title')).toHaveValue('Review A');
  await expect(page.locator('#review_body')).toHaveValue(BODY);
  expect(beforeUnload).toBe(1);
});

test('401 de busca na escrita volta pelo login e mantém o rascunho cru na recarga', async ({ page }) => {
  let autenticada = true;
  const senha = randomBytes(24).toString('hex');
  await page.route('**/api/auth/session', route => route.fulfill({ status: autenticada ? 200 : 401, json: autenticada ? { authenticated: true } : { detail: 'Não autenticado' } }));
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.route('**/api/auth/login', async route => { autenticada = true; await route.fulfill({ status: 200, json: { ok: true } }); });
  await page.route('**/api/affiliate/extract', async route => { autenticada = false; await route.fulfill({ status: 401, json: { detail: 'Não autenticado' } }); });
  await page.goto('/admin/reviews/new.html');
  await expect(page.locator('#form')).toBeVisible();
  const tituloCru = '  título busca  ';
  const corpoCru = BODY + '   ';
  await page.locator('#review_title').fill(tituloCru);
  await page.locator('#review_body').fill(corpoCru);
  await page.locator('#book_author').fill('   ');
  await page.locator('#price_current').fill('quarenta');
  await page.locator('#price_previous').fill('  0,00  ');
  await page.locator('#affiliate_url').fill(LINK_A);
  const post401 = page.waitForResponse(response => new URL(response.url()).pathname === '/api/affiliate/extract' && response.request().method() === 'POST' && response.status() === 401);
  await page.locator('#buscar').click();
  await post401;
  await expect(page).toHaveURL(/login\.html\?next=/);
  expect(new URL(page.url()).searchParams.get('next')).toBe('/admin/reviews/new.html');
  await expect(page.locator('#login-form')).toBeVisible();
  await page.locator('#login-pass').fill(senha);
  await page.locator('#login-submit').click();
  await expect(page).toHaveURL(/admin\/reviews\/new\.html/);
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#review_title')).toHaveValue(tituloCru);
  await expect(page.locator('#review_body')).toHaveValue(corpoCru);
  await expect(page.locator('#price_current')).toHaveValue('quarenta');
  await expect(page.locator('#price_previous')).toHaveValue('  0,00  ');
  await expect(page.locator('#affiliate_url')).toHaveValue(LINK_A);
  await page.reload();
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#review_title')).toHaveValue(tituloCru);
  await expect(page.locator('#review_body')).toHaveValue(corpoCru);
  await expect(page.locator('#book_author')).toHaveValue('   ');
  await expect(page.locator('#price_current')).toHaveValue('quarenta');
  await expect(page.locator('#price_previous')).toHaveValue('  0,00  ');
  await expect(page.locator('#affiliate_url')).toHaveValue(LINK_A);
});

test('rascunho v2 sobrevive a recarga com valores crus e preço inválido', async ({ page }) => {
  await mockSessao(page);
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.goto('/admin/reviews/new.html');
  await expect(page.locator('#form')).toBeVisible();
  const tituloCru = '  título formatado  ';
  const corpoCru = BODY + '   ';
  await page.locator('#review_title').fill(tituloCru);
  await page.locator('#review_body').fill(corpoCru);
  await page.locator('#book_author').fill('   ');
  await page.locator('#price_current').fill('quarenta');
  await page.locator('#price_previous').fill('inválido anterior');
  await page.reload();
  await expect(page.locator('#form')).toBeVisible();
  await expect(page.locator('#review_title')).toHaveValue(tituloCru);
  await expect(page.locator('#review_body')).toHaveValue(corpoCru);
  await expect(page.locator('#book_author')).toHaveValue('   ');
  await expect(page.locator('#price_current')).toHaveValue('quarenta');
  await expect(page.locator('#price_previous')).toHaveValue('inválido anterior');
});

test('rascunho apenas com espaços persiste, pode ser descartado e desfeito com valor bruto', async ({ page }) => {
  await mockSessao(page);
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.goto('/admin/reviews/new.html');
  await expect(page.locator('#form')).toBeVisible();
  await page.locator('#review_title').fill('   ');
  await page.locator('#review_body').fill('   ');
  await expect(page.locator('#salvar')).toBeDisabled();
  await expect(page.locator('#descartar')).toBeEnabled();
  await expect(page.locator('#situacao')).toContainText('Rascunho guardado');
  await page.reload();
  await expect(page.locator('#review_title')).toHaveValue('   ');
  await expect(page.locator('#review_body')).toHaveValue('   ');
  await expect(page.locator('#salvar')).toBeDisabled();
  await expect(page.locator('#descartar')).toBeEnabled();
  await page.locator('#descartar').click();
  await expect(page.locator('#review_title')).toHaveValue('');
  await expect(page.locator('#review_body')).toHaveValue('');
  await page.locator('#toast').getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('#review_title')).toHaveValue('   ');
  await expect(page.locator('#review_body')).toHaveValue('   ');
});

test('Descartar e Desfazer preservam nota e valores crus do formulário', async ({ page }) => {
  await abrirEdicao(page);
  const tituloCru = '  título editado  ';
  const textoCru = '  texto alterado cru  ';
  await page.locator('#review_title').fill(tituloCru);
  await page.locator('#review_body').fill(textoCru);
  await page.locator('#price_current').fill('inválido');
  await page.locator('#affiliate_url').fill(LINK_B);
  await page.locator('#estrelas [data-nota="2"]').click();
  await page.locator('#descartar').click();
  await expect(page.locator('#review_title')).toHaveValue('Review A');
  await expect(page.locator('#review_body')).toHaveValue(BODY.trim());
  await page.locator('#toast').getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('#review_title')).toHaveValue(tituloCru);
  await expect(page.locator('#review_body')).toHaveValue(textoCru);
  await expect(page.locator('#price_current')).toHaveValue('inválido');
  await expect(page.locator('#affiliate_url')).toHaveValue(LINK_B);
  await expect(page.locator('#estrelas [data-nota="2"]')).toHaveAttribute('aria-pressed', 'true');
});

test('Descartar após PATCH bem-sucedido volta à base salva e Desfazer restaura alteração crua', async ({ page }) => {
  const saved = registro({ review_title: 'Título salvo', review_body: BODY.trim(), reviewer_rating: 3 });
  await abrirEdicao(page);
  await page.route('**/api/reviews/livro-exemplo', route => route.request().method() === 'PATCH'
    ? route.fulfill({ status: 200, json: saved })
    : route.fulfill({ status: 200, json: registro() }));
  await page.locator('#review_title').fill(saved.review_title);
  await page.locator('#review_body').fill(saved.review_body);
  await page.locator('#estrelas [data-nota="3"]').click();
  const patchOk = page.waitForResponse(response => response.request().method() === 'PATCH' && response.status() === 200);
  await page.locator('#salvar').click();
  await patchOk;
  await expect(page.locator('#review_title')).toHaveValue(saved.review_title);
  const discardedTitle = '  mudança descartada  ';
  const discardedBody = '  texto alterado cru  ';
  await page.locator('#review_title').fill(discardedTitle);
  await page.locator('#review_body').fill(discardedBody);
  await page.locator('#estrelas [data-nota="5"]').click();
  await page.locator('#descartar').click();
  await expect(page.locator('#review_title')).toHaveValue(saved.review_title);
  await expect(page.locator('#review_body')).toHaveValue(saved.review_body);
  await expect(page.locator('#estrelas [data-nota="3"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#toast').getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('#review_title')).toHaveValue(discardedTitle);
  await expect(page.locator('#review_body')).toHaveValue(discardedBody);
  await expect(page.locator('#estrelas [data-nota="5"]')).toHaveAttribute('aria-pressed', 'true');
});

test('busca aguarda resposta e preserva edição de preço inválido durante request', async ({ page }) => {
  await abrirEdicao(page);
  let resolver;
  await page.route('**/api/affiliate/extract', route => new Promise(resolve => {
    resolver = async () => { await route.fulfill({ status: 200, json: achado({ current_price: 18.5 }) }); resolve(); };
  }));
  await page.locator('#price_current').fill('quarenta');
  await page.locator('#affiliate_url').fill(LINK_B);
  const request = page.locator('#buscar').click();
  await expect.poll(() => Boolean(resolver)).toBeTruthy();
  await page.locator('#price_current').fill('cinquenta');
  await page.locator('#price_previous').fill('sessenta');
  await expect(page.locator('#salvar')).toBeDisabled();
  await expect(page.locator('#price_previous')).toHaveValue('sessenta');
  const resposta = page.waitForResponse(r => new URL(r.url()).pathname === '/api/affiliate/extract' && r.status() === 200);
  await resolver();
  await resposta;
  await request;
  await expect(page.locator('#busca-situacao')).toContainText('Preenchemos');
  await expect(page.locator('#price_current')).toHaveValue('cinquenta');
  await expect(page.locator('#price_previous')).toHaveValue('sessenta');
  await page.locator('#salvar').click();
  await expect(page.locator('#erro-price_current')).toBeVisible();
  await expect(page.locator('#price_current')).toHaveValue('cinquenta');
  await expect(page.locator('#price_current')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#price_previous')).toHaveValue('sessenta');
  await expect(page.locator('#price_previous')).toHaveAttribute('aria-invalid', 'true');
});

test('Desfazer restaura só campos aplicados e preserva preço editado durante busca', async ({ page }) => {
  await abrirEdicao(page);
  let resolver;
  await page.route('**/api/affiliate/extract', route => new Promise(resolve => {
    resolver = async () => { await route.fulfill({ status: 200, json: achado({ name: 'Livro B', current_price: 18.5, previous_price: 29.9 }) }); resolve(); };
  }));
  await page.locator('#price_previous').fill('30.00');
  await page.locator('#book_isbn').fill(' 978 1234567890 ');
  await page.locator('#affiliate_url').fill(LINK_B);
  const request = page.locator('#buscar').click();
  await expect.poll(() => Boolean(resolver)).toBeTruthy();
  await page.locator('#price_current').fill('20.00');
  const resposta = page.waitForResponse(r => new URL(r.url()).pathname === '/api/affiliate/extract' && r.status() === 200);
  await resolver();
  await resposta;
  await request;
  await expect(page.locator('#book_title')).toHaveValue('Livro B');
  await expect(page.locator('#price_previous')).toHaveValue(/29,9/);
  await expect(page.locator('#book_isbn')).toHaveValue('9781234567890');
  await expect(page.locator('#price_current')).toHaveValue('20.00');
  await page.locator('#busca-desfazer').click();
  await expect(page.locator('#book_title')).toHaveValue('Livro A');
  await expect(page.locator('#price_current')).toHaveValue('20.00');
  await expect(page.locator('#price_previous')).toHaveValue('30.00');
  await expect(page.locator('#book_isbn')).toHaveValue(' 978 1234567890 ');
});

test('busca do mesmo ASIN sem preço anterior limpa o valor prévio', async ({ page }) => {
  await abrirEdicao(page, registro({ price_previous: 30 }));
  await page.route('**/api/affiliate/extract', async route => {
    expect(route.request().postDataJSON()).toEqual({ url: LINK_A });
    await route.fulfill({ status: 200, json: achado({ current_price: 18.5, previous_price: null }) });
  });
  await page.locator('#affiliate_url').fill(LINK_A);
  await page.locator('#buscar').click();
  await expect(page.locator('#busca-situacao')).toContainText('Preenchemos');
  await expect(page.locator('#price_previous')).toHaveValue('');
});

test('link anterior após Desfazer conserva ASIN e título altera só via PATCH parcial', async ({ page }) => {
  await abrirEdicao(page);
  await page.route('**/api/affiliate/extract', route => route.fulfill({ status: 200, json: achado({ name: 'Livro B' }) }));
  await page.locator('#affiliate_url').fill(LINK_B);
  await page.locator('#buscar').click();
  await expect(page.locator('#busca-situacao')).toContainText('Preenchemos');
  await page.locator('#busca-desfazer').click();
  await page.locator('#affiliate_url').fill(LINK_A);
  let patch;
  await page.route('**/api/reviews/livro-exemplo', route => route.request().method() === 'PATCH'
    ? (patch = route.request().postDataJSON(), route.fulfill({ status: 200, json: registro({ ...patch, asin: 'B000000001' }) }))
    : route.continue());
  await page.locator('#review_title').fill('Título sem troca');
  await page.locator('#salvar').click();
  await expect.poll(() => patch).toBeTruthy();
  expect(patch).toEqual({ review_title: 'Título sem troca' });
});

test('rascunho v1 converte para formato v2 após recarga', async ({ page }) => {
  await mockSessao(page);
  await page.route('**/api/reviews?*', route => route.fulfill({ status: 200, json: { items: [] } }));
  await page.goto('/admin/reviews/new.html');
  await page.evaluate(() => localStorage.setItem('livrinho:rascunho:v1', JSON.stringify({ savedAt: Date.now(), affiliateLink: 'https://www.amazon.com.br/dp/B000000001?tag=teste-20', reviewerRating: 4, bookTitle: 'Draft V1', bookAuthor: 'A', bookYear: '2021', bookISBN: '9781234567890', bookGenre: 'Ficção', bookCover: 'https://127.0.0.1/capa.jpg', reviewTitle: 'Review V1', reviewText: 'Texto v1' })));
  await page.reload();
  await expect(page.locator('#book_title')).toHaveValue('Draft V1');
  const draft = await page.evaluate(() => ({ v1: localStorage.getItem('livrinho:rascunho:v1'), v2: JSON.parse(localStorage.getItem('livrinho:rascunho:v2') || 'null') }));
  expect(draft.v1).toBeNull();
  expect(draft.v2).toMatchObject({ valores: { affiliate_url: 'https://www.amazon.com.br/dp/B000000001?tag=teste-20', reviewer_rating: 4, book_title: 'Draft V1', book_author: 'A', book_year: 2021, book_isbn: '9781234567890', book_genre: 'Ficção', image_url: 'https://127.0.0.1/capa.jpg', review_title: 'Review V1', review_body: 'Texto v1' } });
  expect(draft.v2.savedAt).toEqual(expect.any(Number));
});
