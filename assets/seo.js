/* Metadados on-page (LB-7): canonical self-referente, Open Graph, Twitter Card,
   favicon e JSON-LD (Book + Review + BreadcrumbList) por review.

   Fontes ÚNICA: o mesmo objeto que alimenta o corpo visível (data.js / /api/reviews).
   Nada de dado escrito no template: título, descrição, imagem e breadcrumb vêm
   do livro renderizado, então não há texto de exemplo vazando para o ar.

   Regra do plano (PLANO.md): `noindex` permanece enquanto a review não estiver
   verificada/link real. Esta página é então "indexável apenas depois de
   verificada" — os metadados já são válidos e o JSON-LD é emitido mesmo com
   noindex, para que a validação funcione antes do go-live. */
(function () {
  "use strict";

  var CANONICAL_ORIGIN = "https://livrinhos.shrimpdev.com"; // domínio canônico (LB-6)
  var SITE_NAME = "Livrinho";
  var DEFAULT_OG_IMAGE = CANONICAL_ORIGIN + "/assets/og-default.png";

  function $(sel) { return document.querySelector(sel); }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function abs(path) {
    if (!path) return "";
    if (/^https?:\/\//i.test(path)) return path;
    return CANONICAL_ORIGIN + (path.charAt(0) === "/" ? path : "/" + path);
  }

  /* Canonical self-referente.

   Regra do PLANO (gate de publicação): só existe URL canônica indexável em
   /reviews/<slug>/ (prerender real). No protótipo, review.html?book= é URL de
   query (não canônica, não indexável) e NÃO recebe canonical própria — caso
   contrário o crawler veria a mesma review em múltiplas URLs ?book=. */
  function isCanonicalRoute() {
    return window.location.pathname.indexOf("/reviews/") === 0;
  }

  function canonicalUrl() {
    var path = window.location.pathname;
    if (isCanonicalRoute()) {
      var slug = path.replace(/^\/reviews\//, "").replace(/\/+$/, "");
      return CANONICAL_ORIGIN + "/reviews/" + encodeURIComponent(slug) + "/";
    }
    // Protótipo (?book=): não canonizar; a página fica noindex até haver rota /reviews/<slug>/.
    return null;
  }

  function ensureMeta(name, content, attr) {
    if (content == null || content === "") return null;
    attr = attr || "name";
    var selector = 'meta[' + attr + "='" + esc(name) + "']";
    var el = $(selector);
    if (!el) {
      el = document.createElement("meta");
      el.setAttribute(attr, name);
      document.head.appendChild(el);
    }
    el.setAttribute("content", content);
    return el;
  }

  function ensureLink(rel, href) {
    if (!href) return null;
    var el = $('link[rel="' + rel + '"]');
    if (!el) {
      el = document.createElement("link");
      el.setAttribute("rel", rel);
      document.head.appendChild(el);
    }
    el.setAttribute("href", href);
    return el;
  }

  function ensureFavicon() {
    if ($('link[rel="icon"]')) return;
    var link = document.createElement("link");
    link.setAttribute("rel", "icon");
    link.setAttribute("type", "image/svg+xml");
    link.setAttribute("href", "/assets/favicon.svg");
    document.head.appendChild(link);
  }

  function ensureJsonLd(id, data) {
    var el = $('script[type="application/ld+json"][data-ld="' + id + '"]');
    if (!el) {
      el = document.createElement("script");
      el.type = "application/ld+json";
      el.setAttribute("data-ld", id);
      document.head.appendChild(el);
    }
    el.textContent = JSON.stringify(data);
  }

  /* Entrada pública: monta e aplica tudo a partir do livro já renderizado. */
  window.LivrinhoSEO = {
    apply: function (book, options) {
      options = options || {};
      if (!book) return false;

      var canonical = options.canonical || canonicalUrl();
      var title = book.reviewTitle || book.title || "";
      // Descrição: texto real da review, em uma linha e sem "…" no meio de
      // palavra. Nunca inventado nem dado de demonstração.
      var rawDesc =
        options.description ||
        (book.reviewText
          ? book.reviewText.replace(/\s+/g, " ").trim()
          : "Review de " + (book.title || "livro") + " no Livrinho.");
      var description =
        rawDesc.length > 155 ? rawDesc.slice(0, 152).replace(/\s+\S*$/, "") + "…" : rawDesc;
      var image = book.image || book.cover || DEFAULT_OG_IMAGE;
      // Indexável SOMENTE em rota canônica (/reviews/<slug>/) E review verificada
      // com link real. Protótipo (?book=) e demo ficam noindex sem canonical.
      var published = options.published === true && isCanonicalRoute();

      /* Canonical + JSON-LD só existem para review publicada/verificada.
         Para demo/rascunho/livro inexistente removemos qualquer canonical ou
         JSON-LD herdado do template — não há o que canonizar sem conteúdo. */
      function removeCanonical() {
        var el = document.querySelector('link[rel="canonical"]');
        if (el) el.remove();
      }
      function removeLd(id) {
        var el = document.querySelector('script[type="application/ld+json"][data-ld="' + id + '"]');
        if (el) el.remove();
      }

      if (!published) {
        removeCanonical();
        removeLd("book");
        removeLd("review");
        removeLd("breadcrumb");
        // Meta descritiva/título ainda ajudam o que é exibido, mas sem canonizar.
        ensureMeta("og:title", title + " — Livrinho", "property");
        ensureMeta("og:description", description, "property");
        ensureMeta("og:type", "article", "property");
        // og:url aponta para a própria URL atual (sem canônica declarada).
        ensureMeta("og:url", abs(window.location.pathname + window.location.search), "property");
        ensureMeta("og:image", abs(image), "property");
        ensureMeta("og:site_name", SITE_NAME, "property");
        ensureMeta("og:locale", "pt_BR", "property");
        ensureMeta("twitter:card", "summary", "name");
        ensureMeta("twitter:title", title + " — Livrinho", "name");
        ensureMeta("twitter:description", description, "name");
        ensureFavicon();
        // Nunca indexar demo/rascunho/404.
        var robots = ensureMeta("robots", "noindex, nofollow", "name");
        document.documentElement.setAttribute("data-seo-indexable", "no");
        document.documentElement.removeAttribute("data-seo-canonical");
        return true;
      }

      // 1) Canonical self-referente
      ensureLink("canonical", canonical);

      // 2) Open Graph
      ensureMeta("og:title", title + " — Livrinho", "property");
      ensureMeta("og:description", description, "property");
      ensureMeta("og:type", "article", "property");
      ensureMeta("og:url", canonical, "property");
      ensureMeta("og:image", abs(image), "property");
      ensureMeta("og:site_name", SITE_NAME, "property");
      ensureMeta("og:locale", "pt_BR", "property");

      // 3) Twitter Card
      ensureMeta("twitter:card", "summary_large_image", "name");
      ensureMeta("twitter:title", title + " — Livrinho", "name");
      ensureMeta("twitter:description", description, "name");
      ensureMeta("twitter:image", abs(image), "name");

      // 4) Favicon
      ensureFavicon();

      // 5) JSON-LD: Book + Review + BreadcrumbList, sem AggregateRating
      var bookId = canonical + "#book";
      var reviewId = canonical + "#review";
      var bookJson = {
        "@context": "https://schema.org",
        "@type": "Book",
        "@id": bookId,
        name: book.title || title,
        author: book.author ? { "@type": "Person", "@id": canonical + "#author", name: book.author } : undefined,
        image: abs(image),
        inLanguage: "pt-BR"
      };

      var reviewJson = {
        "@context": "https://schema.org",
        "@type": "Review",
        "@id": reviewId,
        itemReviewed: { "@type": "Book", "@id": bookId },
        reviewBody: book.reviewText || undefined,
        reviewRating: book.reviewerRating != null
          ? { "@type": "Rating", ratingValue: book.reviewerRating, bestRating: 5 }
          : undefined,
        url: canonical + "#review"
      };
      // Autor da review: só quando existe nome real. Nunca inventar "Livrinho"
      // como autor de uma Review (seria atribuição falsa). Sem reviewer real,
      // omite `author` — não deve sair com nome inventado.
      if (book.reviewer) reviewJson.author = { "@type": "Person", name: book.reviewer };
      // datePublished só existe quando há data real; nunca inventar.
      if (book.publishedAt) reviewJson.datePublished = book.publishedAt;

      var breadcrumbJson = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Início", item: CANONICAL_ORIGIN + "/" },
          { "@type": "ListItem", position: 2, name: book.title || title, item: canonical }
        ]
      };

      ensureJsonLd("book", bookJson);
      ensureJsonLd("review", reviewJson);
      ensureJsonLd("breadcrumb", breadcrumbJson);

      // Título da aba coerente com o H1 (a app.js sobrescreve depois; aqui só
      // garantimos valor inicial quando o H1 ainda não foi preenchido).
      if (!document.title || document.title.indexOf("— Livrinho") === -1) {
        document.title = title + " — Livrinho";
      }

      // 6) Indexação: para review verificada/publicada a página pode ser indexada.
      //    A remoção do noindex só ocorre aqui, e apenas com published=true
      //    (gate de publicação). Nunca por default.
      var robots = ensureMeta("robots", published ? "index, follow" : "noindex, nofollow", "name");

      // Estado para QA/validação: expõe o que foi emitido.
      document.documentElement.setAttribute("data-seo-canonical", canonical);
      document.documentElement.setAttribute("data-seo-indexable", published ? "yes" : "no");
      return true;
    }
  };
})();