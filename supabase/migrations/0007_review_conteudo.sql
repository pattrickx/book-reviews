-- 0007_review_conteudo.sql (t_4e8020a8)
-- Adiciona o conteúdo do review: título e texto escritos pelo admin.
-- Aditiva e nula: não remove nem altera colunas existentes; reviews antigos ficam com NULL.
-- NÃO aplicar em produção sem backup e OK explícito do devops/Patrick.

alter table public.reviews add column if not exists review_title text;
alter table public.reviews add column if not exists review_body text;
