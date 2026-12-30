# CI/CD do Livrinho (aprovado — execução nos cards CI/CD 1 a 7)

## Aprovado pelo Patrick (30/12)
- Runner: **hospedado no GitHub** (não instalar serviço no VPS).
- Chave de deploy: **reusar** `gabriella_vps` como secret `VPS_SSH_KEY` do repositório.
- **Workflows separados** para front e back.

## Arquitetura
1. CI de front e CI de back, separados, em PR e push na `main`, com os comandos prontos pelos cards 2 e 3. Incluem busca de segredos.
2. Deploy de front e deploy de back, separados e manuais (`workflow_dispatch` com o SHA). Recusam SHA fora da `main` ou sem CI verde. O disparo manual substitui o ambiente protegido que o plano gratuito não oferece.
3. O runner envia o código do SHA por SSH; a VPS não precisa de credencial do GitHub. VPS é aarch64: build da imagem no host, tag pelo SHA.
4. Front: backup, assets primeiro, HTML por último, conferir hashes. `nginx.conf` é montado como arquivo único: gravar no mesmo arquivo, sem `mv`, depois `nginx -t` e reload. Nunca apagar `/opt/book-reviews` nem o `.env`.
5. Back: preservar o contêiner anterior e as variáveis atuais; conferir `/health`, `/api/reviews` com `book_author`, `/api/auth/session` 401.
6. Falha na verificação: rollback automático e run vermelho. Rollback manual separado para front e back.
7. Um deploy por vez, permissões mínimas, actions por SHA, `known_hosts`.
8. Secrets: `VPS_SSH_KEY` e `VPS_HOST`.
9. Teste com curl/navegador; `urllib` recebe 403 do Cloudflare.

## Antes do primeiro deploy (obrigatório)
- Repositório alinhar o `nginx.conf` endurecido e o layout do backend que roda na VPS.
- `.env` da VPS com `SESSION_SECRET`/`ADMIN_PASSWORD_HASH` como variáveis (hoje literais no compose da VPS).
- Imagem do backend na VPS vem do repo (build pelo SHA), não da imagem antiga `hml-t2ddaf8b3`.
- QA aprova o SHA e a segurança aprova o PR do workflow.

## Regra
Deploy só após QA aprovado e segurança aprovada. Rollback pelo workflow, com backup.
