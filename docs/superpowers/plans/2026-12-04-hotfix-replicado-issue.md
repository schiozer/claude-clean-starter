# Hotfix replicado por issue — plano

**Spec:** `docs/superpowers/specs/2026-12-04-hotfix-replicado-issue-design.md`. TDD (teste antes). Perfil do template; pt-BR; sem `any`; sem `console.log`.

### Task 1: `scripts/esteira/backPromotion.mjs` abre issue
- Substituir `abrirBackPromotion` por `abrirReplicacao({ github, esteira, tag, sha, log })`: issue título `Replicar na <integracao> o hotfix <tag|sha curto>`, label `esteira-replicacao`, corpo com PR de origem (`GET /commits/{sha}/pulls`), SHA, lista de arquivos (`GET /commits/{sha}`, `files[].filename`) e os passos do runbook `hotfix.md` (branch `backpromotion/*` da develop, correção se aplicável, `git merge -s ours origin/<producao>`, PR merge commit título `chore(release): back-promotion de vX.Y.Z`). Idempotente: issue aberta com o mesmo título → nada; issue aberta com o label e título diferente → comentário com a nova versão.
- Novo `abrirIssueDeFalha({ github, esteira, runUrl, sha })`: issue `Back-promotion falhou para <sha curto>` com label `esteira-replicacao` e o link do run; idempotente por título.
- CLI: `node scripts/esteira/backPromotion.mjs` (replicação) e `--falha` (usa `BACKPROMOTION_RUN_URL`). Remover o código de PR (`corpoDaBackPromotion`, `prAberto`, `mergeavel`, `avisarConflito`, `tituloDaBackPromotion`) se nada mais o usa; manter `tagDoSha`.
- Testes em `tests/unit/esteiraBackPromotion.test.ts` (reescrever CT-ESTEIRA-013): cria issue com PR/SHA/arquivos; idempotência; comentário em nova versão; issue de falha; sem PR criado.

### Task 2: `.github/workflows/back-promotion.yml`
- Job `abrir` → "Abrir a issue de replicação": sem App token nem `environment: production`; `permissions: contents: read, issues: write`; usa `GITHUB_TOKEN`. Passo final `if: failure()` roda `node scripts/esteira/backPromotion.mjs --falha` com `BACKPROMOTION_RUN_URL` (`${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}`). Atualizar o comentário do cabeçalho. Ajustar `tests/unit/esteiraWorkflows.test.ts`.

### Task 3: `scripts/esteira/promover.mjs` bloqueia pela issue
- Antes de `ultimoOk`/qualquer outro passo (depois da checagem de `promotores`), `GET /issues?state=open&labels=esteira-replicacao`; se houver (ignorando PRs), `throw new Error('promover: há replicação de hotfix pendente na <integracao> (#N: <título>): faça o PR backpromotion/* (merge -s ours) e aguarde o novo deploy de UAT')`. Atualizar a mensagem do erro de não-ancestral para apontar o `hotfix.md`. Testes em `tests/unit/esteiraPromover.test.ts`: bloqueia com `#N`; sem issue segue; PR ignorado.

### Task 4: `scripts/pr-gate.mjs` — carimbo obrigatório
- PR `backpromotion/*` → `develop`: o head precisa conter a produção (`git merge-base --is-ancestor origin/<producao> <head sha>`); senão erro "a branch precisa conter a main: rode `git merge -s ours origin/main`". Garantir que o `pr-gate.yml` tenha histórico suficiente (fetch da produção). Testes no arquivo de teste existente do pr-gate. Se o histórico raso impedir a checagem de forma confiável, falhe fechado com mensagem clara, não ignore.

### Task 5: docs
- `docs/adr/template/021-hotfix-e-back-promotion.md`: marcar as decisões 4–8 como substituídas pela nova ADR; criar `docs/adr/template/025-hotfix-replicado-por-issue.md` (Contexto/Decisão/Consequências/Alternativas, baseado na spec). `docs/runbooks/hotfix.md`: reescrever a parte da back-promotion como fluxo manual (passos 3–5 da spec) e o bloqueio da promoção; `docs/runbooks/promover-prod.md` e `README.md`/`CLAUDE.md` se citarem o PR automático. `npm run check:runbooks` ok.

### Verificação final
`npm run lint`, `npm run type-check`, `npm test`, `npm run check:runbooks`, `npm run check:cenarios` (se existir). Commits `tipo(escopo): msg` terminando com `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Nunca push/PR/merge.
