/* Livrinho — /admin/reviews/new
 * Auth: POST /api/auth/login define cookie HttpOnly; escrita: POST /api/reviews.
 * Nenhuma credencial ou publicação direta no navegador. localStorage contém só rascunho.
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Constantes de contrato
  // ---------------------------------------------------------------------------
  const DRAFT_KEY = "livrinho:rascunho:v1";
  const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const MIN_TEXT = 200;
  const MAX_TITLE = 160;
  const MAX_TEXT = 20000;
  const MAX_LINK = 2048;
  const ASIN_RE = /^[A-Z0-9]{10}$/;
  const RLS_ADMIN_ROLE = "admin";
  const MODE = document.documentElement.dataset.mock === "true" ? "mock" : "live";

  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));

  // Estado de autenticação por rota: sem sessão -> login/401, nunca formulário.
  // O formulário vive em /admin/reviews/new.html, então o login precisa ser
  // absoluto (o path não pode ser "login.html" relativo).
  const ROUTE = { login: "/login.html" };

  // ---------------------------------------------------------------------------
  // Helpers de DOM / mensagens
  // ---------------------------------------------------------------------------
  function el(id) { return document.getElementById(id); }

  function show(id) { const n = el(id); if (n) n.hidden = false; return n; }
  function hide(id) { const n = el(id); if (n) n.hidden = true; return n; }

  function escapeHTML(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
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

  function setError(field, message) {
    // Os ids dos erros podem estar em camel case (error-affiliateLink) ou
    // hyphenated (error-book-author). Aceita os dois formatos.
    const box = el("error-" + field) || document.getElementById("error-" + field.replace(/[A-Z]/g, function (m) { return "-" + m.toLowerCase(); }));
    if (!box) return;
    if (message) {
      box.textContent = message;
      box.hidden = false;
      const input = document.querySelector('[name="' + field + '"]');
      if (input) {
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", "error-" + field);
      }
    } else {
      box.textContent = "";
      box.hidden = true;
      const input = document.querySelector('[name="' + field + '"]');
      if (input) {
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
      }
    }
  }

  function clearErrors() {
    $$(".field-error").forEach(function (node) {
      node.textContent = "";
      node.hidden = true;
    });
    $$('input[aria-invalid="true"], textarea[aria-invalid="true"]').forEach(function (n) {
      n.removeAttribute("aria-invalid");
    });
  }

  function alertBox(kind, message) {
    const box = el("form-alert");
    if (!box) return;
    box.className = "alert alert-" + kind;
    box.textContent = message;
    box.hidden = false;
  }

  function hideAlert() {
    const box = el("form-alert");
    if (box) {
      box.hidden = true;
      box.textContent = "";
    }
  }

  function statusEl(text) {
    const node = el("action-status");
    if (node) node.textContent = text || "";
  }

  function moneyBRL(value) {
    if (typeof value !== "number" || !isFinite(value)) return "—";
    return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function starsHTML(value) {
    const v = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
    let html = '<span class="stars" aria-label="' + v + ' de 5 estrelas">';
    for (let i = 1; i <= 5; i++) html += i <= v ? "★" : '<span class="off">★</span>';
    return html + "</span>";
  }

  // ---------------------------------------------------------------------------
  // Configuração (build-time). Nunca contém service_role.
  // ---------------------------------------------------------------------------
  function getConfig() {
  return window.__LIVRINHO_CONFIG__ || {};
}

  function isMockMode(config) {
    return config.mock === true || MODE === "mock";
  }

  // ---------------------------------------------------------------------------
  // Auth / autorização (Supabase Auth). Sem sessão -> login; sem papel admin -> 403.
  // ---------------------------------------------------------------------------
  let authClient = null;
  let session = null;
  let currentUser = null;
  let userRole = null;

  function supabaseUrl() {
    const config = window.__LIVRINHO_CONFIG__ || {};
    return config.url || (window.SUPABASE_URL) || "";
  }
  function supabaseAnonKey() {
    const config = window.__LIVRINHO_CONFIG__ || {};
    return config.anonKey || (window.SUPABASE_ANON_KEY) || "";
  }

  // Configuração do app (chaves públicas opcionais não são usadas para autenticação).
  function fetchSession() {
    if (!authClient) return Promise.resolve(null);
    return authClient.auth.getSession().then(function (res) {
      session = res && res.data ? res.data.session : null;
      currentUser = session ? session.user : null;
      return session;
    }, function () {
      session = null;
      currentUser = null;
      return null;
    });
  }

  async function fetchRole() {
    if (!authClient || !currentUser) return null;
    const { data, error } = await authClient.from("admin_users").select("role").eq("user_id", currentUser.id).maybeSingle();
    if (error || !data) return null;
    return data.role || null;
  }

  async function loadAuthState() {
    try {
      const res = await fetch("/api/auth/session", { credentials: "include" });
      // 503/502: backend fora do ar, não autenticação. Marcar "anonymous"
      // aqui jogaria o usuário no login sem motivo.
      if (res.status === 503 || res.status === 502) return "error";
      if (res.ok) return "ok";
      if (res.status === 401) return "anonymous";
      return "error";
    } catch (e) {
      return "error";
    }
  }

  async function doLogout() {
    const btn = el("logout-btn");
    if (btn) btn.addEventListener("click", async function () {
      try { if (authClient) await authClient.auth.signOut({ scope: "local" }); } catch (e) { /* ignore */ }
      session = null;
      currentUser = null;
      userRole = null;
      clearDraft();
      window.location.href = ROUTE.login + "?next=" + encodeURIComponent(location.pathname + location.search);
    });
  }

  // ---------------------------------------------------------------------------
  // Rascunho em localStorage (só formulário; TTL; sem token/PII)
  // ---------------------------------------------------------------------------
  function readDraft() {
    let raw = null;
    try { raw = localStorage.getItem(DRAFT_KEY); } catch (e) { return null; }
    if (!raw) return null;
    let data;
    try { data = JSON.parse(raw); } catch (e) { clearDraft(); return null; }
    if (!data || data.v !== 1) { clearDraft(); return null; }
    if (!data.savedAt || (Date.now() - data.savedAt) > DRAFT_TTL_MS) { clearDraft(); return null; }
    if (data.token || data.password) { clearDraft(); return null; }
    return data;
  }

  function writeDraft(state) {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        v: 1,
        savedAt: Date.now(),
        affiliateLink: state.affiliateLink || "",
        reviewerRating: Number(state.reviewerRating) || 0,
        bookTitle: state.bookTitle || "",
        bookAuthor: state.bookAuthor || "",
        bookYear: state.bookYear || "",
        bookISBN: state.bookISBN || "",
        bookGenre: state.bookGenre || "",
        bookCover: state.bookCover || "",
        reviewTitle: state.reviewTitle || "",
        reviewText: state.reviewText || ""
      }));
      return true;
    } catch (e) { return false; }
  }

  function clearDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
  }

  function restoreDraft() {
    const draft = readDraft();
    if (!draft) return false;
    const link = el("affiliate-link");
    if (link) link.value = draft.affiliateLink || "";
    setRating(draft.reviewerRating || 0);
    const bt = el("book-title");
    if (bt) bt.value = draft.bookTitle || "";
    const ba = el("book-author");
    if (ba) ba.value = draft.bookAuthor || "";
    const by = el("book-year");
    if (by) by.value = draft.bookYear || "";
    const bi = el("book-isbn");
    if (bi) bi.value = draft.bookISBN || "";
    const bg = el("book-genre");
    if (bg) bg.value = draft.bookGenre || "";
    const bc = el("book-cover");
    if (bc) bc.value = draft.bookCover || "";
    const rt = el("review-title");
    if (rt) rt.value = draft.reviewTitle || "";
    const tx = el("review-text");
    if (tx) tx.value = draft.reviewText || "";
    return true;
  }

  // ---------------------------------------------------------------------------
  // Validação (cliente = feedback; servidor = verdade). Retorna erros por campo.
  // ---------------------------------------------------------------------------
  function readForm() {
    return {
      affiliateLink: (el("affiliate-link").value || "").trim(),
      reviewerRating: Number(el("reviewer-rating").value) || 0,
      bookTitle: (el("book-title").value || "").trim(),
      bookAuthor: (el("book-author").value || "").trim(),
      bookYear: (el("book-year").value || "").trim(),
      bookISBN: (el("book-isbn").value || "").trim(),
      bookGenre: (el("book-genre").value || "").trim(),
      bookCover: (el("book-cover").value || "").trim(),
      reviewTitle: (el("review-title").value || "").trim(),
      reviewText: (el("review-text").value || "").trim()
    };
  }

  function slugify(title) {
    return String(title || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 120)
      .replace(/-+$/g, "");
  }

  function validate(input) {
    const errors = {};
    if (!input.affiliateLink) {
      errors.affiliateLink = "Informe o link afiliado da Amazon.";
    } else if (input.affiliateLink.length > MAX_LINK) {
      errors.affiliateLink = "O link é longo demais (máx. 2048 caracteres).";
    } else if (!/^https?:\/\//i.test(input.affiliateLink)) {
      errors.affiliateLink = "Use uma URL começando com http:// ou https://.";
    } else if (!/amazon\.(com|br|de|co\.uk|com\.mx|com\.ar|\.com\.br)/i.test(input.affiliateLink) && !/tag=/i.test(input.affiliateLink)) {
      errors.affiliateLink = "Precisa ser um link da Amazon (ou conter a tag de afiliado).";
    } else if (!/tag=/i.test(input.affiliateLink)) {
      errors.affiliateLink = "O link precisa conter a tag de afiliado (parâmetro tag=).";
    }

    if (!Number.isFinite(input.reviewerRating) || input.reviewerRating < 0 || input.reviewerRating > 5) {
      errors.reviewerRating = "A nota deve ser um número de 0 a 5.";
    } else if (input.reviewerRating === 0) {
      errors.reviewerRating = "Informe a nota do revisor (0 = sem nota não é publicável).";
    }

    if (!input.bookTitle) errors.bookTitle = "Informe o título do livro.";
    else if (input.bookTitle.length > 300) errors.bookTitle = "Título de livro longo demais (máx. 300).";

    if (!input.reviewTitle) errors.reviewTitle = "Informe o título do review.";
    else if (input.reviewTitle.length > MAX_TITLE) errors.reviewTitle = "Título longo demais (máx. 160 caracteres).";

        // New: mandatory book metadata fields per Patrick's request
    if (!input.bookAuthor) errors.bookAuthor = "Informe o autor do livro.";
    else if (input.bookAuthor.length > 300) errors.bookAuthor = "Nome do autor longo demais (máx. 300).";

    if (!input.bookYear) errors.bookYear = "Informe o ano de publicação.";
    else if (input.bookYear < 1450 || input.bookYear > 2100) errors.bookYear = "Ano inválido (deve estar entre 1450 e 2100).";

    if (!input.bookISBN) errors.bookISBN = "Informe o ISBN do livro.";
    else {
      const limpo = String(input.bookISBN).replace(/-/g, "").replace(/\s/g, "").toUpperCase();
      if (!/^\d{9}[\dX]$|^\d{13}$/.test(limpo)) {
        errors.bookISBN = "ISBN inválido: deve ter 10 ou 13 dígitos.";
      }
    }

    if (!input.bookGenre) errors.bookGenre = "Informe o gênero do livro.";
    else if (input.bookGenre.length > 100) errors.bookGenre = "Gênero longo demais (máx. 100 caracteres).";

    // Capa: obrigatória no submit, mas a URL pode vir da extração do link.
    const cover = input.bookCover || productCover();
    if (!cover) {
      errors.bookCover = "Informe a URL da capa ou busque os dados do link afiliado.";
    } else if (!/^https:\/\//i.test(cover)) {
      errors.bookCover = "A URL da capa deve começar com https://.";
    } else if (cover.length > 2048) {
      errors.bookCover = "URL da capa longo demais (máx. 2048).";
    }

    if (!input.reviewText) errors.reviewText = "Escreva o texto da review.";
    else if (input.reviewText.length < MIN_TEXT) errors.reviewText = "Texto muito curto: mínimo " + MIN_TEXT + " caracteres (atual: " + input.reviewText.length + ").";
    else if (input.reviewText.length > MAX_TEXT) errors.reviewText = "Texto longo demais (máx. 20000 caracteres).";

    return errors;
  }

  function applyErrors(errors) {
    clearErrors();
    const order = ["affiliateLink", "reviewerRating", "bookTitle", "bookAuthor", "bookYear", "bookISBN", "bookGenre", "bookCover", "reviewTitle", "reviewText"];
    let first = null;
    order.forEach(function (field) {
      if (errors[field]) {
        setError(field, errors[field]);
        if (!first) first = field;
      }
    });
    if (first) {
      const node = document.querySelector('[name="' + first + '"]');
      if (node && node.focus) node.focus();
    }
    return Object.keys(errors).length > 0;
  }

  // ---------------------------------------------------------------------------
  // Preview / slug
  // ---------------------------------------------------------------------------
  function updatePreview() {
    const data = readForm();
    const slug = slugify(data.reviewTitle);
    const slugEl = el("slug-preview");
    if (slugEl) slugEl.textContent = slug || "—";

    const preview = el("preview");
    if (!preview) return;

    const hasBook = !!(data.bookTitle || data.affiliateLink);
    if (!hasBook) {
      preview.innerHTML = '<p class="field-hint">Preencha o link afiliado ou o título do livro para ver a pré-visualização.</p>';
      return;
    }

    // Mesma disposição de review.html: capa e dados à esquerda, texto à direita.
    const product = lookup && lookup.status === "verified" && lookup.product ? lookup.product : null;
    const affiliateUrl = product ? safeHttpUrl(product.affiliate_url || product.affiliateUrl) : "";
    const hasPrice = !!product && product.current_price != null;
    const hasDiscount = hasPrice && product.previous_price != null && product.current_price < product.previous_price - 0.005;
    const discountPct = hasDiscount ? Math.round((1 - product.current_price / product.previous_price) * 100) : 0;
    const paragraphs = (data.reviewText || "O texto do review aparece aqui.").split(/\n{2,}/);
    // Capa efetiva: override manual tem prioridade sobre a extraída.
    const coverUrl = (data.bookCover || "").trim() || (product && product.image_url) || "";

    const html = [
      '<article class="mini-review">',
      '<div class="cover-wrap">',
      '<span class="cover-fallback" aria-hidden="true">' + escapeHTML(initials(data.bookTitle)) + "</span>",
      (coverUrl
        ? '<img class="cover" src="' + escapeHTML(coverUrl) + '" alt="Capa de ' + escapeHTML(data.bookTitle || (product && product.name) || "livro") + '" onerror="this.closest(\'.cover-wrap\').classList.add(\'img-erro\')">'
        : ""),
      "</div>",
      '<div class="mini-info">',
      '<div class="mini-score">',
      '<span class="big-score">' + data.reviewerRating + "/5</span>",
      starsHTML(data.reviewerRating),
      '<span class="score-label">Nota do revisor</span>',
      "</div>",
      (hasPrice
        ? '<div class="mini-price">' +
            (hasDiscount ? '<span class="price-original">' + moneyBRL(product.previous_price) + "</span>" : "") +
            '<span class="price-current">' + moneyBRL(product.current_price) + "</span>" +
            (hasDiscount ? '<span class="discount-badge">' + discountPct + "% OFF</span>" : "") +
          "</div>"
        : ""),
      (affiliateUrl
        ? '<a class="btn btn-primary btn-sm" href="' + escapeHTML(affiliateUrl) + '" target="_blank" rel="sponsored nofollow noopener">Comprar na Amazon</a>'
        : ""),
      "</div>",
      '<div class="mini-review-text">',
      "<h3>" + escapeHTML(data.reviewTitle || "Sem título") + "</h3>",
      paragraphs.map(function (p) { return "<p>" + escapeHTML(p) + "</p>"; }).join(""),
      "</div>",
      "</article>"
    ].join("");
    preview.innerHTML = html;
  }

  function initials(title) {
    return String(title || "?").split(/\s+/).filter(Boolean).slice(0, 2)
      .map(function (w) { return w.charAt(0).toUpperCase(); }).join("") || "?";
  }

  function setRating(value) {
    const v = Math.max(0, Math.min(5, Number(value) || 0));
    el("reviewer-rating").value = String(v);
    $$("#stars-picker .star-btn").forEach(function (btn) {
      btn.classList.toggle("on", Number(btn.dataset.value) <= v && v > 0);
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.value) <= v && v > 0));
    });
  }

  function attachStars() {
    const picker = el("stars-picker");
    if (!picker) return;
    picker.addEventListener("click", function (e) {
      const btn = e.target.closest(".star-btn");
      if (!btn) return;
      setRating(Number(btn.dataset.value));
      scheduleDraftSave();
    });
  }

  // ---------------------------------------------------------------------------
  // Busca de livro (Creators API real, fallback mock)
  // ---------------------------------------------------------------------------
  let lookup = null;
  let extractCoverBefore = "";
  let lastExtractedLink = "";

  async function extractBook(link) {
    link = String(link || "").trim();
    // Se o link mudou em relação à última extração, descarta extração e capa
    // antigas: não devemos juntar dados de dois livros.
    if (link !== lastExtractedLink) {
      lastExtractedLink = link;
      const coverInput = el("book-cover");
      const previousExtracted = extractCoverBefore;
      extractCoverBefore = "";
      lookup = null;
      // só limpa a capa se ela ainda veio da extração anterior
      if (coverInput && coverInput.value && coverInput.value === previousExtracted) coverInput.value = "";
    }
    const status = el("fetch-status");
    const btn = el("fetch-book");
    if (status) { status.textContent = "Consultando o livro..."; status.setAttribute("role", "status"); }
    if (btn) btn.disabled = true;
    hideAlert();

    if (!link) {
      lookup = { status: "failed", reason: "Cole o link completo com a tag de afiliado antes de buscar." };
      if (status) status.textContent = "Falha: informe um link afiliado completo.";
      if (btn) btn.disabled = false;
      renderLookup();
      return;
    }

    let res;
    try {
      res = await fetch("/api/affiliate/extract", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link })
      });
    } catch (e) {
      if (status) status.textContent = "Falha de rede ao consultar o livro.";
      lookup = { status: "failed", reason: "Não foi possível conectar ao serviço de extração." };
      if (btn) btn.disabled = false;
      renderLookup();
      return;
    }

    let data;
    try { data = await res.json(); } catch (e) { data = null; }

    if (res.status === 501 || res.status === 404) {
      lookup = { status: "failed", reason: (data && data.detail) || "Extração automática indisponível." };
      if (status) status.textContent = "Falha: não foi possível extrair os dados deste link.";
      if (btn) btn.disabled = false;
      renderLookup();
      return;
    }

    if (!res.ok) {
      lookup = { status: "failed", reason: (data && (data.detail || data.error)) || "Não foi possível carregar o livro (" + res.status + ")." };
      if (status) status.textContent = "Falha: não foi possível extrair os dados deste link.";
      if (btn) btn.disabled = false;
      renderLookup();
      return;
    }

    if (btn) btn.disabled = false;
    if (!data || !data.status) {
      lookup = { status: "failed", reason: "A resposta da extração não é válida." };
      if (status) status.textContent = "Falha: não foi possível extrair os dados deste link.";
      renderLookup();
      return;
    }
    if (data.status !== "verified" || !data.product) {
      lookup = data;
      if (status) status.textContent = data.status === "pending"
        ? "Pendente: a configuração ou o link ainda não foi confirmado."
        : data.status === "no_offer"
          ? "Nenhuma oferta disponível para este link."
          : "Falha: não foi possível extrair os dados deste link.";
      renderLookup();
      return;
    }
    lookup = data;
    if (status) status.textContent = "Dados verificados pela API.";
    // Auto-preenchimento: a capa extraída vai para o campo obrigatório.
    // Se o usuário já tinha sobrescrito com outra URL e não re-extraiu, o valor
    // dele é preservado; ao re-extrair, a nova capa passa a ser a fonte.
    const coverInput = el("book-cover");
    const extracted = (data.product && data.product.image_url) || "";
    if (coverInput && extracted) {
      const current = (coverInput.value || "").trim();
      const extractedBefore = extractCoverBefore; // capa da extração anterior, se houver
      if (!current || current === extracted || current === extractedBefore) {
        coverInput.value = extracted;
      }
    }
    extractCoverBefore = extracted;
    renderLookup();
  }


  function renderLookup() {
    renderLookupCard();
    updatePreview();
  }

  function renderLookupCard() {
    const card = el("fetched-book-card");
    const publishBtn = el("publish-btn");
    if (publishBtn) publishBtn.disabled = !(lookup && lookup.status === "verified" && lookup.product);
    if (!card) return;
    if (!lookup) { card.hidden = true; card.innerHTML = ""; return; }
    card.hidden = false;

    if (lookup.status !== "verified" || !lookup.product) {
      const stateLabels = {
        pending: "Pendente",
        no_offer: "Nenhuma oferta",
        failed: "Falha na extração"
      };
      const stateLabel = stateLabels[lookup.status] || "Falha na extração";
      card.innerHTML = '<div class="lookup-card lookup-' + escapeHTML(lookup.status || "failed") + '">' +
        '<strong>' + escapeHTML(stateLabel) + '</strong>' +
        '<span class="field-hint">' + escapeHTML(lookup.reason || "A publicação não está disponível.") + '</span>' +
        '</div>';
      return;
    }

    const p = lookup.product;
    const title = el("book-title");
    if (title && !title.value) title.value = p.name || "";
    const current = (p.current_price != null) ? moneyBRL(p.current_price) : "—";
    const previous = (p.previous_price != null) ? moneyBRL(p.previous_price) : null;
    const affiliateUrl = safeHttpUrl(p.affiliate_url || p.affiliateUrl);
    card.innerHTML =
      '<div class="lookup-card">' +
        (p.image_url ? '<img class="lookup-cover" src="' + escapeHTML(p.image_url) + '" alt="Capa de ' + escapeHTML(p.name || "livro") + '">' : '<div class="lookup-cover lookup-cover-placeholder" aria-hidden="true"></div>') +
        '<div><strong>' + escapeHTML(p.name || "—") + '</strong>' +
        '<span class="field-hint">ASIN: ' + escapeHTML(p.asin || lookup.asin || "—") + '</span>' +
        '<span class="field-hint">Preço atual: ' + escapeHTML(current) + '</span>' +
        (previous ? '<span class="field-hint">Preço anterior: ' + escapeHTML(previous) + '</span>' : '') +
        (p.discount_pct != null ? '<span class="field-hint">Desconto: ' + escapeHTML(p.discount_pct) + '%</span>' : '') +
        (affiliateUrl ? '<a class="btn btn-primary btn-sm" href="' + escapeHTML(affiliateUrl) + '" target="_blank" rel="sponsored nofollow noopener">Comprar na Amazon</a>' : '') +
        '</div></div>';
  }

  // ---------------------------------------------------------------------------
  // Submit / persistência (Supabase direto sob RLS; mock em ambiente de teste)
  // ---------------------------------------------------------------------------
  let currentRow = null;

  function productCover() {
    // Capa extraída do link afiliado, quando a extração está verificada.
    const p = lookup && lookup.status === "verified" && lookup.product ? lookup.product : null;
    return (p && (p.image_url || p.cover_url || "")) || "";
  }

  function buildPayload(input) {
    const slug = slugify(input.reviewTitle);
    return {
      title: input.reviewTitle,
      book_title: input.bookTitle,
      review_title: input.reviewTitle,
      review_body: input.reviewText,
      text: input.reviewText,
      reviewer_rating: input.reviewerRating,
      affiliate_url: input.affiliateLink,
      asin: (lookup && lookup.asin) || null,
      source: (lookup && lookup.source) || "manual",
      status: "draft",
      slug: slug,
      book_author: input.bookAuthor || null,
      // book_year é int no contrato (ReviewCreate.book_year: int). Envia número
      // quando o valor é numérico; senão deixa o backend recusar com 422.
      book_year: (input.bookYear !== "" && input.bookYear != null && Number.isFinite(Number(input.bookYear)))
        ? Number(input.bookYear)
        : null,
      book_isbn: input.bookISBN || null,
      book_genre: input.bookGenre || null,
      // Contrato: o backend ReviewCreate aceita image_url (capa por URL https).
      // book_cover não existe no contrato — nunca enviar esse nome.
      image_url: (input.bookCover || (productCover() || "")).trim() || null
    };
  }

  async function persist(payload, mode) {
    if (!authClient || !supabaseUrl() || !supabaseAnonKey()) {
      // O rascunho continua local; publicação exige o endpoint autenticado.
    }
    const row = Object.assign({}, payload, {
      created_at: new Date().toISOString()
    });
    const res = await fetch("/api/reviews", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(row)
    });
    const data = await res.json().catch(function () { return null; });
    if (!res.ok) return { ok: false, message: (data && data.detail) || "Não foi possível publicar." };
    return { ok: true, data: data };
  }

  function friendlySupabaseError(error) {
    const msg = String((error && error.message) || "").toLowerCase();
    if (msg.indexOf("row-level security") >= 0 || msg.indexOf("permission denied") >= 0 || msg.indexOf("not authorized") >= 0) {
      return "Sem permissão para gravar (RLS). Confirme que sua conta tem o papel admin.";
    }
    if (msg.indexOf("duplicate key") >= 0 || msg.indexOf("unique") >= 0) {
      return "Já existe um review com esse slug. Mude o título do review.";
    }
    if (msg.indexOf("not_null") >= 0 || msg.indexOf("violates") >= 0) {
      return "Um campo obrigatório está inválido. Confira o formulário.";
    }
    return "Não foi possível salvar. Tente novamente.";
  }

  async function onSubmit(action) {
    hideAlert();
    clearErrors();
    const input = readForm();
    const errors = validate(input);
    const isPublish = action === "publish";
    if (isPublish && !(lookup && lookup.status === "verified" && lookup.product)) {
      alertBox("error", "A publicação só é permitida com dados verificados pela API.");
      return;
    }
    if (applyErrors(errors)) {
      alertBox("error", "Corrija os campos destacados. Nada foi salvo.");
      return;
    }

    const payload = buildPayload(input);
    if (isPublish && !payload.affiliate_url) {
      statusEl("Falta o link de afiliado: publicar exige o link de compra com a tag do usuário.");
      alertBox("error", "Falta o link de afiliado: publicar exige o link de compra com a tag do usuário.");
      return;
    }
    if (action === "save") {
      statusEl("Rascunho salvo somente neste navegador.");
      return;
    }
    if (isPublish) payload.status = "published";

    const submitBtn = el("submit-btn");
    const publishBtn = el("publish-btn");
    if (submitBtn) submitBtn.disabled = true;
    if (publishBtn) publishBtn.disabled = true;
    statusEl("Salvando...");

    // modo mock só por configuração explícita (build) — nunca em produção
    const config = window.__LIVRINHO_CONFIG__ || {};
    const mode = isMockMode(config) ? "mock" : "live";
    const result = await persist(payload, mode);

    if (!result.ok) {
      statusEl("");
      alertBox("error", result.message || "Erro ao salvar.");
      if (submitBtn) submitBtn.disabled = false;
      if (publishBtn) publishBtn.disabled = false;
      return;
    }

    // Sucesso: rascunho do formulário é limpo (publicou ou salvou).
    if (action === "save") clearDraft();
    else clearDraft();

    currentRow = result.data;
    showSuccess(result.data, input, mode);
    statusEl("");
    if (submitBtn) submitBtn.disabled = false;
    if (publishBtn) publishBtn.disabled = false;
  }

  function showSuccess(row, input, mode) {
    const form = el("editor-form");
    if (form) form.hidden = true;
    const success = el("success-panel");
    if (success) success.hidden = false;
    const summary = el("success-summary");
    if (summary) {
      summary.textContent = "Slug " + (row.slug || "—") + " · status " + (row.status || "draft") +
        (mode === "mock" ? " · ambiente de teste (mock)" : "");
    }
    const details = el("success-details");
    if (details) {
      const rows = [
        ["Slug", row.slug || "—"],
        ["ID", row.id || "—"],
        ["Status", row.status || "draft"],
        ["Título do review", input.reviewTitle || "—"],
        ["Livro", input.bookTitle || "—"],
        ["Nota do revisor", String(input.reviewerRating)],
        ["Fonte da extração", (lookup && lookup.source) || "manual"],
        ["Link afiliado", input.affiliateLink || "—"]
      ];
      details.innerHTML = "<dl class='kv'>" + rows.map(function (r) {
        return "<dt>" + escapeHTML(r[0]) + "</dt><dd>" + escapeHTML(r[1]) + "</dd>";
      }).join("") + "</dl>";
    }
    const publishBtn = el("publish-btn");
    if (publishBtn) publishBtn.disabled = false;
    const submitBtn = el("submit-btn");
    if (submitBtn) submitBtn.disabled = false;
  }

  function attachForm() {
    const form = el("review-form");
    if (!form) return;

    // Submit real do formulário: o botão é type="submit", então o navegador
    // tentaria um GET/POST nativo e recarregaria a página. Capturamos e
    // preventDefault para sempre rodar o fluxo JS (validação + persist).
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      onSubmit("save");
    });

    form.addEventListener("input", function (event) {
      if (event.target && event.target.id === "affiliate-link") {
        lookup = null;
        renderLookup();
      }
      scheduleDraftSave();
      updatePreview();
    });
    form.addEventListener("change", function () {
      scheduleDraftSave();
      updatePreview();
    });

    $$("#stars-picker .star-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setRating(Number(btn.dataset.value));
        scheduleDraftSave();
        updatePreview();
      });
    });

    const linkInput = el("affiliate-link");
    if (linkInput) {
      linkInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          extractBook(linkInput.value);
        }
      });
    }

    const fetchBtn = el("fetch-book");
    if (fetchBtn) fetchBtn.addEventListener("click", function () { extractBook(el("affiliate-link").value); });

    const submitBtn = el("submit-btn");
    if (submitBtn) submitBtn.addEventListener("click", function () { onSubmit("save"); });

    const publishBtn = el("publish-btn");
    if (publishBtn) publishBtn.addEventListener("click", function () { onSubmit("publish"); });

    const resetBtn = el("reset-form");
    if (resetBtn) resetBtn.addEventListener("click", function () {
      if (!window.confirm("Limpar o formulário e descartar o rascunho do navegador?")) return;
      form.reset();
      setRating(0);
      lookup = null;
      lastExtractedLink = "";
      extractCoverBefore = "";
      clearErrors();
      hideAlert();
      clearDraft();
      const card = el("fetched-book-card");
      if (card) { card.hidden = true; card.innerHTML = ""; }
      const status = el("fetch-status");
      if (status) status.textContent = "Cole o link afiliado e busque capa, título, autor, ASIN e preço.";
      updatePreview();
      statusEl("");
    });

    const newBtn = el("new-review-btn");
    if (newBtn) newBtn.addEventListener("click", function () {
      location.reload();
    });

    const discardBtn = el("draft-discard");
    if (discardBtn) discardBtn.addEventListener("click", function () {
      clearDraft();
      const banner = el("draft-banner");
      if (banner) banner.hidden = true;
      form.reset();
      setRating(0);
      updatePreview();
      statusEl("Rascunho descartado.");
    });
  }

  let draftTimer = null;
  function scheduleDraftSave() {
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(function () {
      const input = readForm();
      writeDraft(input);
      const banner = el("draft-banner");
      if (banner) banner.hidden = false;
      const meta = el("draft-meta");
      if (meta) meta.textContent = " Salvo no navegador em " + new Date().toLocaleTimeString("pt-BR") + ".";
    }, 400);
  }

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  async function init() {
    const form = el("editor-form");
    const unauth = el("state-unauthenticated");
    const forbidden = el("state-forbidden");
    const errorBox = el("state-error");
    // Em produção a sessão vem exclusivamente do cookie HttpOnly.

    attachStars();
    attachForm();
    doLogout();

    const config = window.__LIVRINHO_CONFIG__ || {};

    // Validação de campos em tempo real (sem salvar).
    const fields = ["affiliate-link", "reviewer-rating", "book-title", "book-author", "book-year", "book-isbn", "book-genre", "book-cover", "review-title", "review-text"];
    fields.forEach(function (id) {
      const node = el(id);
      if (!node) return;
      node.addEventListener("blur", function () {
        const errors = validate(readForm());
        const map = {
          "affiliate-link": "affiliateLink", "reviewer-rating": "reviewerRating",
          "book-title": "bookTitle", "book-author": "bookAuthor",
          "book-year": "bookYear", "book-isbn": "bookISBN", "book-genre": "bookGenre",
          "book-cover": "bookCover", "review-title": "reviewTitle", "review-text": "reviewText"
        };
        const key = map[id];
        if (key && errors[key]) setError(key, errors[key]);
        else if (key) setError(key, null);
      });
    });

    let sessionCheckPending = false;
    async function checkSession() {
      if (sessionCheckPending) return;
      sessionCheckPending = true;
      const retry = el("retry-load");
      if (retry) retry.disabled = true;
      try {
        const auth = await loadAuthState();
        if (auth === "anonymous") {
          if (form) form.hidden = true;
          show("state-unauthenticated");
          document.documentElement.setAttribute("data-auth", "anonymous");
          const err = el("state-unauthenticated-error");
          if (err) err.textContent = "Sessão expirada ou inexistente. Entre com uma conta admin.";
          location.replace(ROUTE.login + "?next=" + encodeURIComponent(location.pathname + location.search));
          return;
        }
        if (auth === "forbidden") {
          if (form) form.hidden = true;
          show("state-forbidden");
          const err = el("state-forbidden-error");
          if (err) err.textContent = "Sua conta não possui o papel admin no Supabase.";
          return;
        }
        if (auth === "error") {
          if (form) form.hidden = true;
          show("state-error");
          const txt = el("state-error-text");
          if (txt) txt.textContent = "Falha ao verificar a sessão. Tente novamente.";
          return;
        }

        if (form) form.hidden = false;
        hide("state-error");
        const restored = restoreDraft();
        if (restored) {
          const banner = el("draft-banner");
          if (banner) banner.hidden = false;
          const meta = el("draft-meta");
          if (meta) meta.textContent = "Rascunho restaurado.";
        }
        updatePreview();
      } finally {
        sessionCheckPending = false;
        if (retry) retry.disabled = false;
      }
    }
    const retry = el("retry-load");
    if (retry) retry.addEventListener("click", checkSession);
    await checkSession();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();