-- 0005_livrinho_contrato_mvp.sql  (RASCUNHO: revisar contra o dump de produção antes de aplicar)
-- Aditiva e idempotente: não remove nem renomeia colunas existentes em public.reviews.
-- Contrato MVP: books, authors, reviews, affiliate_links. book_reviews e prices ficam fora.
-- Escrita só pelo backend (service_role). Anônimo lê apenas reviews com status='published'.

-- 1) Autores (pessoas que escrevem reviews; no MVP, um autor = a cliente)
create table if not exists public.authors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- 2) Livros (dados vindos da Creators API, a partir do link de afiliado enviado)
create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  asin text not null unique check (char_length(asin) = 10),
  title text,
  image_url text,
  price_current numeric(10,2),
  price_previous numeric(10,2),
  discount_pct numeric(5,1),
  extraction_status text not null default 'pending'
    check (extraction_status in ('pending', 'verified', 'no_offer')),
  extracted_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3) Links de afiliado (um por livro + tag usada; tag fica separada e trocável)
create table if not exists public.affiliate_links (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books (id) on delete cascade,
  source_url text not null,        -- link curto enviado pelo usuário
  resolved_url text,               -- URL final resolvida com GET
  affiliate_tag text not null,     -- tag gravada junto com o link
  created_at timestamptz not null default now()
);

-- 4) reviews: colunas novas, todas opcionais, sem quebrar o que já existe
alter table public.reviews add column if not exists book_id uuid references public.books (id);
alter table public.reviews add column if not exists author_id uuid references public.authors (id);
alter table public.reviews add column if not exists affiliate_tag text;
alter table public.reviews add column if not exists extraction_status text not null default 'pending';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reviews_extraction_status_check') then
    alter table public.reviews add constraint reviews_extraction_status_check
      check (extraction_status in ('pending', 'verified', 'no_offer'));
  end if;
end $$;

-- 5) RLS: habilitado nas tabelas novas, sem política para anon/authenticated (só service_role).
alter table public.authors enable row level security;
alter table public.books enable row level security;
alter table public.affiliate_links enable row level security;

-- 6) Índices de consulta
create index if not exists reviews_book_id_idx on public.reviews (book_id);
create index if not exists affiliate_links_book_id_idx on public.affiliate_links (book_id);
