# Harness isolado de deploy/rollback

Execute na raiz do repositório com `timeout 900 bash tests/pipeline/run.sh`; argumentos opcionais selecionam cenários numerados de 1 a 22. Sem argumentos, executa os 8 obrigatórios e 14 extras. O cenário 21 comprova usuário efetivo ubuntu não privilegiado, ancestral existente sem travessia e alvo oculto: deploy recusa sem criar backup/READY; restore manual (simulação e escrita) e o trap de restore automático extraído do workflow recusam com zero mutação/reload e backup byte-idêntico. Controle de alvo realmente ausente publica `new` e restaura com instrumentação positiva. O teste usa Docker-in-Docker descartável; não conecta a uma VPS real nem altera os contêineres do host. Os arquivos do repositório entram somente leitura e os workflows são lidos sem modificação.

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

## Fonte confiável e regressões adicionais

14–17 preservam recusa de cópia parcial, backup inválido, legado somente leitura e paridade dos validadores.
18 prova recusa exclusiva no mesmo SHA/run ID; arquivos, manifesto e READY anteriores são byte-idênticos mesmo com falha de cópia preparada.
19 compara inventário do commit candidato com backup/restore, preservando fixtures, protótipos e legado não versionado.
22 injeta erro de leitura sintético no `find` do backup com saída parcial coincidente: quatro pontos no deploy, simulação/restore manual e trap automático recusam com zero escrita/reload, sem novo READY e backup íntegro. Controles sem erro publicam/restauram com instrumentação positiva.
20 recusa fonte ausente e inventário reduzido com hashes/contador coerentes, com zero escrita/reload, e controle positivo íntegro.

O inventário usa `git ls-tree -r` do SHA candidato, somente modos 100644/100755: nginx.conf, HTMLs diretamente na raiz e arquivos sob assets/admin. O archive recebe exatamente essa lista. O rollback manual obtém o SHA do identificador solicitado `/opt/book-reviews-backup-<SHA>-<run_id>`, confirma commit e ancestralidade na main buscada do repositório confiável com checkout completo e deriva novamente a mesma lista; não lê a fonte no backup. Transmite a lista em base64 no comando SSH, sem gravar na VPS durante simulação. Compara obrigatoriamente a lista completa com o manifesto antes de escrita/reload. Fonte ausente/divergente é recusada; checksums e contador internos não estabelecem completude. O vínculo é o SHA completo do identificador do deploy, não metadados autoafirmados no backup; renomear para SHA diferente com inventário diferente é recusado. Não autentica conteúdo contra administrador que controla todo o backup; esse não é o modelo de integridade pretendido.

## Shims

- `ssh`: valida destino e host key; executa localmente como ubuntu via sudo, repassando stdin ao bash.
- `scp`: copia apenas para o filesystem temporário simulado e ajusta proprietário.
- `gh`: simula resultado de CI usando a lista fixa de SHAs verdes; o commit noci fica bloqueado.
- `uname`: informa a arquitetura aarch64 esperada pelo workflow, embora o host do harness seja amd64.
- `docker`: encaminha ao daemon interno, permite injeção fail-once e remove `--platform linux/arm64` para build local.

## Limites

O harness verifica a lógica dos scripts reais dos workflows em uma VPS falsa com contêineres reais dentro do daemon isolado. O host de execução é amd64 simulando aarch64; builds não comprovam execução ARM64. Não valida credenciais, rede ou VPS de produção.
## Manifest projection/trusted read failures (23)

`bash tests/pipeline/run.sh 23` injects matching-output exit 74 in `cut -f2`
and trusted-inventory `cat`, only inside synthetic DIND fixtures. Three deploy
refusals cover the standalone projection, conditional candidate validator and
trusted read. Manual simulate/restore reject projection failure; the automatic
trap rejects both failures; all three copied validators reject a failed trusted
file read in a conditional invocation. Every refusal requires zero site-write
and reload instrumentation, unchanged site hashes and byte-identical backup;
deploy refuses before READY. Intact deploy/restore controls prove instrumentation.
Manual workflows normally use the independently fetched inventory variable, so
the trusted-file branch is additionally exercised directly in each validator.
