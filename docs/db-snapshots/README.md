# Snapshots de banco (somente leitura)

Dump de produção (projeto vwcypbhehubkiryfetqx), coletado em 2026-12-27 ~03:00Z:

- Comando: `docker run --network host -e PGPASSWORD postgres:17 pg_dump -h aws-0-us-west-2.pooler.supabase.com -p 5432 -U schema_reader.vwcypbhehubkiryfetqx -d postgres --schema-only --no-owner --no-privileges -n public`
  (senha passada por variável de ambiente, nunca na linha de comando nem neste arquivo; `postgres:17` porque o servidor é 17.12 e pg_dump 16 recusa)
- Arquivo: `prod_schema_public_2026-12-27T0300Z.sql` (sha256 5ceea04a4e1774e8170d4c12a7038913053a6ae90fadeac6801ec6d610a5d449)
- RLS e policies: `rls_prod_2026-12-27T0300Z.txt` (consulta em pg_class.relrowsecurity e pg_policies, via psql no mesmo usuário)
  Resultado: RLS habilitado em affiliate_links, authors, books, reviews; nenhuma policy.

Estado de produção confirmado: 0005 já aplicada (authors, books, affiliate_links existem; reviews tem book_id, author_id, affiliate_tag, extraction_status).
