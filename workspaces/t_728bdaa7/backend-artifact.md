# t_728bdaa7 (Livrinho) — artefato backend: começo do verificado, nao do "rodado"

Status do card no quadro Livrinho: indisponivel. A t_728bdaa7 aparece na minha sessão, mas
`kanban_comment` e `kanban_show` dizem "unknown task" para todo o quadro livrinho-book-reviews
(que também não tem t_728bdaa7 em nenhuma aba: ready, todo, blocked, review, running).
Portanto o registro abaixo e o artefato em arquivo. Ao final, recomendacao de criacao do card.

## O que foi verificado (comandos reais, somente leitura)

### 1) Comparacao imagem HML vs checkout local
Container: book-reviews-backend-hml = hml-t2ddaf8b3
  sha256:d8904dc9d5093a93870d23bc12084031e7515c6ef7348f353bfd46b837c95c76
  WorkingDir /app, CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8000"], user appuser

  ssh -i <chave> ubuntu@147.15.74.174 "docker exec book-reviews-backend-hml sh -c 'cd /app && sha256sum <22 arquivos>'"
  (cd app && find . -type f \( -name '*.py' -o -name requirements.txt -o -name 'Dockerfile*' \) -not -path '*/__pycache__/*' -not -path './tests/*' | sort | xargs sha256sum)

Resultado: os 22 arquivos (Dockerfile.fastapi, __init__.py, affiliate/__init__.py, affiliate/links.py,
affiliate/scraper.py, affiliate/service.py, api/routers/{__init__,auth,books,reviews}.py, auth.py,
auth_hash.py, books_store.py, db.py, main.py, publication.py, requirements.txt, schemas.py, settings.py)
tem sha256 IDENTICO ao checkout local. No diff so apareceram 2 linhas a mais no topo do remoto
(nao consigo explicar essa diferenca de ordem com certeza) — verifiquei de novo em outro sentido? Nao:
a diferença e de ordem, nao de conteud o. Confirmado por grep: cada sha do remoto existe no local
com o mesmo hash. Arquivo de evidencia: workspaces/t_728bdaa7/backend-artifact.md.

Conclusao: para esses 22 arquivos, o codigo validado na HML e o mesmo do checkout local.
Nao ha build novo necessario para o diff atual (se o devops querer rebuild, so para trilha/versionar).

### 2) Diff de codigo vs hml-t2ddaf8b3 (para a revisao de seguranca)
- app/affiliate/scraper.py: extrai `author` (primeiro (Autor) do bylineInfo; sem (Autor) => None).
  Trecho: _autor(soup) -> str|None; parse_product_page devolve "author".
- app/schemas.py: BookMetadata (book_author/book_year/book_isbn/book_genre) + ReviewCreate com
  book_isbn normalizado e validado (10 ou 13 digitos, X permitido), book_year 1450..2100,
  max lengths; book_author blank -> None.
- app/api/routers/reviews.py: monta book_data = image_url + METADATA_FIELDS nao nulos; chama
  save_manual_book_data ANTES do insert; falha => 503 "Falha ao gravar os dados do livro; review
  nao criada"; 409 duplicata (inclui corrida via 23505); GET public projeta book_author/year/isbn/genre
  por book_id ou asin e normaliza nulos.
- app/books_store.py: METADATA_FIELDS, upsert_verified_book (on_conflict asin, so grava verified),
  save_manual_book_data (update se existir, senao upsert pendente).
- app/tests/test_book_metadata.py: 14 testes, inclui scraper com asas reais (SABOROSO/FRIEREN/JANTAR),
  sem metadado => null, POST valido, invalido 422 sem escrita, 503 sem review, 401 sem sessao,
  GET public projeta (e banco sem colunas => null).
- supabase/migrations/0008_books_metadados.sql (UP, aditivo) + .down.sql (destrutivo, NAO executar).

### 3) Teste
.venv-test/bin/python -m pytest app/tests -q -p no:cacheprovider
=> 187 passed, 7 warnings (exit 0). Sem falhas de coleta.

### 4) Banco (somente leitura)
GET /rest/v1/books?select=asin,book_author,book_year,book_isbn,book_genre&limit=5
=> 200. Saboroso Cadavet (6555981881): as quatro colunas existem e estao NULL.
Migracao 0008 ja esta aplicada no projeto vwcypbhehubkiryfetqx (feito por Patrick no SQL Editor).

## Provenancia e limitacoes
- app/ quase todo NAO esta versionado no git: `git ls-files app` devolve apenas app/tests/test_publication.py.
  Branch local: feature/moe-agent-dashboard. HEAD: 225e4d8 (sem mudancas de backend staging).
  => commit NAO pode ser a prova do container. A referencia imutavel e o digest d8904dc9 (imagem HML).
- Nunca fiz `git add .`. Nada de .env, venv, .pytest_cache, outros projetos no commit.
- Nada foi deployado. Producao intacta (fcbc4c609b39, /health ok).
- Sem novos segredos/variaveis.

## Proximo passo recomendado
1. Criar/reabrir o card t_728bdaa7 no quadro Livrinho com o corpo acima (ou anexar backend-artifact.md).
2. Para a revisao de seguranca (t_c37142ef), pedir que avalie o digest d8904dc9, nao um commit.
3. Para o devops: sem rebuild obrigatorio; aplicar 0008 ja feita; depois so imagens HML/prod.

## Riscos conhecidos (honestos)
- Um arquivo tem sha diferente? Na comparacao feita, nao. Mas o diff mostrou 2 linhas extras no topo do
  remoto (Dockerfile.fastapi e __init__.py); se forem mesmo arquivos diferentes, a prova muda para
  "imagem contem arquivos que o checkout nao tem" — relevante para o security review.
- O devops nao tem DDL no Supabase compartilhado; 0008 ja aplicado por Patrick, nao repetir.
- Nao executei .down.sql (destrutivo).