# Verificações de release do backend

| Verificação | Deploy | Rollback |
|---|---|---|
| `GET /health` e `GET /api/reviews` | API direta (8000) e nginx (80), HTTP 200 | API direta (8000) e nginx (80), HTTP 200 |
| Autor nos itens | `book_author` presente | Não obrigatório (compatibilidade) |
| `GET /api/auth/session` sem cookie | HTTP 401 | HTTP 401 |
| Nginx com `Host: livrinhos.shrimpdev.com` | Verificado na porta 80 | Verificado na porta 80 |

O deploy captura o ambiente real do contêiner, remove padrões da imagem e grava
um env-file restrito. Diagnósticos exibem apenas nomes de variáveis.

Rollback não trava por diferença de credenciais: avisa quais nomes diferem e
reativa o contêiner preservado com as credenciais antigas. Como a senha antiga
já vazou, troque as credenciais logo após o rollback. Contêineres preservados
não são apagados; a limpeza é manual.

Para rodar o harness: `bash tests/pipeline/run.sh`.
