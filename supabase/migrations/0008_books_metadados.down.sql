-- Reversão de 0008 (t_1b70bcb3)
-- DESTRUTIVA: apaga os metadados gravados. Voltar só o código não exige rodar isto.
-- NÃO executar sem backup e aprovação explícita do Patrick.

alter table public.books drop column if exists book_genre;
alter table public.books drop column if exists book_isbn;
alter table public.books drop column if exists book_year;
alter table public.books drop column if exists book_author;

notify pgrst, 'reload schema';
