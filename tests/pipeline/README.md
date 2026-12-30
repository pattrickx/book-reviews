# Harness isolado de deploy/rollback

Execute na raiz do repositório com `timeout 900 bash tests/pipeline/run.sh`; argumentos opcionais selecionam cenários numerados de 1 a 13. Sem argumentos, executa os 8 obrigatórios e 5 extras. O teste usa Docker-in-Docker descartável; não conecta a uma VPS real nem altera os contêineres do host. Os arquivos do repositório entram somente leitura e os workflows são lidos sem modificação.

## Cenários

1. Deploy front saudável; release publicado e backup criado.
2. Configuração nginx inválida; falha sem alteração dos hashes e site anterior saudável.
3. Deploy front seguido de rollback e comparação integral.
4. Rollback front rejeitando caminho externo e backup inexistente.
5. Deploy backend saudável; imagem/ID novos e contêiner anterior preservado.
6. Deploy backend com falha HTTP em Host; restauração automática.
7. Rollback backend; anterior volta e contêiner que saiu é preservado.
8. Rollback backend rejeitando nomes inválidos/inexistentes sem alteração.
9. Injeção de falha ao renomear no rollback automático.
10. Injeção de falha ao criar o novo backend.
11. Commits sem CI bem-sucedido bloqueados para front e backend.
12. Arquivo legado ilegível fora dos alvos preservado; alvo real ilegível recusado antes de alterações.
13. Falha injetada após escrita; restauração automática integral do front e health HTTP.

## Shims

- `ssh`: valida destino e host key; executa localmente como ubuntu via sudo, repassando stdin ao bash.
- `scp`: copia apenas para o filesystem temporário simulado e ajusta proprietário.
- `gh`: simula resultado de CI usando a lista fixa de SHAs verdes; o commit noci fica bloqueado.
- `uname`: informa a arquitetura aarch64 esperada pelo workflow, embora o host do harness seja amd64.
- `docker`: encaminha ao daemon interno, permite injeção fail-once e remove `--platform linux/arm64` para build local.

## Limites

O harness verifica a lógica dos scripts reais dos workflows em uma VPS falsa com contêineres reais dentro do daemon isolado. O host de execução é amd64 simulando aarch64; builds não comprovam execução ARM64. Não valida credenciais, rede ou VPS de produção.
