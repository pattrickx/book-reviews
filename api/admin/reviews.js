/**
 * POST /api/admin/reviews
 *
 * Cria um review (rascunho ou publicado) no Supabase com a key **anon**, através da
 * API do Supabase (nunca service_role no navegador). A autorização é decidida aqui no
 * back-end (sessão do usuário + papel admin) e, de novo, pelo RLS no banco.
 *
 * Requisitos de segurança (ADR-007):
 *  - credenciais só de servidor (SUPABASE_URL/SUPABASE_ANON_KEY), nunca no bundle;
 *  - body validado, slugs derivados do título e únicos (409 no conflito);
 *  - `published` só é permitido para usuários admin e com título/texto/link completos;
 *  - nada de segredo é logado nem devolvido no body de erro.
 *
 * Respostas:
 *  201 { ok:true, review:{id,slug,status,created_at} }
 *  400 { ok:false, errors:{ campo: mensagem } }   (validação)
 *  401 { ok:false, error:"sem_sessao" }
 *  403 { ok:false, error:"não_autorizado" }       (não é admin ou RLS bloqueou)
 *  409 { ok:false, error:"slug_duplicado", slug }
 *  429 (rate limit do próprio nginx / Supabase)
 */
import { createClient } from "jsr:@supabase/supabase-js@2";

const RLS_ROLE_TABLE = "admin_users";
const MIN_TEXT = 200;
const MAX_TITLE = 160;
const MAX_TEXT_LEN = 20000;
const MAX_LINK = 2048;
const ASIN_RE = /^[A-Z0-9]{10}$/;
const TAG_RE = /[?&]tag=[^&\s#]+/i;

/** Mesmo critério de app/affiliate/links.py: http/https e host amazon.com.br (exato, www. ou subdomínio). */
export function isAmazonBrLink(link) {
  let url;
  try { url = new URL(link); } catch { return false; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return host === "amazon.com.br" || host === "www.amazon.com.br" || host.endsWith(".amazon.com.br");
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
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

function uniqueSlug(base, existing) {
  const root = base || "review";
  let candidate = root;
  let i = 2;
  while (existing.has(candidate)) {
    candidate = root + "-" + i;
    i += 1;
  }
  return candidate;
}

function readJson(req) {
  return req.json().catch(() => null);
}

/** Valida payload e devolve { errors, data } — erros por campo, nada gravado. */
export function validate(body, isPublishing) {
  const errors = {};
  const link = typeof body.affiliate_link === "string" ? body.affiliate_link.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const bookTitle = typeof body.book_title === "string" ? body.book_title.trim() : "";
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const rating = Number(body.reviewer_rating);

  if (!link) errors.affiliate_link = "Informe o link afiliado da Amazon.";
  else if (link.length > MAX_LINK) errors.affiliate_link = "O link é longo demais (máx. 2048 caracteres).";
  else if (!/^https?:\/\//i.test(link)) errors.affiliate_link = "Use uma URL começando com http:// ou https://.";
  else if (!isAmazonBrLink(link)) errors.affiliate_link = "Precisa ser um link da Amazon.com.br (encurtadores não são aceitos).";
  else if (!TAG_RE.test(link)) errors.affiliate_link = "O link precisa conter a tag de afiliado (?tag=...).";

  if (!Number.isFinite(rating) || rating < 0 || rating > 5) errors.reviewer_rating = "A nota deve ser um número de 0 a 5.";
  else if (rating <= 0) errors.reviewer_rating = "Informe a nota do revisor (0 = sem nota não é publicável).";

  if (!bookTitle) errors.book_title = "Informe o título do livro.";
  else if (bookTitle.length > 300) errors.book_title = "Título de livro longo demais (máx. 300).";

  if (!title) errors.title = "Informe o título do review.";
  else if (title.length > MAX_TITLE) errors.title = "Título longo demais (máx. 160 caracteres).";

  if (!text) errors.text = "Escreva o texto da review.";
  else if (text.length < MIN_TEXT) errors.text = "Texto muito curto: mínimo " + MIN_TEXT + " caracteres.";
  else if (text.length > MAX_TEXT_LEN) errors.text = "Texto longo demais (máx. 20000 caracteres).";

  const slug = slugify(title);
  if (!slug) errors.title = "O título não gera um slug válido.";

  // Publique só com tudo validado; draft aceita 0 (sem nota).
  if (isPublishing && Number.isFinite(rating) && rating <= 0) {
    errors.reviewer_rating = "Informe a nota do revisor para publicar.";
  }

  const data = {
    title,
    book_title: bookTitle,
    text,
    reviewer_rating: Number.isFinite(rating) ? rating : 0,
    affiliate_url: link,
    slug: slug || null,
    status: isPublishing ? "published" : "draft",
  };
  return { errors, data };
}

export async function handle(req, env) {
  if (req.method !== "POST") {
    return json(405, { ok: false, error: "method_not_allowed" });
  }

  const url = env.SUPABASE_URL;
  const anonKey = env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    // Configuração ausente é erro de servidor, não uma liberação silenciosa.
    return json(503, { ok: false, error: "backend_not_configured" });
  }

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1) Autenticação: sessão JWT do usuário (Bearer). Sem sessão -> 401, sem trabalho extra.
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return json(401, { ok: false, error: "sem_sessao" });

  const { data: user, error: userErr } = await supabase.auth.getUser(token);
  if (userErr || !user) return json(401, { ok: false, error: "sessao_invalida" });

  // 2) Autorização: papel admin (defesa em profundidade; o RLS também bloqueia).
  const { data: roleRow, error: roleErr } = await supabase
    .from(RLS_ROLE_TABLE)
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();
  if (roleErr || !roleRow || roleRow.role !== "admin") {
    return json(403, { ok: false, error: "nao_autorizado" });
  }

  // 3) Body + validação.
  const body = await readJson(req);
  if (!body || typeof body !== "object") return json(400, { ok: false, error: "json_invalido" });
  const isPublishing = body.status === "published";
  const { errors, data } = validate(body, isPublishing);
  if (Object.keys(errors).length > 0) {
    return json(400, { ok: false, error: "validacao", errors });
  }

  // 4) Slug único (respeita colisões existentes; slug final é único por constraint no banco).
  const { data: taken, error: takeErr } = await supabase
    .from("reviews")
    .select("slug")
    .in("slug", [data.slug, slugify(data.title) + "-2"]);
  if (takeErr) return json(500, { ok: false, error: "erro_interno" });
  const existing = new Set((taken || []).map((r) => r.slug));
  const slug = uniqueSlug(data.slug, existing);
  delete data.slug;

  // 5) Gravação: apenas draft → published (nunca publica sem build/regeneração via job do build).
  const row = {
    ...data,
    slug,
    source: body.source === "creators" ? "creators" : "manual",
  };

  const { data: inserted, error: insErr } = await supabase
    .from("reviews")
    .insert(row)
    .select("id,slug,status,created_at")
    .single();

  if (insErr) {
    const msg = String(insErr.message || "").toLowerCase();
    if (msg.indexOf("duplicate key") >= 0 || msg.indexOf("unique") >= 0) {
      return json(409, { ok: false, error: "slug_duplicado", slug });
    }
    if (msg.indexOf("row-level security") >= 0 || msg.indexOf("permission denied") >= 0) {
      return json(403, { ok: false, error: "rls_bloqueado" });
    }
    // Nunca vazar mensagens internas do banco ao cliente.
    console.error("admin_reviews_insert_error", insErr && insErr.code ? insErr.code : "unknown");
    return json(500, { ok: false, error: "erro_interno" });
  }

  return json(201, { ok: true, review: inserted });
}

export default { handle };
