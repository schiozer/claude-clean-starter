# Hotfix replicado na `develop` por issue (sem PR automático de back-promotion)

**Status**: Aprovada (decisão do usuário; sem feature toggle)
**Origem**: issue #28; falha real do `Back-promotion` no primeiro hotfix de um projeto derivado.
**Substitui**: decisões 4–8 do [ADR-021](../../adr/template/021-hotfix-e-back-promotion.md).

## Problema

O `back-promotion.yml` abre um PR `main` → `develop`. Com a `develop` à frente, o merge conflita e a
correção pode nem se aplicar; no primeiro hotfix de um projeto derivado o job falhou **sem aviso**, a
`main` ficou com um commit fora da `develop` e o FF do `Promover para Prod` foi recusado
("há back-promotion pendente"), sem apontar o que fazer.

## Decisão (issue #28 + um acréscimo)

1. Hotfix como hoje: `hotfix/*` → PR base `main` (squash) → Prod direto → Release.
2. O `back-promotion.yml` abre uma **issue** `Replicar na develop o hotfix vX.Y.Z` (label
   `esteira-replicacao`) com o PR de origem, o SHA e os arquivos alterados. Não abre PR.
3. Correção refeita à mão numa branch `backpromotion/*` a partir da `develop`, com teste, só se se
   aplicar; no mesmo PR, `git merge -s ours origin/main` (carimbo de ancestralidade).
4. PR para a `develop` com **merge commit** (o squash descarta o carimbo); fecha a issue.
5. **Promoção bloqueada** enquanto houver issue aberta com o label, com mensagem que aponta a issue.
6. **Acréscimo**: se o próprio `back-promotion.yml` falhar, abre a mesma issue (label igual) com o
   link do run, para a falha nunca mais passar em silêncio e a promoção também ficar bloqueada.

## Critérios de aceitação

- CT-ESTEIRA-013 reescrito: hotfix na `main` → issue aberta com PR de origem, SHA e arquivos;
  idempotente (mesma versão → nada muda; nova versão com issue aberta → comentário).
- `promover` falha antes de qualquer outro passo, citando `#N`, se há issue aberta com o label.
- Falha do workflow de back-promotion → issue com o link do run.
- `pr-gate`: PR `backpromotion/*` → `develop` só passa se a produção for ancestral do head.
- ADR-021 atualizado (decisões 4–8 substituídas), runbook `hotfix.md` com o fluxo manual.
- Sem o bloco `esteira`: nada muda (no-op com aviso).

## Fora de escopo

Automatizar a correção na `develop`; mudar o fluxo do hotfix em si; feature toggle (decidido: não).
