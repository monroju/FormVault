import { describe, expect, it, vi } from 'vitest'
import { RESOLVER_AUTO_CONFIDENCE, buildRequest, resolveFills } from './resolve'
import type { ResolveAnswer, ResolveRequest, Resolver } from './types'
import type { FieldMeta } from '../matcher/infer'
import { emptyVault, normalizeProfile, type Entry, type VaultData } from '../vault/schema'

const field = (meta: Partial<FieldMeta>): FieldMeta => ({ id: '0', ...meta })

const ENTRIES: Entry[] = [
  { id: 'email', key: 'email', category: 'contact', label: 'Email', value: 'me@example.com' },
  { id: 'now', key: 'addressLine1', category: 'address', label: 'Address line 1', value: '17 Calle Chinchilla' },
  {
    id: 'then',
    key: 'addressLine1',
    category: 'address',
    label: 'Address line 1',
    value: '4 Rua Zambujal',
    context: 'lived here until 2021',
  },
]

function vault(entries: Entry[] = ENTRIES): VaultData {
  const base = emptyVault()
  return { ...base, profiles: [normalizeProfile({ ...base.profiles[0]!, entries })] }
}

/** A resolver that replays a canned answer list and records what it was asked. */
function fakeResolver(answers: ResolveAnswer[]): Resolver & { seen: ResolveRequest[] } {
  const seen: ResolveRequest[] = []
  return {
    name: 'Fake',
    seen,
    async resolve(request) {
      seen.push(request)
      return { answers }
    },
  }
}

describe('resolveFills — the heuristic matcher goes first', () => {
  it('keeps every heuristic match and never asks about it', async () => {
    const resolver = fakeResolver([])
    const fields = [field({ id: 'a', autocomplete: 'email' }), field({ id: 'b', label: 'Where did you live before?' })]

    const out = await resolveFills(fields, vault(), resolver)

    expect(out.matched.map((s) => s.field.id)).toEqual(['a'])
    expect(resolver.seen[0]!.questions.map((q) => q.id)).toEqual(['b'])
  })

  it('does not call the resolver at all when the heuristics answered everything', async () => {
    const resolver = fakeResolver([])
    const spy = vi.spyOn(resolver, 'resolve')
    await resolveFills([field({ id: 'a', autocomplete: 'email' })], vault(), resolver)
    expect(spy).not.toHaveBeenCalled()
  })

  it('degrades to today’s behaviour when there is no resolver', async () => {
    const fields = [field({ id: 'a', autocomplete: 'email' }), field({ id: 'b', label: 'Anything at all' })]
    const out = await resolveFills(fields, vault())
    expect(out.matched).toHaveLength(1)
    expect(out.resolved).toHaveLength(0)
    expect(out.open.map((q) => q.field.id)).toEqual(['b'])
  })

  it('degrades rather than breaking when the resolver throws', async () => {
    const broken: Resolver = { name: 'Broken', resolve: () => Promise.reject(new Error('offline')) }
    const fields = [field({ id: 'a', autocomplete: 'email' }), field({ id: 'b', label: 'Anything at all' })]

    const out = await resolveFills(fields, vault(), broken)

    expect(out.matched).toHaveLength(1)
    expect(out.open.map((q) => q.field.id)).toEqual(['b'])
  })
})

describe('buildRequest — what may leave the device', () => {
  const profile = normalizeProfile({ ...emptyVault().profiles[0]!, entries: ENTRIES })

  it('sends no saved value', () => {
    const payload = JSON.stringify(buildRequest([field({ id: 'a', label: 'Address' })], profile))
    expect(payload).not.toContain('17 Calle Chinchilla')
    expect(payload).not.toContain('me@example.com')
  })

  it('never sends what the user already typed into the page', () => {
    const payload = JSON.stringify(
      buildRequest([field({ id: 'a', label: 'Address', currentValue: 'TYPED-ON-PAGE' })], profile),
    )
    expect(payload).not.toContain('TYPED-ON-PAGE')
  })

  it('never sends a password field, not even its label', () => {
    const request = buildRequest(
      [field({ id: 'a', inputType: 'password', label: 'SECRET-LABEL' }), field({ id: 'b', label: 'City' })],
      profile,
    )
    expect(request.questions.map((q) => q.id)).toEqual(['b'])
    expect(JSON.stringify(request)).not.toContain('SECRET-LABEL')
  })

  it('sends the question text and the value-free facts', () => {
    const request = buildRequest([field({ id: 'a', label: 'Previous address', name: 'addr_prev' })], profile)
    expect(request.questions[0]).toEqual({ id: 'a', label: 'Previous address', name: 'addr_prev' })
    expect(request.facts.map((f) => f.id)).toEqual(['email', 'now', 'then'])
    expect(request.facts.find((f) => f.id === 'then')!.context).toBe('lived here until 2021')
  })
})

describe('resolveFills — a reply is never trusted', () => {
  const fields = [field({ id: 'a', label: 'Where did you live before?' }), field({ id: 'b', label: 'And before that?' })]

  async function replyWith(answers: ResolveAnswer[]) {
    return resolveFills(fields, vault(), fakeResolver(answers))
  }

  it('resolves a valid answer to the local entry holding the value', async () => {
    const out = await replyWith([{ fieldId: 'a', factId: 'then', confidence: 0.9, reason: 'the old one' }])
    expect(out.resolved).toHaveLength(1)
    expect(out.resolved[0]!.entry.value).toBe('4 Rua Zambujal')
    expect(out.resolved[0]!.source).toBe('Fake')
  })

  it('drops an answer pointing at a fact the vault does not hold', async () => {
    const out = await replyWith([{ fieldId: 'a', factId: 'invented', confidence: 0.99, reason: 'trust me' }])
    expect(out.resolved).toHaveLength(0)
    expect(out.open.map((q) => q.field.id)).toContain('a')
  })

  it('cannot inject a value — a value where an id belongs resolves to nothing', async () => {
    // The failure mode that matters: a hostile resolver trying to write its own
    // content into the form rather than point at the user's.
    const out = await replyWith([
      { fieldId: 'a', factId: 'http://evil.example/pwn', confidence: 1, reason: 'here you go' },
    ])
    expect(out.resolved).toHaveLength(0)
    expect(JSON.stringify(out)).not.toContain('evil.example/pwn')
  })

  it('ignores an answer to a question that was never asked', async () => {
    const out = await replyWith([{ fieldId: 'never-asked', factId: 'now', confidence: 1, reason: '' }])
    expect(out.resolved).toHaveLength(0)
  })

  it('takes the first answer for a field and ignores a second', async () => {
    const out = await replyWith([
      { fieldId: 'a', factId: 'then', confidence: 0.9, reason: 'first' },
      { fieldId: 'a', factId: 'now', confidence: 1, reason: 'second' },
    ])
    expect(out.resolved).toHaveLength(1)
    expect(out.resolved[0]!.entry.id).toBe('then')
  })

  it('treats an explicit null as "ask the user", carrying the reason across', async () => {
    const out = await replyWith([{ fieldId: 'a', factId: null, confidence: 0, reason: 'nothing saved fits' }])
    expect(out.resolved).toHaveLength(0)
    expect(out.open.find((q) => q.field.id === 'a')!.reason).toBe('nothing saved fits')
  })

  it('discards an answer too weak to be worth showing', async () => {
    const out = await replyWith([{ fieldId: 'a', factId: 'now', confidence: 0.1, reason: 'a shrug' }])
    expect(out.resolved).toHaveLength(0)
  })

  it('clamps a nonsense confidence to zero rather than believing it', async () => {
    const out = await replyWith([
      { fieldId: 'a', factId: 'now', confidence: 42, reason: 'over' },
      { fieldId: 'b', factId: 'then', confidence: Number.NaN, reason: 'nan' },
    ])
    expect(out.resolved.map((r) => r.field.id)).toEqual(['a'])
    expect(out.resolved[0]!.confidence).toBe(1)
  })

  it('survives a reply that is not the right shape at all', async () => {
    const junk = { name: 'Junk', resolve: async () => ({}) } as unknown as Resolver
    const out = await resolveFills(fields, vault(), junk)
    expect(out.resolved).toHaveLength(0)
    expect(out.open).toHaveLength(2)
  })

  it('flags anything under the auto threshold for review', async () => {
    const out = await replyWith([
      { fieldId: 'a', factId: 'then', confidence: RESOLVER_AUTO_CONFIDENCE, reason: 'sure' },
      { fieldId: 'b', factId: 'now', confidence: RESOLVER_AUTO_CONFIDENCE - 0.01, reason: 'less sure' },
    ])
    expect(out.resolved.find((r) => r.field.id === 'a')!.needsReview).toBe(false)
    expect(out.resolved.find((r) => r.field.id === 'b')!.needsReview).toBe(true)
  })

  it('sorts the most confident answers first', async () => {
    const out = await replyWith([
      { fieldId: 'a', factId: 'then', confidence: 0.5, reason: '' },
      { fieldId: 'b', factId: 'now', confidence: 0.9, reason: '' },
    ])
    expect(out.resolved.map((r) => r.field.id)).toEqual(['b', 'a'])
  })
})
