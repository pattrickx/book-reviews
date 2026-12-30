# Verificações de release do backend

| Verificação | Deploy | Rollback |
|---|---|---|
| `GET /health` | HTTP 200 | HTTP 200 |
| `GET /api/reviews` | HTTP 200, objeto com `items` lista | HTTP 200, objeto com `items` lista |
| Autor | Todo item contém `book_author` (null permitido) | Não obrigatório para compatibilidade da imagem atual |
| `GET /api/auth/session` sem cookie | HTTP 401 | HTTP 401 |
| API via porta 80, `Host: livrinhos.shrimpdev.com` | — | HTTP 200 com JSON `items` válido |

O deploy obtém as variáveis do contêiner ativo via `docker inspect`, remove
valores padrão da imagem e variáveis `PATH`/`PYTHON_*`, e grava o env-file com
permissão restrita. A validação cita apenas `SESSION_SECRET` e
`ADMIN_PASSWORD_HASH`; os valores não são exibidos.

Não usar `docker compose up`: o `.env` atual não corresponde aos valores
ativos do contêiner; recriar pela configuração local mudaria as credenciais e
quebraria o login. O rollback compara os segredos do backend ativo e do backup
antes de trocar contêineres. Se forem diferentes, recusa a operação para não
reativar credenciais antigas (incluindo a senha vazada).

Testes: `python -m pytest app/tests/test_back_workflow_checks.py -q`.
