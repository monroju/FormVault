import { describe, expect, it } from 'vitest'
import { describeGroups, describeProfile, entryById } from './describe'
import { normalizeProfile, type Entry, type Profile } from './schema'

/**
 * Values chosen to be unmistakable if any of them ever leak into the payload —
 * no substrings of the labels, no common words.
 */
const SECRETS = {
  email: 'zqx-private@example.invalid',
  nie: 'X9182736Q',
  street: '17 Calle Chinchilla',
  oldStreet: '4 Rua Zambujal',
  dob: '1984-11-02',
  phone: '+34 611 222 333',
}

function profile(): Profile {
  const entries: Entry[] = [
    { id: 'e1', key: 'email', category: 'contact', label: 'Email', value: SECRETS.email },
    { id: 'e2', key: 'phone', category: 'contact', label: 'Phone', value: SECRETS.phone },
    { id: 'e3', key: 'dateOfBirth', category: 'identity', label: 'Date of birth', value: SECRETS.dob },
    { id: 'e4', key: 'addressLine1', category: 'address', label: 'Address line 1', value: SECRETS.street },
    {
      id: 'e5',
      key: 'addressLine1',
      category: 'address',
      label: 'Address line 1',
      value: SECRETS.oldStreet,
      recordId: 'r1',
      context: 'lived here 2018-2021',
    },
    { id: 'e6', key: 'custom', category: 'custom', label: 'NIE Number', value: SECRETS.nie },
    { id: 'e7', key: 'city', category: 'address', label: 'City', value: '' },
  ]
  return normalizeProfile({
    id: 'p1',
    name: 'Personal',
    entries,
    records: [{ id: 'r1', label: 'Previous address (2018-2021)', kind: 'address' }],
  })
}

describe('describeProfile — the privacy boundary', () => {
  it('leaks no saved value, anywhere in the payload', () => {
    const payload = JSON.stringify(describeProfile(profile()))
    for (const [name, value] of Object.entries(SECRETS)) {
      expect(payload, `${name} leaked into the descriptor payload`).not.toContain(value)
    }
  })

  it('leaks no saved value through the grouped view either', () => {
    const payload = JSON.stringify(describeGroups(profile()))
    for (const value of Object.values(SECRETS)) {
      expect(payload).not.toContain(value)
    }
  })

  it('carries the label, context and record a resolver needs to disambiguate', () => {
    const previous = describeProfile(profile()).find((d) => d.id === 'e5')!
    expect(previous.label).toBe('Address line 1')
    expect(previous.context).toBe('lived here 2018-2021')
    expect(previous.record).toEqual({ label: 'Previous address (2018-2021)', kind: 'address' })
    expect(previous.primary).toBe(false)
  })

  it('marks the group default', () => {
    const current = describeProfile(profile()).find((d) => d.id === 'e4')!
    expect(current.primary).toBe(true)
    expect(current.context).toBeUndefined()
    expect(current.record).toBeUndefined()
  })

  it('reports a format class rather than the value', () => {
    const byId = new Map(describeProfile(profile()).map((d) => [d.id, d.shape]))
    expect(byId.get('e1')).toBe('email')
    expect(byId.get('e2')).toBe('phone')
    expect(byId.get('e3')).toBe('date') // not 'phone' — dates are tested first
    expect(byId.get('e4')).toBe('text')
    expect(byId.get('e6')).toBe('text')
    expect(byId.get('e7')).toBe('empty')
  })

  it('describes one fact per entry', () => {
    expect(describeProfile(profile())).toHaveLength(7)
  })
})

describe('describeGroups', () => {
  it('puts competing facts in one group and separates unrelated ones', () => {
    const groups = new Map(describeGroups(profile()).map((g) => [g.group, g.facts.map((f) => f.id)]))
    expect(groups.get('addressLine1')).toEqual(['e4', 'e5'])
    expect(groups.get('email')).toEqual(['e1'])
    expect(groups.get('custom:nie number')).toEqual(['e6'])
  })
})

describe('entryById', () => {
  it('resolves a descriptor id back to the entry holding the value', () => {
    expect(entryById(profile(), 'e6')!.value).toBe(SECRETS.nie)
  })

  it('returns nothing for an id the profile does not hold', () => {
    // A resolver inventing an id must resolve to nothing, never to a fallback.
    expect(entryById(profile(), 'e999')).toBeUndefined()
  })
})
