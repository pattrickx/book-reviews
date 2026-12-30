# Verificações de release do backend

| Verificação | Deploy | Rollback |
|---|---|---|
| `GET /health` e `GET /api/reviews` | API direta (8000) e nginx (80), HTTP 200 | API direta (8000) e nginx (80), HTTP 200 |
| Autor nos itens | `book_author` presente | Não obrigatório (compatibilidade) |
| `GET /api/auth/session` sem cookie | HTTP 401 | HTTP 401 |
| Nginx com `Host: livrinhos.shrimpdev.com` | Verificado na porta 80, incluindo JSON de reviews | Verificado na porta 80, incluindo JSON e sessão 401 |

O deploy e o rollback usam um handler único em `EXIT`. Em falha após a troca,
o handler decide pela existência dos nomes de contêiner, restaura o backend
anterior, aguarda `/health` na porta 8000 e recarrega o nginx para atualizar o
IP do upstream. Se a restauração falhar, é necessária intervenção manual. Em
sucesso, o handler apenas limpa os temporários.

O deploy captura o ambiente real do contêiner com `umask 077`, remove padrões
da imagem e grava um env-file restrito. Diagnósticos exibem apenas nomes de
variáveis. Segredos diferentes após deploy falham; no rollback apenas geram
aviso e o rollback prossegue. Contêineres preservados não são apagados; a
limpeza é manual.

Para rodar o harness: `bash tests/pipeline/run.sh`.
