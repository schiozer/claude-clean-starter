#!/usr/bin/env node
// Replicação do hotfix na integração (spec hotfix-replicado-issue, CT-ESTEIRA-013; substitui as
// decisões 4–8 do ADR-021): depois de um hotfix na produção, abre uma **issue** pedindo a
// replicação na `integracao` (label `esteira-replicacao`). Não abre PR: o merge direto
// `producao` → `integracao` conflitava e a correção pode nem se aplicar. O humano refaz a
// correção numa branch `backpromotion/*` (se couber) e carimba a ancestralidade com
// `git merge -s ours`. Enquanto a issue estiver aberta, a promoção é bloqueada (promover.mjs).
// Com `--falha` (passo `if: failure()` do workflow) abre a mesma issue com o link do run, para a
// falha nunca passar em silêncio. Usa o GITHUB_TOKEN (só issues). Sem o bloco `esteira`: no-op.

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { makeGithubClient } from '../github-api.mjs'
import { lerEsteira } from './config.mjs'
import { PREFIXO_BACKPROMOTION } from './regras.mjs'

export const LABEL_REPLICACAO = 'esteira-replicacao'

const TAG_SEMVER = /^v\d+\.\d+\.\d+$/
const curto = (sha) => String(sha).slice(0, 7)

/**
 * @typedef {import('./config.mjs').Esteira} Esteira
 * @typedef {{ call: (method: string, path: string, body?: unknown) => Promise<any> }} GithubApi
 */

/** Título da issue; também é a chave de idempotência. */
export const tituloDaReplicacao = ({ esteira, tag, sha }) =>
  `Replicar na ${esteira.integracao} o hotfix ${tag ?? curto(sha)}`

export const tituloDaFalha = ({ sha }) => `Back-promotion falhou para ${curto(sha)}`

/**
 * Corpo da issue: o que foi corrigido (PR de origem, SHA, arquivos) e os passos do runbook.
 * @param {{ esteira: Esteira, tag: string | null, sha: string,
 *   prs: { number: number, title: string, html_url?: string }[], arquivos: string[] }} args
 */
export function corpoDaReplicacao({ esteira, tag, sha, prs, arquivos }) {
  const { producao, integracao } = esteira
  const versao = tag ?? curto(sha)
  const origem = prs.length
    ? prs.map((pr) => `- #${pr.number} ${pr.title}`)
    : ['- (nenhum PR associado ao commit)']
  const lista = arquivos.length ? arquivos.map((a) => `- \`${a}\``) : ['- (não informados)']
  const semTag = tag
    ? []
    : [
        '',
        `Sem tag vX.Y.Z em ${curto(sha)} (a Release foi pulada): o título do PR usa o SHA. O PR`,
        'gate pede `chore(release): back-promotion de vX.Y.Z`; ajuste se houver tag depois.',
      ]
  return [
    `Hotfix ${versao} entrou na \`${producao}\` e ainda não está na \`${integracao}\`.`,
    '',
    '## Origem',
    '',
    ...origem,
    `- SHA: \`${sha}\``,
    '',
    '## Arquivos alterados',
    '',
    ...lista,
    '',
    '## O que fazer (runbook `hotfix.md`)',
    '',
    `1. Crie a branch \`${PREFIXO_BACKPROMOTION}<descrição>\` a partir da \`${integracao}\`.`,
    '2. Refaça a correção à mão, com teste, **só se ela se aplicar** à integração (ela pode ter',
    '   divergido; não faça cherry-pick nem merge direto da produção).',
    `3. No mesmo PR, carimbe a ancestralidade: \`git merge -s ours origin/${producao}\`.`,
    `4. Abra o PR para a \`${integracao}\` com título \`chore(release): back-promotion de ${versao}\`,`,
    '   mergeie com "Create a merge commit" (o squash descarta o carimbo) e feche esta issue.',
    ...semTag,
    '',
    `Enquanto esta issue estiver aberta, a promoção para Prod fica bloqueada.`,
  ].join('\n')
}

/**
 * Tag `vX.Y.Z` que aponta para o SHA, ou null.
 * @param {{ paginate: (path: string) => Promise<any[]> }} github
 * @param {string} sha
 */
export async function tagDoSha(github, sha) {
  const tags = await github.paginate('/tags')
  return tags.find((t) => TAG_SEMVER.test(t.name) && t.commit?.sha === sha)?.name ?? null
}

/** Issues abertas com o label (a API de issues também devolve PRs: descartados). */
async function issuesAbertas(github) {
  const lista = await github.call(
    'GET',
    `/issues?state=open&labels=${LABEL_REPLICACAO}&per_page=100`
  )
  return (lista ?? []).filter((i) => !i.pull_request)
}

async function criarIssue(github, { title, body }) {
  const criada = await github.call('POST', '/issues', { title, body, labels: [LABEL_REPLICACAO] })
  return criada.number
}

/**
 * CT-ESTEIRA-013: abre a issue de replicação. Mesmo título aberto → nada muda; outra issue aberta
 * com o label (hotfix anterior ainda pendente) → comenta a nova versão nela.
 * @param {{ github: GithubApi, esteira: Esteira, tag: string | null, sha: string,
 *   log?: (msg: string) => void }} args
 * @returns {Promise<{ numero: number, criada: boolean }>}
 */
export async function abrirReplicacao({ github, esteira, tag, sha, log = () => {} }) {
  const title = tituloDaReplicacao({ esteira, tag, sha })
  const abertas = await issuesAbertas(github)

  const igual = abertas.find((i) => i.title === title)
  if (igual) {
    log(`issue #${igual.number} já está em dia (${title})`)
    return { numero: igual.number, criada: false }
  }

  const [prs, commit] = await Promise.all([
    github.call('GET', `/commits/${sha}/pulls`),
    github.call('GET', `/commits/${sha}`),
  ])
  const arquivos = (commit?.files ?? []).map((f) => f.filename)

  if (abertas.length) {
    const [pendente] = abertas
    await github.call('POST', `/issues/${pendente.number}/comments`, {
      body: [
        `Novo hotfix na \`${esteira.producao}\`: ${tag ?? curto(sha)} (\`${sha}\`).`,
        '',
        'Replique-o também (mesmo PR `backpromotion/*`, que precisa conter a produção).',
        ...(arquivos.length ? ['', 'Arquivos:', ...arquivos.map((a) => `- \`${a}\``)] : []),
      ].join('\n'),
    })
    log(`issue #${pendente.number} recebeu o hotfix ${tag ?? curto(sha)}`)
    return { numero: pendente.number, criada: false }
  }

  const numero = await criarIssue(github, {
    title,
    body: corpoDaReplicacao({ esteira, tag, sha, prs: prs ?? [], arquivos }),
  })
  log(`issue #${numero} aberta: ${title}`)
  return { numero, criada: true }
}

/**
 * Falha do próprio workflow: mesma issue/label, com o link do run. Idempotente por título.
 * @param {{ github: GithubApi, esteira: Esteira, runUrl: string, sha: string,
 *   log?: (msg: string) => void }} args
 * @returns {Promise<{ numero: number, criada: boolean }>}
 */
export async function abrirIssueDeFalha({ github, esteira, runUrl, sha, log = () => {} }) {
  const title = tituloDaFalha({ sha })
  const existente = (await issuesAbertas(github)).find((i) => i.title === title)
  if (existente) {
    log(`issue #${existente.number} de falha já está aberta`)
    return { numero: existente.number, criada: false }
  }
  const { producao, integracao } = esteira
  const numero = await criarIssue(github, {
    title,
    body: [
      `O workflow Back-promotion falhou para o commit \`${sha}\` da \`${producao}\`: o hotfix pode`,
      `não ter sido replicado na \`${integracao}\`.`,
      '',
      `Run com o erro: ${runUrl}`,
      '',
      `Replique o hotfix à mão (runbook \`hotfix.md\`): branch \`${PREFIXO_BACKPROMOTION}<descrição>\``,
      `a partir da \`${integracao}\`, correção se aplicável e \`git merge -s ours origin/${producao}\`;`,
      'PR com "Create a merge commit". Enquanto esta issue estiver aberta, a promoção fica bloqueada.',
    ].join('\n'),
  })
  log(`issue #${numero} aberta: ${title}`)
  return { numero, criada: true }
}

// ---------------------------------------------------------------- CLI

const isMain = process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const log = (msg) => process.stdout.write(`back-promotion: ${msg}\n`)
  try {
    const esteira = lerEsteira()
    if (!esteira) {
      process.stdout.write('::warning::Esteira desligada: sem replicação de hotfix.\n')
    } else {
      const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL, BACKPROMOTION_SHA } = process.env
      if (!GITHUB_TOKEN || !GITHUB_REPOSITORY || !BACKPROMOTION_SHA) {
        throw new Error(
          'back-promotion: GITHUB_TOKEN, GITHUB_REPOSITORY e BACKPROMOTION_SHA são obrigatórios'
        )
      }
      const github = makeGithubClient({
        token: GITHUB_TOKEN,
        repository: GITHUB_REPOSITORY,
        apiUrl: GITHUB_API_URL || undefined,
        userAgent: 'esteira-back-promotion',
      })
      if (process.argv.includes('--falha')) {
        const runUrl = process.env.BACKPROMOTION_RUN_URL
        if (!runUrl)
          throw new Error('back-promotion: BACKPROMOTION_RUN_URL é obrigatória em --falha')
        await abrirIssueDeFalha({ github, esteira, runUrl, sha: BACKPROMOTION_SHA, log })
      } else {
        const tag = await tagDoSha(github, BACKPROMOTION_SHA)
        if (!tag) {
          process.stdout.write(
            `::warning::Sem tag vX.Y.Z em ${curto(BACKPROMOTION_SHA)} (Release pulada): título pelo SHA.\n`
          )
        }
        await abrirReplicacao({ github, esteira, tag, sha: BACKPROMOTION_SHA, log })
      }
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(1)
  }
}
