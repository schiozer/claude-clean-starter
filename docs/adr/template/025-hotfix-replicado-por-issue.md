# 025. Hotfix replicado na `develop` por issue (sem PR automático de back-promotion)

**Data**: 2026-12-04
**Status**: Aceito — substitui as decisões 4–8 da [ADR-021](./021-hotfix-e-back-promotion.md)

## Contexto

A [ADR-021](./021-hotfix-e-back-promotion.md) mandava o `back-promotion.yml` abrir um PR `main` →
`develop` depois de cada hotfix. Com a `develop` à frente da `main`, esse merge conflita e a
correção pode nem se aplicar à integração. No primeiro hotfix de um projeto derivado (issue #28) o
job falhou **sem aviso**: a `main` ficou com um commit fora da `develop` e o fast-forward do
`Promover para Prod` foi recusado ("há back-promotion pendente"), sem apontar o que fazer.

Vale só com o bloco `esteira` ligado ([ADR-020](./020-esteira-integracao-e-promocao.md)).

## Decisão

1. O fluxo do hotfix não muda: `hotfix/*` → PR base `main` (squash) → Prod direto → Release.
2. O `back-promotion.yml` abre uma **issue** `Replicar na develop o hotfix vX.Y.Z` (label
   `esteira-replicacao`) com o PR de origem, o SHA, os arquivos alterados e os passos do runbook.
   Não abre PR. Usa só o `GITHUB_TOKEN` (`issues: write`): sem token de App nem Environment.
3. A correção é **refeita à mão** numa branch `backpromotion/*` a partir da `develop`, com teste e
   só se se aplicar. No mesmo PR, `git merge -s ours origin/main` carimba a ancestralidade.
4. O PR vai para a `develop` com **merge commit** (o squash descarta o carimbo) e a issue é fechada à mão depois do merge (a palavra-chave `Closes` só vale para PR na branch padrão). O
   `PR gate` exige que o head de um PR `backpromotion/*` contenha a `main` (falha fechada, inclusive
   com checkout raso).
5. A **promoção fica bloqueada** enquanto houver issue aberta com o label: o `promover` falha antes
   de qualquer outro passo, citando `#N`.
6. Se o próprio `back-promotion.yml` falhar, um passo final abre a mesma issue (`Back-promotion
falhou para <sha>`, mesmo label) com o link do run: a falha nunca mais passa em silêncio e a
   promoção também fica bloqueada.

## Consequências

**Fica mais fácil**

- A falha deixa de ser silenciosa; a causa do bloqueio da promoção aparece (issue e mensagem).
- Sem conflito de merge automático nem PR de CI que não dispara checks; sem credencial da App no
  `back-promotion.yml`.

**Fica mais difícil / dívidas assumidas**

- A replicação é trabalho manual do time; até fechar a issue e o novo UAT subir, a promoção para.
- Hotfix seguido de outro com a issue aberta: o 2º vira comentário na issue pendente.
- O carimbo (`merge -s ours`) registra a `main` como ancestral sem trazer o conteúdo: se a correção
  se aplica, ela precisa estar no mesmo PR.

## Alternativas Consideradas

- **Manter o PR automático (ADR-021)** — descartada: conflita, não avisa quando falha e gera PR
  que não reflete a correção aplicável.
- **Cherry-pick automático** — descartada: diverge o histórico e quebra a ancestralidade.
- **Automatizar a correção na `develop`** — fora de escopo: depende de julgamento de cada caso.
- **Só bloquear a promoção, sem issue** — descartada: o bloqueio sem rastro foi o problema original.
