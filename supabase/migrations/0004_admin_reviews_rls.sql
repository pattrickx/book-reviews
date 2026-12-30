-- 0004_admin_reviews_rls.sql
-- Papel de admin + escrita de reviews só para `authenticated` com role admin.
-- Leitura pública só de status='published'. Nada de service_role no navegador.
--
-- Idempotente: pode ser reaplicado.

-- 1) Tabela de papéis (uma linha por usuário auth).
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'admin' check (role in ('admin')),
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

-- Só o próprio usuário lê o próprio papel (o back-end usa service_role no build;
-- o cliente nunca escreve aqui).
drop policy if exists "admin_users_select_own" on public.admin_users;
create policy "admin_users_select_own" on public.admin_users
  for select to authenticated using (user_id = auth.uid());

-- 2) reviews: permite colunas usadas pelo admin form. Sem cambios no schema de
--    entrega (a tabela deve existir com as colunas: id, slug, title, book_title,
--    text, reviewer_rating, affiliate_url, asin, source, status, created_at).
--    Só garantimos as colunas que este fluxo escreve, se ainda não existirem.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'reviews' and column_name = 'book_title') then
    alter table public.reviews add column book_title text;
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'reviews' and column_name = 'reviewer_rating') then
    alter table public.reviews add column reviewer_rating int not null default 0
      check (reviewer_rating between 0 and 5);
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'reviews' and column_name = 'affiliate_url') then
    alter table public.reviews add column affiliate_url text;
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'reviews' and column_name = 'source') then
    alter table public.reviews add column source text not null default 'manual'
      check (source in ('creators', 'manual'));
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'reviews' and column_name = 'status') then
    alter table public.reviews add column status text not null default 'draft'
      check (status in ('draft', 'published'));
  end if;
end $$;

-- 3) Unique no slug (imutável depois de publicar: a API só cria; update de slug
--    fica bloqueado por trigger/truncamento de permissão abaixo).
create unique index if not exists reviews_slug_key on public.reviews (slug);

-- 4) RLS em reviews.
alter table public.reviews enable row level security;

drop policy if exists "reviews_public_read_published" on public.reviews;
create policy "reviews_public_read_published" on public.reviews
  for select to anon, authenticated using (status = 'published');

drop policy if exists "reviews_admin_insert" on public.reviews;
create policy "reviews_admin_insert" on public.reviews
  for insert to authenticated
  with check (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.role = 'admin'));

drop policy if exists "reviews_admin_update" on public.reviews;
create policy "reviews_admin_update" on public.reviews
  for update to authenticated
  using (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.role = 'admin'))
  with check (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.role = 'admin'));

drop policy if exists "reviews_admin_delete" on public.reviews;
create policy "reviews_admin_delete" on public.reviews
  for delete to authenticated
  using (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.role = 'admin'));

-- 5) slug imutável depois de publicar: update de slug por não-admin nunca passa.
create or replace function public.reviews_slug_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'published' and new.slug is distinct from old.slug then
    raise exception 'slug_imutavel_apos_publicar';
  end if;
  return new;
end;
$$;

drop trigger if exists reviews_slug_immutable_trg on public.reviews;
create trigger reviews_slug_immutable_trg
  before update on public.reviews
  for each row execute function public.reviews_slug_immutable();
