# Boas Práticas de Desenvolvimento

**Versão do template**: 1.0.0

Padrões de código, convenções e melhores práticas. Seguir estas diretrizes
garante consistência, manutenibilidade, qualidade e colaboração.

---

## Princípios Fundamentais

### 1. Clean Code

- Nomes significativos e auto-explicativos
- Funções pequenas: fazer uma coisa, fazer bem
- Código auto-documentado (evitar comentários óbvios)
- DRY — evitar duplicação
- Boy Scout Rule — deixe o código mais limpo do que encontrou

### 2. KISS — simplicidade > complexidade; resolva o problema atual.

### 3. YAGNI — não implemente "por precaução"; adicione quando o requisito aparecer.

---

## Convenções de Nomenclatura

**camelCase** para variáveis, funções e métodos:

```typescript
const userResources = []
function createResource() {}
const isPublished = true
```

Nomes descritivos e booleanos com prefixo (`is`, `has`, `can`, `should`):

```typescript
const completedItemsCount = 5
const canDelete = true
```

**PascalCase** para classes, interfaces, types e componentes:

```typescript
class ResourceService {}
interface IResourceRepository {}
type ReleaseMode = 'total' | 'time_based'
function ResourceCard() {}
```

**Arquivos**: componentes e classes em PascalCase (`ResourceCard.tsx`, `ResourceService.ts`);
funções, hooks e módulos sem classe em camelCase (`useResources.ts`, `schemas.ts`, `tools.ts`).

**SCREAMING_SNAKE_CASE** para constantes globais:

```typescript
const MAX_FILE_SIZE = 5 * 1024 * 1024
const DEFAULT_TIMEOUT = 30000
```

---

## Estrutura de Código

**Funções — uma responsabilidade:**

```typescript
function calculateProgress(completed: number, total: number): number {
  if (total === 0) return 0
  return Math.round((completed / total) * 100)
}
```

**Parâmetros**: máximo 3; mais que isso, use objeto.

**Early return** para evitar aninhamento:

```typescript
function canPublish(resource: Resource): boolean {
  if (!resource.items.length) return false
  if (!resource.title) return false
  return true
}
```

**Classes** — princípio da responsabilidade única (validador ≠ repositório ≠ e-mail).

**Componentes React** — pequenos, com a lógica extraída para hooks:

```typescript
function ResourceCard({ resource }: Props) {
  const { handleEdit, handleDelete } = useResourceActions(resource.id)
  return <div>{/* ... */}</div>
}
```

---

## Módulos e Service Layer

- **Importe só pelo `index.ts`** de outro módulo (`@/modules/resources`), nunca
  `@/modules/resources/domain/...` — a regra ESLint `module-boundary` barra (alias ou caminho relativo).
- **Service recebe `actor` primeiro** e chama o guard na 1ª linha:

```typescript
// ✅
async archive(actor: AuthUser, input: ArchiveResourceInput): Promise<ResourceDTO> {
  requireScope(actor, 'resources:write')
  const resource = await this.repo.findById(input.id)
  if (!resource) throw new NotFoundError('Recurso')
  assertOwnership(actor, resource.ownerId)
  // ...
}

// ❌ ownerId vindo do input (a LLM/cliente escolhe de quem é o dado)
async archive(input: { id: string; ownerId: string }) { /* ... */ }
```

- **Bordas finas**: handler REST e tool MCP têm só validação, chamada ao service e
  tradução de erro. Se aparecer um `if` de regra de negócio numa borda, ele pertence ao
  service.
- **Service nunca devolve entidade** — sempre DTO (`toResourceDTO`).

Ver [ADR-011](./docs/adr/template/011-service-layer-ddd-modular-e-perfis.md).

---

## TypeScript

- **Tipar sempre.** Evitar `any` — use `unknown` + validação (Zod):

```typescript
function processData(data: unknown): Resource {
  return resourceSchema.parse(data)
}
```

- `interface` para objetos extensíveis; `type` para união/interseção/aliases.

---

## Async/Await

Sempre `try/catch`; evite cadeias de `.then()`:

```typescript
async function fetchResource(id: string): Promise<Resource> {
  try {
    const response = await fetch(`/api/resources/${id}`)
    if (!response.ok) throw new Error('Failed to fetch')
    return await response.json()
  } catch (error) {
    logger.error('fetchResource failed', { id, error })
    throw new AppError('Erro ao carregar recurso', 'FETCH_ERROR')
  }
}
```

---

## Error Handling

Ver [docs/guides/error-handling-guide.md](./docs/guides/error-handling-guide.md).

**Hierarquia de erros:**

```typescript
export class AppError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 400,
    public isOperational: boolean = true
  ) {
    super(message)
    this.name = this.constructor.name
  }
}
export class ValidationError extends AppError {
  constructor(
    message: string,
    public field?: string
  ) {
    super(message, 'VALIDATION_ERROR', 400)
  }
}
export class NotFoundError extends AppError {
  constructor(resource: string) {
    super(`${resource} não encontrado`, 'NOT_FOUND', 404)
  }
}
export class UnauthorizedError extends AppError {
  constructor(message = 'Não autorizado') {
    super(message, 'UNAUTHORIZED', 401)
  }
}
```

**Mensagens user-friendly** mapeadas por `code`, e logging com contexto.

---

## Notificações: erro funcional vs. técnico

Nem todo erro é um bug. Distinguir **regra de negócio** de **falha técnica** muda
o tratamento visual e a experiência do usuário.

- **Erro funcional** — regra de negócio esperada (publicar sem itens, excluir algo
  em uso). O usuário fez algo válido; o sistema recusa por um motivo legítimo.
  Mensagem **acionável**, tom acolhedor (aviso), nunca o alarme vermelho de bug.
- **Erro técnico** — algo quebrou (500, rede, timeout). Não é culpa do usuário.
  Tom de alerta, mensagem genérica de "tente novamente".

A distinção usa o **`code`** que a API devolve (`{ error, code }`). Códigos como
`VALIDATION_ERROR`, `NOT_FOUND`, `FORBIDDEN`, `UNAUTHORIZED` são funcionais; o
resto (ou ausência de código) é técnico.

**Melhor que notificar é prevenir:** quando dá para checar a regra no cliente
(ex.: publicar exige ≥1 item), **desabilite a ação** com uma dica contextual em
vez de deixar o erro acontecer. Prefira estados derivados na renderização
(`const canPublish = published || totalItems > 0`) a estados guardados que
precisam ser sincronizados manualmente.

---

## Estilização: tokens semânticos (não cores cruas)

Independentemente da lib de estilo, defina uma **identidade via tokens
semânticos** e use-os em vez de utilitários de cor crus. Trocar um token
repropaga para toda a UI; cores cruas ficam presas ao componente.

```tsx
// ✅ BOM — tokens semânticos
<div className="bg-surface text-foreground border border-border">
<button className="bg-brand text-brand-foreground hover:bg-brand-hover">

// ❌ RUIM — cores cruas, fora de qualquer identidade
<div className="bg-white text-gray-900 border border-gray-200">
<button className="bg-blue-600 text-white hover:bg-blue-700">
```

Defina o conjunto de tokens do seu projeto (background, surface, foreground,
muted, border, brand, destructive, success…), a tipografia e as sombras num
único lugar. Movimento/animações também centralizados e gated por
`prefers-reduced-motion`.

---

## Testes

Ver [docs/guides/testing-guide.md](./docs/guides/testing-guide.md).

Estrutura: `tests/{unit,integration,e2e}`. Nomes descrevem comportamento.
Padrão **AAA** (Arrange, Act, Assert):

```typescript
it('should create resource for the actor', async () => {
  const repo = new InMemoryResourceRepository()
  const service = new ResourceService(repo, fixedClock)
  const actor = makeActor({ scopes: ['resources:write'] })

  const result = await service.create(actor, { title: 'Test' })

  expect(result.title).toBe('Test')
  expect(await repo.findByOwner(actor.tenantId, actor.id, { limit: 10 })).toHaveLength(1)
})
```

---

## Git

**Commits** — `tipo(escopo): mensagem`. Tipos: `feat`, `fix`, `refactor`, `docs`,
`style`, `test`, `chore`, `ci`, `perf`, `build`, `revert`. Imperativo, minúsculo, sem ponto, ≤72 chars.

```
feat(resources): add create resource use case
fix(items): correct order_index on reorder
```

**Branches** — **Trunk-Based Development** (ver [ADR-005](./docs/adr/template/005-trunk-based-development.md)):
uma única trunk (`main`), sempre deployável. Feature branches **curtas**
(`tipo/descrição-curta`, ex.: `feature/resource-editor`) com merge frequente.
**Sem branches longevas por ambiente** (`develop`/`staging`/`production`); trabalho
incompleto fica atrás de **feature flags**. A promoção entre ambientes é por commit
da trunk (ver [ADR-002](./docs/adr/template/002-estrategia-de-ambientes.md)).

**Com a esteira** (opt-in, bloco `esteira` em `hooks/protect-main/config.json` —
[ADR-020](./docs/adr/template/020-esteira-integracao-e-promocao.md) e
[ADR-021](./docs/adr/template/021-hotfix-e-back-promotion.md) e
[ADR-025](./docs/adr/template/025-hotfix-replicado-por-issue.md)): duas branches longevas, `develop`
(integração → UAT) e `main` (espelho de Prod). Feature branch sai da `develop` e o PR tem base
`develop` (squash); a correção urgente é `hotfix/*` a partir da `main`, com base `main` (squash).
A `main` só avança pelo FF da promoção (App `esteira-promover`) ou pelo hotfix. O hotfix é replicado na `develop` por **issue** (`esteira-replicacao`) + PR manual `backpromotion/*`
com `git merge -s ours origin/main`. **Merge commit só
nesse PR** (`chore(release): back-promotion de vX.Y.Z`); nunca
cherry-pick. A versão é cortada **na promoção** (maior bump dos títulos dos PRs desde a última tag)
e no hotfix.

**Squash e versão** ([ADR-014](./docs/adr/template/014-release-management.md)): só _squash merge_; o
**título do PR** é a mensagem do commit na `main` e a fonte da versão (`!`/`BREAKING CHANGE` →
major, `feat` → minor, demais → patch). A versão vive na **tag** `vX.Y.Z` (uma por merge) e as
Releases do GitHub são o CHANGELOG; não edite `version` do `package.json` nem crie `CHANGELOG.md`.

**Pull Requests** — **toda mudança entra na `main` via PR, SEMPRE (sem push
direto na trunk)** — ver [ADR-005](./docs/adr/template/005-trunk-based-development.md).
Descreva o quê e o porquê, marque o tipo, checklist, screenshots se aplicável, e
vincule issues (`Closes #123`).

---

## Code Review

**Checklist do revisor**: segue ARCHITECTURE/BEST_PRACTICES; nomes claros; funções
focadas; sem duplicação; erros tratados; testes cobrem casos principais; sem
`console.log`; tipos corretos; sem `any` desnecessário; performance adequada.

**Como revisar**: construtivo e específico ("Linha 42: `n` poderia ser
`completedItemsCount`"), não vago ("nomes ruins").

---

## Design de tools MCP

Tools são **UX para a LLM**: nome e descrição decidem se ela escolhe a tool certa.

- **Nome** `verbo_substantivo`, snake_case, em inglês, na linguagem do negócio
  (`list_resources`, `publish_resource`), não da tabela (`get_resource_rows`).
- **Descrição diz quando usar**, não só o que faz: "Use para responder 'quais são meus
  recursos'".
- **Orientada a tarefa**, não CRUD genérico: prefira `publish_resource` a
  `update_resource({ published: true })`.
- **Saída pequena e paginada**: `limit` ≤ 50 + `cursor`; só os campos úteis; IDs estáveis.
- **Escopo obrigatório** (`<ctx>:read|write`) e **anotações honestas**: `readOnlyHint: true`
  só se não muda nada; `destructiveHint: true` se apaga/sobrescreve; `openWorldHint: false` quando
  a tool só toca dados do próprio sistema.
- **Escrita nasce com a flag desligada por padrão** (`mcp.<ctx>.write`) e é ligada por
  ambiente, conscientemente (ADR-006).
- **Nunca** aceite tenant/owner no input da tool — derive do `actor`.
- **Erros**: funcional → mensagem acionável para a LLM ("Título deve ter ao menos 3
  caracteres"); técnico → genérica ("Falha temporária, tente novamente"), sem stack trace.

```typescript
// ✅
defineTool({
  name: 'publish_resource',
  description: 'Publica um recurso do usuário. Use quando ele pedir para publicar/tornar visível.',
  input: z.object({ id: z.string().uuid() }),
  scope: 'resources:write',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }, // 2ª chamada → 'já publicado'
  flag: 'mcp.resources.write',
  handler: (actor, input) => service.publish(actor, input),
})

// ❌ genérica, sem escopo de tarefa, aceita ownerId
defineTool({ name: 'update', description: 'Atualiza', input: z.any() /* ... */ })
```

Ver [ADR-012](./docs/adr/template/012-mcp-como-borda-agentica.md).

---

## Performance

- Memoização (`React.memo`, `useCallback`) onde há re-render caro.
- Lazy loading de código sob demanda.
- Queries eficientes: selecione apenas os campos necessários.

---

## Segurança

- **Nunca expor secrets** — use `process.env`, nunca hardcode.
- **Validar input** do usuário (Zod) no front E no back.
- **Sanitizar output** quando renderizar conteúdo não confiável.
- **Autorização no servidor**, fail-closed (ver ARCHITECTURE.md).

---

## Acessibilidade

- HTML semântico (`<button>`, não `<div onClick>`).
- `label` associado a `input` (`htmlFor`/`id`).
- `alt` descritivo em imagens.
- **Botão só-ícone sempre tem nome acessível.** Um `<button>` cujo conteúdo é apenas
  um ícone (SVG, sem texto visível) é anunciado como "botão" pelo leitor de tela —
  inútil. Dê um `aria-label` (ou `title`) que descreva a **ação**. Se o significado
  muda com o estado (toggle), o rótulo é **dinâmico**. Botões com texto visível não
  precisam de `aria-label` — o texto já é o nome acessível.

```tsx
// ✅ nome acessível descreve a ação
<button onClick={onClose} aria-label="Fechar"><X /></button>
<button aria-label={open ? 'Recolher' : 'Expandir'}>{open ? <ChevronDown /> : <ChevronRight />}</button>

// ❌ leitor de tela anuncia só "botão"
<button onClick={onClose}><X /></button>
```

---

## Documentação

- JSDoc apenas quando útil (explique o **porquê**, não o óbvio).
- README em módulos com lógica complexa.

---

## Checklist Antes de Commitar

- [ ] Compila sem erros
- [ ] Linter sem warnings (`npm run lint`)
- [ ] Type-check ok (`npm run type-check`)
- [ ] Testes passando (`npm test`)
- [ ] Sem `console.log`/`debugger` e sem código comentado
- [ ] Nomes claros; segue convenções
- [ ] Erros tratados; documentação atualizada (se necessário)
- [ ] Novo método de service: recebe `actor` e chama guard antes de tocar dados
- [ ] Nova tool MCP: `scope` + anotações corretas + flag (escrita desligada por padrão)

---

## App Nativo (iOS / React Native) — Práticas

> Complementa as práticas acima; as gerais (Clean Code, TS, erros, testes) continuam
> valendo. Ver os padrões arquiteturais em [ARCHITECTURE.md](./ARCHITECTURE.md).

### Segurança no cliente

- **Segredos**: nunca no app (o bundle é público). API keys só no backend.
- **Tokens**: `expo-secure-store` (Keychain), nunca `AsyncStorage` ou estado global.
- **Autorização**: sempre revalidada no servidor; checagens no app são só UX.

### Estilização — tokens semânticos (também no nativo)

Mesma regra da web: defina **tokens semânticos** (cores, tipografia, espaçamento)
num único tema e consuma via tokens, não valores crus. Em RN, centralize num módulo
de tema (ou lib de design system). Anime com moderação e respeite "reduzir
movimento" (`AccessibilityInfo.isReduceMotionEnabled`).

```tsx
// ✅ tokens semânticos
<View style={[t.surface, t.p4]}><Text style={t.foreground}>…</Text></View>
// ❌ valores crus, presos ao componente
<View style={{ backgroundColor: '#fff', padding: 16 }}>
```

### Acessibilidade no nativo

- `accessibilityRole` e `accessibilityLabel` em elementos interativos.
- Alvo de toque mínimo ~44pt; use `hitSlop` quando o alvo for pequeno.
- Suporte a Dynamic Type (não trave fontes em tamanhos absolutos).
- Componentes semânticos (`Pressable`/`Button`) em vez de `View` com `onPress`.

### Listas e performance

- `FlatList`/`SectionList` para listas longas (nunca `.map()` em `ScrollView`).
- `keyExtractor` estável; evite funções/objetos inline no `renderItem`.
- `React.memo`/`useCallback` onde há re-render caro.

### Navegação

- Rotas tipadas (expo-router / react-navigation typed routes).
- Deep links para push (abrir a tela certa a partir da notificação).

### Testes no nativo

- **Unit**: domínio e hooks (Vitest + Testing Library).
- **Integration**: funções do backend (validação + service com guard + repositório).
- **E2E**: fluxo no simulador iOS (ex.: **Maestro** ou **Detox**) — substitui o
  Playwright da web para telas nativas.

---

## Ferramentas

- **ESLint** (flat config em `eslint.config.mjs`) — `no-explicit-any` como erro.
- **Prettier** (`.prettierrc`) — sem `;`, aspas simples, `printWidth` 100.
- **Vitest** — unit/integration; **Playwright** — E2E.

---

## Ver Também

- [ARCHITECTURE.md](./ARCHITECTURE.md)
- [CLAUDE.md](./CLAUDE.md)
- [docs/guides/](./docs/guides/)
- [docs/adr/](./docs/adr/)
