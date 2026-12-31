/* Livrinho — páginas públicas (dados de GET /api/reviews) */
(function () {
  "use strict";

  // Este bundle não contém autenticação local, credenciais de teste ou conteúdo demonstrativo.

  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));

  function moneyBRL(value) {
    return Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function starsHTML(value, max) {
    const total = max || 5;
    const rounded = Math.max(0, Math.min(total, Math.round(value)));
    let html = '<span class="stars" aria-label="' + rounded + ' de ' + total + ' estrelas">';
    for (let i = 1; i <= total; i++) {
      html += i <= rounded ? "★" : '<span class="off">★</span>';
    }
    return html + "</span>";
  }

  function escapeHTML(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function safeHttpUrl(value) {
    if (typeof value !== "string") return "";
    const url = value.trim();
    if (!/^https?:\/\//i.test(url)) return "";
    try {
      const parsed = new URL(url);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? url : "";
    } catch (e) { return ""; }
  }

  function coverMarkup(book, extraClass) {
    const cls = "cover-wrap " + (extraClass || "");
    const initials = escapeHTML(book.initials || "??");
    const title = escapeHTML(book.title || "livro");
    const cover = typeof book.cover === "string" ? book.cover.trim() : "";
    const image = cover
      ? '<img class="cover" src="' + escapeHTML(cover) + '" alt="Capa de ' + title + '" onerror="this.closest(\'.cover-wrap\').classList.add(\'img-erro\')">'
      : "";
    return (
      '<div class="' + cls + '" data-initials="' + initials + '">' +
        '<span class="cover-fallback" aria-hidden="true">' + initials + "</span>" + image +
      "</div>"
    );
  }

  function discountInfo(book) {
    if (book.priceCurrent != null && book.priceCurrent < book.priceOriginal - 0.005) {
      const pct = Math.round((1 - book.priceCurrent / book.priceOriginal) * 100);
      return { hasDiscount: true, pct: pct };
    }
    return { hasDiscount: false, pct: 0 };
  }

  function affiliateMarkup(book, inner, className) {
    const affiliateUrl = safeHttpUrl(book && (book.affiliate_url || book.affiliateUrl || book.affiliate));
    if (!affiliateUrl) return '<div class="' + (className || "info-box") + '">' + inner + "</div>";
    return (
      '<a class="' + (className || "info-box") + '" href="' + escapeHTML(affiliateUrl) + '" target="_blank" rel="sponsored nofollow noopener" data-affiliate>' +
      inner +
      "</a>"
    );
  }

  function affiliateUrlFromReview(review) {
    return review && typeof (review.affiliate_url || review.affiliateUrl) === "string"
      ? (review.affiliate_url || review.affiliateUrl).trim()
      : "";
  }

  // Devolve { data } no sucesso; { notFound } no 404; { error } nas demais falhas.
  async function apiGet(path) {
    try {
      const res = await fetch(path, { credentials: "include" });
      if (res.status === 404) return { notFound: true };
      if (!res.ok) return { error: true };
      // Camada de compatibilidade com o payload antigo (sem data.items):
      // aceita a listagem direta ou dentro de data/items.
      const json = await res.json();
      if (json && Array.isArray(json.items)) return { data: json };
      if (json && json.data && Array.isArray(json.data.items)) return { data: json.data };
      if (json && Array.isArray(json)) return { data: { items: json, total: json.length } };
      // Suporte a resposta direta de uma review única (objeto JSON simples)
      if (json && typeof json === "object" && !Array.isArray(json)) return { data: json };
      return { error: true };
    } catch (e) {
      return { error: true };
    }
  }

  let publishedList = null;
  function fetchPublishedList() {
    if (!publishedList) {
      publishedList = apiGet("/api/reviews?limit=100").then(function (result) {
        const items = result.data && result.data.items;
        if (!Array.isArray(items)) {
          publishedList = null;
          return { error: true };
        }
        const sorted = items.slice().sort(function (a, b) {
          return String(b.created_at || "").localeCompare(String(a.created_at || ""));
        });
        return { books: sorted.map(bookShape) };
      });
    }
    return publishedList;
  }

  function stateMarkup(message, retry) {
    return '<div class="estado" role="status"><p>' + message + "</p>" +
      (retry ? '<button class="btn btn-ghost btn-sm" type="button" data-retry>Tentar de novo</button>' : "") +
      "</div>";
  }

  /* ---------- HOME ---------- */

  // Renderer compartilhado (assets/review-meta.js) só existe quando esse script
  // rodou antes (defer). O app.js não pode depender de ordem de carregamento:
  // espera o renderer por prazo finito e NUNCA renderiza a lista sem ele.
  let metaResolve = null;
  const metaReady = new Promise(function (resolve) {
    metaResolve = resolve;
    if (window.LivrinhoMeta) { resolve(window.LivrinhoMeta); return; }
    const start = Date.now();
    const timer = setInterval(function () {
      if (window.LivrinhoMeta) { clearInterval(timer); resolve(window.LivrinhoMeta); }
      else if (Date.now() - start > 5000) { clearInterval(timer); resolve(null); }
    }, 20);
  });
  metaReady.then(function (meta) { $meta = meta; });

  function waitMeta() {
    if (window.LivrinhoMeta) return Promise.resolve(window.LivrinhoMeta);
    return metaReady;
  }

  // Número opcional da API: ausente, nulo ou inválido vira null (nunca 0 ou NaN).
  let homeTimer = null;
  let pendingHome = null;

  function numberOrNull(value) {
    if (value == null || value === "") return null;
    const n = Number(value);
    return isFinite(n) ? n : null;
  }

  function textOrNull(value) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }

  // Renderer compartilhado (assets/review-meta.js): só usa campos que a API
  // mandou e nunca preenche ausente com 0.0/5 ou "0 avaliações".
  let $meta = null;
  waitMeta().then(function (meta) { $meta = meta; });

  /**
   * Normaliza uma linha da API com o renderer. Usa o renderer que estiver
   * disponível AGORA (a variável $meta pode ainda estar vazio quando a
   * função é chamada de um trecho assíncrono que rodou antes do defer).
   */
  function bookShape(row) {
    const meta = window.LivrinhoMeta || $meta;
    // Sem o renderer (script que não carregou) não inventamos layout: devolve
    // null e quem usa para renderizar mostra o estado neutro, em vez de quebrar.
    return meta ? meta.normalize(row) : null;
  }

  function reviewHref(book) {
    return "/review.html?book=" + encodeURIComponent(book.slug);
  }

  function bookCard(book) {
    // Dois autores distintos: o autor do LIVRO (book_author) e quem escreveu a
    // resenha (author_name). Cada um no seu próprio elemento, com rótulo, sem
    // fallback entre eles e sem nome fixo no HTML.
    const bookAuthor = book.bookAuthor
      ? '<p class="author-book">Autor do livro: ' + escapeHTML(book.bookAuthor) + "</p>"
      : "";
    const author = book.author
      ? '<p class="author">Resenha por ' + escapeHTML(book.author) + "</p>"
      : '<p class="author author-neutral">Autor da review não informado</p>';
    return (
      '<a class="book-card" href="' + reviewHref(book) + '">' +
        coverMarkup(book) +
        '<div class="book-card-body">' +
          "<h3>" + escapeHTML(book.title) + "</h3>" +
          bookAuthor +
          author +
          '<div class="rating-row">' +
            starsHTML(book.reviewerRating) +
            (book.amazonRating != null ? '<span class="rating-meta">' + book.amazonRating.toFixed(1) + " na Amazon</span>" : "") +
          "</div>" +
          '<span class="ver-mais">Ver review →</span>' +
        "</div>" +
      "</a>"
    );
  }

  let carouselTimer = null;

  function renderCarousel(books) {
    const slides = $("#carousel-slides");
    const dots = $("#carousel-dots");

    slides.innerHTML = books.map(function (book, index) {
      return (
        '<article class="slide' + (index === 0 ? " ativo" : "") + '">' +
          '<div class="slide-cover">' + coverMarkup(book) + "</div>" +
          '<div class="slide-info">' +
            '<p class="book-kicker">' + (index === 0 ? "Review mais recente" : "Também no Livrinho") + "</p>" +
            "<h3>" + escapeHTML(book.title) + "</h3>" +
            (book.bookAuthor ? '<p class="author-book">Autor do livro: ' + escapeHTML(book.bookAuthor) + "</p>" : "") +
            (book.author ? '<p class="author">Resenha por ' + escapeHTML(book.author) + "</p>" : '<p class="author author-neutral">Autor da review não informado</p>') +
            starsHTML(book.reviewerRating) +
            '<div class="slide-actions">' +
              '<a class="btn btn-primary btn-sm" href="' + reviewHref(book) + '">Ver review</a>' +
              (book.priceCurrent != null ? '<span class="rating-meta">' + moneyBRL(book.priceCurrent) + "</span>" : "") +
            "</div>" +
          "</div>" +
        "</article>"
      );
    }).join("");

    // Com um livro só não há o que navegar.
    $(".carousel-nav").hidden = books.length < 2;
    if (books.length < 2) return;

    dots.innerHTML = books.map(function (_, index) {
      return '<button type="button" class="carousel-dot' + (index === 0 ? " ativo" : "") + '" data-index="' + index + '" aria-label="Ir para o livro ' + (index + 1) + '"></button>';
    }).join("");

    let current = 0;

    function show(index) {
      current = (index + books.length) % books.length;
      $$(".slide", slides).forEach(function (slide, i) {
        slide.classList.toggle("ativo", i === current);
      });
      $$(".carousel-dot", dots).forEach(function (dot, i) {
        dot.classList.toggle("ativo", i === current);
      });
      restart();
    }

    function restart() {
      if (carouselTimer) clearInterval(carouselTimer);
      carouselTimer = setInterval(function () {
        show(current + 1);
      }, 5500);
    }

    $$(".carousel-btn", $(".carousel-nav")).forEach(function (btn) {
      btn.addEventListener("click", function () {
        show(current + (btn.dataset.action === "next" ? 1 : -1));
      });
    });

    $$(".carousel-dot", dots).forEach(function (dot) {
      dot.addEventListener("click", function () {
        show(Number(dot.dataset.index));
      });
    });

    const carousel = $(".carousel-card");
    carousel.addEventListener("mouseenter", function () {
      if (carouselTimer) clearInterval(carouselTimer);
    });
    carousel.addEventListener("mouseleave", restart);

    restart();
  }

  async function initHome() {
    const slides = $("#carousel-slides");
    const grid = $("#recent-grid");
    if (!slides || !grid) return;

    // Se o retry rodou antes da primeira carga terminar, cancela a lixeira antiga
    // para não encadear duas requisições com a mesma tela.
    if (homeTimer) clearTimeout(homeTimer);
    homeTimer = null;
    if (pendingHome) { clearTimeout(pendingHome); pendingHome = null; }
    slides.innerHTML = grid.innerHTML = stateMarkup("Carregando reviews…");
    grid.classList.remove("is-loading");
    grid.setAttribute("aria-busy", "true");

    // Página no ar servindo a versão antiga do app.js: o catálogo local não
    // existe mais (o catálogo de teste foi removido), então sem a API não há o que
    // montar — nunca uma lista de demonstração.

    // Página no ar servindo a versão antiga do app.js: o catálogo local não
    // existe mais (o catálogo de teste foi removido), então sem a API não há o que
    // montar — nunca uma lista de demonstração.

    const result = await fetchPublishedList();
    if (result.error) {
      // Sem API: a página antiga não serve a lista local (o catálogo de teste
      // foi removido), então fica o erro com opção de tentar de novo.
      slides.innerHTML = grid.innerHTML = stateMarkup("Não foi possível carregar as reviews agora.", true);
      $$("[data-retry]").forEach(function (btn) { btn.addEventListener("click", initHome); });
      grid.removeAttribute("aria-busy");
      return;
    }
    if (!result.books.length) {
      slides.innerHTML = grid.innerHTML = stateMarkup("Nenhuma review publicada ainda. Volte em breve!");
      return;
    }
    // A lista só é renderizada com o renderer em mãos. Se ele não existir,
    // a resposta da API é descartada: mostra erro (retry carrega a página de
    // novo, quando o script pode estar disponível) em vez de listar sem
    // metadados ou "inventar" layout.
    const meta = await waitMeta();
        if (!meta) {
          slides.innerHTML = grid.innerHTML = stateMarkup("Não foi possível carregar as reviews agora.", true);
          $$("[data-retry]").forEach(function (btn) { btn.addEventListener("click", initHome); });
          grid.removeAttribute("aria-busy");
          return;
        }
        grid.innerHTML = result.books.map(function (book) { return $meta.bookCard(book); }).join("");
    renderCarousel(result.books.slice(0, 5));
    grid.removeAttribute("aria-busy");
  }

  /* ---------- PÁGINA DE REVIEW ---------- */

  function showUnavailable(isError) {
    const title = isError ? "Não foi possível carregar a review" : "Livro não encontrado";
    const box = $("[data-review-text]");
    if (box) {
      box.innerHTML = stateMarkup(
        isError ? "Verifique sua conexão e tente novamente." : "Este livro não está entre as reviews publicadas.",
        isError
      );
      $$("[data-retry]", box).forEach(function (btn) { btn.addEventListener("click", function () { window.location.reload(); }); });
    }
    $$(".aside-left, .review-meta, [data-cta], [data-cta-row]").forEach(function (el) { el.hidden = true; });
    document.title = title + " — Livrinho";
    if (isError) return;
    // LB-7: página inexistente não é indexada e não leva canonical nem JSON-LD.
    const robotsEl = document.querySelector('meta[name="robots"]');
    if (robotsEl) robotsEl.setAttribute("content", "noindex, nofollow");
    const canonEl = document.querySelector('link[rel="canonical"]');
    if (canonEl) canonEl.remove();
    $$('script[type="application/ld+json"]').forEach(function (s) { s.remove(); });
    document.documentElement.setAttribute("data-seo-indexable", "no");
  }

  async function renderOtherBooks(slug) {
    const sidebar = $("[data-sidebar]");
    if (!sidebar) return;

    function paint(content) {
      sidebar.innerHTML = '<div class="sidebar-card"><h3>Mais livros recentes</h3>' + content + "</div>";
    }

    paint(stateMarkup("Carregando…"));
    const result = await fetchPublishedList();
    if (result.error) {
      paint(stateMarkup("Não foi possível carregar outros livros.", true));
      $("[data-retry]", sidebar).addEventListener("click", function () { renderOtherBooks(slug); });
      return;
    }
    const others = result.books.filter(function (b) { return b.slug !== slug; }).slice(0, 5);
    if (!others.length) {
      paint(stateMarkup("Ainda não há outras reviews publicadas."));
      return;
    }
    paint('<ul class="mini-book-list">' +
      others.map(function (other) {
        return (
          '<li><a class="mini-book" href="' + reviewHref(other) + '">' +
            coverMarkup(other, "mini-cover") +
            '<span class="mini-book-text">' +
              "<b>" + escapeHTML(other.title) + "</b>" +
              (other.author ? "<span>" + escapeHTML(other.author) + "</span>" : "") +
              starsHTML(other.reviewerRating) +
            "</span>" +
          "</a></li>"
        );
      }).join("") +
    "</ul>");
  }

  function initReview() {
    if (!$("[data-review-title]")) return;
    waitMeta().then(function () { renderReviewPage(); });
  }

  async function renderReviewPage() {
    if (document.documentElement.dataset.reviewRendered === "true") return;
    document.documentElement.dataset.reviewRendered = "true";
    const params = new URLSearchParams(window.location.search);
    // O slug vem da query (?slug= / ?book=) ou é injetado pelo servidor.
    const slug = params.get("slug") || params.get("book") || window.__LB7_SLUG__ || "";
    const result = slug ? await apiGet("/api/reviews/" + encodeURIComponent(slug)) : { notFound: true };
    if (!result.data) {
      showUnavailable(!!result.error);
      return;
    }
    // O renderer (assets/review-meta.js) pode carregar depois do app.js; sem ele
    // não há como preencher as telas sem caminho de fallback quebrado.
    const meta = await waitMeta();
    if (!meta) {
      showUnavailable(false);
      return;
    }
    $meta = meta;
    const book = bookShape(result.data);
    if (!book) {
      showUnavailable(false);
      return;
    }

    $("[data-breadcrumb-book]").textContent = book.title;
    $("[data-review-title]").textContent = book.reviewTitle;
    $("[data-book-cover]").innerHTML = coverMarkup(book);

    $("[data-author-score]").innerHTML =
      $meta.ratingBlock(book.reviewerRating, "Nota do revisor");

    // Nota/avaliações da Amazon não estão no payload (não persistidas): bloco
    // oculto, sem "0/5" nem "0 avaliações". Só apareceria se vieram da API.
    const amazonBox = $("[data-amazon-box]");
    amazonBox.hidden = book.amazonRating == null || book.amazonRatings == null;
    amazonBox.innerHTML = amazonBox.hidden ? "" :
      '<div class="amazon-icon" aria-hidden="true">★</div>' +
      "<div>" +
        '<div class="amazon-score">' + book.amazonRating.toFixed(1) + ' <small>/ 5</small></div>' +
        '<div class="amazon-count">' + book.amazonRatings.toLocaleString("pt-BR") + " avaliações na Amazon</div>" +
      "</div>";

    // Preço: só aparece se a API mandou price_current. 0 é valor real.
    const priceBox = $("[data-price-box]");
    priceBox.hidden = book.priceCurrent == null;
    if (!priceBox.hidden) {
      const discount = discountInfo(book);
      priceBox.innerHTML = discount.hasDiscount
        ? '<div class="price-row">' +
            '<span class="price-original">' + moneyBRL(book.priceOriginal) + "</span>" +
            '<span class="price-current">' + moneyBRL(book.priceCurrent) + "</span>" +
            '<span class="discount-badge">' + discount.pct + "% OFF</span>" +
          "</div>" +
          '<p class="price-note">Preço com desconto no momento. Clique para ver o link de afiliado.</p>'
        : '<div class="price-row"><span class="price-current">' + moneyBRL(book.priceCurrent) + "</span></div>" +
          '<p class="price-note">Sem desconto no momento. Preço original exibido.</p>';
    }

    $("[data-review-title]").textContent = book.reviewTitle;
    $("[data-review-text]").innerHTML = book.reviewText.replace(/\n\n/g, "\n\n").split(/\n\n/).map(function (paragraph) {
      return "<p>" + escapeHTML(paragraph) + "</p>";
    }).join("");

    const published = new Date(book.createdAt);
    const dateEl = $("[data-review-date]");
    if (dateEl) {
      dateEl.textContent = book.createdAt && !isNaN(published)
        ? published.toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" })
        : "";
    }

    // Autor da REVIEW (author_name). Sem nome, mostra o aviso. Nunca usar nome
    // fixo nem o autor do livro: são campos diferentes, sem troca entre eles.
    const authorEl = $("[data-review-author]");
    if (authorEl) {
      authorEl.textContent = book.author ? "por " + book.author : "Autor da review não informado";
      authorEl.hidden = false;
      authorEl.setAttribute("data-role", "review-author");
    }

    // Autor do LIVRO (book_author). Sem nome, o elemento fica oculto e o aviso
    // aparece em [data-author-note]. Nunca usar o autor da review no lugar.
    const bookAuthorEl = $("[data-book-author]");
    if (bookAuthorEl) {
      bookAuthorEl.textContent = book.bookAuthor ? "Autor do livro: " + book.bookAuthor : "";
      bookAuthorEl.hidden = !book.bookAuthor;
      bookAuthorEl.setAttribute("data-role", "book-author");
    }
    const bookGenreEl = $("[data-book-genre]");
    const bookGenreSeparator = $("[data-book-genre-separator]");
    if (bookGenreEl) {
      bookGenreEl.textContent = book.bookGenre ? "Gênero: " + book.bookGenre : "";
      bookGenreEl.hidden = !book.bookGenre;
    }
    if (bookGenreSeparator) bookGenreSeparator.hidden = !book.bookGenre;

    const authorNote = $("[data-author-note]");
    if (authorNote) {
      authorNote.textContent = book.bookAuthor ? "" : "Autor do livro não informado";
      authorNote.hidden = !!book.bookAuthor;
    }

    // A publicação exige link de afiliado: sem ele a página fica sem botão de compra.
    const affiliateUrl = safeHttpUrl(book.affiliate_url);
    $("[data-cta-row]").hidden = !affiliateUrl;

    // Os links só ficam ativos quando a API forneceu affiliate_url.
    $$("a[data-affiliate], a[data-cta]").forEach(function (el) {
      if (affiliateUrl) {
        el.href = affiliateUrl;
        el.target = "_blank";
        el.rel = "sponsored nofollow noopener";
      } else {
        el.removeAttribute("href");
      }
    });

    // LB-7: metadados on-page a partir do mesmo objeto que preencheu o corpo.
    if (window.LivrinhoSEO) {
      window.LivrinhoSEO.apply(book, { published: book.verified });
    }
    document.title = book.reviewTitle + " — Livrinho";

    await renderOtherBooks(book.slug);
  }

  /* ---------- EDITOR DE REVIEW ---------- */

  const STORAGE_KEY = "livrinho-editor-draft";

  function loadDraft() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    } catch (e) {
      return null;
    }
  }

  function saveDraft(draft) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch (e) {
      console.warn("Não foi possível salvar o rascunho", e);
    }
  }

  function mapExtractResponse(payload, requestedLink) {
    const product = payload.product || {};
    const priceOriginal = Number(product.previous_price);
    const priceCurrent = Number(product.current_price);
    return {
      id: slugify(product.asin || product.name || requestedLink),
      title: product.name || "",
      author: "",
      cover: product.image_url || "",
      initials: (product.name || "??").slice(0, 2).toUpperCase(),
      amazonRating: 0,
      amazonRatings: 0,
      priceOriginal: isFinite(priceOriginal) ? priceOriginal : priceCurrent,
      priceCurrent: isFinite(priceCurrent) ? priceCurrent : priceOriginal,
      discount: product.discount_pct != null ? Number(product.discount_pct) : null,
      affiliate: product.affiliate_url || product.affiliateUrl || "",
      status: payload.status || "failed",
      asin: product.asin || payload.asin || "",
      demo: false
    };
  }

  function slugify(value) {
    return String(value || "livro")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "livro";
  }


  function initEditor() {
    const linkInput = $("#affiliate-link");
    const fetchBtn = $("#fetch-book");
    const fetchStatus = $("#fetch-status");
    const fetchedCard = $("#fetched-book-card");
    const titleInput = $("#review-title-input");
    const textInput = $("#review-text-input");
    const starsPicker = $("#stars-picker");
    const preview = $("#preview");
    const previewNote = $("#preview-book");
    if (!linkInput || !fetchBtn) return;

    const draft = loadDraft();
    let currentBook = (draft && draft.book) || null;
    let reviewerRating = (draft && typeof draft.reviewerRating === "number") ? draft.reviewerRating : 0;

    function persist() {
          saveDraft({
            book: currentBook,
            title: titleInput.value,
            text: textInput.value,
            reviewerRating: reviewerRating
          });
        }

        function paintStars() {
      $$(".star-btn", starsPicker).forEach(function (btn) {
        const value = Number(btn.dataset.value);
        btn.classList.toggle("on", value > 0 && value <= reviewerRating);
        if (value === 0) btn.classList.toggle("on", reviewerRating === 0);
      });
    }

    function renderFetchedCard() {
      if (!fetchedCard) return;
      if (!currentBook) {
        fetchedCard.style.display = "none";
        fetchedCard.innerHTML = "";
        return;
      }
      fetchedCard.style.display = "block";
      fetchedCard.innerHTML =
        '<div class="fetched-book">' +
          coverMarkup(currentBook, "fetched-cover") +
          '<div class="fetched-book-info">' +
            "<strong>" + escapeHTML(currentBook.title) + "</strong>" +
            '<span>' + escapeHTML(currentBook.author) + "</span>" +
            '<span class="rating-meta">' + currentBook.amazonRating.toFixed(1) + " ★ na Amazon (" + escapeHTML(currentBook.amazonRatings.toLocaleString("pt-BR")) + " avaliações)</span>" +
          "</div>" +
        "</div>";
    }

    function clearLoadedBook(message) {
      currentBook = null;
      reviewerRating = 0;
      paintStars();
      if (fetchedCard) {
        fetchedCard.style.display = "none";
        fetchedCard.innerHTML = "";
      }
      if (preview) {
        preview.innerHTML = '<p class="field-hint">' + message + "</p>";
      }
      if (previewNote) previewNote.textContent = "Sem livro carregado";
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    }

    async function fetchBook() {
      const link = linkInput.value.trim();
      if (!link) {
        fetchStatus.textContent = "Cole um link afiliado antes de buscar.";
        return;
      }
      fetchStatus.textContent = "Buscando dados na Amazon...";
      fetchBtn.disabled = true;
      let book = null;
      let serverError = null;
    try {
      const res = await fetch("/api/affiliate/extract", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link })
      });
      const payload = await res.json().catch(function () { return null; });
      if (!res.ok) {
        serverError = (payload && payload.error) || "Não foi possível extrair os dados desse link na Amazon.";
      } else if (payload && payload.status === "verified" && payload.product) {
        book = mapExtractResponse(payload, link);
      } else {
        serverError = (payload && payload.error) || "Não foi possível extrair os dados desse link na Amazon.";
      }
    } catch (e) {
      serverError = "Não consegui falar com o servidor agora. Tente de novo em instantes.";
    }
      fetchBtn.disabled = false;
      if (!book) {
        clearLoadedBook(STATUS_FALHA);
        fetchStatus.textContent = STATUS_FALHA;
        return;
      }
      currentBook = book;
      fetchStatus.textContent = "Dados carregados! Revise a nota e escreva seu review abaixo.";
      if (previewNote) previewNote.textContent = currentBook.title;
      renderFetchedCard();
      renderPreview();
      persist();
    }

    function renderPreview() {
      if (!preview) return;
      if (!currentBook) {
        preview.innerHTML = '<p class="field-hint">Busque um livro pelo link afiliado para ver a pré-visualização.</p>';
        return;
      }
      const discount = discountInfo(currentBook);
      const title = titleInput.value.trim() || "Seu título de review aparece aqui";
      const text = textInput.value.trim() || "Sua análise aparecerá neste espaço. Escreva o que o livro despertou em você, o que funcionou e o que faltou.";
      const ratingLabel = reviewerRating + "/5"; // mesmo formato da página publicada (sem rótulo especial pra 0)
      const textParagraphsHTML = text.split(/\n{2,}/).map(function (p) {
        return "<p>" + escapeHTML(p.replace(/\n/g, " ")) + "</p>"; // igual à publicação: só \n\n separa parágrafos
      }).join("");

      preview.innerHTML =
        '<div class="mini-review">' +
          "<div>" + coverMarkup(currentBook) + "</div>" +
          '<div class="mini-info">' +
            '<div class="mini-score">' +
              "<div>" + starsHTML(reviewerRating) + ' <span class="big-score">' + ratingLabel + "</span></div>" +
              '<span class="score-label">Nota do revisor</span>' +
            "</div>" +
            '<div class="mini-score">' +
              '<div class="amazon-icon" aria-hidden="true">★</div>' +
              "<div>" +
                '<div class="amazon-score">' + currentBook.amazonRating.toFixed(1) + ' <small>/ 5</small></div>' +
                '<div class="amazon-count">' + escapeHTML(currentBook.amazonRatings.toLocaleString("pt-BR")) + " avaliações na Amazon</div>" +
              "</div>" +
            "</div>" +
            '<div class="mini-price">' +
              (discount.hasDiscount
                ? '<span class="price-original">' + moneyBRL(currentBook.priceOriginal) + "</span>" +
                  '<span class="price-current">' + moneyBRL(currentBook.priceCurrent) + "</span>" +
                  '<span class="discount-badge">' + discount.pct + "% OFF</span>"
                : '<span class="price-current">' + moneyBRL(currentBook.priceOriginal) + "</span>") +
            "</div>" +
            '<a class="btn btn-primary btn-sm" href="' + escapeHTML(safeHttpUrl(currentBook.affiliate) || "#") + '" target="_blank" rel="sponsored nofollow noopener">Ver na Amazon</a>' +
          "</div>" +
          '<div class="mini-review-text">' +
            "<h3>" + escapeHTML(title) + "</h3>" +
            textParagraphsHTML +
          "</div>" +
        "</div>";
    }

    fetchBtn.addEventListener("click", fetchBook);
    linkInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); fetchBook(); }
    });

    $$(".star-btn", starsPicker).forEach(function (btn) {
      btn.addEventListener("click", function () {
        reviewerRating = Number(btn.dataset.value);
        paintStars();
        renderPreview();
        persist();
      });
    });

    [titleInput, textInput].forEach(function (input) {
      input.addEventListener("input", function () {
        renderPreview();
        persist();
      });
    });

    if (draft) {
      if (currentBook) linkInput.value = currentBook.affiliate;
      if (typeof draft.title === "string") titleInput.value = draft.title;
      if (typeof draft.text === "string") textInput.value = draft.text;
    }
    paintStars();
    renderFetchedCard();
    renderPreview();
  }

  function initLogin() {
    const form = $("#login-form");
    if (!form) return;
    const errorEl = $("#login-error");
    const statusEl = $("#login-status");
    const retry = $("#login-retry");
    const submit = $("#login-submit");
    const next = new URLSearchParams(window.location.search).get("next");
    // Manter a validação do destino; calculá-lo uma vez para login e sessão existente.
    let target = "/admin/reviews/new.html";
    try {
      const u = new URL(next || target, location.origin);
      if (u.origin === location.origin && !/^\/login(\.html)?\/?$/.test(u.pathname)) target = u.href;
    } catch (e) {}

    let checking = false;
    let submitting = false;
    let redirected = false;
    function showForm() {
      form.hidden = false;
      submit.disabled = false;
    }
    async function verifySession() {
      if (checking || submitting || redirected) return;
      checking = true;
      form.hidden = true;
      submit.disabled = true;
      statusEl.hidden = false;
      statusEl.textContent = "Verificando sua sessão…";
      retry.hidden = true;
      errorEl.hidden = true;
      try {
        const estado = await window.LivrinhoComum.temSessao();
        if (estado === "logado") {
          redirected = true;
          location.replace(target);
          return;
        }
        if (estado === "visitante") {
          statusEl.hidden = true;
          showForm();
          return;
        }
        throw new Error("session check failed");
      } catch (_) {
        statusEl.textContent = "Não foi possível verificar sua sessão.";
        statusEl.hidden = false;
        retry.hidden = false;
        showForm();
      } finally {
        checking = false;
      }
    }

    $("#login-retry").addEventListener("click", verifySession);
    verifySession();
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (checking || submitting || redirected) return;
      submitting = true;
      submit.disabled = true;
      errorEl.hidden = true;
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: $("#login-pass").value })
        });
        if (res.status === 401) errorEl.textContent = "Usuário ou senha inválidos.";
        else if (res.status === 429) errorEl.textContent = "Muitas tentativas. Aguarde antes de tentar novamente.";
        else if (!res.ok) errorEl.textContent = "Não foi possível entrar. Tente novamente.";
        else {
          redirected = true;
          location.replace(target);
          return;
        }
        errorEl.hidden = false;
      } catch (_) {
        errorEl.textContent = "Não foi possível entrar. Tente novamente.";
        errorEl.hidden = false;
      } finally {
        submitting = false;
        if (!redirected) submit.disabled = false;
      }
    });
  }

  function initLogoutButton() {
    const btn = $("#logout-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      window.location.href = "/login.html";
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    initHome();
    initReview();
    initLogin();
    initLogoutButton();
  });
})();