import { describe, expect, it } from 'vitest'
import {
  activeProfile,
  addProfile,
  deleteProfile,
  emptyVault,
  renameProfile,
  switchProfile,
  type VaultData,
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
