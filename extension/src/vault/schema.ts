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
  /**
   * Schema 2. Named groupings that several entries belong to — "Previous
   * address (2018-2021)", "Employer 2019-2022". The label lives here rather
   * than being repeated on every member entry.
   */
  records: FactRecord[]
}

/**
 * One saved value. `key` is a taxonomy key for known field types, or 'custom'
 * for user-defined ones — which is how the tool stays general-purpose instead
 * of hardcoding any one country's bureaucracy. A custom entry carries its own
 * `label` ("NIE Number", "Passport Expiry") and matches on that label alone.
 *
 * Schema 2 added the three optional fields. They exist so the vault can hold a
 * *life* rather than a single row: three past addresses, two employers, a
 * child's details alongside your own. Everything about them is optional, so a
 * schema-1 entry is already a valid schema-2 entry.
 */
export interface Entry {
  id: string
  key: FieldKey
  category: Category
  label: string
  value: string
  /**
   * A free-form human note that disambiguates this value from its siblings:
   * "employer 2019-2022", "my daughter, born 2015". Written by the user, and
   * the only part of an entry (besides the label) that a future matching layer
   * is allowed to reason over — see `describeProfile` in ./describe.ts.
   */
  context?: string
  /** Member of a FactRecord in the same profile. Dangling ids are ignored. */
  recordId?: string
  /**
   * The default choice when several entries share a group (see `groupKeyOf`).
   * Exactly one per group after `normalizeProfile`, but readers must not
   * assume it: a vault edited outside the helpers here can carry zero or many,
   * and `primaryOf` degrades to "first in the list" rather than filling
   * nothing.
   */
  primary?: boolean
}

/** Schema 2. What a group of entries collectively describes. */
export type RecordKind = 'address' | 'employment' | 'person' | 'other'

export const RECORD_KIND_LABELS: Record<RecordKind, string> = {
  address: 'Address',
  employment: 'Employment',
  person: 'Person',
  other: 'Other',
}

export interface FactRecord {
  id: string
  /** The user's own words: "Previous address (2018-2021)". */
  label: string
  kind: RecordKind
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

export const SCHEMA_VERSION = 2

/** Schema 1: no records, no per-entry context/primary. */
interface ProfileV1 {
  id: string
  name: string
  entries: Omit<Entry, 'context' | 'recordId' | 'primary'>[]
}

export interface VaultDataV1 {
  profiles: ProfileV1[]
  activeProfileId: string
}

/**
 * What decryption yields: a vault in whatever schema it was written under.
 * Always run it through `migrate` before treating it as VaultData.
 */
export type StoredVault = VaultDataV1 | VaultData

export function newId(): string {
  return crypto.randomUUID()
}

export function emptyVault(): VaultData {
  const profile: Profile = { id: newId(), name: 'Personal', entries: [], records: [] }
  return { profiles: [profile], activeProfileId: profile.id }
}

export function activeProfile(vault: VaultData): Profile {
  return vault.profiles.find((p) => p.id === vault.activeProfileId) ?? vault.profiles[0]!
}

/**
 * Entries compete for a form field as a group, and the group is the taxonomy
 * key — except for custom entries, which all share the key 'custom' and are
 * really distinguished by their label. Two "NIE Number" entries are siblings;
 * "NIE Number" and "Passport Expiry" are not.
 */
export function groupKeyOf(entry: Entry): string {
  return entry.key === 'custom' ? `custom:${entry.label.trim().toLowerCase()}` : entry.key
}

/** Every entry that would compete with this one, itself included, primary first. */
export function siblingsOf(entries: Entry[], entry: Entry): Entry[] {
  const group = groupKeyOf(entry)
  return sortPrimaryFirst(entries.filter((e) => groupKeyOf(e) === group))
}

/**
 * The entry to reach for when a field wants `key` and the vault holds several.
 * Deliberately tolerant: the flag is a preference, not an invariant readers can
 * lean on, so an unflagged group still resolves to its first member. Filling
 * *an* address beats filling none.
 */
export function primaryOf(entries: Entry[], key: FieldKey): Entry | undefined {
  const group = entries.filter((e) => e.key === key)
  if (group.length === 0) return undefined
  return group.find((e) => e.primary) ?? group[0]
}

function sortPrimaryFirst(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)))
}

/**
 * Restore the two invariants the helpers below promise: exactly one primary per
 * group, and no entry pointing at a record that isn't there. Idempotent, and
 * cheap enough to run on every write.
 */
export function normalizeProfile(profile: Profile): Profile {
  const recordIds = new Set(profile.records.map((r) => r.id))

  // Decide each group's winner before rewriting anything: the first member
  // already flagged primary keeps it (so normalizing never overrules a choice
  // the user made), and a group with nobody flagged awards it to its first
  // member (so a group is never left without a default).
  const winner = new Map<string, string>()
  for (const entry of profile.entries) {
    const group = groupKeyOf(entry)
    const held = winner.get(group)
    if (!held) winner.set(group, entry.id)
    else if (entry.primary && !profile.entries.find((e) => e.id === held)!.primary) {
      winner.set(group, entry.id)
    }
  }

  const entries = profile.entries.map((entry) => {
    const next: Entry = { ...entry, primary: winner.get(groupKeyOf(entry)) === entry.id }
    if (entry.recordId && recordIds.has(entry.recordId)) next.recordId = entry.recordId
    else delete next.recordId
    return next
  })
  return { ...profile, entries }
}

function mapActiveProfile(vault: VaultData, fn: (profile: Profile) => Profile): VaultData {
  const targetId = activeProfile(vault).id
  return {
    ...vault,
    profiles: vault.profiles.map((p) => (p.id === targetId ? normalizeProfile(fn(p)) : p)),
  }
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
  const profile: Profile = { id: newId(), name: trimmed, entries: [], records: [] }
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
 * Record and entry edits (schema 2). Same contract as the profile edits above:
 * pure, and every one of them leaves the profile normalized.
 */

export function addRecord(vault: VaultData, label: string, kind: RecordKind): VaultData {
  const trimmed = label.trim()
  if (!trimmed) throw new Error('A record needs a label.')
  const record: FactRecord = { id: newId(), label: trimmed, kind }
  return mapActiveProfile(vault, (p) => ({ ...p, records: [...p.records, record] }))
}

export function renameRecord(vault: VaultData, id: string, label: string): VaultData {
  const trimmed = label.trim()
  if (!trimmed) throw new Error('A record needs a label.')
  return mapActiveProfile(vault, (p) => ({
    ...p,
    records: p.records.map((r) => (r.id === id ? { ...r, label: trimmed } : r)),
  }))
}

/**
 * Delete a record. Its member entries are *kept* and simply unlinked —
 * "Previous address (2018-2021)" is a label on facts the user typed, and
 * dropping a record label should never silently destroy the address behind it.
 * Deleting the values stays an explicit per-entry action.
 */
export function deleteRecord(vault: VaultData, id: string): VaultData {
  return mapActiveProfile(vault, (p) => ({ ...p, records: p.records.filter((r) => r.id !== id) }))
}

/** Move an entry into a record, or out of every record when given null. */
export function assignToRecord(vault: VaultData, entryId: string, recordId: string | null): VaultData {
  return mapActiveProfile(vault, (p) => ({
    ...p,
    entries: p.entries.map((e) => {
      if (e.id !== entryId) return e
      const next = { ...e }
      if (recordId) next.recordId = recordId
      else delete next.recordId
      return next
    }),
  }))
}

/** Set or clear an entry's disambiguating note. Blank clears it. */
export function setEntryContext(vault: VaultData, entryId: string, context: string): VaultData {
  const trimmed = context.trim()
  return mapActiveProfile(vault, (p) => ({
    ...p,
    entries: p.entries.map((e) => {
      if (e.id !== entryId) return e
      const next = { ...e }
      if (trimmed) next.context = trimmed
      else delete next.context
      return next
    }),
  }))
}

/**
 * Make this entry the default for its group, demoting its siblings. Unknown
 * ids are a no-op rather than an error: the popup can fire this off a stale
 * list without needing to re-check first.
 */
export function setPrimaryEntry(vault: VaultData, entryId: string): VaultData {
  const profile = activeProfile(vault)
  const target = profile.entries.find((e) => e.id === entryId)
  if (!target) return vault
  const group = groupKeyOf(target)
  return mapActiveProfile(vault, (p) => ({
    ...p,
    // Demote the siblings first. normalizeProfile then finds exactly one
    // flagged member and leaves the promotion alone; entry order is untouched,
    // so the vault list doesn't reshuffle under the user every time they
    // change which address is the default.
    entries: p.entries.map((e) =>
      groupKeyOf(e) === group ? { ...e, primary: e.id === entryId } : e,
    ),
  }))
}

/**
 * Run a stored vault forward to SCHEMA_VERSION.
 *
 * 1 → 2 adds `records: []` to every profile and normalizes the entries, which
 * awards each group its primary. Schema 1 had no notion of siblings, so in
 * practice every group has exactly one member and every entry becomes primary
 * — but the vault was never *enforcing* one-per-key, so a duplicate that
 * predates this migration resolves deterministically instead of by accident.
 */
export function migrate(data: StoredVault, fromVersion: number): VaultData {
  if (fromVersion > SCHEMA_VERSION) {
    throw new Error(
      `This vault was written by a newer version of Quillfill (schema ${fromVersion}). Update the extension to open it.`,
    )
  }
  const upgraded: VaultData = {
    ...data,
    profiles: data.profiles.map((profile) =>
      normalizeProfile({ records: [], ...profile } as Profile),
    ),
  }
  return upgraded
}
