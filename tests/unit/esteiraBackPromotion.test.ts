import { describe, it, expect, vi } from 'vitest'
import {
  abrirIssueDeFalha,
  abrirReplicacao,
  corpoDaReplicacao,
  tagDoSha,
  tituloDaReplicacao,
} from '../../scripts/esteira/backPromotion.mjs'

const SHA = 'abcdef1234567890abcdef1234567890abcdef12'
const ESTEIRA = {
  integracao: 'develop',
  producao: 'main',
  prefixoHotfix: 'hotfix/',
  promotores: ['fulano'],
}
const RUN_URL = 'https://github.com/dono/repo/actions/runs/123'

type Chamada = { method: string; path: string; body?: Record<string, unknown> }
type Issue = { number: number; title: string; pull_request?: object }

interface Opcoes {
  abertas?: Issue[]
  prs?: { number: number; title: string; html_url: string }[]
  arquivos?: string[]
}

function cenario(o: Opcoes = {}) {
  const chamadas: Chamada[] = []
  const github = {
    call: vi.fn(async (method: string, path: string, corpo?: unknown) => {
      chamadas.push({ method, path, body: corpo as Record<string, unknown> | undefined })
      if (method === 'GET' && path.startsWith('/issues?')) return o.abertas ?? []
      if (method === 'GET' && path === `/commits/${SHA}/pulls`) {
        return o.prs ?? [{ number: 9, title: 'fix(api): corrige X', html_url: 'https://gh/pr/9' }]
      }
      if (method === 'GET' && path === `/commits/${SHA}`) {
        return {
          files: (o.arquivos ?? ['src/a.ts', 'tests/a.test.ts']).map((filename) => ({ filename })),
        }
      }
      if (method === 'POST' && path === '/issues') return { number: 42 }
      return {}
    }),
  }
  return { github, chamadas }
}

const escritas = (chamadas: Chamada[]) => chamadas.filter((c) => c.method !== 'GET')
const issueCriada = (chamadas: Chamada[]) =>
  chamadas.find((c) => c.method === 'POST' && c.path === '/issues')

describe('tituloDaReplicacao', () => {
  it('com tag: Replicar na develop o hotfix vX.Y.Z', () => {
    expect(tituloDaReplicacao({ esteira: ESTEIRA, tag: 'v1.2.4', sha: SHA })).toBe(
      'Replicar na develop o hotfix v1.2.4'
    )
  })

  it('sem tag (release pulada): cai no sha7', () => {
    expect(tituloDaReplicacao({ esteira: ESTEIRA, tag: null, sha: SHA })).toBe(
      'Replicar na develop o hotfix abcdef1'
    )
  })
})

describe('corpoDaReplicacao', () => {
  it('traz PR de origem, SHA, arquivos e os passos do runbook (merge -s ours)', () => {
    const corpo = corpoDaReplicacao({
      esteira: ESTEIRA,
      tag: 'v1.2.4',
      sha: SHA,
      prs: [{ number: 9, title: 'fix(api): corrige X', html_url: 'https://gh/pr/9' }],
      arquivos: ['src/a.ts'],
    })
    expect(corpo).toContain('#9')
    expect(corpo).toContain(SHA)
    expect(corpo).toContain('`src/a.ts`')
    expect(corpo).toContain('backpromotion/')
    expect(corpo).toContain('git merge -s ours origin/main')
    expect(corpo).toContain('chore(release): back-promotion de v1.2.4')
    expect(corpo).toMatch(/merge commit/i)
    expect(corpo).toContain('hotfix.md')
  })

  it('sem PR de origem ou arquivos, não quebra', () => {
    const corpo = corpoDaReplicacao({
      esteira: ESTEIRA,
      tag: null,
      sha: SHA,
      prs: [],
      arquivos: [],
    })
    expect(corpo).toContain(SHA)
    expect(corpo).toContain('chore(release): back-promotion de abcdef1')
  })
})

describe('abrirReplicacao — CT-ESTEIRA-013', () => {
  it('sem issue aberta: cria a issue com label, PR de origem, SHA e arquivos', async () => {
    const { github, chamadas } = cenario()
    const r = await abrirReplicacao({ github, esteira: ESTEIRA, tag: 'v1.2.4', sha: SHA })
    expect(r).toEqual({ numero: 42, criada: true })
    const lista = chamadas.find((c) => c.method === 'GET' && c.path.startsWith('/issues?'))
    expect(lista?.path).toContain('state=open')
    expect(lista?.path).toContain('labels=esteira-replicacao')
    const post = issueCriada(chamadas)
    expect(post?.body).toMatchObject({
      title: 'Replicar na develop o hotfix v1.2.4',
      labels: ['esteira-replicacao'],
    })
    const corpo = String(post?.body?.body)
    expect(corpo).toContain('#9')
    expect(corpo).toContain(SHA)
    expect(corpo).toContain('`tests/a.test.ts`')
  })

  it('nunca abre PR', async () => {
    const { github, chamadas } = cenario()
    await abrirReplicacao({ github, esteira: ESTEIRA, tag: 'v1.2.4', sha: SHA })
    expect(chamadas.some((c) => c.path.startsWith('/pulls'))).toBe(false)
    expect(escritas(chamadas)).toHaveLength(1)
  })

  it('idempotente: issue aberta com o mesmo título → nada muda', async () => {
    const { github, chamadas } = cenario({
      abertas: [{ number: 7, title: 'Replicar na develop o hotfix v1.2.4' }],
    })
    const r = await abrirReplicacao({ github, esteira: ESTEIRA, tag: 'v1.2.4', sha: SHA })
    expect(r).toEqual({ numero: 7, criada: false })
    expect(escritas(chamadas)).toEqual([])
  })

  it('issue aberta de outra versão: comenta a nova versão, sem criar outra', async () => {
    const { github, chamadas } = cenario({
      abertas: [{ number: 7, title: 'Replicar na develop o hotfix v1.2.3' }],
    })
    const r = await abrirReplicacao({ github, esteira: ESTEIRA, tag: 'v1.2.4', sha: SHA })
    expect(r).toEqual({ numero: 7, criada: false })
    const [escrita] = escritas(chamadas)
    expect(escritas(chamadas)).toHaveLength(1)
    expect(escrita.path).toBe('/issues/7/comments')
    expect(String(escrita.body?.body)).toContain('v1.2.4')
    expect(String(escrita.body?.body)).toContain(SHA)
  })

  it('ignora PRs que a API de issues devolve junto', async () => {
    const { github, chamadas } = cenario({
      abertas: [{ number: 3, title: 'Replicar na develop o hotfix v1.2.4', pull_request: {} }],
    })
    const r = await abrirReplicacao({ github, esteira: ESTEIRA, tag: 'v1.2.4', sha: SHA })
    expect(r).toEqual({ numero: 42, criada: true })
    expect(issueCriada(chamadas)).toBeDefined()
  })

  it('sem tag: título pelo sha7', async () => {
    const { github, chamadas } = cenario()
    await abrirReplicacao({ github, esteira: ESTEIRA, tag: null, sha: SHA })
    expect(issueCriada(chamadas)?.body?.title).toBe('Replicar na develop o hotfix abcdef1')
  })
})

describe('abrirIssueDeFalha', () => {
  it('abre a issue de falha com o label e o link do run', async () => {
    const { github, chamadas } = cenario()
    const r = await abrirIssueDeFalha({ github, esteira: ESTEIRA, runUrl: RUN_URL, sha: SHA })
    expect(r).toEqual({ numero: 42, criada: true })
    const post = issueCriada(chamadas)
    expect(post?.body).toMatchObject({
      title: 'Back-promotion falhou para abcdef1',
      labels: ['esteira-replicacao'],
    })
    expect(String(post?.body?.body)).toContain(RUN_URL)
    expect(String(post?.body?.body)).toContain('hotfix.md')
  })

  it('idempotente por título', async () => {
    const { github, chamadas } = cenario({
      abertas: [{ number: 8, title: 'Back-promotion falhou para abcdef1' }],
    })
    const r = await abrirIssueDeFalha({ github, esteira: ESTEIRA, runUrl: RUN_URL, sha: SHA })
    expect(r).toEqual({ numero: 8, criada: false })
    expect(escritas(chamadas)).toEqual([])
  })
})

describe('tagDoSha', () => {
  it('devolve a tag vX.Y.Z que aponta para o SHA (ou null)', async () => {
    const paginate = vi.fn(async () => [
      { name: 'v1.2.3', commit: { sha: 'f'.repeat(40) } },
      { name: 'outra', commit: { sha: SHA } },
      { name: 'v1.2.4', commit: { sha: SHA } },
    ])
    expect(await tagDoSha({ paginate }, SHA)).toBe('v1.2.4')
    expect(paginate).toHaveBeenCalledWith('/tags')
    expect(await tagDoSha({ paginate }, 'e'.repeat(40))).toBeNull()
  })
})
