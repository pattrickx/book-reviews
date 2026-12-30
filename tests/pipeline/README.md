# Pipeline harness (incompleto)

Execute `bash tests/pipeline/run.sh [workflow ...]` na raiz. O container usa Docker-in-Docker isolado e o repositório é montado somente leitura.

O runner lê os quatro YAMLs e contém a execução textual dos blocos `run` com substituição estrita de inputs/secrets. **Este protótipo ainda não provisiona VPS falsa nem executa cenários**: termina com código 2 após validar os YAMLs. Não é evidência de deploy/rollback. Não acessa rede externa nem produção.
