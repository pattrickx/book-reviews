# Pré-plano: desafogar o kanban e colocar em produção o que já está pronto

Executar **antes** de [PLANO-IMPLEMENTACAO.md](PLANO-IMPLEMENTACAO.md).

- Quadro: `livrinho-book-reviews` (`~/.hermes/kanban/boards/livrinho-book-reviews/kanban.db`)
- Projeto: `/home/hermes/projects/shrimpdev/book-reviews`
- Estado lido em 2026-12-30, 00:40 UTC. Último commit do projeto: `175d8e7`. O quadro é vivo: refazer a checagem da Fase 0 antes de agir.
- Os 10 cards abertos estão **pausados** (`scheduled`) desde 29/12, 23:55, a pedido do Patrick, à espera deste plano. Nenhum worker está rodando.
- Quem recebe e conduz: `project-manager`. Modelos, jeito de agir de cada agente e o comando `modelo` estão na seção 0 do plano principal e valem aqui também.

## 1. Resumo

O código está quase pronto. O que travou foi o processo:

- **O backend está pronto:** aprovado em homologação e versionado. Falta só promover a imagem.
- **O frontend está pronto no disco, mas não no git.** Quatro dos 11 arquivos da release têm versão final fora do commit, e por isso QA e segurança não conseguem aprovar.
- **Falta um commit do front para destravar o resto.** Ensaiei numa cópia tudo o que o card dele pede: os 29 testes de navegador passaram.

O pré-plano reduz os 10 cards abertos a uma fila de 8, com uma única publicação em homologação e uma em produção.

```mermaid
flowchart LR
  B["t_5758d76c<br/>backend: encerrar"] --> S
  F["t_649af734<br/>front: commit"] --> Q["t_8268ad20<br/>QA do pacote"]
  F --> S["t_c37142ef<br/>segurança"]
  Q --> H["t_71061b7d<br/>devops: homologação"]
  H --> R["t_e93be146<br/>QA em homologação"]
  R --> P["t_39b7d09d<br/>devops: produção"]
  S --> P
  P --> N["N1 (novo)<br/>QA em produção"]
  N --> D["t_7821db8e<br/>registro"]
  D --> M["Plano principal"]
```

## 2. Quadro x projeto

### Situação de cada parte

| Parte | O que o quadro diz | O que existe de fato |
|---|---|---|
| Migração `0008` | Aplicada (`t_6403e3e6`) | Confirmado: a API de homologação devolve autor, ano, ISBN e gênero. O banco é **o mesmo** da produção |
| Backend | `t_5758d76c` pausado, sem conclusão | Pronto. Commits `4f1eb5b` (código) e `175d8e7` (só teste). Reexecutei a suíte numa exportação limpa do commit: **187 passed** |
| Backend em homologação | Publicado | `book-reviews-backend:hml-t2ddaf8b3`, digest `sha256:d8904dc9d5093a93870d23bc12084031e7515c6ef7348f353bfd46b837c95c76` |
| Backend em produção | Aguardando | Ainda `hml-tc35dd429`. A API pública não devolve os dados do livro |
| Frontend | `t_649af734` pausado, sem commit | Pronto no disco, incompleto no git |
| Frontend em homologação | Reprovado | 6 dos 11 arquivos iguais aos do disco. Diferem `index.html`, `review.html`, `app.js`, `review-meta.js` e `style.css` |
| Frontend em produção | Aguardando | Versão antiga; `/assets/review-meta.js` responde 404 |

### Arquivos da release fora do git

| Arquivo | Situação |
|---|---|
| `admin/reviews/new.html` | Modificado, sem commit |
| `assets/admin.js` | Modificado, sem commit |
| `login.html` | Nunca versionado |
| `assets/data.js` | Nunca versionado |

Também nunca foram versionados `assets/seo.js`, `assets/favicon.svg`, `assets/og-default.png` e quatro dos seis arquivos de teste. Eles não mudam no site, mas sem eles uma exportação do commit dá 404 e o teste falha.

### Defeitos do pacote que reprovariam a release
Encontrados nesta análise e incluídos no card do front:

1. **Redirecionamento para fora do site.** Testado no navegador: `/login.html?next=/\evil.example/x` leva a pessoa para outro site depois do login. O card de segurança pede justamente essa checagem.
2. **Cache antigo.** `login.html` carrega `app.js?v=8` e `new.html` carrega `admin.js?v=2`, os mesmos números já em produção com conteúdo diferente. O Cloudflare guarda esses arquivos por 4 horas, então as páginas novas rodariam com JavaScript velho.
3. **Testes que não testam o commit.** Cinco dos seis arquivos `*.spec.js` têm a porta 4173 fixa, e nela há um servidor da **pasta original**. O QA exportaria o commit e, sem perceber, testaria o disco. O sexto usa a 8088, que serve uma versão antiga.

O fluxo pedido já funciona no candidato. Testado no navegador, com a API simulada: visitante clica em "Escrever review", vai ao login e volta ao formulário.

## 3. Por que travou

Foram 98 cards criados só em 29/12. De 271 execuções no quadro, 152 terminaram, 89 bloquearam e 14 caíram. O devops concluiu 18 de 69.

| # | Causa | Evidência | Correção |
|---|---|---|---|
| C1 | **Cota do Copilot esgotada.** O agente cai para modelos gratuitos ou locais e quase para | `t_649af734` começou às 21:36 num modelo gratuito, com até 40 min entre passos, e não fez nenhum commit. O log mostra `quota_exceeded`. A última recusa foi às 22:11; às 23:56 front e back já respondiam em `claude-opus-5.6` | Começar uma execução nova, no modelo certo, e conferir com `modelo` (regra R7) |
| C2 | **Worker parado que parece vivo.** O sinal de vida continua, e o card fica preso | `t_5758d76c` terminou o trabalho às 21:43 e não fez mais nada | Encerrar com a prova (Fase 1) |
| C3 | **QA reprovado marcado como "concluído".** Para o quadro, concluído libera o próximo card | `t_b689eeb5` e `t_3c5cdc5b` foram encerrados como REPROVADO, e o deploy foi disparado e bloqueou em seguida | Regra R1 |
| C4 | **Chave SSH errada ou ausente.** | Nove cards do devops bloquearam com `Permission denied (publickey)`. O registro cita uma chave que não funciona neste servidor; a do runbook funciona e mantém o túnel aberto | Caminho exato no card |
| C5 | **Skill inexistente no perfil.** | `t_65bd731d` caiu 8 vezes com `kanban_skills_unavailable`: pedia `livrinho-vps-deploy`, que só existe no `qa-specialist` | Não pedir skill nos cards; regra R3 |
| C6 | **Aprovação de arquivos soltos no disco.** Os hashes mudam e a aprovação perde o valor | Dois manifestos diferentes para os mesmos 11 arquivos | Manifesto gerado do commit |
| C7 | **Pasta errada em homologação.** O contêiner serve `site-postdeploy-failed-20261229T170545Z/`, não `site/` | Runbook, seção 0 | Corrigir junto com a publicação |
| C8 | **Portas repetidas em duas máquinas.** 8090 e 8091 existem na VPS (homologação) e também aqui, em contêineres antigos | Um card do devops confundiu as duas. O teste de login que "falha" roda na porta 8088, que serve uma versão antiga | Parar os contêineres locais antigos |
| C9 | **Cards duplicados e em série.** | `t_bd7f17b9` repete `t_39b7d09d`; `t_71061b7d` e `t_585e199e` são duas metades da mesma ação | Unir (Fase 1) |
| C10 | **Regras contraditórias sobre deploy.** O `SOUL.md` dos agentes diz que todo deploy já está autorizado; as skills do projeto exigem um "sim" para cada um | `project-manager/skills/shrimpdev/livrinho-book-reviews-ops` e `qa-specialist/skills/devops/livrinho-vps-deploy` | Seção 4 |
| C11 | **Relato errado de modelo fraco.** | Às 00:24, já em modelo local, o worker do front escreveu que `assets/admin.js` não está no commit. Está: ele esqueceu o prefixo `shrimpdev/` no caminho | Conferir no git; desconsiderar esse comentário |
| C12 | **Instruções antigas no título e nos comentários.** Alguns títulos têm até 626 letras de instrução, e o worker lê tudo | O título de `t_71061b7d` proíbe recriar o nginx; o texto novo manda recriar | A Fase 1 troca título e texto juntos |

## 4. Autorização do Patrick

A SOUL de todos os agentes já autoriza deploy e commit, com APROVADO do QA: não parar para perguntar. Como duas skills do projeto ainda pedem um "sim", o Patrick envia junto com este plano:

> Autorizo, depois do APROVADO do QA e da segurança: publicar em homologação e em produção a release descrita em `PRE-PLANO-KANBAN.md`, incluindo os commits necessários, a recriação do contêiner `book-reviews-web-hml` e a troca do contêiner `book-reviews-backend`. Não autorizo apagar dados, rodar migração, mudar DNS, rede ou credenciais.

O PM cola essa frase, quando recebida, como comentário em `t_71061b7d` e `t_39b7d09d`.

Fora isso, só chamar o Patrick se: a cota do Copilot acabar de novo (resolver pode gerar custo), a segurança apontar problema alto ou crítico, ou o rollback falhar.

## 5. Regras durante a release

- **R1. Reprovado não é concluído.** O revisor que reprovar usa `block` com o motivo. O PM cria um card de correção, liga como pai (`link <correção> <card>`) e usa `unblock`: o card espera e volta sozinho para a fila quando a correção terminar. `complete` é só para APROVADO.
- **R2. A fonte é o commit.** Hashes vêm de `git show <commit>:<arquivo>`, nunca do disco. A aprovação vale enquanto o commit não mudar.
- **R3. Duas quedas seguidas: parar.** Ler `~/.hermes/profiles/<perfil>/logs/managed-worker.log` antes de tentar de novo.
- **R4. Um card por vez na VPS**, sempre do `devops-specialist`.
- **R5. Fila congelada.** Até N1 terminar, só entram correções desta release. Ideias novas vão para o plano principal.
- **R6. Bloqueio exige pedido concreto.** Dizer o que falta, de quem e onde. Esperar outro card é dependência, não bloqueio.
- **R7. Modelo certo.** Conferir com `modelo <card> <perfil>` (plano principal, 0.4) ao receber cada entrega. Esperado: `claude-opus-5.6` com subagentes em `gpt-6-luna` no card do front; `gpt-6-luna` em QA, segurança e devops. Se caiu para `solar`, `nemotron` ou `Qwen`: com cota, `reclaim`; sem cota, pausar e avisar o Patrick. Para `bibliotecario`, tudo bem.
- **R8. Arquivar com cuidado.** Um pai arquivado conta como cumprido e **libera os filhos**. Religar os filhos antes.
- **R9. Sinal de vida não é progresso.** Mais de 20 minutos sem atividade no `modelo`: ler o log e usar `reclaim`.
- **R10. Correção com outro subagente.** Dentro de um card, `action continue` não funciona, embora a SOUL do front e do back mande usar.

## 6. Fase 0: conferir (project-manager)

```bash
K="hermes kanban --board livrinho-book-reviews"
$K list
cd /home/hermes/projects
git log --oneline 175d8e7..HEAD -- shrimpdev/book-reviews
git status --short -- shrimpdev/book-reviews/admin shrimpdev/book-reviews/assets shrimpdev/book-reviews/login.html
for p in front-end-specialist qa-specialist security-specialist devops-specialist; do
  echo "$p: $(grep -h 'API call #' ~/.hermes/profiles/$p/logs/agent.log | tail -1 | grep -oE '^[0-9: -]+|model=[^ ]+ provider=[^ ]+' | tr '\n' ' ')"
done
```

| Se | Então |
|---|---|
| Já houver commit do front depois de `175d8e7` | Conferir contra o card F (seção 8). Se cumprir tudo, encerrar `t_649af734` com esse hash em vez de liberá-lo |
| O último modelo de algum agente não for `provider=copilot` | Conferir a cota antes da Fase 1. Sem cota, parar e avisar o Patrick |
| `t_5758d76c` já estiver concluído | Pular o encerramento |
| Algum card não estiver em `scheduled` | Alguém mexeu depois deste plano. Entender o que mudou antes de rodar a Fase 1 |

## 7. Fase 1: arrumar o quadro (project-manager)

A ordem importa: religar, arquivar os duplicados, trocar título e texto e só então tirar da pausa. Assim nenhum card dispara antes da hora nem com instrução velha.

**Passo 1. Religar, arquivar e trocar os textos.** O script lê os blocos da seção 8 e junta o bloco `COMUM` a cada um. Trocar `--aplicar` por `--ver` mostra o que ele faria, sem mudar nada. Repetir não duplica.

```bash
python3 - --aplicar <<'PY'
import json, re, subprocess, sys
PLANO = "/home/hermes/projects/shrimpdev/book-reviews/prototipos/v2/PRE-PLANO-KANBAN.md"
aplicar = "--aplicar" in sys.argv
blocos = re.findall(r'^```text card=(\S+)(?: titulo="([^"]+)")?\n(.*?)^```', open(PLANO).read(), re.M | re.S)
comum = next(c for i, _, c in blocos if i == "COMUM")
textos = {i: (t, c + "\n" + comum) for i, t, c in blocos if i != "COMUM"}

def k(*args, entrada=None):
    if not aplicar:
        print("hermes kanban", *(a if len(a) < 70 else a[:67] + "..." for a in args))
        return "{}"
    r = subprocess.run(["hermes", "kanban", "--board", "livrinho-book-reviews", *args], input=entrada, text=True, capture_output=True)
    if r.returncode:
        sys.exit(f"PAROU em {args[:3]}: {r.stderr or r.stdout}")
    return r.stdout

titulo, corpo = textos.pop("N1")
n1 = json.loads(k("create", titulo, "--assignee", "qa-specialist", "--parent", "t_39b7d09d", "--priority", "80",
                  "--body-file", "-", "--idempotency-key", "livrinho-qa-pos-prod-20261229", "--json", entrada=corpo)).get("id", "N1")
k("link", "t_71061b7d", "t_e93be146")      # QA em homologação espera a publicação única
k("link", n1, "t_7821db8e")                # o registro passa a ser o último
if not aplicar or "t_8268ad20" in json.loads(k("show", "t_c37142ef", "--json"))["parents"]:
    k("unlink", "t_8268ad20", "t_c37142ef")    # segurança em paralelo com o QA do pacote
for card, motivo in (("t_585e199e", "Unido a t_71061b7d."), ("t_bd7f17b9", "Duplicado de t_39b7d09d.")):
    if not aplicar or json.loads(k("show", card, "--json"))["task"]["status"] != "archived":
        k("comment", card, motivo)
        k("archive", card)
for card, (titulo, corpo) in textos.items():
    k("edit", card, "--title", titulo, "--body", corpo)
print("N1 =", n1)
PY
```

**Passo 2.** Colar a frase da seção 4 em `t_71061b7d` e `t_39b7d09d`, com `comment`.

**Passo 3. Tirar da pausa.** O quadro não deixa concluir um card pausado, por isso o `unblock` vem antes do `complete`, na mesma linha:

```bash
K="hermes kanban --board livrinho-book-reviews"
$K unblock t_5758d76c && $K complete t_5758d76c --force \
  --result "Backend pronto: 4f1eb5b (código) + 175d8e7 (só teste)" \
  --summary "187 passed em exportação limpa do commit. Código igual ao da imagem hml-t2ddaf8b3. Encerrado pelo PM."
$K unblock t_8268ad20 t_c37142ef t_71061b7d t_e93be146 t_39b7d09d t_7821db8e   # voltam para todo e esperam os pais
$K unblock t_649af734 --reason "Plano enviado pelo Patrick. Seguir o texto novo do card."
$K list
```

**Pronto quando:** 8 cards abertos, só `t_649af734` na fila ou em execução, os demais em `todo` e nenhum bloqueado ou pausado.

## 8. Fase 2: os cards

```text card=COMUM
--- REGRAS DESTA RELEASE ---
PLANO: /home/hermes/projects/shrimpdev/book-reviews/prototipos/v2/PRE-PLANO-KANBAN.md. Leia as seções citadas.
Este texto e o título SUBSTITUEM tudo o que foi escrito antes no card. Ignore instruções de comentários anteriores a 30/12.
GIT: repositório /home/hermes/projects; no git, os caminhos começam com shrimpdev/book-reviews/. Adicione arquivo por arquivo.
  Nunca use add . , add -A, push, reset nem stash. Se aparecer index.lock, espere e repita.
PORTAS desta máquina que NÃO servem o commit: 4173 (pasta original), 80, 8088 e 8090 a 8094 (contêineres antigos).
LIMITES: só os cards do devops acessam a VPS. Ninguém grava no banco, que é o mesmo em homologação e produção.
FIM: complete exige prova: commit, comandos e saída. Revisor que reprovar usa block com o motivo, nunca complete.
```

### F. `t_649af734` · front-end-specialist · commit da release

Primeiro card real no formato planejador com subagentes. O trabalho é pequeno e serve de piloto para o plano principal.

```text card=t_649af734 titulo="Release · front: commit completo dos 11 arquivos"
OBJETIVO: um commit com o frontend completo da release, testável fora da pasta original. Sem deploy.
PASTA: /home/hermes/projects/shrimpdev/book-reviews. Base: HEAD atual.
VISUAL: não muda nada. NÃO aplicar shrimpdev/brand-design.

MUDANÇAS:
1. Versionar como estão no disco: admin/reviews/new.html, assets/admin.js, login.html, assets/data.js, assets/seo.js,
   assets/favicon.svg, assets/og-default.png.
2. assets/app.js, em initLogin: trocar a validação de next. Hoje "/\evil.example" sai do site. No lugar de
   const target e window.location.href:
     let target = "/admin/reviews/new.html";
     try {
       const u = new URL(next || target, location.origin);
       if (u.origin === location.origin && !/^\/login(\.html)?\/?$/.test(u.pathname)) target = u.href;
     } catch (e) {}
     location.replace(target);
3. Versões de cache: app.js ?v=12 (index, review, login) | admin.js ?v=3 (new) | style.css ?v=7 (login, new).
   review.html: remover a segunda carga de review-meta.js (?v=1).
4. Testes, nos seis *.spec.js: o endereço vem de process.env.LB_BASE, com http://127.0.0.1:4173 só como padrão.
   lb_authz.spec.js: responder 401 em /api/auth/session com page.route e criar um teste para cada next externo:
   //evil.example/x, /\evil.example/x e https://evil.example/x terminam em /admin/reviews/new.html.
   Versionar os seis arquivos.

FATIAS SUGERIDAS (a divisão é sua): a. itens 1 a 3. b. item 4. Podem ser paralelas: não têm arquivo em comum.
FICAM COM VOCÊ: ler o diff inteiro, rodar o aceite e fazer o commit.
NÃO INCLUIR: nginx.conf, *.png da raiz, DEPLOYMENT_REGISTRY.md, prototipos/, .env, *.bak, api/, node_modules.

ACEITE: roteiro da seção 9.1 no commit: 187 passed no backend e 29 passed no navegador; manifesto da seção 9 com 11 linhas
  e nenhum FALTA.
ENTREGAR: hash do commit, git show --stat, as duas saídas e o manifesto.
```

### Q. `t_8268ad20` · qa-specialist · pacote da release

```text card=t_8268ad20 titulo="Release · QA do commit do front"
OBJETIVO: aprovar o COMMIT entregue em t_649af734. Tudo local, sem SSH. Não corrigir nada.
1. Rodar o roteiro da seção 9.1. Esperado: 187 passed e 29 passed. O log do servidor precisa ter requisições: se estiver
   vazio, os testes foram para outra porta e não valem.
2. git show --stat: só arquivos listados no card do front. Nenhum .env, chave, *.bak ou outro projeto.
3. No navegador, nessa mesma exportação, com /api/auth/session e /api/auth/login simulados: clicar em "Escrever review" ->
   login -> entrar -> formulário visível.
4. Gerar o manifesto da seção 9 e registrar no card: é a referência de t_71061b7d, t_e93be146, t_39b7d09d e do QA final.
DEFEITOS CONHECIDOS, que não reprovam: seção 10.
VEREDITO: APROVADO (complete, com hash e manifesto) ou REPROVADO (block, com passos, esperado e obtido).
```

### S. `t_c37142ef` · security-specialist · em paralelo com Q

```text card=t_c37142ef titulo="Release · revisão de segurança"
OBJETIVO: revisar a release pelo git. Só leitura; não depende do disco nem do QA.
LER: git show 4f1eb5b, git show 175d8e7 e git show <commit de t_649af734>.
RESPONDA CADA ITEM com arquivo e linha:
1. O next do login resiste a //x, /\x, https://x e javascript:?
2. Gravar, publicar, apagar e extrair exigem sessão?
3. O cookie de sessão é HttpOnly, Secure e SameSite?
4. Os dados da API são escapados antes de ir para o HTML, em app.js e review-meta.js?
5. Há segredo em arquivo servido, log ou mensagem de erro?
FORA DO ESCOPO: arquivos internos servidos pelo nginx e "Sair" que não encerra a sessão. Já existem em produção, não pioram
  com esta release e estão no PLANO-IMPLEMENTACAO.md.
VEREDITO: APROVADO (complete) ou achados com gravidade. Alto ou crítico: block, com a correção sugerida.
```

### H. `t_71061b7d` · devops-specialist · homologação, publicação única

```text card=t_71061b7d titulo="Release · homologação: publicar o commit e corrigir a pasta servida"
PRÉ-CONDIÇÃO: t_8268ad20 com APROVADO no texto.
OBJETIVO: homologação servindo exatamente o commit aprovado, a partir de site/.
Substitui também t_585e199e. Segurança já aprovou com condições em t_89f7afc3.
SÓ HOMOLOGAÇÃO: não tocar /opt/book-reviews, book-reviews-web, book-reviews-backend, DNS nem rede.

ACESSO (a outra chave do repositório não funciona neste servidor):
  ssh -i /home/hermes/projects/credentials/gabriella_vps/ssh-key-2026-06-10.key -o IdentitiesOnly=yes \
      -o BatchMode=yes ubuntu@147.15.74.174 hostname        -> instance-20260610-1814

1. Nesta máquina, parar (sem remover) os contêineres antigos que confundem os testes:
     docker stop t-nginxt2 t-sitemap-h t-sitemap-i t-sitemap-j br-ci5 br-static
2. Na VPS, registrar: docker inspect de book-reviews-web-hml, inode e hashes da pasta servida hoje.
3. Backup com data de site/, da pasta servida hoje e de nginx-hml.conf. Validar pela seção 2.1 do runbook
   docs/rollback-runbook-hml.md.
4. Copiar para ~/book-reviews-hml/site os 11 arquivos extraídos do commit. Conferir com o manifesto de t_8268ad20.
5. nginx-hml.conf: livrinhos.shrimpdev.com como host padrão; /sitemap-book-reviews.xml -> 404. Rodar nginx -t.
6. Recriar SÓ book-reviews-web-hml com site/ montado em /usr/share/nginx/html, mantendo 127.0.0.1:8091,
   a rede hml-net e as demais opções do inspect.
7. Conferir em 127.0.0.1:8091, com Host livrinhos.shrimpdev.com: 11 de 11 hashes iguais ao manifesto,
   /sitemap-book-reviews.xml 404 e /api/reviews 200 com book_author.
FALHOU: voltar a configuração e a montagem anteriores, conferir e registrar.
O backend de homologação não muda.
```

### R. `t_e93be146` · qa-specialist · teste em homologação

```text card=t_e93be146 titulo="Release · QA em homologação, só leitura"
OBJETIVO: validar em homologação, SÓ LEITURA. O banco é o mesmo da produção: nenhum POST, PATCH ou DELETE.
ACESSO: túnel http://127.0.0.1:18091 com Host livrinhos.shrimpdev.com. Não usar a 8091 desta máquina.
1. 11 de 11 hashes iguais ao manifesto de t_8268ad20.
2. Home (carrossel e lista) e review: capa carregada; autor do livro "Agustina Bazterrica", com rótulo.
   author_name é null no único review: o esperado é "Autor da review não informado". Isso NÃO reprova.
3. 360, 390, 768 e 1280 px sem rolagem lateral e sem erro de console, exceto o 401 da sessão.
4. "Escrever review" sem sessão -> /login.html?next=%2Fadmin%2Freviews%2Fnew.html.
   A volta depois do login já foi provada em t_8268ad20. Não é preciso senha.
DEFEITOS CONHECIDOS: seção 10.
VEREDITO: APROVADO (complete, com commit e hashes) ou REPROVADO (block, com passos, esperado e obtido).
```

### P. `t_39b7d09d` · devops-specialist · produção

```text card=t_39b7d09d titulo="Release · produção: backend e frontend"
PRÉ-CONDIÇÕES: t_e93be146 e t_c37142ef com APROVADO no texto (não basta estarem concluídos), para o mesmo commit.
Mesma chave e mesmo servidor de t_71061b7d. Pasta: /opt/book-reviews.

1. Registrar imagem e digest em execução. Backup: sudo cp -a /opt/book-reviews /opt/book-reviews.bak-<UTC>.
2. Backend: promover book-reviews-backend:hml-t2ddaf8b3 (sha256:d8904dc9...95c76) SEM reconstruir.
   Renomear o atual para book-reviews-backend-old-<UTC>; manter porta 8000, rede, restart e variáveis,
   sem imprimir valores. Nenhuma migração: a 0008 já está aplicada.
3. Conferir: /health 200; /api/reviews 200 com book_author preenchido; logs sem erro novo.
4. Frontend: copiar os 11 arquivos do commit POR CIMA dos atuais. Assets primeiro, HTML por último.
   Não trocar a pasta nem usar mv: o contêiner perde a montagem. nginx.conf não muda, sem reload.
5. Conferir hashes na origem e depois no domínio público, com as URLs ?v= novas e User-Agent de navegador.
FALHOU: rollback imediato (seção 11).
ENTREGAR: digest, hashes, backup, comandos de rollback e horário.
```

### N1. QA pós-produção · qa-specialist

```text card=N1 titulo="Release · QA em produção, só leitura"
OBJETIVO: confirmar a release em https://livrinhos.shrimpdev.com, SÓ LEITURA.
1. 11 de 11 hashes iguais ao manifesto, pelas URLs que as páginas usam.
2. /api/reviews e /api/reviews/saboroso-cadaver: 200 com autor, ano, ISBN, gênero e preço.
3. Home e review em 390 e 1280 px, com capa e autor do livro; "Escrever review" -> login com next.
4. POST /api/reviews sem sessão -> 401.
REPROVADO: block e pedido imediato de rollback ao devops-specialist.
```

### D. `t_7821db8e` · bibliotecario · registro

```text card=t_7821db8e titulo="Release · registro no DEPLOYMENT_REGISTRY e no runbook"
PASTA: /home/hermes/projects/shrimpdev/book-reviews.
Atualizar, só com provas dos cards:
1. DEPLOYMENT_REGISTRY.md: commits, digest, hashes, backups, verificações e rollback desta release.
2. docs/rollback-runbook-hml.md: a pasta servida em homologação agora é site/; nova tabela de hashes.
3. Corrigir no registro a chave SSH e avisar que deploy.sh aponta para outro servidor.
4. Corrigir o rollback de frontend que usa rm -rf /opt/book-reviews: recriar a pasta quebra a montagem.
Commit só desses dois arquivos.
```

## 9. Manifesto da release

Gerado sempre do commit:

```bash
cd /home/hermes/projects
C=<hash do commit do front>
for f in index.html review.html login.html admin/reviews/new.html \
         assets/admin.js assets/app.js assets/data.js assets/review-meta.js assets/style.css \
         robots.txt sitemap.xml; do
  git cat-file -e "$C:shrimpdev/book-reviews/$f" || { echo "FALTA NO COMMIT: $f"; continue; }
  echo "$(git show "$C:shrimpdev/book-reviews/$f" | sha256sum | cut -d' ' -f1)  $f"
done
```

São 11 linhas e nenhum "FALTA". `assets/seo.js` e `assets/favicon.svg` já estão publicados e não mudam.

### 9.1 Testar o commit

O mesmo roteiro para o front (aceite) e para o QA (veredito):

```bash
O=/home/hermes/projects/shrimpdev/book-reviews
C=<hash do commit do front>
D=$(mktemp -d); git -C /home/hermes/projects archive $C shrimpdev/book-reviews | tar x -C $D
cd $D/shrimpdev/book-reviews && ln -s $O/node_modules node_modules
(cd app && $O/.venv-test/bin/python -m pytest -q -p no:cacheprovider)            # 187 passed
for f in assets/*.js; do node --check $f || echo "ERRO $f"; done
python3 -m http.server 18477 --bind 127.0.0.1 > $D/servidor.log 2>&1 & S=$!
sleep 1
LB_BASE=http://127.0.0.1:18477 node node_modules/@playwright/test/cli.js test --reporter=line   # 29 passed
kill $S; echo "requisições: $(grep -c GET $D/servidor.log)"                       # precisa ser maior que zero
```

## 10. Defeitos conhecidos, aceitos nesta release

Já existem em produção e são corrigidos no plano principal. **Não reprovam esta release:**

- "Publicar" cria um rascunho em vez de publicar.
- "Sair" não encerra a sessão no servidor.
- "Ver review" abre a Amazon quando há link de afiliado.
- O formulário obriga a preencher autor, ano, ISBN, gênero e capa.
- O nginx serve arquivos internos do projeto.
- A lista da API não tem ordem definida.
- A prévia do editor quebra com título e capa manuais, sem produto extraído. Aceito pelo Patrick em 30/12 como não reprovador. Já corrigido no commit `06aed1a` (`t_0e924795`): não gera trabalho no plano principal.

**Até o plano principal entrar, não criar reviews pelo formulário** esperando que apareçam no site.

## 11. Rollback de produção

1. **Frontend:** copiar os 11 arquivos de `/opt/book-reviews.bak-<UTC>` por cima dos atuais, HTML primeiro. `assets/review-meta.js` não existia e pode ficar.
2. **Backend:** `docker rm -f book-reviews-backend && docker rename book-reviews-backend-old-<UTC> book-reviews-backend && docker start book-reviews-backend`
3. Conferir `/health`, home, review e `/api/reviews`.

O banco não muda nesta release. Nunca rodar `0008_books_metadados.down.sql`: ele apaga os dados dos livros.

Voltar se `/health` falhar, a home ou o review não abrir, o login não carregar ou houver 5xx repetido.

## 12. Passagem para o plano principal

Começar só quando:

- [ ] N1 está APROVADO e `t_7821db8e` está concluído
- [ ] O quadro não tem card aberto da release
- [ ] Produção, homologação e git têm os mesmos 11 hashes
- [ ] A cota do Copilot está disponível para `front-end-specialist` e `back-end-specialist`
- [ ] O PM anotou como o front se saiu com subagentes em `t_649af734`: se foi mal, criar BE-1 e FE-1 já divididos em partes menores

Depois, seguir a seção 0 do [PLANO-IMPLEMENTACAO.md](PLANO-IMPLEMENTACAO.md): preparar o worktree e criar os cards com o script da seção 8.1. As regras da seção 5 deste documento continuam valendo.
