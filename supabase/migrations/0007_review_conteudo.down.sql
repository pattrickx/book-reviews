-- 0007_review_conteudo.down.sql (reversão de t_4e8020a8)
-- DESTRUTIVA: remove as colunas review_title e review_body e apaga o texto já gravado.
-- NÃO executar sem backup e aprovação explícita do Patrick.
-- Antes de rodar, exporte o conteúdo: select id, slug, review_title, review_body from public.reviews where review_title is not null or review_body is not null;

alter table public.reviews drop column if exists review_body;
alter table public.reviews drop column if exists review_title;
