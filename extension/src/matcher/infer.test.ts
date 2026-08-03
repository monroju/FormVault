import { describe, expect, it } from 'vitest'
import { infer, isFillable, type FieldMeta } from './infer'
import { suggestCaptures, suggestFills } from './match'
import type { Entry } from '../vault/schema'

/**
 * The regression suite for field naming conventions (CLAUDE.md, Testing Notes).
 * When Phase 4 tests against real-world forms, every miss should land here as a
 * case before it gets fixed in the patterns.
 */
const field = (meta: Partial<FieldMeta>): FieldMeta => ({ id: '0', ...meta })

describe('autocomplete attributes win', () => {
  it.each([
    ['given-name', 'givenName'],
    ['family-name', 'familyName'],
    ['email', 'email'],
    ['tel', 'phone'],
    ['postal-code', 'postalCode'],
    ['address-line1', 'addressLine1'],
    ['address-level2', 'city'],
    ['bday', 'dateOfBirth'],
  ])('reads autocomplete="%s" as %s', (autocomplete, expected) => {
    const match = infer(field({ autocomplete }))
    expect(match?.key).toBe(expected)
    expect(match?.confidence).toBeGreaterThan(0.9)
  })

  it('strips section and billing/shipping prefixes', () => {
    expect(infer(field({ autocomplete: 'section-b shipping given-name' }))?.key).toBe('givenName')
  })

  it('ignores autocomplete="off" and falls through to naming', () => {
    const match = infer(field({ autocomplete: 'off', name: 'email_address' }))
    expect(match?.key).toBe('email')
  })

  it('beats a misleading field name', () => {
    // Page author says it's an email; the name says otherwise. Trust the author.
    const match = infer(field({ autocomplete: 'email', name: 'user_city' }))
    expect(match?.key).toBe('email')
  })
})

describe('naming conventions', () => {
  it.each([
    ['fname', 'givenName'],
    ['first_name', 'givenName'],
    ['firstName', 'givenName'],
    ['customer-first-name', 'givenName'],
    ['lname', 'familyName'],
    ['last_name', 'familyName'],
    ['surname', 'familyName'],
    ['email', 'email'],
    ['emailAddress', 'email'],
    ['e-mail', 'email'],
    ['phone_number', 'phone'],
    ['mobile', 'phone'],
    ['zip', 'postalCode'],
    ['postcode', 'postalCode'],
    ['postal_code', 'postalCode'],
    ['address1', 'addressLine1'],
    ['street_address', 'addressLine1'],
    ['address2', 'addressLine2'],
    ['street_address_2', 'addressLine2'],
    ['city', 'city'],
    ['town', 'city'],
    ['state', 'region'],
    ['province', 'region'],
    ['country', 'country'],
    ['dob', 'dateOfBirth'],
    ['company', 'organization'],
  ])('reads name="%s" as %s', (name, expected) => {
    expect(infer(field({ name }))?.key).toBe(expected)
  })

  it('reads a label when the name is meaningless', () => {
    expect(infer(field({ name: 'ctl00$txt17', label: 'Postal code' }))?.key).toBe('postalCode')
  })

  it('tolerates label decorations', () => {
    expect(infer(field({ label: 'First Name *' }))?.key).toBe('givenName')
    expect(infer(field({ label: 'Email:' }))?.key).toBe('email')
  })

  it('reads a placeholder as a last resort, with low confidence', () => {
    const match = infer(field({ placeholder: 'you@example.com', name: 'q1' }))
    expect(match).toBeNull() // not an email pattern; we should not guess

    const better = infer(field({ placeholder: 'Email address', name: 'q1' }))
    expect(better?.key).toBe('email')
    expect(better?.confidence).toBeLessThan(0.7)
  })

  it('reads input type as a declaration', () => {
    expect(infer(field({ inputType: 'email', name: 'q1' }))?.key).toBe('email')
    expect(infer(field({ inputType: 'tel', name: 'q2' }))?.key).toBe('phone')
  })
})

describe('non-English forms', () => {
  it.each([
    ['nombre', 'givenName'],
    ['apellidos', 'familyName'],
    ['ciudad', 'city'],
    ['código postal', 'postalCode'],
    ['vorname', 'givenName'],
    ['nachname', 'familyName'],
  ])('reads label "%s" as %s', (label, expected) => {
    expect(infer(field({ label }))?.key).toBe(expected)
  })
})

describe('refusals', () => {
  it('never touches a password field, however it is labelled', () => {
    // Not a password manager (CLAUDE.md, Non-Goals). This must stay true even
    // for a password field named something we'd otherwise match.
    expect(isFillable(field({ inputType: 'password', name: 'email' }))).toBe(false)
    expect(infer(field({ inputType: 'password', name: 'email' }))).toBeNull()
  })

  it.each(['hidden', 'submit', 'button', 'file', 'checkbox', 'radio', 'image', 'reset'])(
    'skips input type="%s"',
    (inputType) => {
      expect(isFillable(field({ inputType }))).toBe(false)
    },
  )

  it('returns null rather than guessing at an unrecognizable field', () => {
    expect(infer(field({ name: 'q_17b', elementId: 'x92' }))).toBeNull()
    expect(infer(field({}))).toBeNull()
  })
})

describe('suggestFills', () => {
  const entries: Entry[] = [
    { id: '1', key: 'email', category: 'contact', label: 'Email', value: 'me@example.com' },
    { id: '2', key: 'givenName', category: 'identity', label: 'First name', value: 'Alex' },
    { id: '3', key: 'custom', category: 'custom', label: 'NIE Number', value: 'X1234567L' },
  ]

  it('pairs matched fields with saved values', () => {
    const suggestions = suggestFills([field({ id: 'a', autocomplete: 'email' })], entries)
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0]?.entry.value).toBe('me@example.com')
  })

  it('skips fields with no saved value behind them', () => {
    expect(suggestFills([field({ id: 'a', autocomplete: 'postal-code' })], entries)).toHaveLength(0)
  })

  it('matches a custom entry by its label', () => {
    const suggestions = suggestFills([field({ id: 'a', label: 'NIE Number' })], entries)
    expect(suggestions[0]?.entry.value).toBe('X1234567L')
  })

  it('matches a custom entry through naming noise', () => {
    const suggestions = suggestFills([field({ id: 'a', name: 'nie_number' })], entries)
    expect(suggestions[0]?.entry.value).toBe('X1234567L')
  })

  it('does not fill a custom entry into a merely similar field', () => {
    // Filling a government ID into the wrong box is worse than not filling it.
    expect(suggestFills([field({ id: 'a', label: 'Number of dependents' })], entries)).toHaveLength(0)
  })

  it('sorts the most confident matches first', () => {
    const suggestions = suggestFills(
      [field({ id: 'a', placeholder: 'First name' }), field({ id: 'b', autocomplete: 'email' })],
      entries,
    )
    expect(suggestions.map((s) => s.field.id)).toEqual(['b', 'a'])
  })
})

describe('suggestFills with several saved values per field (schema 2)', () => {
  // Two addresses and two "NIE Number" customs, the first of each being the
  // user's default. Nothing here is normalized through the vault helpers on
  // purpose — the matcher is handed raw entry lists in production too.
  const entries: Entry[] = [
    { id: 'now', key: 'city', category: 'address', label: 'City', value: 'Madrid', primary: true },
    { id: 'then', key: 'city', category: 'address', label: 'City', value: 'Sevilla', context: 'until 2021' },
    { id: 'nie', key: 'custom', category: 'custom', label: 'NIE Number', value: 'X1234567L', primary: true },
    { id: 'nie2', key: 'custom', category: 'custom', label: 'NIE Number', value: 'Y7654321M' },
  ]

  it('fills the group default, not whichever was saved first', () => {
    const reversed = [entries[1]!, entries[0]!] // "then" first in the list
    expect(suggestFills([field({ id: 'a', autocomplete: 'address-level2' })], reversed)[0]?.entry.id).toBe('now')
  })

  it('offers the siblings as alternatives without filling them', () => {
    const suggestion = suggestFills([field({ id: 'a', autocomplete: 'address-level2' })], entries)[0]!
    expect(suggestion.entry.value).toBe('Madrid')
    expect(suggestion.alternatives?.map((e) => e.value)).toEqual(['Sevilla'])
  })

  it('leaves alternatives absent when there is only one saved value', () => {
    const single: Entry[] = [{ id: '1', key: 'email', category: 'contact', label: 'Email', value: 'me@example.com' }]
    expect(suggestFills([field({ id: 'a', autocomplete: 'email' })], single)[0]?.alternatives).toBeUndefined()
  })

  it('picks the default among customs sharing a label, and offers the other', () => {
    const suggestion = suggestFills([field({ id: 'a', label: 'NIE Number' })], [entries[3]!, entries[2]!])[0]!
    expect(suggestion.entry.value).toBe('X1234567L')
    expect(suggestion.alternatives?.map((e) => e.value)).toEqual(['Y7654321M'])
  })

  it('does not treat two differently-labelled customs as alternatives', () => {
    // "NIE Number" and "Passport Expiry" are separate facts, not competing
    // answers to the same question.
    const mixed: Entry[] = [
      entries[2]!,
      { id: 'exp', key: 'custom', category: 'custom', label: 'Passport Expiry', value: '2031-04-02' },
    ]
    expect(suggestFills([field({ id: 'a', label: 'NIE Number' })], mixed)[0]?.alternatives).toBeUndefined()
  })

  it('captures over the default rather than overwriting a past value', () => {
    const caps = suggestCaptures([field({ id: 'a', autocomplete: 'address-level2', currentValue: 'Bilbao' })], entries)
    expect(caps[0]).toMatchObject({ kind: 'update', existingEntryId: 'now', existingValue: 'Madrid' })
  })
})

describe('suggestCaptures', () => {
  const entries: Entry[] = [
    { id: '1', key: 'email', category: 'contact', label: 'Email', value: 'me@example.com' },
    { id: '3', key: 'custom', category: 'custom', label: 'NIE Number', value: 'X1234567L' },
  ]

  it('proposes a new capture for a recognized field with a value', () => {
    const caps = suggestCaptures([field({ id: 'a', autocomplete: 'given-name', currentValue: 'Alex' })], entries)
    expect(caps).toHaveLength(1)
    expect(caps[0]).toMatchObject({ key: 'givenName', value: 'Alex', kind: 'new' })
    expect(caps[0]?.existingEntryId).toBeUndefined()
  })

  it('ignores fields with no value typed in', () => {
    expect(suggestCaptures([field({ id: 'a', autocomplete: 'given-name' })], entries)).toHaveLength(0)
    expect(suggestCaptures([field({ id: 'a', autocomplete: 'given-name', currentValue: '   ' })], entries)).toHaveLength(0)
  })

  it('proposes an update when the saved value differs', () => {
    const caps = suggestCaptures([field({ id: 'a', autocomplete: 'email', currentValue: 'new@example.com' })], entries)
    expect(caps[0]).toMatchObject({ key: 'email', kind: 'update', existingValue: 'me@example.com', existingEntryId: '1' })
  })

  it('says nothing when the page value already matches the vault', () => {
    expect(suggestCaptures([field({ id: 'a', autocomplete: 'email', currentValue: 'me@example.com' })], entries)).toHaveLength(0)
  })

  it('updates an existing custom entry matched by its label', () => {
    const caps = suggestCaptures([field({ id: 'a', label: 'NIE Number', currentValue: 'Y9999999Z' })], entries)
    expect(caps[0]).toMatchObject({ key: 'custom', label: 'NIE Number', kind: 'update', existingEntryId: '3' })
  })

  it('does not invent a brand-new custom field from an unrecognized input', () => {
    // A search box or one-off field must not become a vault entry.
    expect(suggestCaptures([field({ id: 'a', name: 'q', currentValue: 'pizza near me' })], entries)).toHaveLength(0)
  })

  it('never captures a value into a password field', () => {
    expect(
      suggestCaptures([field({ id: 'a', inputType: 'password', name: 'email', currentValue: 'hunter2' })], entries),
    ).toHaveLength(0)
  })

  it('keeps only the most confident field when two map to the same key', () => {
    const caps = suggestCaptures(
      [
        field({ id: 'a', placeholder: 'First name', currentValue: 'Alex' }),
        field({ id: 'b', autocomplete: 'given-name', currentValue: 'Alexander' }),
      ],
      entries,
    )
    expect(caps).toHaveLength(1)
    expect(caps[0]).toMatchObject({ fieldId: 'b', value: 'Alexander' })
  })
})
