# Runbook: Hotfix (esteira menor — `hotfix/*` direto na `main` e back-promotion)

**Responsável**: <preencher: pessoa/time>
**Última verificação**: AAAA-MM-DD
**Ambientes**: Dev, Prod

## Objetivo

Corrigir um bug de Prod a partir da `main` (espelho de Prod), sem passar pelo UAT da integração,
e **replicar** a correção na `develop` (issue + PR manual) — ver
[ADR-021](../adr/template/021-hotfix-e-back-promotion.md) e
[ADR-025](../adr/template/025-hotfix-replicado-por-issue.md). Só vale com o bloco `esteira` ligado;
sem ele, uma correção é um PR comum na `main` ([deploy-uat.md](./deploy-uat.md) →
[deploy-prod.md](./deploy-prod.md)).

Fluxo: `hotfix/*` → PR para `main` (squash) → deploy de Prod direto (sem UAT) → Release → o CI
abre a **issue** `Replicar na develop o hotfix vX.Y.Z` (label `esteira-replicacao`; não abre PR) →
você refaz a correção numa branch `backpromotion/*` e carimba `git merge -s ours origin/main` → PR
para a `develop` mergeado com **merge commit** (título `chore(release): back-promotion de vX.Y.Z`).
Enquanto a issue estiver aberta (ou até o novo UAT subir), a **promoção fica bloqueada**
([promover-prod.md](./promover-prod.md)). Se o próprio workflow `Back-promotion` falhar, ele abre a
mesma issue, com o link do run.

**Critério**: correção com "cara de projeto" (regra de negócio, várias partes, migração não
trivial, precisa de aceite) → **não** é hotfix: entra por `develop` (esteira maior, com UAT).

## Pré-condições

- Bug de Prod diagnosticado (`superpowers:systematic-debugging`) e o humano concordou que é hotfix
  pelo critério acima.
- Correção testada em Dev (regressão com teste que falha antes e passa depois).
- Migração, se houver, aditiva e já aplicada em Prod ([migracao-banco.md](./migracao-banco.md)).

## Pre-flight

1. [R0] Conferir a conta `gh` ativa: `gh auth status --active` → `<preencher: conta do repo>` (regra 5 do `CLAUDE.md`).
2. [R0] Conferir a esteira: `node scripts/esteira/index.mjs ativa` mostra `ativa=true` e `prefixoHotfix` (padrão `hotfix/`).
3. [R0] Conferir a base: `git fetch origin && git status -sb` sem mudanças pendentes.

## Passos

1. [R1] Criar a branch a partir da `main`: `git switch -c hotfix/<descricao> origin/main`, commitar a correção e o teste.
   Verificar: `git merge-base --is-ancestor origin/main HEAD && echo ok` → `ok`; `npm run lint && npm run type-check && npm test` → exit 0.
2. [R1] Publicar e abrir o PR com base `main`: `git push -u origin hotfix/<descricao>` e `gh pr create --base main --fill` (título `fix(<escopo>): …`; template de PR preenchido, seção `## UAT` **desmarcada**).
   Verificar: `gh pr view --json baseRefName,headRefName` → `main` / `hotfix/<descricao>`.
3. [R0] Aguardar os checks e a `Regressão (UAT)` contra o preview do PR: `gh pr checks <n> --watch`.
   Verificar: todos `pass`, exceto o `PR gate`, que espera o passo 4.
4. [R3] Humano: na seção `## UAT` do PR, marcar "UAT não se aplica — hotfix (testado em Dev)" e avisar.
   Verificar: `gh pr checks <n>` mostra `PR gate` `pass`.
5. [R3] Humano: fazer o merge do PR na `main` com **squash** e avisar.
   Verificar: `gh pr view <n> --json state,mergeCommit` → `MERGED`; anotar o `mergeCommit`.
6. [R0] Acompanhar o deploy de Prod do hotfix: `gh run list --workflow deploy.yml --branch main --limit 1` e `gh run watch <run-id>`; depois `gh run list --workflow release.yml --limit 1`.
   Verificar: `Deploy` e `Release` verdes; `gh release view --repo <preencher: owner/repo>` mostra a tag nova no `mergeCommit`. Deploy vermelho → [rollback.md](./rollback.md).
7. [R0] Smoke test em Prod: `curl -s -o /dev/null -w '%{http_code}' https://<preencher: domínio de Prod>/`.
   Verificar: `200` e o bug não se reproduz.
8. [R0] Conferir a issue de replicação aberta pelo CI: `gh issue list --label esteira-replicacao --state open --json number,title`.
   Verificar: uma issue `Replicar na <develop> o hotfix vX.Y.Z` (ou `Back-promotion falhou para <sha>`, com o link do run). Nenhuma (workflow não rodou) → passo 9; presente → passo 10.
9. [R3] Humano: só se não há issue, re-rodar a Release/Back-promotion que não rodou (`gh run rerun <run-id> --failed` ou _Re-run failed jobs_ no Actions; o agente é barrado pelo `protect-main`) e avisar; se não passar, abrir a issue à mão com o label `esteira-replicacao` (`gh issue create --label esteira-replicacao --title 'Replicar na develop o hotfix vX.Y.Z' --body '<PR de origem, SHA e arquivos do hotfix>'`).
   Verificar: `gh issue list --label esteira-replicacao --state open` lista a issue.
10. [R1] Preparar a replicação: `git fetch origin && git switch -c backpromotion/vX.Y.Z origin/develop`. Refazer a correção **só se ela se aplicar** à `develop` (ela pode ter divergido; sem cherry-pick, com teste) e commitar. Depois, **sempre**, carimbar a ancestralidade: `git merge -s ours origin/main` (guarde o commit de merge; o conteúdo da `develop` não muda).
    Verificar: `git merge-base --is-ancestor origin/main HEAD && echo ok` → `ok`; `npm run lint && npm run type-check && npm test` → exit 0.
11. [R1] Publicar e abrir o PR com base `develop`: `git push -u origin backpromotion/vX.Y.Z` e `gh pr create --base develop --title 'chore(release): back-promotion de vX.Y.Z' --body 'Replica o hotfix vX.Y.Z. Closes #<issue>'` (a seção de PR segue o template; o `PR gate` recusa se o head não contiver a `main`).
    Verificar: `gh pr checks <n> --watch` verde, incluindo o `PR gate`.
12. [R3] Humano: mergear o PR na `develop` com **Create a merge commit** (nunca squash: ele descarta o carimbo), fechar a issue (o `Closes #` **não** fecha: a base do PR é a `develop`, e o GitHub só fecha por palavra-chave quando a base é a branch padrão; feche à mão com `gh issue close <n>` depois do merge) e avisar.
    Verificar: `git fetch origin && git merge-base --is-ancestor origin/main origin/develop && echo ok` → `ok`; `gh issue list --label esteira-replicacao --state open` vazio.
13. [R0] Aguardar o novo deploy de UAT e a regressão: `gh run list --workflow deploy.yml --branch develop --limit 1` e `gh run watch <run-id>`.
    Verificar: Deployment `uat` novo `success` e check `Regressão (UAT)` (`esteira-uat`) verde no SHA da `develop`; a promoção está desbloqueada.

## Verificação final

- Prod servindo o `mergeCommit` do hotfix, tag `vX.Y.Z` criada, smoke ok.
- Issue de replicação fechada; PR `backpromotion/*` mergeado com merge commit; `main` ancestral da `develop`; UAT redeployado.

## Rollback

1. [R2] Se o hotfix piorou Prod: [rollback.md](./rollback.md) (bloco **Rollback** do runbook do host) — pedir aprovação.
   Verificar: o deploy anterior serve Prod e o smoke test passa.
2. [R1] Reverter o hotfix por outro PR `hotfix/revert-<sha>` (`git revert <sha>`), seguindo este runbook do passo 2.
   Verificar: `gh pr checks <n> --watch` verde.

## Registro

Comentário no PR do hotfix (`gh pr comment <n> --body-file <arquivo>`): runbook + `Última verificação`,
motivo de ser hotfix (critério), merge (quem/quando), deploy de Prod, tag, smoke, número da issue de replicação, o PR
`backpromotion/*` e o merge dele, resultado final (`ok` | `rollback` | `interrompido`).
