import { describe, expect, it } from 'vitest'
import {
  activeProfile,
  addProfile,
  addRecord,
  assignToRecord,
  deleteProfile,
  deleteRecord,
  emptyVault,
  groupKeyOf,
  migrate,
  normalizeProfile,
  primaryOf,
  renameProfile,
  renameRecord,
  setEntryContext,
  setPrimaryEntry,
  siblingsOf,
  switchProfile,
  type Entry,
  type VaultData,
  type VaultDataV1,
} from './schema'

function seeded(): VaultData {
  // Two profiles, second active, first carrying an entry so delete can be shown
  // to take its data with it.
  let vault = emptyVault()
  vault = {
    ...vault,
    profiles: [{ ...vault.profiles[0]!, entries: [{ id: 'e1', key: 'email', category: 'contact', label: 'Email', value: 'a@b.c' }] }],
  }
  vault = addProfile(vault, 'Work') // Work becomes active
  return vault
}

function entry(id: string, over: Partial<Entry> = {}): Entry {
  return { id, key: 'addressLine1', category: 'address', label: 'Address line 1', value: id, ...over }
}

/** A single-profile vault whose active profile holds the given entries. */
function withEntries(entries: Entry[]): VaultData {
  const base = emptyVault()
  return { ...base, profiles: [normalizeProfile({ ...base.profiles[0]!, entries })] }
}

describe('profile edits', () => {
  it('addProfile appends and makes the new one active', () => {
    const v = addProfile(emptyVault(), '  Work  ')
    expect(v.profiles).toHaveLength(2)
    expect(activeProfile(v).name).toBe('Work') // trimmed
    expect(v.activeProfileId).toBe(v.profiles[1]!.id)
  })

  it('addProfile rejects a blank name', () => {
    expect(() => addProfile(emptyVault(), '   ')).toThrow()
  })

  it('switchProfile changes the active pointer, ignores unknown ids', () => {
    const v = seeded()
    const personalId = v.profiles[0]!.id
    expect(switchProfile(v, personalId).activeProfileId).toBe(personalId)
    expect(switchProfile(v, 'nope')).toBe(v) // unchanged
  })

  it('renameProfile renames only the target and keeps its entries', () => {
    const v = seeded()
    const personalId = v.profiles[0]!.id
    const renamed = renameProfile(v, personalId, 'Home')
    expect(renamed.profiles.find((p) => p.id === personalId)!.name).toBe('Home')
    expect(renamed.profiles.find((p) => p.id === personalId)!.entries).toHaveLength(1)
  })

  it('deleteProfile removes the profile and its data, and repoints active', () => {
    const v = seeded() // Work active, Personal has the entry
    const workId = v.activeProfileId
    const after = deleteProfile(v, workId)
    expect(after.profiles).toHaveLength(1)
    expect(after.profiles.some((p) => p.id === workId)).toBe(false)
    expect(after.activeProfileId).toBe(after.profiles[0]!.id) // survivor is active
  })

  it('deleteProfile refuses to remove the last profile', () => {
    expect(() => deleteProfile(emptyVault(), emptyVault().profiles[0]!.id)).toThrow()
    const single = emptyVault()
    expect(() => deleteProfile(single, single.profiles[0]!.id)).toThrow(/at least one/)
  })

  it('deleting a non-active profile leaves the active pointer alone', () => {
    const v = seeded() // Work active
    const personalId = v.profiles[0]!.id
    const after = deleteProfile(v, personalId)
    expect(after.activeProfileId).toBe(v.activeProfileId) // still Work
  })
})

describe('schema 1 → 2 migration', () => {
  const v1: VaultDataV1 = {
    activeProfileId: 'p1',
    profiles: [
      {
        id: 'p1',
        name: 'Personal',
        entries: [
          { id: 'e1', key: 'email', category: 'contact', label: 'Email', value: 'a@b.c' },
          { id: 'e2', key: 'custom', category: 'custom', label: 'NIE Number', value: 'X1234567Z' },
        ],
      },
    ],
  }

  it('adds records and leaves every saved value untouched', () => {
    const v2 = migrate(v1, 1)
    expect(v2.profiles[0]!.records).toEqual([])
    expect(v2.profiles[0]!.entries.map((e) => e.value)).toEqual(['a@b.c', 'X1234567Z'])
    expect(v2.activeProfileId).toBe('p1')
  })

  it('awards every schema-1 entry its group primary', () => {
    const v2 = migrate(v1, 1)
    expect(v2.profiles[0]!.entries.every((e) => e.primary)).toBe(true)
  })

  it('resolves a pre-existing duplicate deterministically instead of by accident', () => {
    // Schema 1 never enforced one-entry-per-key, so a vault could hold two.
    const dup: VaultDataV1 = {
      ...v1,
      profiles: [
        {
          ...v1.profiles[0]!,
          entries: [
            { id: 'a', key: 'city', category: 'address', label: 'City', value: 'Madrid' },
            { id: 'b', key: 'city', category: 'address', label: 'City', value: 'Sevilla' },
          ],
        },
      ],
    }
    const entries = migrate(dup, 1).profiles[0]!.entries
    expect(entries.filter((e) => e.primary)).toHaveLength(1)
    expect(primaryOf(entries, 'city')!.value).toBe('Madrid')
  })

  it('is idempotent — migrating an already-v2 vault changes nothing', () => {
    const once = migrate(v1, 1)
    expect(migrate(once, 2)).toEqual(once)
  })

  it('refuses a vault from a newer schema rather than silently dropping fields', () => {
    expect(() => migrate(v1, 99)).toThrow(/newer version/)
  })
})

describe('grouping', () => {
  it('groups taxonomy entries by key and custom entries by label', () => {
    expect(groupKeyOf(entry('a', { key: 'city', label: 'City' }))).toBe('city')
    expect(groupKeyOf(entry('b', { key: 'custom', label: '  NIE Number ' }))).toBe('custom:nie number')
    // Two different custom facts must not compete with each other.
    expect(groupKeyOf(entry('c', { key: 'custom', label: 'NIE Number' }))).not.toBe(
      groupKeyOf(entry('d', { key: 'custom', label: 'Passport Expiry' })),
    )
  })

  it('siblingsOf returns the whole competing group, primary first', () => {
    const entries = withEntries([entry('a'), entry('b'), entry('c', { key: 'city', label: 'City' })])
      .profiles[0]!.entries
    const sibs = siblingsOf(entries, entries.find((e) => e.id === 'b')!)
    expect(sibs.map((e) => e.id)).toEqual(['a', 'b'])
  })

  it('primaryOf falls back to the first member when nothing is flagged', () => {
    // Deliberately un-normalized: a vault edited outside these helpers.
    const raw = [entry('a'), entry('b')]
    expect(primaryOf(raw, 'addressLine1')!.id).toBe('a')
  })
})

describe('normalizeProfile', () => {
  const base = emptyVault().profiles[0]!

  it('gives each group exactly one primary', () => {
    const p = normalizeProfile({ ...base, entries: [entry('a'), entry('b'), entry('c')] })
    expect(p.entries.filter((e) => e.primary).map((e) => e.id)).toEqual(['a'])
  })

  it('never overrules a primary the user already chose', () => {
    const p = normalizeProfile({ ...base, entries: [entry('a'), entry('b', { primary: true })] })
    expect(p.entries.filter((e) => e.primary).map((e) => e.id)).toEqual(['b'])
  })

  it('drops a recordId pointing at a record that is not there', () => {
    const p = normalizeProfile({ ...base, entries: [entry('a', { recordId: 'ghost' })] })
    expect(p.entries[0]!.recordId).toBeUndefined()
  })

  it('is idempotent', () => {
    const once = normalizeProfile({ ...base, entries: [entry('a'), entry('b', { primary: true })] })
    expect(normalizeProfile(once)).toEqual(once)
  })
})

describe('records', () => {
  function vaultWithRecord(): { vault: VaultData; recordId: string } {
    const vault = addRecord(withEntries([entry('a'), entry('b')]), '  Previous address (2018-2021)  ', 'address')
    return { vault, recordId: activeProfile(vault).records[0]!.id }
  }

  it('addRecord trims the label and rejects a blank one', () => {
    const { vault } = vaultWithRecord()
    expect(activeProfile(vault).records[0]!.label).toBe('Previous address (2018-2021)')
    expect(activeProfile(vault).records[0]!.kind).toBe('address')
    expect(() => addRecord(emptyVault(), '   ', 'other')).toThrow()
  })

  it('assignToRecord links an entry and null unlinks it', () => {
    const { vault, recordId } = vaultWithRecord()
    const linked = assignToRecord(vault, 'b', recordId)
    expect(activeProfile(linked).entries.find((e) => e.id === 'b')!.recordId).toBe(recordId)
    const unlinked = assignToRecord(linked, 'b', null)
    expect(activeProfile(unlinked).entries.find((e) => e.id === 'b')!.recordId).toBeUndefined()
  })

  it('renameRecord retitles without touching members', () => {
    const { vault, recordId } = vaultWithRecord()
    const renamed = renameRecord(assignToRecord(vault, 'b', recordId), recordId, 'Old flat')
    expect(activeProfile(renamed).records[0]!.label).toBe('Old flat')
    expect(activeProfile(renamed).entries.find((e) => e.id === 'b')!.recordId).toBe(recordId)
  })

  it('deleteRecord keeps the member values and only unlinks them', () => {
    const { vault, recordId } = vaultWithRecord()
    const after = deleteRecord(assignToRecord(vault, 'b', recordId), recordId)
    expect(activeProfile(after).records).toHaveLength(0)
    const member = activeProfile(after).entries.find((e) => e.id === 'b')!
    expect(member.value).toBe('b') // the address itself survives
    expect(member.recordId).toBeUndefined()
  })
})

describe('entry edits', () => {
  it('setPrimaryEntry promotes without reordering the list', () => {
    const after = setPrimaryEntry(withEntries([entry('a'), entry('b')]), 'b')
    const entries = activeProfile(after).entries
    expect(entries.map((e) => e.id)).toEqual(['a', 'b']) // order held
    expect(entries.filter((e) => e.primary).map((e) => e.id)).toEqual(['b'])
  })

  it('setPrimaryEntry only demotes siblings, not unrelated groups', () => {
    const vault = withEntries([entry('a'), entry('b'), entry('c', { key: 'city', label: 'City' })])
    const entries = activeProfile(setPrimaryEntry(vault, 'b')).entries
    expect(entries.find((e) => e.id === 'c')!.primary).toBe(true)
  })

  it('setPrimaryEntry ignores an unknown id', () => {
    const vault = withEntries([entry('a')])
    expect(setPrimaryEntry(vault, 'nope')).toBe(vault)
  })

  it('setEntryContext sets a trimmed note and a blank clears it', () => {
    const set = setEntryContext(withEntries([entry('a')]), 'a', '  employer 2019-2022  ')
    expect(activeProfile(set).entries[0]!.context).toBe('employer 2019-2022')
    expect(activeProfile(setEntryContext(set, 'a', '  ')).entries[0]!.context).toBeUndefined()
  })
})
