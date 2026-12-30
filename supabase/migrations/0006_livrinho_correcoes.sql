-- 0006_livrinho_correcoes.sql
-- Correções sobre o estado de produção pós-0005 (ver docs/db-snapshots/prod_schema_public_2026-12-27T0300Z.sql).
-- (a) books.extraction_status passa a aceitar 'failed'.
-- (b) reviews.extraction_status é removida: o status de extração pertence a books, não a reviews.
-- Não recria colunas existentes (slug, book_title, asin, reviewer_rating, affiliate_url continuam intactas).
-- NÃO aplicar em produção sem backup e OK explícito.

-- (a) Ampliar a CHECK de books.extraction_status
alter table public.books drop constraint if exists books_extraction_status_check;
alter table public.books add constraint books_extraction_status_check
  check (extraction_status in ('pending', 'verified', 'no_offer', 'failed'));

-- (b) Remover extraction_status de reviews (constraint e coluna)
alter table public.reviews drop constraint if exists reviews_extraction_status_check;
alter table public.reviews drop column if exists extraction_status;
