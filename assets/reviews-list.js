(function () {
  "use strict";
  const Meta = window.LivrinhoMeta;
  const Comum = window.LivrinhoComum;
  if (!Meta || !Comum) return;
  const $ = (id) => document.getElementById(id);
  const POR_PAGINA = [10, 20, 30, 50, 100], POR_PADRAO = 20;
  const SORTS = {
    livro: { label: "Livro", get: b => b.title, initial: 1, dirs: ["A → Z", "Z → A"] },
    autor: { label: "Autor", get: b => b.bookAuthor, initial: 1, dirs: ["A → Z", "Z → A"] },
    review: { label: "Review", phrase: "título do review", get: b => b.reviewTitle, initial: 1, dirs: ["A → Z", "Z → A"] },
    genero: { label: "Gênero", get: b => b.bookGenre, initial: 1, dirs: ["A → Z", "Z → A"] },
    nota: { label: "Nota", get: b => b.reviewerRating, initial: -1, dirs: ["Menor", "Maior"] },
    ano: { label: "Ano", get: b => b.bookYear, initial: -1, dirs: ["Mais antigo", "Mais novo"] },
    preco: { label: "Preço", get: b => b.priceCurrent, initial: 1, dirs: ["Menor", "Maior"] },
    desconto: { label: "Desconto", get: b => discount(b) || null, initial: -1, dirs: ["Menor", "Maior"] },
    data: { label: "Publicado", phrase: "publicação", get: b => b.createdAt, initial: -1, dirs: ["Mais antigo", "Mais recente"] }
  };
  const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });
  const validKeys = Object.keys(SORTS);
  const params = new URLSearchParams(location.search);
  const qParam = params.get("q") || "";
  const parsedPage = params.get("pagina");
  const state = {
    q: qParam.slice(0, 120), em: ["livro", "review"].includes(params.get("em")) ? params.get("em") : "tudo",
    ordem: validKeys.includes(params.get("ordem")) ? params.get("ordem") : "data",
    por: POR_PAGINA.includes(Number(params.get("por"))) ? Number(params.get("por")) : POR_PADRAO,
    pagina: /^\d+$/.test(parsedPage || "") && Number(parsedPage) > 0 ? Number(parsedPage) : 1,
    dir: params.get("dir") === "asc" ? 1 : params.get("dir") === "desc" ? -1 : 0
  };
  if (!state.dir) state.dir = SORTS[state.ordem].initial;
  let books = [], session = "visitante", phase = "loading";
  const esc = Meta.escapeHTML;
  const $panel = $("painel");
  function discount(b) { return b.priceCurrent != null && b.pricePrevious > b.priceCurrent ? Math.round((1 - b.priceCurrent / b.pricePrevious) * 100) : 0; }
  function folded(s) { return Array.from(String(s || "").normalize("NFC"), c => { const d = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return d.length === c.length ? d : c; }).join(""); }
  function terms() { return folded(state.q).split(/\s+/).filter(Boolean); }
  function normalizeBook(row) { const b = Meta.normalize(row); if (!b) return b; for (const k of ["title", "bookAuthor", "reviewTitle", "bookGenre", "reviewText"]) if (typeof b[k] === "string") b[k] = b[k].normalize("NFC"); return b; }
  function fields(b) { return state.em === "review" ? [b.reviewTitle] : state.em === "livro" ? [b.title, b.bookAuthor] : [b.title, b.bookAuthor, b.reviewTitle]; }
  function filtered() { const ts = terms(); return books.filter(b => { const text = folded(fields(b).join("\n")); return ts.every(t => text.includes(t)); }); }
  function highlighted(value, field) {
    const text = String(value || ""), ts = (state.em === "tudo" || state.em === field) ? terms() : [], base = folded(text), marked = new Array(text.length).fill(false);
    for (const t of ts) for (let i = base.indexOf(t); i >= 0; i = base.indexOf(t, i + t.length)) marked.fill(true, i, i + t.length);
    let out = "";
    for (let i = 0; i < text.length;) { let j = i + 1; while (j < text.length && marked[j] === marked[i]) j++; const part = esc(text.slice(i, j)); out += marked[i] ? "<mark>" + part + "</mark>" : part; i = j; }
    return out;
  }
  function dateValue(v) { const n = Date.parse(v); return Number.isFinite(n) ? n : null; }
  function sorted() {
    const get = SORTS[state.ordem].get;
    return filtered().slice().sort((a, b) => { let x = get(a), y = get(b); if (state.ordem === "data") { x = dateValue(x); y = dateValue(y); } const emptyX = x == null || x === "", emptyY = y == null || y === ""; if (emptyX !== emptyY) return emptyX ? 1 : -1; const c = emptyX ? 0 : (typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y))) * state.dir; return c || collator.compare(a.title, b.title); });
  }
  function setReturn(search) { try { sessionStorage.setItem("livrinho:lista:volta", search || ""); } catch (_) {} }
  function writeURL() {
    const p = new URLSearchParams();
    if (state.q.trim()) p.set("q", state.q.trim());
    if (state.em !== "tudo") p.set("em", state.em);
    if (state.ordem !== "data" || state.dir !== -1) { p.set("ordem", state.ordem); p.set("dir", state.dir === 1 ? "asc" : "desc"); }
    if (state.por !== POR_PADRAO) p.set("por", String(state.por));
    if (state.pagina > 1) p.set("pagina", String(state.pagina));
    const search = p.toString() ? "?" + p.toString() : "";
    setReturn(search);
    history.replaceState(null, "", location.pathname + search + location.hash);
  }
  function safeCover(raw) {
    if (typeof raw !== "string" || !raw.trim()) return "";
    const value = raw.trim();
    if (/^https?:\/\//i.test(value)) { try { const u = new URL(value); return ["http:", "https:"].includes(u.protocol) ? u.href : ""; } catch (_) { return ""; } }
    return /^(?:\/[^/]|\.\.?\/)?[\w./-]+\.(?:jpg|jpeg|png|webp|gif)(?:[?#][\w=&%.-]*)?$/i.test(value) ? value : "";
  }
  function cell(name, content, empty) { return '<td role="cell" class="col-' + name + (empty ? " vazia" : "") + (state.ordem === name ? " ordenada" : "") + '">' + (empty ? '<span class="ausente"><span aria-hidden="true">—</span><span class="sr-only">Não informado</span></span>' : content) + "</td>"; }
  function editButton(field, label, html) { return '<button class="editavel" type="button" data-editar="' + field + '" aria-label="Editar ' + esc(label) + '">' + html + '<span class="sr-only"> — editar</span></button>'; }
  function bookRow(b) {
    const cover = safeCover(b.cover), image = cover ? '<img src="' + esc(cover) + '" alt="" loading="lazy">' : "";
    const href = "/review.html?book=" + encodeURIComponent(b.slug);
    const coverCell = '<div class="livro-celula"><div class="cover-wrap"><span class="cover-fallback" aria-hidden="true">' + esc(b.initials) + "</span>" + image + '</div><a class="livro-link" href="' + esc(href) + '">' + highlighted(b.title, "livro") + "</a></div>";
    const author = cell("autor", highlighted(b.bookAuthor, "livro"), !b.bookAuthor);
    const rating = b.reviewerRating == null ? "" : '<span class="nota"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2 3.1 6.5 7.1.9-5.2 4.9 1.3 7L12 17.9l-6.3 3.4 1.3-7-5.2-4.9 7.1-.9z"></path></svg><span>' + esc(b.reviewerRating) + '<small>/5</small></span></span>';
    const date = b.createdAt && Number.isFinite(Date.parse(b.createdAt)) ? new Date(b.createdAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
    const edit = session === "logado";
    const title = edit ? editButton("titulo", "título do review", '<span class="valor">' + highlighted(b.reviewTitle, "review") + '</span>') : highlighted(b.reviewTitle, "review");
    const genre = edit ? editButton("genero", "gênero", b.bookGenre ? '<span class="valor">' + esc(b.bookGenre) + '</span>' : '<span class="vazio">Adicionar gênero</span>') : esc(b.bookGenre);
    const score = edit ? editButton("nota", "nota", rating || '<span class="vazio">Adicionar nota</span>') : rating;
    const review = '<p class="review-nome">' + title + '</p><p class="review-trecho">' + esc(b.reviewText.slice(0, 240)) + "</p>" + (edit ? '<a class="review-editar" href="/admin/reviews/edit.html?book=' + encodeURIComponent(b.slug) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"></path></svg>Editar review<span class="sr-only"> de ' + esc(b.title) + "</span></a>" : "");
    return '<tr role="row" data-slug="' + esc(b.slug) + '">' + cell("livro", coverCell) + author + cell("review", review) + cell("genero", genre, !edit && !b.bookGenre) + cell("nota", score, !edit && b.reviewerRating == null) + cell("ano", esc(b.bookYear), b.bookYear == null) + cell("preco", b.priceCurrent == null ? "" : esc(Meta.moneyBRL(b.priceCurrent)), b.priceCurrent == null) + cell("desconto", discount(b) ? '<span class="desconto">−' + esc(discount(b)) + "%</span>" : "", !discount(b)) + cell("data", esc(date), !date) + "</tr>";
  }
  function table(rows) {
    const heads = Object.entries(SORTS).map(([key, col]) => '<th role="columnheader" scope="col" class="col-' + key + '"' + (state.ordem === key ? ' aria-sort="' + (state.dir === 1 ? "ascending" : "descending") + '"' : "") + '><button type="button" data-ordem="' + key + '">' + col.label + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7"/></svg></button></th>').join("");
    return '<table class="lista' + (session === "logado" ? "" : " clicavel") + '" role="table" aria-label="Reviews publicados"><thead role="rowgroup"><tr role="row">' + heads + '</tr></thead><tbody role="rowgroup">' + rows + "</tbody></table>";
  }
  function message(title, text, retry) { return '<div class="lista-estado"><h2>' + esc(title) + "</h2><p>" + esc(text) + "</p>" + (retry === true ? '<button class="btn btn-primary btn-sm" type="button" data-retry="list">Tentar de novo</button>' : retry || "") + "</div>"; }
  function pages(last) {
    const p = state.pagina, nums = [];
    for (let n = 1; n <= last; n++) { if (n === 1 || n === last || Math.abs(n - p) <= 1) nums.push(n); else if (nums[nums.length - 1] !== null) nums.push(null); }
    return last < 2 ? "" : '<button type="button" data-pagina="' + (p - 1) + '"' + (p === 1 ? " disabled" : "") + ">Anterior</button>" + nums.map(n => n === null ? '<span class="pulo" aria-hidden="true">…</span>' : '<button class="numero" type="button" data-pagina="' + n + '" aria-label="Página ' + n + '"' + (n === p ? ' aria-current="page"' : "") + ">" + n + "</button>").join("") + '<span class="onde">Página ' + p + " de " + last + '</span><button type="button" data-pagina="' + (p + 1) + '"' + (p === last ? " disabled" : "") + ">Próxima</button>";
  }
  let transitionOrder = null;
  function render(focusSelector) {
    const loginLink = document.querySelector("[data-entrar]"); if (loginLink && loginLink.tagName === "A") loginLink.href = Comum.urlLogin(location.pathname + location.search);
    const all = books.length, found = phase === "ready" ? sorted() : [];
    if (transitionOrder) { const order = new Map(transitionOrder.map((slug, i) => [slug, i])); found.sort((a, b) => (order.get(a.slug) ?? Infinity) - (order.get(b.slug) ?? Infinity)); transitionOrder = null; }
    const count = found.length;
    const last = Math.max(1, Math.ceil(count / state.por)); if (phase === "ready") state.pagina = Math.min(state.pagina, last);
    if ($("busca")) { $("busca").value = state.q; $("busca").placeholder = { tudo: "Livro, autor ou título do review", livro: "Nome do livro ou do autor", review: "Título do review" }[state.em]; }
    if ($("limpar")) $("limpar").hidden = !state.q;
    if ($("ordenar")) $("ordenar").value = state.ordem;
    if ($("por")) $("por").value = String(state.por);
    if ($("direcao")) { const col = SORTS[state.ordem]; const label = col.dirs[state.dir === 1 ? 0 : 1]; $("direcao").innerHTML = '<span class="sr-only">Inverter ordem. Atual: </span>' + esc(label) + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7"/></svg>'; $("direcao").classList.toggle("desc", state.dir === -1); $("direcao").setAttribute("aria-label", "Inverter ordem: " + label); }
    if ($("filtros")) $("filtros").hidden = phase === "error" || (phase === "ready" && !all);
    const resumo = $("resumo"); if (resumo) resumo.setAttribute("aria-busy", String(phase === "loading"));
    if ($panel) { $panel.setAttribute("aria-busy", String(phase === "loading")); $panel.setAttribute("aria-label", phase === "loading" ? "Carregando reviews" : phase === "error" ? "Erro ao carregar reviews" : count ? "Lista de reviews" : "Estado da lista de reviews"); }
    if ($("aviso-preco")) $("aviso-preco").hidden = !count;
    if ($("paginacao")) $("paginacao").hidden = count <= POR_PAGINA[0];
    if ($("paginas")) $("paginas").innerHTML = pages(last);
    if (phase === "loading") { $("resumo").textContent = "Carregando reviews…"; $panel.innerHTML = ""; }
    else if (phase === "error") { $("resumo").textContent = ""; $panel.innerHTML = message("Não foi possível carregar os reviews", "Verifique sua conexão e tente novamente.", true); }
    else if (!all) { $("resumo").textContent = ""; $panel.innerHTML = message("Nenhum review publicado ainda", "Quando o primeiro review for publicado, ele aparece aqui."); }
    else if (!count) { $("resumo").textContent = "Nenhum review encontrado"; const escopo = { tudo: "nos livros nem nos títulos dos reviews", livro: "nos livros e autores", review: "nos títulos dos reviews" }[state.em]; $panel.innerHTML = message('Nada encontrado para “' + esc(state.q.trim()) + '”', "Procuramos " + escopo + ". Confira a grafia ou tente outra palavra.", (state.em !== "tudo" ? '<button class="btn btn-primary btn-sm" type="button" data-acao="tudo">Buscar em tudo</button> ' : "") + '<button class="btn btn-ghost btn-sm" type="button" data-acao="limpar">Limpar busca</button>'); }
    else {
      const start = (state.pagina - 1) * state.por, visible = found.slice(start, start + state.por), col = SORTS[state.ordem];
      $("resumo").textContent = (last > 1 ? (start + 1) + "–" + (start + visible.length) + " de " : "") + count + (count === 1 ? " review" : " reviews") + (state.q.trim() ? " encontrados" : "") + ", por " + SORTS[state.ordem].label.toLowerCase() + " (" + (col.dirs[state.dir === 1 ? 0 : 1].includes("→") ? col.dirs[state.dir === 1 ? 0 : 1] : col.dirs[state.dir === 1 ? 0 : 1].toLowerCase()) + ")";
      $panel.innerHTML = table(visible.map(bookRow).join(""));
    }
    if (focusSelector && $(focusSelector)) $(focusSelector).focus({ preventScroll: true });
  }
  function update(focusSelector) { render(focusSelector); writeURL(); const loginLink = document.querySelector("[data-entrar]"); if (loginLink) loginLink.href = Comum.urlLogin(location.pathname + location.search); }
  let retryFocus = false;
  async function loadList() {
    phase = "loading"; books = []; render();
    try {
      const first = await Comum.api("GET", "/api/reviews?limit=100&excerpt=true&page=1");
      if (!validPayload(first, 1)) throw new Error("invalid list payload");
      const pages = [first];
      for (let n = 2; n <= first.last_page; n++) { const result = await Comum.api("GET", "/api/reviews?limit=100&excerpt=true&page=" + n); if (!validPayload(result, n) || result.last_page !== first.last_page || result.total !== first.total) throw new Error("inconsistent list payload"); pages.push(result); }
      if (pages.reduce((n, p) => n + p.items.length, 0) !== first.total) throw new Error("incomplete list");
      books = pages.flatMap(p => p.items.map(normalizeBook).filter(b => b && b.published && b.slug && b.title));
      const genres = $("generos"); if (genres) { genres.replaceChildren(); [...new Set(books.map(b => b.bookGenre).filter(Boolean))].sort(collator.compare).forEach(g => { const o = document.createElement("option"); o.value = g; genres.append(o); }); }
      phase = "ready"; render(); writeURL();
    } catch (_) { books = []; phase = "error"; render(); if (retryFocus) { $panel.querySelector('[data-retry="list"]')?.focus({ preventScroll: true }); retryFocus = false; } }
  }
  function validPayload(data, page) { return !!data && Array.isArray(data.items) && Number.isInteger(data.total) && data.total >= 0 && Number.isInteger(data.page) && data.page === page && Number.isInteger(data.last_page) && data.last_page >= 1 && (data.total === 0 ? data.last_page === 1 : data.last_page === Math.ceil(data.total / 100)) && data.items.length <= 100; }
  const FIELDS = { titulo: { api: "review_title", prop: "reviewTitle", max: 200 }, genero: { api: "book_genre", prop: "bookGenre", max: 100 }, nota: { api: "reviewer_rating", prop: "reviewerRating" } };
  const activeEditors = new Map(), pendingSaves = new Set();
  function restoreCell(slug, field, focus) { const row = $panel.querySelector('tr[data-slug="' + CSS.escape(slug) + '"]'); const b = books.find(x => x.slug === slug); if (!row || !b) return; const td = row.querySelector(".col-" + (field === "titulo" ? "review" : field)); const replacement = document.createElement("tbody"); replacement.innerHTML = bookRow(b); const fresh = replacement.querySelector(".col-" + (field === "titulo" ? "review" : field)); if (fresh && td) { td.replaceWith(fresh); if (focus) fresh.querySelector("[data-editar=" + field + "]")?.focus({ preventScroll: true }); } activeEditors.delete(slug + ":" + field); }
  function openEditor(slug, field, trigger) {
    const c = FIELDS[field], b = books.find(x => x.slug === slug); if (session !== "logado" || authExpired || !c || !b || pendingSaves.has(slug + ":" + field)) return;
    if (field === "nota") { openRating(slug, trigger); return; }
    const key = slug + ":" + field; if (activeEditors.has(key)) return;
    const td = trigger.closest("td"), wrap = document.createElement("div"), input = document.createElement(field === "titulo" ? "textarea" : "input");
    wrap.className = "editor editor-" + field; if (field === "genero") { input.type = "text"; input.setAttribute("list", "generos"); }
    input.maxLength = c.max; input.setAttribute("aria-label", (field === "titulo" ? "Título do review" : "Gênero") + " de " + b.title); input.value = b[c.prop] || "";
    const hint = document.createElement("small"); hint.textContent = "Enter salva, Esc cancela"; wrap.append(input, hint); td.replaceChildren(wrap); activeEditors.set(key, { input, td, original: b[c.prop] || "" }); input.focus(); input.select();
    let completed = false;
    const close = async (save, focus) => { if (completed) return; const value = input.value.replace(/\s+/g, " ").trim(); if (save && (!value && field === "titulo" || value.length > c.max)) { hint.textContent = field === "titulo" ? "Preencha o título (máximo 200 caracteres)." : "O gênero excede o limite."; hint.setAttribute("role", "alert"); input.setAttribute("aria-invalid", "true"); return; } completed = true; activeEditors.delete(key); if (!save || !value || value === (b[c.prop] || "")) { restoreCell(slug, field, focus); return; } await saveField(slug, field, value, focus); };
    input.addEventListener("keydown", e => { if (e.isComposing) return; if (e.key === "Enter" && (field === "genero" || !e.shiftKey)) { e.preventDefault(); close(true, true); } if (e.key === "Escape") { e.preventDefault(); close(false, true); } }); input.addEventListener("blur", () => close(true, false));
  }
  function deactivateEditing() {
    transitionOrder = [...$panel.querySelectorAll("tr[data-slug]")].map(row => row.dataset.slug);
    session = "visitante";
    document.documentElement.classList.remove("logado");
    document.querySelectorAll("[data-so-logado], .review-editar, #nota-pop, #generos, [data-dica-edicao], [data-sair]").forEach(el => el.remove());
    const entering = document.querySelector("[data-entrar]"); if (entering) entering.hidden = false;
    render();
  }
  let authExpired = false;
  async function saveField(slug, field, value, focus, inverse) {
    const key = slug + ":" + field, c = FIELDS[field], b = books.find(x => x.slug === slug); if (!b || session !== "logado" || authExpired || pendingSaves.has(key)) return;
    const old = b[c.prop], payload = { [c.api]: value }; pendingSaves.add(key); const td = $panel.querySelector('tr[data-slug="' + CSS.escape(slug) + '"] .col-' + (field === "titulo" ? "review" : field)); if (td) td.classList.add("salvando");
    try { const result = await Comum.api("PATCH", "/api/reviews/" + encodeURIComponent(slug), payload); const normalized = result && normalizeBook(result); b[c.prop] = normalized ? normalized[c.prop] : value; restoreCell(slug, field, focus); if (!authExpired && inverse) Comum.toast(c.api + ": alteração desfeita."); else if (!authExpired) Comum.toast("Alteração salva.", "Desfazer", () => saveField(slug, field, old == null && field === "genero" ? null : old, true, true)); }
    catch (err) { if (err && err.status === 401) { if (!authExpired) { authExpired = true; deactivateEditing(); Comum.toast("Sua sessão terminou", "Entrar", () => location.assign(Comum.urlLogin(location.pathname + location.search)), true); } }
      else if (!authExpired) { Comum.toast("Não foi possível salvar. O valor confirmado foi mantido.", "Tentar de novo", () => saveField(slug, field, value, true, inverse), true); } restoreCell(slug, field, focus); }
    finally { pendingSaves.delete(key); }
  }
  let pop = $("nota-pop"), ratingSlug = null, ratingTrigger = null, closeFocus = false;
  function updateRating(value) { if (!pop) return; pop.querySelectorAll("[data-nota]").forEach((button, i) => { const n = i + 1; button.classList.toggle("cheia", n <= value); button.setAttribute("aria-pressed", String(n === value)); }); }
  function openRating(slug, trigger) {
    if (!pop) return;
    ratingSlug = slug; ratingTrigger = trigger;
    const value = books.find(b => b.slug === slug)?.reviewerRating || 0;
    pop.replaceChildren();
    for (let n = 1; n <= 5; n++) { const button = document.createElement("button"); button.type = "button"; button.dataset.nota = String(n); button.setAttribute("aria-label", n + (n === 1 ? " estrela" : " estrelas")); button.setAttribute("aria-pressed", String(n === value)); button.textContent = "★"; if (n <= value) button.classList.add("cheia"); pop.append(button); }
    pop.showPopover();
    const r = trigger.getBoundingClientRect();
    pop.style.left = Math.max(12, Math.min(r.left + r.width / 2 - pop.offsetWidth / 2, document.documentElement.clientWidth - pop.offsetWidth - 12)) + "px";
    pop.style.top = (r.bottom + pop.offsetHeight + 16 > innerHeight ? r.top - pop.offsetHeight - 6 : r.bottom + 6) + "px";
    pop.querySelector('[data-nota="' + (value || 1) + '"]').focus({ preventScroll: true });
  }
  function bindRatingPopover() {
    if (!pop) return;
    pop.addEventListener("pointerover", e => { const b = e.target.closest("[data-nota]"); if (b) updateRating(Number(b.dataset.nota)); });
    pop.addEventListener("focusin", e => { if (e.target.matches("[data-nota]")) updateRating(Number(e.target.dataset.nota)); });
    pop.addEventListener("keydown", e => {
      if (e.key === "Escape") { closeFocus = true; return; }
      const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (!step) return;
      e.preventDefault(); const buttons = [...pop.querySelectorAll("[data-nota]")];
      buttons[Math.max(0, Math.min(buttons.length - 1, buttons.indexOf(document.activeElement) + step))]?.focus();
    });
    pop.addEventListener("click", e => { const btn = e.target.closest("[data-nota]"); if (!btn) return; const chosen = Number(btn.dataset.nota), slug = ratingSlug, current = books.find(b => b.slug === slug)?.reviewerRating; closeFocus = true; pop.hidePopover(); if (chosen !== current) saveField(slug, "nota", chosen, true); });
    pop.addEventListener("toggle", e => { if (e.newState === "closed" && closeFocus) { closeFocus = false; ratingTrigger?.isConnected && ratingTrigger.focus({ preventScroll: true }); } });
  }
  function consumePublicationNotice() {
    let notice;
    try {
      notice = sessionStorage.getItem("livrinho:publicacao:aviso");
      if (notice !== null) sessionStorage.removeItem("livrinho:publicacao:aviso");
    } catch (_) { return; }
    if (typeof notice === "string" && notice) {
      Comum.toast(notice);
      document.querySelector("h1")?.focus({ preventScroll: true });
    }
  }
  function revealResumo() {
    const resumo = $("resumo");
    if (!resumo) return;

    const bounds = resumo.getBoundingClientRect();
    const header = document.querySelector(".site-header");
    const visibleTop = Math.max(12, (header ? header.getBoundingClientRect().bottom : 0) + 12);
    const visibleBottom = document.documentElement.clientHeight - 24;
    if (bounds.top < visibleTop || bounds.bottom > visibleBottom) {
      window.scrollTo({ top: Math.max(0, window.scrollY + bounds.top - visibleTop), behavior: "instant" });
    }
  }

  function init() {
    consumePublicationNotice();
    if ($("ordenar")) $("ordenar").innerHTML = Object.entries(SORTS).map(([k, c]) => '<option value="' + k + '">Por ' + esc(c.phrase || c.label.toLowerCase()) + "</option>").join("");
    if ($("por")) $("por").innerHTML = POR_PAGINA.map(n => '<option value="' + n + '">' + n + "</option>").join("");
    document.querySelectorAll('[name="em"]').forEach(r => { r.checked = r.value === state.em; });
    const entrar = document.querySelector("[data-entrar]"); if (entrar && entrar.tagName !== "A") { const link = document.createElement("a"); link.className = entrar.className; link.dataset.entrar = ""; link.textContent = entrar.textContent; entrar.replaceWith(link); }
    if ($("filtros")) $("filtros").addEventListener("submit", e => e.preventDefault());
    if ($("busca")) { $("busca").addEventListener("input", function () { state.q = this.value.slice(0, 120); state.pagina = 1; update(); }); $("busca").addEventListener("keydown", e => { if (e.key === "Escape" && state.q) { e.preventDefault(); state.q = ""; state.pagina = 1; update("busca"); } }); }
    if ($("limpar")) $("limpar").addEventListener("click", () => { state.q = ""; state.pagina = 1; update("busca"); });
    document.querySelectorAll('[name="em"]').forEach(r => r.addEventListener("change", function () { state.em = this.value; state.pagina = 1; update(); }));
    if ($("ordenar")) $("ordenar").addEventListener("change", function () { state.ordem = this.value; state.dir = SORTS[state.ordem].initial; state.pagina = 1; update("ordenar"); });
    if ($("direcao")) $("direcao").addEventListener("click", () => { state.dir *= -1; state.pagina = 1; update("direcao"); });
    if ($("por")) $("por").addEventListener("change", function () { state.por = Number(this.value); state.pagina = 1; update("por"); });
    if ($("paginas")) $("paginas").addEventListener("click", e => { const b = e.target.closest("[data-pagina]"); if (!b || b.disabled) return; state.pagina = Number(b.dataset.pagina); update("resumo"); revealResumo(); });
    if ($panel) $panel.addEventListener("click", e => { const edit = e.target.closest("[data-editar]"); if (edit) { openEditor(edit.closest("tr").dataset.slug, edit.dataset.editar, edit); return; } const sort = e.target.closest("[data-ordem]"); if (sort) { if (state.ordem === sort.dataset.ordem) state.dir *= -1; else { state.ordem = sort.dataset.ordem; state.dir = SORTS[state.ordem].initial; } state.pagina = 1; update(); $panel.querySelector('[data-ordem="' + state.ordem + '"]')?.focus({ preventScroll: true }); return; } const retry = e.target.closest('[data-retry="list"]'); if (retry) { retryFocus = true; loadList(); return; } const action = e.target.closest("[data-acao]"); if (action && action.dataset.acao === "limpar") { state.q = ""; state.pagina = 1; update("busca"); } if (action && action.dataset.acao === "tudo") { state.em = "tudo"; state.pagina = 1; update("busca"); } });
    document.addEventListener("error", e => { if (e.target instanceof HTMLImageElement && e.target.closest(".cover-wrap")) e.target.parentNode.classList.add("img-erro"); }, true);
    setReturn(location.search || ""); render();
    const login = document.querySelector("[data-entrar]");
    function refreshLogin() { if (login) login.href = Comum.urlLogin(location.pathname + location.search); }
    refreshLogin();
    Comum.temSessao().then(result => {
      session = result === "logado" ? "logado" : "visitante";
      const head = document.querySelector(".lista-head"), entering = document.querySelector("[data-entrar]");
      if (session === "logado") {
        if (entering) entering.hidden = true;
        if (!document.querySelector("[data-sair]")) { const sair = document.createElement("button"); sair.type = "button"; sair.className = entering?.className || "nav-link"; sair.dataset.sair = ""; sair.textContent = "Sair"; sair.addEventListener("click", Comum.sair); entering?.after(sair); }
        if (!document.querySelector("[data-dica-edicao]")) { const dica = document.createElement("p"); dica.dataset.dicaEdicao = ""; dica.textContent = "Clique no título do review, no gênero ou na nota para editar."; head?.append(dica); }
        if (!$("nota-pop")) { const picker = document.createElement("div"); picker.id = "nota-pop"; picker.setAttribute("popover", "auto"); picker.className = "nota-pop"; document.body.append(picker); }
        pop = $("nota-pop"); bindRatingPopover();
        if (!$ ("generos")) { const list = document.createElement("datalist"); list.id = "generos"; [...new Set(books.map(b => b.bookGenre).filter(Boolean))].sort(collator.compare).forEach(g => { const o = document.createElement("option"); o.value = g; list.append(o); }); document.body.append(list); }
      } else { document.querySelectorAll("[data-sair], [data-dica-edicao], #nota-pop, #generos").forEach(el => el.remove()); if (entering) entering.hidden = false; }
      document.documentElement.classList.toggle("logado", session === "logado"); render(); refreshLogin();
    });
    loadList();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true }); else init();
})();
