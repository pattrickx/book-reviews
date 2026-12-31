/* Formulário único de escrever e editar review. <body data-modo="novo|editar"> define o modo. */
(function () {
  "use strict";

  const Meta = window.LivrinhoMeta;
  const Comum = window.LivrinhoComum;
  const toast = Comum.toast;
  const esc = Meta.escapeHTML;
  const $ = (id) => document.getElementById(id);
  const novo = document.body.dataset.modo === "novo";
  const TEXTO_MIN = 200;
  const RASCUNHO = "livrinho:rascunho:v2";
  const expiry = 7 * 24 * 60 * 60 * 1000;
  const REASONS = {
    rating_missing: ["reviewer_rating", "Escolha uma nota."],
    review_title_missing: ["review_title", "Escreva o título do review."],
    review_body_short: ["review_body", "O texto precisa de pelo menos 200 caracteres."],
    extraction_not_verified: ["affiliate_url", "Busque as informações do livro."],
    asin_invalid: ["affiliate_url", "Confira o ASIN do link."],
    affiliate_url_missing: ["affiliate_url", "Informe o link de afiliado."],
    affiliate_tag_missing: ["affiliate_url", "O link precisa incluir a tag de afiliado."],
    affiliate_tag_mismatch: ["affiliate_url", "A tag do link não corresponde."]
  };
  let livros = [];
  let livro = null;

  const TEXTOS = novo ? {
    pagina: "Escrever review", salvar: "Publicar", entrar: "Entre para escrever um review",
    dica: "Os dados encontrados preenchem os campos abaixo. O que faltar você completa ou deixa em branco."
  } : {
    pagina: "Editar review", salvar: "Salvar alterações", entrar: "Entre para editar este review",
    dica: "Busque de novo para atualizar os campos do livro com os dados da Amazon."
  };

  const estrela = (n) => '<button class="star-btn" type="button" data-nota="' + n + '" aria-label="' + n + (n === 1 ? " estrela" : " estrelas") + '">★</button>';
  const campoLivro = (id, rotulo, atributos) =>
    '<div><label class="rotulo" for="' + id + '">' + rotulo + '</label><input type="text" id="' + id + '" autocomplete="off" ' + atributos + '><span class="campo-erro" id="erro-' + id + '" hidden></span></div>';

  async function iniciar() {
  const main = document.querySelector("main");
  main.innerHTML = '<p class="editor-loading" role="status">Verificando sua sessão…</p>';
  const auth = await Comum.temSessao();
  if (auth === "visitante") { location.replace(Comum.urlLogin(location.pathname + location.search)); return; }
  if (auth === "erro") {
    const main = document.querySelector("main");
    main.innerHTML = '<section class="bloqueio"><h1>Não foi possível verificar sua sessão</h1><p role="status">Confira a conexão e tente novamente.</p><button class="btn btn-primary" id="retry-auth" type="button">Tentar novamente</button></section>';
    $("retry-auth").addEventListener("click", iniciar); return;
  }
  const query = new URLSearchParams(location.search);
  main.innerHTML = '<p class="editor-loading" role="status">' + (novo ? "Preparando o formulário…" : "Carregando review…") + '</p>';
  const slug = novo ? null : query.get("book");
  if (!novo && slug) {
    try { livro = await Comum.api("GET", "/api/reviews/" + encodeURIComponent(slug)); }
    catch (err) { livro = null; window.__reviewLoadError = err; }
  }
  try {
    const lista = await Comum.api("GET", "/api/reviews?limit=100&excerpt=true");
    livros = Array.isArray(lista.items) ? lista.items : [];
  } catch (_) { livros = []; }
  document.querySelector("main").innerHTML = `
    <nav class="breadcrumb" aria-label="Você está em">
      <a href="https://livrinhos.shrimpdev.com/">Início</a><span class="sep" aria-hidden="true">/</span>
      <a data-volta href="lista-reviews.html">Reviews</a><span class="sep" aria-hidden="true">/</span>
      <span aria-current="page">${TEXTOS.pagina}</span>
    </nav>
    <div class="bloqueio lista-estado" id="bloqueio" hidden></div>

    <form id="form" novalidate hidden>
      <h1 class="titulo-pagina">${TEXTOS.pagina}</h1>

      <div class="info-box busca-livro">
        <label class="rotulo" for="affiliate_url">Link de afiliado da Amazon</label>
        <input type="text" id="affiliate_url" inputmode="url" maxlength="2048" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://www.amazon.com.br/dp/...?tag=sua-tag">
        <span class="campo-erro" id="erro-affiliate_url" hidden></span>
        <div class="busca-acao">
          <button class="btn btn-ghost btn-sm" id="buscar" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.8-3.8"></path></svg>
            <span id="buscar-texto">Buscar informações do livro</span>
          </button>
          <p id="busca-situacao" role="status">${TEXTOS.dica}</p>
          <button class="busca-desfazer" id="busca-desfazer" type="button" hidden>Desfazer</button>
        </div>
      </div>

      <div class="review-layout">
        <div class="aside-left">
          <div class="info-box cover-box">
            <div class="cover-wrap" id="capa"></div>
            <button class="btn btn-ghost btn-sm capa-trocar" id="capa-trocar" type="button" aria-expanded="false" aria-controls="capa-campo"></button>
            <button class="btn btn-ghost btn-sm" id="capa-limpar" type="button" hidden>Remover capa salva</button>
            <div class="capa-campo" id="capa-campo" hidden>
              <label class="rotulo" for="image_url">Endereço da imagem</label>
              <input type="text" id="image_url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://" maxlength="2048">
              <span class="ajuda" id="capa-ajuda"></span>
              <span class="campo-erro" id="erro-image_url" hidden></span>
            </div>
          </div>

          <div class="info-box author-score">
            <span class="rotulo" id="nota-rotulo">Nota do revisor</span>
            <span class="big-score" id="nota-valor"></span>
            <div class="stars-picker" id="estrelas" role="group" aria-labelledby="nota-rotulo">${[1, 2, 3, 4, 5].map(estrela).join("")}</div>
            <span class="campo-erro" id="erro-reviewer_rating" hidden></span>
          </div>

          <div class="info-box">
            <div class="precos">
              <div>
                <label class="rotulo" for="price_current">Preço atual</label>
                <div class="com-moeda"><span aria-hidden="true">R$</span><input type="text" id="price_current" inputmode="decimal" autocomplete="off"></div>
              </div>
              <div>
                <label class="rotulo" for="price_previous">Anterior</label>
                <div class="com-moeda"><span aria-hidden="true">R$</span><input type="text" id="price_previous" inputmode="decimal" autocomplete="off"></div>
              </div>
            </div>
            <span class="campo-erro" id="erro-price_current" hidden></span>
            <span class="campo-erro" id="erro-price_previous" hidden></span>
            <p class="calculo" id="calculo"></p>
          </div>
        </div>

        <div class="review-body">
          <label class="rotulo" for="review_title">Título do review</label>
          <textarea class="vivo vivo-titulo" id="review_title" rows="1" maxlength="160" placeholder="Dê um título"></textarea>
          <span class="campo-erro" id="erro-review_title" hidden></span>

          <div class="review-meta">
            <span class="assina"><label for="author_name">por</label><input type="text" id="author_name" maxlength="120" autocomplete="off"></span>
            <span id="meta-autor"></span>
            <span id="meta-data"></span>
          </div>

          <label class="sr-only" for="review_body">Texto do review</label>
          <textarea class="vivo vivo-texto" id="review_body" maxlength="20000" placeholder="O que você achou do livro?"></textarea>
          <p class="contagem" id="contagem"></p>
          <span class="campo-erro" id="erro-review_body" hidden></span>
        </div>

        <aside class="sidebar" aria-labelledby="dados-livro">
          <div class="sidebar-card">
            <h2 id="dados-livro">Dados do livro</h2>
            ${campoLivro("book_title", "Título do livro", 'maxlength="200"')}
            ${campoLivro("book_author", "Autor do livro", 'maxlength="300" placeholder="Opcional"')}
            ${campoLivro("book_genre", "Gênero", 'maxlength="100" list="generos" placeholder="Opcional"')}
            ${campoLivro("book_year", "Ano", 'maxlength="4" inputmode="numeric" placeholder="Opcional"')}
            ${campoLivro("book_isbn", "ISBN", 'maxlength="20" placeholder="Opcional"')}
          </div>
        </aside>
      </div>

      <div class="barra">
        <p id="situacao" role="status" tabindex="-1"></p>
        <div>
          <button class="btn btn-ghost btn-sm" id="descartar" type="button">Descartar</button>
          <button class="btn btn-primary btn-sm" id="salvar" type="submit">${TEXTOS.salvar}</button>
        </div>
      </div>
      <datalist id="generos"></datalist>
    </form>`;

  const volta = "/reviews";
  document.querySelectorAll("[data-volta]").forEach((a) => { a.href = volta; });

  const VAZIO = {
    review_title: null, review_body: null, author_name: null, reviewer_rating: 0, book_title: null, book_author: null, book_genre: null,
    book_year: null, book_isbn: null, affiliate_url: null, price_current: null, price_previous: null, image_url: null
  };
  const livroAtual = novo ? VAZIO : livro;

  if (!livroAtual) {
    const voltar = '<a class="btn btn-ghost btn-sm" href="/reviews">Voltar para a lista</a>';
    $("bloqueio").hidden = false;
    if (!window.__reviewLoadError || window.__reviewLoadError.status === 404 || !slug) {
      $("bloqueio").innerHTML = "<h1>Review não encontrado</h1><p>Ele pode ter sido apagado ou o endereço está incompleto.</p>" + voltar;
    } else {
      $("bloqueio").replaceChildren();
      const heading = document.createElement("h1"); heading.textContent = "Não foi possível carregar o review";
      const message = document.createElement("p"); message.setAttribute("role", "status"); message.textContent = "Confira sua conexão e tente novamente.";
      const retry = document.createElement("button"); retry.className = "btn btn-primary btn-sm"; retry.type = "button"; retry.textContent = "Tentar novamente";
      retry.addEventListener("click", () => location.reload());
      $("bloqueio").append(heading, message, retry);
    }
    return;
  }
  $("form").hidden = false;

  const NOMES = {
    affiliate_url: "link de afiliado", image_url: "capa", reviewer_rating: "nota", price_current: "preço atual", price_previous: "preço anterior",
    review_title: "título do review", author_name: "quem escreveu", review_body: "texto",
    book_title: "título do livro", book_author: "autor do livro", book_genre: "gênero", book_year: "ano", book_isbn: "ISBN"
  };
  const UMA_LINHA = ["review_title", "author_name", "book_title", "book_author", "book_genre", "affiliate_url"];
  const DO_LIVRO = ["book_title", "book_author", "book_genre", "book_year", "book_isbn", "image_url", "price_current", "price_previous"];

  let nota = 0;
  let capaAtual = null;
  let capaQuebrada = false;
  let limparCapa = false;
  let base = null;
  // ASIN do livro cujos dados estão nos campos; publicar exige que seja o mesmo do link.
  let asinBuscado = livroAtual.asin || null;
  let asinSalvo = asinBuscado;
  let salvando = false;
  let buscando = false;
  let focoMudouDuranteEnvio = false;
  document.addEventListener("focusin", (e) => {
    if (e.target !== $("situacao") && salvando) focoMudouDuranteEnvio = true;
  });

  function capturarRaw() {
    return Object.fromEntries([...$("form").querySelectorAll("input, textarea")].map((el) => [el.id, el.value]));
  }

  function estadoBruto() {
    return {
      campos: capturarRaw(),
      capa: { digitada: $("image_url").value, atual: capaAtual, limpar: limparCapa }
    };
  }

  const urlEfetivaCapa = () => limparCapa ? "" : $("image_url").value.trim() || capaAtual || "";

  function voltarAoLogin() {
    let stored = false;
    try {
      const raw = capturarRaw();
      const payload = { valores: ler(), raw, asinBuscado, limparCapa, capaAtual };
      if (novo) { payload.savedAt = Date.now(); localStorage.setItem(RASCUNHO, JSON.stringify(payload)); }
      else sessionStorage.setItem("livrinho:edicao:" + slug, JSON.stringify(payload));
      stored = true;
    } catch (_) {}
    if (!stored) {
      toast("Não foi possível guardar suas alterações. Esta página continua aberta.", null, null, true);
      return false;
    }
    window.onbeforeunload = null;
    location.assign(Comum.urlLogin(location.pathname + location.search));
    return true;
  }

  /* ---------- Leitura e preenchimento ---------- */

  // Vazio vira null; número inválido vira NaN e é barrado na validação.
  function preco(id) {
    const t = $(id).value.replace(/R\$|\s/g, "");
    if (!t) return null;
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
    return /^\d+\.\d{1,2}$/.test(t) ? Number(t) : NaN;
  }

  function ler() {
    const v = {};
    UMA_LINHA.forEach((id) => { v[id] = $(id).value.replace(/\s+/g, " ").trim() || null; });
    v.review_body = $("review_body").value.trim() || null;
    v.reviewer_rating = nota;
    v.book_year = $("book_year").value.trim() ? Number($("book_year").value) : null;
    v.book_isbn = $("book_isbn").value.replace(/[-\s]/g, "").toUpperCase() || null;
    v.price_current = preco("price_current");
    v.price_previous = preco("price_previous");
    v.image_url = urlEfetivaCapa() || null;
    return v;
  }

  const mudou = function () { const v = ler(); return Object.keys(NOMES).filter((k) => !Object.is(v[k], base[k])); };

  function ajustar(el) {
    el.style.height = "auto";
    el.style.height = el.scrollHeight + 4 + "px";
  }
  const ajustarTodos = () => ["review_title", "review_body"].forEach((id) => ajustar($(id)));

  function preencher(valores, refletir = true) {
    Object.entries(valores || {}).forEach(function ([id, valor]) {
      const v = Number.isNaN(valor) ? null : valor;
      erro(id, "");
      if (id === "reviewer_rating") nota = v || 0;
      else if (id === "image_url") { capaAtual = v; limparCapa = false; $("image_url").value = ""; }
      else if ($(id)) {
        $(id).classList.remove("preenchido");
        $(id).value = v == null ? "" : id.startsWith("price_") ? v.toFixed(2).replace(".", ",") : v;
      }
    });
    if (refletir) { pintarCapa(); ajustarTodos(); }
  }

  function restaurarRascunho(estado) {
    preencher(estado.valores || {}, false);
    if (estado.raw) Object.entries(estado.raw).forEach(([id, value]) => { if ($(id)) $(id).value = value; });
    if (Object.prototype.hasOwnProperty.call(estado, "capaAtual")) capaAtual = estado.capaAtual;
    limparCapa = !!estado.limparCapa;
    asinBuscado = Object.prototype.hasOwnProperty.call(estado, "asinBuscado") ? estado.asinBuscado : asinBuscado;
    pintarCapa(); ajustarTodos();
  }

  /* ---------- Reflexos na página ---------- */

  function pintarCapa() {
    const endereco = urlEfetivaCapa();
    const titulo = $("book_title").value.trim();
    capaQuebrada = false;
    $("capa").className = "cover-wrap";
    $("capa").innerHTML = '<span class="cover-fallback" aria-hidden="true">' + (titulo ? esc(Meta.normalize({ book_title: titulo }).initials) : "Sem capa") + "</span>";
    $("capa-trocar").textContent = endereco ? "Trocar capa" : "Adicionar capa";
    $("capa-ajuda").textContent = limparCapa ? "A capa salva será removida ao salvar." : capaAtual ? "Deixe vazio para manter a capa atual." : "Opcional.";
    const enderecoValido = (() => { try { const u = new URL(endereco); return u.protocol === "https:" && !u.username && !u.password; } catch (_) { return false; } })();
    $("capa-limpar").hidden = !capaAtual || limparCapa;
    if (!endereco || !enderecoValido) return;
    const img = new Image();
    img.alt = "Capa de " + (titulo || "livro");
    img.onerror = function () {
      if (!img.isConnected) return;
      $("capa").classList.add("img-erro");
      capaQuebrada = false;
      if (capaQuebrada) erro("image_url", "Não foi possível abrir essa imagem. Confira o endereço.");
    };
    img.src = endereco;
    $("capa").append(img);
  }

  const listar = (campos) => new Intl.ListFormat("pt-BR").format(campos.map((c) => NOMES[c]));

  function pintar() {
    const v = ler();
    const campos = mudou();
    $("nota-valor").textContent = nota ? nota + "/5" : "Sem nota";
    $("estrelas").querySelectorAll("button").forEach(function (b) {
      const n = Number(b.dataset.nota);
      b.classList.toggle("on", n <= nota);
      b.setAttribute("aria-pressed", String(n === nota));
    });
    $("meta-autor").textContent = v.book_author || "Autor do livro não informado";
    $("contagem").textContent = (v.review_body || "").length.toLocaleString("pt-BR") + " caracteres. Uma linha em branco separa os parágrafos.";

    const desconto = v.price_previous > v.price_current && v.price_current != null ? Math.round((1 - v.price_current / v.price_previous) * 100) : 0;
    $("calculo").innerHTML = desconto ? '<span class="discount-badge">' + desconto + "% OFF</span> calculado pelos dois preços" : v.price_current == null ? "Sem preço, o review não mostra valor." : "Sem desconto.";

    $("salvar").disabled = buscando || !campos.length;
    const raw = novo ? capturarRaw() : null;
    const temRaw = raw && Object.values(raw).some((valor) => valor !== "");
    $("descartar").disabled = buscando || !(campos.length || temRaw);
    if (novo) {
      $("situacao").textContent = campos.length || temRaw ? "Rascunho guardado neste navegador." : "Nada preenchido ainda.";
      if (campos.length || temRaw) try { localStorage.setItem(RASCUNHO, JSON.stringify({ savedAt: Date.now(), valores: v, raw, asinBuscado, limparCapa, capaAtual })); } catch (_) { $("situacao").textContent = "Não foi possível guardar automaticamente. Seus dados continuam nesta página."; }
      else try { localStorage.removeItem(RASCUNHO); } catch (_) {}
    } else {
      $("situacao").innerHTML = !campos.length ? "Nenhuma alteração para salvar." :
        "<b>Não salvo:</b> " + (campos.length > 4 ? campos.length + " campos alterados" : campos.map((c) => NOMES[c]).join(", "));
    }
  }

  /* ---------- Validação ---------- */

  function erro(id, texto) {
    const caixa = $("erro-" + id);
    if (!caixa) return;
    caixa.textContent = texto;
    caixa.hidden = !texto;
    const campo = $(id);
    if (id === "reviewer_rating") {
      $("estrelas").querySelectorAll("button").forEach((botao) => {
        if (texto) { botao.setAttribute("aria-invalid", "true"); botao.setAttribute("aria-describedby", "erro-reviewer_rating"); }
        else { botao.removeAttribute("aria-invalid"); botao.removeAttribute("aria-describedby"); }
      });
    }
    if (!campo) return;
    if (texto) { campo.setAttribute("aria-invalid", "true"); campo.setAttribute("aria-describedby", "erro-" + id); }
    else { campo.removeAttribute("aria-invalid"); campo.removeAttribute("aria-describedby"); }
  }

  // Mesmas regras de app/affiliate/links.py.
  function lerLink() {
    const texto = $("affiliate_url").value.trim();
    if (!texto) return novo || $("affiliate_url").value.trim() ? { erro: "Cole o link de afiliado do livro." } : { url: "", asin: null };
    let u;
    try { u = new URL(texto); } catch (e) { return { erro: "Use o link completo, começando com https://www.amazon.com.br/." }; }
    if (u.protocol !== "https:" || !/(^|\.)amazon\.com\.br$/.test(u.hostname)) return { erro: "Use um link HTTPS da amazon.com.br. Links encurtados não funcionam." };
    const asin = u.pathname.match(/\/(?:dp|gp\/product)\/([A-Za-z0-9]{10})(?=\/|$)/);
    if (!asin) return { erro: "Esse link não aponta para um livro. Abra a página do livro e copie o link de lá." };
    if (!(u.searchParams.get("tag") || "").trim()) return { erro: "Falta a sua tag de afiliado no link (tag=)." };
    return { asin: asin[1].toUpperCase(), url: texto };
  }

  function validar(v) {
    const e = {};
    const link = lerLink();
    const keys = mudou();
    const linkMudou = keys.includes("affiliate_url") || asinBuscado !== asinSalvo;
    if ((novo || linkMudou) && link.erro) e.affiliate_url = link.erro;
    else if ((novo || linkMudou) && link.asin !== asinBuscado) e.affiliate_url = "Busque as informações deste livro antes de " + (novo ? "publicar." : "salvar.");
    const imgUrl = (() => { try { const u = new URL(v.image_url); return u.protocol === "https:" && !u.username && !u.password; } catch (_) { return false; } })();
    if (v.image_url && !imgUrl) e.image_url = "Use um endereço HTTPS válido, sem credenciais.";
    else if (capaQuebrada) e.image_url = "Não foi possível abrir essa imagem. Confira o endereço.";
    const edited = novo ? Object.keys(NOMES) : keys;
    if (edited.includes("reviewer_rating") && !v.reviewer_rating) e.reviewer_rating = "Escolha de 1 a 5 estrelas.";
    if (edited.includes("price_current") && Number.isNaN(v.price_current)) e.price_current = "Escreva o preço atual como 47,59.";
    if (edited.includes("price_previous") && Number.isNaN(v.price_previous)) e.price_previous = "Escreva o preço anterior como 74,90.";
    else if (edited.includes("price_previous") && v.price_previous != null && !(v.price_previous > v.price_current && v.price_current != null) && !e.price_current) e.price_previous = "O preço anterior precisa ser maior que o atual. Se não há desconto, deixe vazio.";
    if (edited.includes("review_title") && !v.review_title) e.review_title = "Escreva o título do review.";
    const tamanho = (v.review_body || "").length;
    if (edited.includes("review_body") && tamanho < TEXTO_MIN) e.review_body = "O texto precisa de pelo menos " + TEXTO_MIN + " caracteres. Agora tem " + tamanho + ".";
    if (edited.includes("book_title") && !v.book_title) e.book_title = "Escreva o título do livro.";
    if (edited.includes("book_year") && v.book_year != null && !(Number.isInteger(v.book_year) && v.book_year >= 1450 && v.book_year <= 2100)) e.book_year = "Use um ano entre 1450 e 2100.";
    if (edited.includes("book_isbn") && v.book_isbn && !/^(\d{9}[\dX]|\d{13})$/.test(v.book_isbn)) e.book_isbn = "O ISBN tem 10 ou 13 dígitos.";
    return e;
  }

  /* ---------- Busca das informações do livro ---------- */

  let desfazerBusca = null;

  function situacaoBusca(texto, falhou, desfazer) {
    $("busca-situacao").textContent = String(texto);
    $("busca-situacao").classList.toggle("falhou", !!falhou);
    desfazerBusca = desfazer || null;
    $("busca-desfazer").hidden = !desfazer;
  }

  async function buscar() {
    const link = lerLink();
    erro("affiliate_url", link.erro || "");
    if (link.erro) { $("affiliate_url").focus(); return; }

    const rawAntes = estadoBruto();
    const capaAntes = rawAntes.capa;
    const asinAntes = asinBuscado;
    const seqBusca = (buscar.seq = (buscar.seq || 0) + 1);
    buscando = true;
    $("buscar").disabled = true;
    $("salvar").disabled = $("descartar").disabled = true;
    $("buscar-texto").textContent = "Buscando…";
    situacaoBusca("Consultando a Amazon. Pode levar até meio minuto, e você pode continuar escrevendo.");
    let resposta;
    try { resposta = await Comum.api("POST", "/api/affiliate/extract", { url: link.url }); } catch (e) { resposta = { status: e.status === 503 ? "pending" : "error", error: e }; }
    if (seqBusca !== buscar.seq) return;
    buscando = false;
    $("buscar").disabled = false;
    $("buscar-texto").textContent = "Buscar informações do livro";
    pintar();

    if (resposta.error?.status === 401) {
      if (!voltarAoLogin()) situacaoBusca("Não foi possível guardar suas alterações. Esta página continua aberta.", true);
      return;
    }

    if (lerLink().url !== link.url) {
      situacaoBusca("O link mudou durante a busca. Busque de novo para usar o link atual.", true);
      return;
    }
    if (resposta.status !== "verified") {
      const err = resposta.error;
      if (err?.status === 422) { erro("affiliate_url", typeof err.detail === "string" ? err.detail : "Confira o link de afiliado."); $("affiliate_url").focus(); return; }
      const reason = resposta.reason || err?.detail || "Tente de novo em alguns minutos. O que você já preencheu continua aqui.";
      situacaoBusca(String(reason), true);
      return;
    }

    const raw = resposta.product || {};
    const achado = { book_title: raw.name, price_current: raw.current_price, price_previous: raw.previous_price, image_url: raw.image_url, book_author: raw.book_author, book_year: raw.book_year, book_isbn: raw.book_isbn, book_genre: raw.book_genre };
    const agora = ler();
    const rawAgora = estadoBruto();
    const camposEditadosDuranteBusca = new Set(DO_LIVRO.filter((c) => c !== "image_url" && rawAgora.campos[c] !== rawAntes.campos[c]));
    const capaEditadaDuranteBusca = rawAgora.campos.image_url !== rawAntes.campos.image_url || rawAgora.capa.atual !== capaAntes.atual || rawAgora.capa.limpar !== capaAntes.limpar;
    const outroLivro = asinAntes !== null && asinAntes !== link.asin;
    const novos = {};
    DO_LIVRO.forEach(function (c) {
      if (c === "image_url" ? capaEditadaDuranteBusca : camposEditadosDuranteBusca.has(c)) return;
      if (achado[c] != null || outroLivro || c === "price_previous") novos[c] = achado[c];
    });
    const vieram = DO_LIVRO.filter((c) => c in novos && achado[c] != null);
    const vazios = DO_LIVRO.filter((c) => c !== "price_previous" && achado[c] == null && (c in novos ? novos[c] : agora[c]) == null);

    preencher(novos);
    vieram.forEach((c) => { if (c !== "image_url") $(c).classList.add("preenchido"); });
    asinBuscado = link.asin;
    pintar();
    const rawDepois = estadoBruto();
    situacaoBusca("Preenchemos " + listar(vieram) + "." + (vazios.length ? " Não encontramos " + listar(vazios) + ": preencha se quiser ou deixe em branco." : " Confira e mude o que precisar."), false, function () {
      const rawAtual = estadoBruto();
      Object.keys(novos).forEach((c) => {
        const restaurar = c === "image_url"
          ? rawAtual.campos.image_url === rawDepois.campos.image_url && rawAtual.capa.atual === rawDepois.capa.atual && rawAtual.capa.limpar === rawDepois.capa.limpar
          : rawAtual.campos[c] === rawDepois.campos[c];
        if (!restaurar) return;
        if (c === "image_url") {
          $("image_url").value = capaAntes.digitada; capaAtual = capaAntes.atual; limparCapa = capaAntes.limpar;
        } else {
          $(c).value = rawAntes.campos[c];
          $(c).classList.remove("preenchido");
        }
        erro(c, "");
      });
      if (asinBuscado === link.asin) asinBuscado = asinAntes;
      pintarCapa(); ajustarTodos(); pintar();
      situacaoBusca("Busca desfeita. Os campos voltaram ao que eram.");
      $("buscar").focus();
    });
  }

  /* ---------- Salvar ---------- */

  function abrirCapa(aberto) {
    $("capa-campo").hidden = !aberto;
    $("capa-trocar").setAttribute("aria-expanded", String(aberto));
  }

  function mostrarErros(erros, moverFoco = true) {
    Object.keys(NOMES).forEach((id) => erro(id, erros[id] || ""));
    const primeiro = Object.keys(erros)[0];
    if (!primeiro) return false;
    if (erros.image_url) abrirCapa(true);
    if (moverFoco) ($(primeiro) || $("estrelas").firstChild).focus();
    const n = Object.keys(erros).length;
    $("situacao").innerHTML = "<b>Nada foi " + (novo ? "publicado" : "salvo") + ".</b> " + (n === 1 ? "Corrija o campo marcado." : "Corrija os " + n + " campos marcados.");
    return true;
  }

  async function salvar() {
    if (salvando) return;
    const v = ler();
    if (mostrarErros(validar(v))) return;
    salvando = true;
    focoMudouDuranteEnvio = false;
    $("situacao").textContent = novo ? "Publicando…" : "Salvando…";
    $("situacao").focus({ preventScroll: true });
    $("form").setAttribute("aria-busy", "true");
    $("form").querySelectorAll("input, textarea, button").forEach((el) => { el.disabled = true; });
    $("salvar").disabled = $("descartar").disabled = true;
    const situacaoRect = $("situacao").getBoundingClientRect();
    const headerBottom = document.querySelector(".site-header")?.getBoundingClientRect().bottom || 0;
    if (situacaoRect.top < headerBottom || situacaoRect.bottom > innerHeight) $("situacao").scrollIntoView({ block: "center", behavior: "instant" });
    const keys = mudou();
    const trocouAsin = !novo && asinBuscado !== asinSalvo;
    const mudancas = novo ? { ...v } : Object.fromEntries((trocouAsin ? [...new Set([...keys, ...DO_LIVRO])] : keys).map((k) => [k, v[k]]));
    try {
      if (novo) {
        await Comum.api("POST", "/api/reviews", { ...mudancas, asin: lerLink().asin, publish: true, source: "manual" });
        try { localStorage.removeItem(RASCUNHO); sessionStorage.setItem("livrinho:publicacao:aviso", "Review de “" + v.book_title + "” publicado."); } catch (_) {}
        location.href = "/reviews";
        return;
      }
      const snap = v;
      await Comum.api("PATCH", "/api/reviews/" + encodeURIComponent(slug), mudancas);
      salvando = false;
      $("form").removeAttribute("aria-busy");
      $("form").querySelectorAll("input, textarea, button").forEach((el) => { el.disabled = false; });
      base = snap;
      asinSalvo = asinBuscado;
      capaAtual = v.image_url;
      limparCapa = false;
      $("image_url").value = "";
      pintarCapa();
      abrirCapa(false);
      document.querySelectorAll(".preenchido").forEach((c) => c.classList.remove("preenchido"));
      situacaoBusca(TEXTOS.dica);
      pintar();
      if (document.activeElement === $("situacao") && !focoMudouDuranteEnvio) $("situacao").textContent = "Review salvo.";
      toast("Review salvo.", "Voltar para a lista", () => { location.href = volta; });
    } catch (e) {
      salvando = false;
      $("form").removeAttribute("aria-busy");
      $("form").querySelectorAll("input, textarea, button").forEach((el) => { el.disabled = false; });
      pintar();
      if (e.status === 401) { voltarAoLogin(); return; }
      const podeMoverFoco = !focoMudouDuranteEnvio;
      if (e.status === 409 && e.reasons?.length) {
        const campos = {};
        e.reasons.forEach((reason) => { if (REASONS[reason]) campos[REASONS[reason][0]] = REASONS[reason][1]; });
        if (Object.keys(campos).length) mostrarErros(campos, podeMoverFoco);
        else { $("situacao").textContent = "Não foi possível salvar. Confira os dados e tente novamente."; if (podeMoverFoco) $("situacao").focus({ preventScroll: true }); toast("Não foi possível salvar. Confira os dados e tente novamente.", null, null, true); }
      }
      else if (e.status === 409 && novo && typeof e.detail === "string" && /^Já existe review com este título \(.+\)$/.test(e.detail)) mostrarErros({ book_title: "Já existe um review com este título de livro. Abra-o na lista para editar." }, podeMoverFoco);
      else if (e.status === 409) { $("situacao").textContent = "Não foi possível salvar. Confira os dados e tente novamente."; if (podeMoverFoco) $("situacao").focus({ preventScroll: true }); toast("Não foi possível salvar. Confira os dados e tente novamente.", null, null, true); }
      else if (e.status === 422) { const detail = e.detail; const fields = {}; if (Array.isArray(detail)) detail.forEach((item) => { const loc = item.loc || []; const field = loc[loc.length - 1]; const mapped = ({ asin:"affiliate_url", url:"affiliate_url" })[field] || field; if (NOMES[mapped]) fields[mapped] = item.msg || "Confira este campo."; }); else fields.affiliate_url = "Revise os campos informados."; mostrarErros(Object.keys(fields).length ? fields : { affiliate_url: "Revise os campos informados." }, podeMoverFoco); }
      else { $("situacao").textContent = "Não foi possível " + (novo ? "publicar" : "salvar") + ". O que você escreveu continua aqui."; if (podeMoverFoco) $("situacao").focus({ preventScroll: true }); toast("Não foi possível " + (novo ? "publicar" : "salvar") + ". O que você escreveu continua aqui.", "Tentar de novo", salvar, true); }
    }
  }

  /* ---------- Eventos ---------- */

  $("form").addEventListener("focusin", function (e) {
    const el = e.target;
    if (!(el instanceof HTMLElement) || !el.matches("input, textarea, button, [tabindex]:not([tabindex='-1'])")) return;
    requestAnimationFrame(function () {
      if (document.activeElement !== el || !el.matches(":focus-visible")) return;
      const rect = el.getBoundingClientRect();
      const header = document.querySelector(".site-header")?.getBoundingClientRect();
      const top = header && header.bottom > 0 ? Math.min(innerHeight, Math.max(0, header.bottom)) : 0;
      const height = Math.max(0, innerHeight - top);
      const oversized = rect.height > height;
      const clipped = oversized
        ? rect.top < top || rect.top >= innerHeight
        : rect.top < top || rect.bottom > innerHeight;
      if (clipped) el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    });
  });
  $("form").addEventListener("submit", function (e) { e.preventDefault(); salvar(); });
  $("form").addEventListener("input", function (e) {
    if (e.target.tagName === "TEXTAREA") ajustar(e.target);
    e.target.classList.remove("preenchido");
    erro(e.target.id, "");
    pintar();
  });
  $("form").addEventListener("keydown", function (e) {
    // Enter num campo curto não deve salvar a página inteira nem quebrar a linha.
    if (e.key !== "Enter" || e.isComposing || !e.target.matches("input, #review_title")) return;
    e.preventDefault();
    if (e.target.id === "affiliate_url" && !$("buscar").disabled) buscar();
  });
  $("buscar").addEventListener("click", buscar);
  $("busca-desfazer").addEventListener("click", () => desfazerBusca());
  $("image_url").addEventListener("input", function () { limparCapa = false; pintarCapa(); });
  $("capa-limpar").addEventListener("click", function () { limparCapa = true; $("image_url").value = ""; pintarCapa(); pintar(); $("capa-trocar").focus(); });
  $("book_title").addEventListener("change", pintarCapa);
  $("estrelas").addEventListener("click", function (e) {
    const b = e.target.closest("[data-nota]");
    if (b) { nota = Number(b.dataset.nota); erro("reviewer_rating", ""); pintar(); }
  });
  $("capa-trocar").addEventListener("click", function () {
    const abrir = $("capa-campo").hidden;
    abrirCapa(abrir);
    if (abrir) $("image_url").focus();
  });
  $("descartar").addEventListener("click", function () {
    const guardado = { valores: ler(), raw: capturarRaw(), capaAtual, limparCapa, asinBuscado };
    preencher(base);
    asinBuscado = asinSalvo;
    situacaoBusca(TEXTOS.dica);
    pintar();
    if (novo) try { localStorage.removeItem(RASCUNHO); } catch (_) {}
    toast(novo ? "Rascunho descartado." : "Alterações descartadas.", "Desfazer", function () {
      restaurarRascunho(guardado);
      situacaoBusca(TEXTOS.dica);
      pintar();
    });
  });
  if (!novo) window.onbeforeunload = (e) => { if (mudou().length) { e.preventDefault(); e.returnValue = ""; } };
  const sair = document.querySelector("[data-sair]");
  sair.hidden = false;
  sair.addEventListener("click", function () {
    if (!novo && mudou().length && !window.confirm("Você tem alterações não salvas. Sair sem salvar?")) return;
    Comum.sair();
  });
  addEventListener("resize", ajustarTodos);

  $("generos").innerHTML = [...new Set(livros.map((l) => l.book_genre).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")).map((g) => '<option value="' + esc(g) + '">').join("");
  $("meta-data").textContent = novo ? "Ainda não publicado" : (livro.created_at ? new Date(livro.created_at).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" }) : "");
  preencher(Object.fromEntries(Object.keys(NOMES).map((k) => [k, livroAtual[k]])));
  base = ler();
  let rascunho = null;
  try {
    if (novo) {
      rascunho = JSON.parse(localStorage.getItem(RASCUNHO) || "null");
      if (rascunho && Date.now() - rascunho.savedAt > expiry) { localStorage.removeItem(RASCUNHO); rascunho = null; }
      const old = JSON.parse(localStorage.getItem("livrinho:rascunho:v1") || "null");
      if (!rascunho && old && Date.now() - (old.savedAt || old.timestamp || 0) <= expiry) {
        const keys = { affiliateLink:"affiliate_url", reviewerRating:"reviewer_rating", bookTitle:"book_title", bookAuthor:"book_author", bookYear:"book_year", bookISBN:"book_isbn", bookGenre:"book_genre", bookCover:"image_url", reviewTitle:"review_title", reviewText:"review_body" };
        const valores = {}; Object.entries(keys).forEach(([a,b]) => { if (old[a] !== undefined) valores[b] = old[a]; });
        rascunho = { savedAt: Date.now(), valores, asinBuscado: old.asinBuscado || null }; localStorage.setItem(RASCUNHO, JSON.stringify(rascunho)); localStorage.removeItem("livrinho:rascunho:v1");
      }
    } else { const raw = sessionStorage.getItem("livrinho:edicao:" + slug); if (raw) { rascunho = JSON.parse(raw); sessionStorage.removeItem("livrinho:edicao:" + slug); } }
  } catch (_) {}
  if (rascunho) { restaurarRascunho(rascunho); asinBuscado = rascunho.asinBuscado || asinBuscado; }
  pintar();
  document.fonts.ready.then(ajustarTodos);
  }
  iniciar().catch(() => { document.querySelector("main").textContent = "Não foi possível abrir o formulário. Recarregue a página para tentar novamente."; });
})();
