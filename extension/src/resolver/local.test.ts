import { describe, expect, it } from 'vitest'
import { LOCAL_MAX_CONFIDENCE, createLocalResolver, tokenize } from './local'
import { RESOLVER_AUTO_CONFIDENCE, resolveFills } from './resolve'
import type { FieldMeta } from '../matcher/infer'
import { emptyVault, normalizeProfile, type Entry, type VaultData } from '../vault/schema'

const field = (meta: Partial<FieldMeta>): FieldMeta => ({ id: '0', ...meta })
const resolver = createLocalResolver()

/**
 * The shape of vault schema 2 actually pays for: two addresses and two
 * employers, told apart only by the user's own notes.
 */
const ENTRIES: Entry[] = [
  { id: 'addr-now', key: 'addressLine1', category: 'address', label: 'Address line 1', value: '17 Calle Chinchilla' },
  {
    id: 'addr-then',
    key: 'addressLine1',
    category: 'address',
    label: 'Address line 1',
    value: '4 Rua Zambujal',
    context: 'lived here until 2021',
  },
  { id: 'job-now', key: 'organization', category: 'identity', label: 'Company / organization', value: 'Cormorant Ltd' },
  {
    id: 'job-then',
    key: 'organization',
    category: 'identity',
    label: 'Company / organization',
    value: 'Halcyon SA',
    context: 'employer 2016 to 2019',
  },
  { id: 'nie', key: 'custom', category: 'custom', label: 'NIE Number', value: 'X1234567L' },
  { id: 'dob', key: 'dateOfBirth', category: 'identity', label: 'Date of birth', value: '1984-11-02' },
  { id: 'blank', key: 'jobTitle', category: 'identity', label: 'Job title', value: '' },
]

function vault(entries: Entry[] = ENTRIES): VaultData {
  const base = emptyVault()
  return { ...base, profiles: [normalizeProfile({ ...base.profiles[0]!, entries })] }
}

/** Run one field through the whole flow and report what came back for it. */
async function ask(meta: Partial<FieldMeta>, entries: Entry[] = ENTRIES) {
  const out = await resolveFills([field({ id: 'q', ...meta })], vault(entries), resolver)
  return {
    filled: out.resolved[0]?.entry.value,
    reason: out.resolved[0]?.reason,
    confidence: out.resolved[0]?.confidence,
    review: out.resolved[0]?.needsReview,
    open: out.open.length > 0,
    heuristic: out.matched[0]?.entry.value,
  }
}

describe('the on-device resolver picks between competing facts', () => {
  it('reaches past the default for a question about the past', async () => {
    expect((await ask({ label: 'Previous address' })).filled).toBe('4 Rua Zambujal')
  })

  it('leaves the heuristic match alone for a question about the present', async () => {
    // The heuristics already matched this and chose the default. The resolver
    // agrees, so it re-points nothing and the fill stays where it was — an
    // agreeing resolver must not manufacture a second, reviewable suggestion.
    const out = await ask({ label: 'Current address line' })
    expect(out.heuristic).toBe('17 Calle Chinchilla')
    expect(out.filled).toBeUndefined()
  })

  it('reads a verbose government-form question the patterns give up on', async () => {
    const out = await ask({ label: 'Please give the former address at which you were living' })
    expect(out.heuristic).toBeUndefined() // the heuristic matcher declined
    expect(out.filled).toBe('4 Rua Zambujal')
  })

  it('picks the old employer for "previous employer"', async () => {
    expect((await ask({ label: 'Previous employer / organization' })).filled).toBe('Halcyon SA')
  })

  it('asks rather than guesses when a question names both tenses at once', async () => {
    // "current and previous" says nothing about which box this is. With no
    // tense to read, neither address scores well enough to offer, and the user
    // gets asked — which is the correct outcome for a genuinely ambiguous
    // question, not a miss.
    const out = await ask({ label: 'List your current and previous address' })
    expect(out.filled).toBeUndefined()
    expect(out.open).toBe(true)
  })

  it('explains itself using the note the user wrote', async () => {
    expect((await ask({ label: 'Previous address' })).reason).toBe(
      'your "Address line 1" (lived here until 2021)',
    )
  })
})

describe('the on-device resolver declines rather than guessing', () => {
  it('leaves an unrecognizable question open', async () => {
    const out = await ask({ label: 'How did you hear about us?' })
    expect(out.filled).toBeUndefined()
    expect(out.open).toBe(true)
  })

  it('never offers a fact with nothing saved behind it', async () => {
    const out = await ask({ label: 'Job title' })
    expect(out.filled).toBeUndefined()
  })

  it('refuses a mapping the input type rules out', async () => {
    // The field wants a date; only the shape says so, never the value.
    const out = await ask({ inputType: 'date', label: 'Company date' })
    expect(out.filled).not.toBe('Cormorant Ltd')
  })

  it('says nothing about a field with no readable text', async () => {
    expect((await ask({ name: 'f1_04[0]' })).open).toBe(true)
  })
})

describe('the on-device resolver knows what it is', () => {
  it('caps its confidence below the auto-fill threshold, so every answer is reviewed', async () => {
    const out = await ask({ label: 'Previous address' })
    expect(out.confidence).toBeLessThanOrEqual(LOCAL_MAX_CONFIDENCE)
    expect(LOCAL_MAX_CONFIDENCE).toBeLessThan(RESOLVER_AUTO_CONFIDENCE)
    expect(out.review).toBe(true)
  })

  it('is named for the UI', () => {
    expect(resolver.name).toBe('On-device')
  })

  it('makes no network call — there is nothing to call', async () => {
    // Guard against a future edit quietly adding one. The extension's CSP has
    // no connect-src, so this would fail in the browser anyway; failing here is
    // cheaper than finding out at review time.
    const fetchSpy = globalThis.fetch
    let called = false
    globalThis.fetch = (() => { called = true; throw new Error('no') }) as typeof fetch
    try {
      await ask({ label: 'Previous address' })
    } finally {
      globalThis.fetch = fetchSpy
    }
    expect(called).toBe(false)
  })
})

describe('tokenize', () => {
  it('splits camelCase, snake_case and prose to the same words', () => {
    const expected = new Set(['previous', 'address', 'line', '1'])
    expect(tokenize(['previousAddressLine1'])).toEqual(expected)
    expect(tokenize(['previous_address_line_1'])).toEqual(expected)
    expect(tokenize(['Previous address line 1'])).toEqual(expected)
  })

  it('folds diacritics so accented labels match ASCII patterns', () => {
    expect(tokenize(['Dirección'])).toEqual(tokenize(['direccion']))
  })

  it('drops filler words that would match everything', () => {
    expect(tokenize(['Please give us the address of your'])).toEqual(new Set(['give', 'address']))
  })
})
