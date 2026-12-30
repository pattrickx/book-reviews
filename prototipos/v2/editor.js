/* Formulário único de escrever e editar review. <body data-modo="novo|editar"> define o modo. */
(function () {
  "use strict";

  const Meta = window.LivrinhoMeta;
  const { livros, logado, gravar, criar, buscarLivro, toast } = window.Exemplo;
  const esc = Meta.escapeHTML;
  const $ = (id) => document.getElementById(id);
  const novo = document.body.dataset.modo === "novo";
  const TEXTO_MIN = 200;
  const RASCUNHO = "livrinho-proto-rascunho";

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
        <p id="situacao" role="status"></p>
        <div>
          <button class="btn btn-ghost btn-sm" id="descartar" type="button">Descartar</button>
          <button class="btn btn-primary btn-sm" id="salvar" type="submit">${TEXTOS.salvar}</button>
        </div>
      </div>
      <datalist id="generos"></datalist>
    </form>`;

  const volta = "lista-reviews.html" + (sessionStorage.getItem("livrinho-proto-volta") || "");
  document.querySelectorAll("[data-volta]").forEach((a) => { a.href = volta; });

  const VAZIO = {
    review_title: null, review_body: null, author_name: "Livrinho", reviewer_rating: 0, book_title: null, book_author: null, book_genre: null,
    book_year: null, book_isbn: null, affiliate_url: null, price_current: null, price_previous: null, image_url: null
  };
  const slug = novo ? null : new URLSearchParams(location.search).get("book") || livros[0].slug;
  const livro = novo ? VAZIO : livros.find((l) => l.slug === slug);

  if (!logado || !livro) {
    const voltar = '<a class="btn btn-ghost btn-sm" href="' + esc(volta) + '">Voltar para a lista</a>';
    $("bloqueio").hidden = false;
    $("bloqueio").innerHTML = !logado
      ? "<h1>" + TEXTOS.entrar + '</h1><p>Só quem tem acesso ao Livrinho pode escrever e mudar reviews.</p><button class="btn btn-primary btn-sm" type="button" data-entrar>Entrar</button> ' + voltar
      : "<h1>Review não encontrado</h1><p>Ele pode ter sido apagado ou o endereço está incompleto.</p>" + voltar;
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
  let base = null;
  // ASIN do livro cujos dados estão nos campos; publicar exige que seja o mesmo do link.
  let asinBuscado = livro.asin || null;
  let asinSalvo = asinBuscado;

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
    v.image_url = $("image_url").value.trim() || capaAtual;
    return v;
  }

  const mudou = function () { const v = ler(); return Object.keys(NOMES).filter((k) => !Object.is(v[k], base[k])); };

  function ajustar(el) {
    el.style.height = "auto";
    el.style.height = el.scrollHeight + 4 + "px";
  }
  const ajustarTodos = () => ["review_title", "review_body"].forEach((id) => ajustar($(id)));

  function preencher(valores) {
    Object.entries(valores).forEach(function ([id, valor]) {
      const v = Number.isNaN(valor) ? null : valor;
      erro(id, "");
      if (id === "reviewer_rating") nota = v || 0;
      else if (id === "image_url") { capaAtual = v; $("image_url").value = ""; }
      else {
        $(id).classList.remove("preenchido");
        $(id).value = v == null ? "" : id.startsWith("price_") ? v.toFixed(2).replace(".", ",") : v;
      }
    });
    pintarCapa();
    ajustarTodos();
  }

  /* ---------- Reflexos na página ---------- */

  function pintarCapa() {
    const digitada = $("image_url").value.trim();
    const endereco = digitada || capaAtual;
    const titulo = $("book_title").value.trim();
    capaQuebrada = false;
    $("capa").className = "cover-wrap";
    $("capa").innerHTML = '<span class="cover-fallback" aria-hidden="true">' + (titulo ? esc(Meta.normalize({ book_title: titulo }).initials) : "Sem capa") + "</span>";
    $("capa-trocar").textContent = endereco ? "Trocar capa" : "Adicionar capa";
    $("capa-ajuda").textContent = capaAtual ? "Deixe vazio para manter a capa atual." : "Opcional.";
    if (!endereco) return;
    const img = new Image();
    img.alt = "Capa de " + (titulo || "livro");
    img.onerror = function () {
      if (!img.isConnected) return;
      $("capa").classList.add("img-erro");
      capaQuebrada = digitada !== "";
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

    $("salvar").disabled = $("descartar").disabled = !campos.length;
    if (novo) {
      $("situacao").textContent = campos.length ? "Rascunho guardado neste navegador." : "Nada preenchido ainda.";
      if (campos.length) sessionStorage.setItem(RASCUNHO, JSON.stringify({ valores: v, asinBuscado: asinBuscado }));
      else sessionStorage.removeItem(RASCUNHO);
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
    if (!campo) return;
    if (texto) { campo.setAttribute("aria-invalid", "true"); campo.setAttribute("aria-describedby", "erro-" + id); }
    else { campo.removeAttribute("aria-invalid"); campo.removeAttribute("aria-describedby"); }
  }

  // Mesmas regras de app/affiliate/links.py.
  function lerLink() {
    const texto = $("affiliate_url").value.trim();
    if (!texto) return { erro: "Cole o link de afiliado do livro." };
    let u;
    try { u = new URL(texto); } catch (e) { return { erro: "Use o link completo, começando com https://www.amazon.com.br/." }; }
    if (!/^https?:$/.test(u.protocol) || !/(^|\.)amazon\.com\.br$/.test(u.hostname)) return { erro: "Use um link da amazon.com.br. Links encurtados não funcionam." };
    const asin = u.pathname.match(/\/(?:dp|gp\/product)\/([A-Za-z0-9]{10})(?=\/|$)/);
    if (!asin) return { erro: "Esse link não aponta para um livro. Abra a página do livro e copie o link de lá." };
    if (!(u.searchParams.get("tag") || "").trim()) return { erro: "Falta a sua tag de afiliado no link (tag=)." };
    return { asin: asin[1].toUpperCase(), url: texto };
  }

  function validar(v) {
    const e = {};
    const link = lerLink();
    if (link.erro) e.affiliate_url = link.erro;
    else if (link.asin !== asinBuscado) e.affiliate_url = "Busque as informações deste livro antes de " + (novo ? "publicar." : "salvar.");
    if (v.image_url && !/^(https:\/\/|data:image\/)/i.test(v.image_url)) e.image_url = "O endereço precisa começar com https://.";
    else if (capaQuebrada) e.image_url = "Não foi possível abrir essa imagem. Confira o endereço.";
    if (!v.reviewer_rating) e.reviewer_rating = "Escolha de 1 a 5 estrelas.";
    if (Number.isNaN(v.price_current)) e.price_current = "Escreva o preço atual como 47,59.";
    if (Number.isNaN(v.price_previous)) e.price_previous = "Escreva o preço anterior como 74,90.";
    else if (v.price_previous != null && !(v.price_previous > v.price_current && v.price_current != null) && !e.price_current) e.price_previous = "O preço anterior precisa ser maior que o atual. Se não há desconto, deixe vazio.";
    if (!v.review_title) e.review_title = "Escreva o título do review.";
    const tamanho = (v.review_body || "").length;
    if (tamanho < TEXTO_MIN) e.review_body = "O texto precisa de pelo menos " + TEXTO_MIN + " caracteres. Agora tem " + tamanho + ".";
    if (!v.book_title) e.book_title = "Escreva o título do livro.";
    if (v.book_year != null && !(Number.isInteger(v.book_year) && v.book_year >= 1450 && v.book_year <= 2100)) e.book_year = "Use um ano entre 1450 e 2100.";
    if (v.book_isbn && !/^(\d{9}[\dX]|\d{13})$/.test(v.book_isbn)) e.book_isbn = "O ISBN tem 10 ou 13 dígitos.";
    return e;
  }

  /* ---------- Busca das informações do livro ---------- */

  let desfazerBusca = null;

  function situacaoBusca(html, falhou, desfazer) {
    $("busca-situacao").innerHTML = html;
    $("busca-situacao").classList.toggle("falhou", !!falhou);
    desfazerBusca = desfazer || null;
    $("busca-desfazer").hidden = !desfazer;
  }

  async function buscar() {
    const link = lerLink();
    erro("affiliate_url", link.erro || "");
    if (link.erro) { $("affiliate_url").focus(); return; }

    const antes = ler();
    const asinAntes = asinBuscado;
    $("buscar").disabled = true;
    $("buscar-texto").textContent = "Buscando…";
    situacaoBusca("Consultando a Amazon. Pode levar até meio minuto, e você pode continuar escrevendo.");
    let resposta;
    try { resposta = await buscarLivro(link.asin); } catch (e) { resposta = { status: "pending" }; }
    $("buscar").disabled = false;
    $("buscar-texto").textContent = "Buscar informações do livro";

    if (lerLink().asin !== link.asin) {
      situacaoBusca("<b>O link mudou durante a busca.</b> Busque de novo para usar o link atual.", true);
      return;
    }
    if (resposta.status !== "verified") {
      situacaoBusca("<b>Não conseguimos buscar este livro agora.</b> " + (resposta.aviso || "Tente de novo em alguns minutos. O que você já preencheu continua aqui."), true);
      return;
    }

    const achado = resposta.product;
    const agora = ler();
    const outroLivro = asinAntes !== null && asinAntes !== link.asin;
    const novos = {};
    DO_LIVRO.forEach(function (c) {
      // O que foi digitado durante a busca vale mais do que o resultado dela.
      if (!Object.is(agora[c], antes[c])) return;
      // Dado que não veio só é apagado se era de outro livro; o preço anterior acompanha sempre o atual.
      if (achado[c] != null || outroLivro || c === "price_previous") novos[c] = achado[c];
    });
    const anteriores = Object.fromEntries(Object.keys(novos).map((c) => [c, agora[c]]));
    const vieram = DO_LIVRO.filter((c) => c in novos && achado[c] != null);
    const vazios = DO_LIVRO.filter((c) => c !== "price_previous" && achado[c] == null && (c in novos ? novos[c] : agora[c]) == null);

    preencher(novos);
    vieram.forEach((c) => { if (c !== "image_url") $(c).classList.add("preenchido"); });
    asinBuscado = link.asin;
    pintar();
    situacaoBusca("<b>Preenchemos " + listar(vieram) + ".</b>" + (vazios.length ? " Não encontramos " + listar(vazios) + ": preencha se quiser ou deixe em branco." : " Confira e mude o que precisar."), false, function () {
      preencher(anteriores);
      asinBuscado = asinAntes;
      pintar();
      situacaoBusca("Busca desfeita. Os campos voltaram ao que eram.");
      $("buscar").focus();
    });
  }

  /* ---------- Salvar ---------- */

  function abrirCapa(aberto) {
    $("capa-campo").hidden = !aberto;
    $("capa-trocar").setAttribute("aria-expanded", String(aberto));
  }

  function mostrarErros(erros) {
    Object.keys(NOMES).forEach((id) => erro(id, erros[id] || ""));
    const primeiro = Object.keys(erros)[0];
    if (!primeiro) return false;
    if (erros.image_url) abrirCapa(true);
    ($(primeiro) || $("estrelas").firstChild).focus();
    const n = Object.keys(erros).length;
    $("situacao").innerHTML = "<b>Nada foi " + (novo ? "publicado" : "salvo") + ".</b> " + (n === 1 ? "Corrija o campo marcado." : "Corrija os " + n + " campos marcados.");
    return true;
  }

  async function salvar() {
    const v = ler();
    if (mostrarErros(validar(v))) return;
    $("salvar").disabled = $("descartar").disabled = true;
    $("situacao").textContent = novo ? "Publicando…" : "Salvando…";
    const mudancas = novo ? { ...v } : Object.fromEntries(mudou().map((k) => [k, v[k]]));
    mudancas.asin = asinBuscado;
    mudancas.discount_pct = v.price_previous ? Math.round((1 - v.price_current / v.price_previous) * 1000) / 10 : null;
    try {
      if (novo) {
        await criar(mudancas);
        sessionStorage.removeItem(RASCUNHO);
        sessionStorage.setItem("livrinho-proto-aviso", "Review de “" + v.book_title + "” publicado.");
        location.href = "lista-reviews.html";
        return;
      }
      await gravar(slug, mudancas);
      base = v;
      asinSalvo = asinBuscado;
      capaAtual = v.image_url;
      $("image_url").value = "";
      abrirCapa(false);
      document.querySelectorAll(".preenchido").forEach((c) => c.classList.remove("preenchido"));
      situacaoBusca(TEXTOS.dica);
      pintar();
      toast("Review salvo.", "Voltar para a lista", () => { location.href = volta; });
    } catch (e) {
      pintar();
      if (e.message === "duplicado") mostrarErros({ book_title: "Já existe um review com este título de livro. Abra-o na lista para editar." });
      else toast("Não foi possível " + (novo ? "publicar" : "salvar") + ". O que você escreveu continua aqui.", "Tentar de novo", salvar, true);
    }
  }

  /* ---------- Eventos ---------- */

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
  $("image_url").addEventListener("change", pintarCapa);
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
    const guardado = ler();
    const asinGuardado = asinBuscado;
    preencher(base);
    asinBuscado = asinSalvo;
    situacaoBusca(TEXTOS.dica);
    pintar();
    toast(novo ? "Rascunho descartado." : "Alterações descartadas.", "Desfazer", function () { preencher(guardado); asinBuscado = asinGuardado; pintar(); });
  });
  if (!novo) addEventListener("beforeunload", (e) => { if (mudou().length) e.preventDefault(); });
  addEventListener("resize", ajustarTodos);
  document.querySelectorAll("[data-link]").forEach((b) => b.addEventListener("click", function () {
    $("affiliate_url").value = "https://www.amazon.com.br/dp/" + b.dataset.link + "?tag=exemplo-20";
    erro("affiliate_url", "");
    pintar();
    scrollTo(0, 0);
    $("buscar").focus();
  }));

  $("generos").innerHTML = [...new Set(livros.map((l) => l.book_genre).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")).map((g) => '<option value="' + esc(g) + '">').join("");
  $("meta-data").textContent = novo ? "Ainda não publicado" : new Date(livro.created_at).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });
  preencher(Object.fromEntries(Object.keys(NOMES).map((k) => [k, livro[k]])));
  base = ler();
  const rascunho = novo && JSON.parse(sessionStorage.getItem(RASCUNHO) || "null");
  if (rascunho) { preencher(rascunho.valores); asinBuscado = rascunho.asinBuscado; }
  pintar();
  document.fonts.ready.then(ajustarTodos);
})();
