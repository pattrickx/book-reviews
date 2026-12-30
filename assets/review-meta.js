/* Livrinho — renderer compartilhado dos metadados que a API opcionalmente manda.
 *
 * Fonte: GET /api/reviews (items[]) e GET /api/reviews/{slug} (um item).
 * Campos de metadado (image_url, price_current, price_previous, discount_pct,
 * author_name) e reviewer_rating são opcionais: ausente ou null => nada é
 * renderizado (o bloco fica oculto) ou texto neutro. NUNCA 0.0/5 nem
 * "0 avaliações" — 0 é valor real de reviewer_rating e também não é inventado.
 *
 /*
 * author_name é autor da REVIEW (authors.name), não o autor do livro: os nomes
 * são campos distintos e nenhum é fallback do outro. A nota/avaliações da Amazon
 * também não vêm no payload do review.
 */
(function (root) {
  "use strict";

  function moneyBRL(value) {
    return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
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

  // Bloco neutro: aparece quando o campo existe, mas não há dado a mostrar.
  function neutralText(label, hint) {
    return '<p class="meta-neutral"><span>' + escapeHTML(label) + "</span>" +
      (hint ? ' <small>' + escapeHTML(hint) + "</small>" : "") + "</p>";
  }

  /**
   * Converte uma linha da API no formato interno. Valores ausentes/nulos viram
   * null — nunca 0, nunca string vazia, nunca "N/A".
   */
  function normalizeReview(row) {
    if (!row || typeof row !== "object") return null;
    const priceCurrent = numberOrNull(row.price_current);
    const pricePrevious = numberOrNull(row.price_previous);
    // price_original só existe como price_previous; com preço atual, a comparação
    // só vale se a anterior for maior. Sem anterior não há desconto a calcular.
    const priceOriginal = priceCurrent != null && pricePrevious != null && pricePrevious > priceCurrent ? pricePrevious : priceCurrent;
    const affiliate = typeof row.affiliate_url === "string" ? row.affiliate_url.trim() : "";
    const title = textOrNull(row.book_title) || textOrNull(row.title) || "";
    return {
      slug: row.slug != null ? String(row.slug) : "",
      title: title,
      // Dois autores diferentes: book_author é do LIVRO, author_name é quem
      // escreveu a review. Não são trocáveis.
      bookAuthor: textOrNull(row.book_author) || "",
      author: textOrNull(row.author_name) || "",
      cover: textOrNull(row.image_url) || textOrNull(row.cover_url) || "",
      initials: title ? title.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join("") : "??",
      reviewerRating: numberOrNull(row.reviewer_rating),
      bookYear: numberOrNull(row.book_year),
      bookIsbn: textOrNull(row.book_isbn),
      bookGenre: textOrNull(row.book_genre),
      amazonRating: numberOrNull(row.amazon_rating),
      amazonRatings: numberOrNull(row.amazon_ratings),
      priceOriginal: priceOriginal,
      priceCurrent: priceCurrent,
      pricePrevious: pricePrevious,
      discountPct: numberOrNull(row.discount_pct),
      reviewTitle: textOrNull(row.review_title) || title,
      reviewText: textOrNull(row.review_body) || "",
      createdAt: textOrNull(row.created_at) || "",
      status: row.status != null ? String(row.status) : "",
      published: row.status === "published",
      affiliate_url: /^https?:\/\//i.test(affiliate) ? affiliate : ""
    };
  }

  // Qtdade de estrelas sem inventar nota: nota null => 0 estrelas com rótulo
  // neutro, em vez de "0.0/5" explicando uma avaliação que não existe.
  function ratingBlock(reviewerRating, caption) {
    if (reviewerRating == null) return neutralText(caption || "Nota do revisor", "Ainda não há nota publicada para este livro.");
    return '<span class="big-score">' + reviewerRating.toFixed(1) + "/5</span>" +
      starsHTML(reviewerRating) +
      '<span class="score-caption">' + escapeHTML(caption || "Nota do revisor") + "</span>";
  }

  /**
   * Bloco de preço. Só renderiza se houver price_current.
   * discount_pct da API tem prioridade; sem ele calcula de price_previous.
   * price_current == 0 é valor real e entra.
   */
  function priceBlock(book) {
    if (book.priceCurrent == null) return "";
    const apiDiscount = book.discountPct != null ? book.discountPct : null;
    let pct = null;
    if (apiDiscount != null && apiDiscount > 0) pct = apiDiscount;
    else if (book.pricePrevious != null && book.pricePrevious > book.priceCurrent) {
      pct = Math.round((1 - book.priceCurrent / book.pricePrevious) * 100);
    }
    const hasDiscount = pct != null && pct > 0 && book.priceCurrent < book.priceOriginal - 0.005;
    const rows = hasDiscount
      ? '<div class="price-row">' +
          '<span class="price-original">' + moneyBRL(book.priceOriginal) + "</span>" +
          '<span class="price-current">' + moneyBRL(book.priceCurrent) + "</span>" +
          '<span class="discount-badge">' + pct + "% OFF</span>" +
        "</div>" +
        '<p class="price-note">Preço com desconto no momento. Clique para ver o link de afiliado.</p>'
      : '<div class="price-row"><span class="price-current">' + moneyBRL(book.priceCurrent) + "</span></div>" +
        '<p class="price-note">Sem desconto no momento.</p>';
    return rows;
  }

  function bookCard(book, opts) {
    const external = !!book.affiliate_url;
    const href = external ? book.affiliate_url : "review.html?book=" + encodeURIComponent(book.slug);
    const attrs = external ? ' target="_blank" rel="sponsored nofollow noopener"' : "";
    const author = book.author
      ? '<p class="author">Resenha por ' + escapeHTML(book.author) + '</p>'
      : '<p class="author author-neutral">Autor da review não informado</p>';
    const bookAuthorLine = book.bookAuthor
      ? '<p class="author-book">Autor do livro: ' + escapeHTML(book.bookAuthor) + '</p>'
      : '<p class="author-book author-neutral">Autor do livro não informado</p>';
    const rating = book.reviewerRating == null
      ? '<span class="rating-meta meta-neutral">Nota do revisor não informada</span>'
      : starsHTML(book.reviewerRating) +
        '<span class="rating-meta">' + book.reviewerRating.toFixed(1) + "/5</span>";
    const amazon = book.amazonRating != null && book.amazonRatings != null
      ? '<span class="rating-meta">' + book.amazonRating.toFixed(1) + " na Amazon</span>"
      : "";
    const price = book.priceCurrent != null
      ? '<span class="rating-meta price-meta">' + moneyBRL(book.priceCurrent) + "</span>"
      : "";
    const cover = book.cover
      ? '<img class="cover" src="' + escapeHTML(book.cover) + '" alt="Capa de ' + escapeHTML(book.title || "livro") + '" loading="lazy">'
      : '<span class="cover-fallback" aria-hidden="true">' + escapeHTML(book.initials) + "</span>";
    return (
      '<a class="book-card" href="' + escapeHTML(href) + '"' + attrs + ">" +
        '<div class="cover-wrap">' + cover + "</div>" +
        '<div class="book-card-body">' +
          "<h3>" + escapeHTML(book.title || "Sem título") + "</h3>" +
          bookAuthorLine +
          author +
          '<div class="rating-row">' + rating + amazon + "</div>" +
          (price ? '<p class="price-meta">' + price + "</p>" : "") +
          '<span class="ver-mais">Ver review →</span>' +
        "</div>" +
      "</a>"
    );
  }

  function hasDiscountPct(book) {
    if (book.discountPct != null && book.discountPct > 0) return Math.round(book.discountPct);
    if (book.pricePrevious != null && book.pricePrevious > book.priceCurrent) {
      return Math.round((1 - book.priceCurrent / book.pricePrevious) * 100);
    }
    return 0;
  }

  function slideMarkup(book, index, count) {
    const external = !!book.affiliate_url;
    const href = external ? book.affiliate_url : "review.html?book=" + encodeURIComponent(book.slug);
    const attrs = external ? ' target="_blank" rel="sponsored nofollow noopener"' : "";
    const author = book.author
      ? '<p class="author">Resenha por ' + escapeHTML(book.author) + '</p>'
      : '<p class="author author-neutral">Autor da review não informado</p>';
    const bookAuthorLine = book.bookAuthor
      ? '<p class="author-book">Autor do livro: ' + escapeHTML(book.bookAuthor) + '</p>'
      : '<p class="author-book author-neutral">Autor do livro não informado</p>';
    const rating = book.reviewerRating == null
      ? '<span class="rating-meta meta-neutral">Nota do revisor não informada</span>'
      : starsHTML(book.reviewerRating) +
        '<span class="rating-meta">' + book.reviewerRating.toFixed(1) + "/5</span>";
    const cover = book.cover
      ? '<img class="cover" src="' + escapeHTML(book.cover) + '" alt="Capa de ' + escapeHTML(book.title || "livro") + '">'
      : '<span class="cover-fallback" aria-hidden="true">' + escapeHTML(book.initials) + "</span>";
    const price = book.priceCurrent != null
      ? '<span class="rating-meta">' + moneyBRL(book.priceCurrent) + "</span>"
      : "";
    const discount = hasDiscountPct(book);
    const discountMarkup = discount > 0
      ? '<span class="rating-meta discount-meta">' + discount + "% OFF</span>"
      : "";
    return (
      '<article class="slide' + (index === 0 ? " ativo" : "") + '">' +
        '<div class="slide-cover"><div class="cover-wrap">' + cover + "</div></div>" +
        '<div class="slide-info">' +
          '<p class="book-kicker">' + (index === 0 ? "Review mais recente" : "Também no Livrinho") + (count > 1 ? " · " + (index + 1) + "/" + count : "") + "</p>" +
          "<h3>" + escapeHTML(book.title || "Sem título") + "</h3>" +
          bookAuthorLine +
          author +
          '<div class="rating-row">' + rating + discountMarkup + "</div>" +
          '<div class="slide-actions">' +
            '<a class="btn btn-primary btn-sm" href="' + escapeHTML(href) + '"' + attrs + ">Ver review</a>" +
            price +
          "</div>" +
        "</div>" +
      "</article>"
    );
  }

  function miniBookMarkup(book) {
    const external = !!book.affiliate_url;
    const href = external ? book.affiliate_url : "review.html?book=" + encodeURIComponent(book.slug);
    const attrs = external ? ' target="_blank" rel="sponsored nofollow noopener"' : "";
    const cover = book.cover
      ? '<img class="cover" src="' + escapeHTML(book.cover) + '" alt="Capa de ' + escapeHTML(book.title || "livro") + '" loading="lazy">'
      : '<span class="cover-fallback" aria-hidden="true">' + escapeHTML(book.initials) + "</span>";
    const author = book.author
      ? "<span>" + escapeHTML(book.author) + "</span>"
      : '<span class="meta-neutral">Autor da review não informado</span>';
    const rating = book.reviewerRating == null
      ? '<span class="rating-meta meta-neutral">Nota não informada</span>'
      : starsHTML(book.reviewerRating) +
        '<span class="rating-meta">' + book.reviewerRating.toFixed(1) + "/5</span>";
    return (
      "<li><a class=\"mini-book\" href=\"" + escapeHTML(href) + "\"" + attrs + ">" +
        '<div class="cover-wrap mini-cover">' + cover + "</div>" +
        '<span class="mini-book-text">' +
          "<b>" + escapeHTML(book.title || "Sem título") + "</b>" +
          author +
          rating +
        "</span>" +
      "</a></li>"
    );
  }

  root.LivrinhoMeta = {
    normalize: normalizeReview,
    moneyBRL: moneyBRL,
    starsHTML: starsHTML,
    escapeHTML: escapeHTML,
    numberOrNull: numberOrNull,
    textOrNull: textOrNull,
    priceBlock: priceBlock,
    bookCard: bookCard,
    slideMarkup: slideMarkup,
    miniBookMarkup: miniBookMarkup,
    ratingBlock: ratingBlock,
    normalizeReview: normalizeReview,
    hasDiscountPct: hasDiscountPct
  };
})(typeof window !== "undefined" ? window : globalThis);