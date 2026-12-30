-- 0008_books_metadados.sql (t_1b70bcb3)
-- Metadados do LIVRO (não do autor do review). Aditiva, nula e idempotente.
-- Aplicar ANTES de subir o backend que grava estas colunas.
-- RLS de public.books não muda (habilitado sem política: só service_role).

alter table public.books add column if not exists book_author text;
alter table public.books add column if not exists book_year smallint;
alter table public.books add column if not exists book_isbn text;
alter table public.books add column if not exists book_genre text;

notify pgrst, 'reload schema';
