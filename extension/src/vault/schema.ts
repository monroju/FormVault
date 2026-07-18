import type { Envelope } from './crypto'
import type { Category, FieldKey } from '../matcher/taxonomy'

/**
 * The plaintext vault. This shape only ever exists in memory, inside an
 * extension page — never on disk, never in a content script.
 */
export interface VaultData {
  profiles: Profile[]
  activeProfileId: string
}

export interface Profile {
  id: string
  name: string
  entries: Entry[]
}

/**
 * One saved value. `key` is a taxonomy key for known field types, or 'custom'
 * for user-defined ones — which is how the tool stays general-purpose instead
 * of hardcoding any one country's bureaucracy. A custom entry carries its own
 * `label` ("NIE Number", "Passport Expiry") and matches on that label alone.
 */
export interface Entry {
  id: string
  key: FieldKey
  category: Category
  label: string
  value: string
}

/**
 * What actually lands in chrome.storage.local. Everything identifying is inside
 * `envelope`; the rest is the KDF parameters needed to reopen it.
 */
export interface VaultFile {
  schemaVersion: number
  kdf: { salt: string; iterations: number }
  envelope: Envelope
}

export const SCHEMA_VERSION = 1

export function newId(): string {
  return crypto.randomUUID()
}

export function emptyVault(): VaultData {
  const profile: Profile = { id: newId(), name: 'Personal', entries: [] }
  return { profiles: [profile], activeProfileId: profile.id }
}

export function activeProfile(vault: VaultData): Profile {
  return vault.profiles.find((p) => p.id === vault.activeProfileId) ?? vault.profiles[0]!
}

/**
 * Profile edits. All are pure — they return a new VaultData for the single
 * commit path to re-encrypt, and none mutate in place. Deleting is the one that
 * can lose data, so it is guarded: the vault must always keep at least one
 * profile, and removing the active one moves the pointer to a survivor rather
 * than leaving it dangling.
 */

/** Switch which profile is active. A no-op (but harmless) for an unknown id. */
export function switchProfile(vault: VaultData, id: string): VaultData {
  if (!vault.profiles.some((p) => p.id === id)) return vault
  return { ...vault, activeProfileId: id }
}

/** Add an empty profile and make it active. Name is trimmed; blanks rejected. */
export function addProfile(vault: VaultData, name: string): VaultData {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('A profile needs a name.')
  const profile: Profile = { id: newId(), name: trimmed, entries: [] }
  return { ...vault, profiles: [...vault.profiles, profile], activeProfileId: profile.id }
}

export function renameProfile(vault: VaultData, id: string, name: string): VaultData {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('A profile needs a name.')
  return {
    ...vault,
    profiles: vault.profiles.map((p) => (p.id === id ? { ...p, name: trimmed } : p)),
  }
}

/**
 * Remove a profile and everything saved in it. Throws on the last profile — the
 * vault is never allowed to have zero. If the removed profile was active, the
 * first survivor becomes active.
 */
export function deleteProfile(vault: VaultData, id: string): VaultData {
  if (vault.profiles.length <= 1) {
    throw new Error('The vault must keep at least one profile.')
  }
  const profiles = vault.profiles.filter((p) => p.id !== id)
  const activeProfileId = vault.activeProfileId === id ? profiles[0]!.id : vault.activeProfileId
  return { ...vault, profiles, activeProfileId }
}

/**
 * Run a stored vault forward to SCHEMA_VERSION. Version 1 is the first schema,
 * so there is nothing to do yet — but the call site exists so that the first
 * real migration is a one-line change and not a refactor.
 */
export function migrate(data: VaultData, fromVersion: number): VaultData {
  if (fromVersion > SCHEMA_VERSION) {
    throw new Error(
      `This vault was written by a newer version of FormVault (schema ${fromVersion}). Update the extension to open it.`,
    )
  }
  return data
}
