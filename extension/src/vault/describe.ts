import type { Category, FieldKey } from '../matcher/taxonomy'
import { groupKeyOf, type Entry, type Profile, type RecordKind } from './schema'

/**
 * A value-free description of what the vault *holds*, for any matching layer
 * that isn't the local heuristic matcher.
 *
 * This module is the privacy boundary, and it exists as its own file so that
 * boundary is a thing you can point at, test, and review in a diff. The design
 * rule for contextual matching is: **send the questions, never the answers.**
 * A remote or model-driven resolver may be told that the vault has a fact
 * labelled "NIE Number" belonging to the record "Spanish residency" — it is
 * never told the number. It answers with an entry id, and the substitution of
 * the actual value happens locally, in the popup, exactly as it does today.
 *
 * Consequence for anything built on top: a resolver's reply must be treated as
 * a *reference*, resolved against the same profile that produced these
 * descriptors. Never accept a value back from a resolver and fill it.
 *
 * `describeProfile` is covered by a test that asserts no entry value appears
 * anywhere in its output. Keep that test passing and this claim stays true.
 */
export interface FactDescriptor {
  /** Opaque to the resolver; the only thing it is expected to hand back. */
  id: string
  key: FieldKey
  category: Category
  /** "Postal code", or the user's own words for a custom fact. */
  label: string
  /** The user's disambiguating note, if they wrote one. */
  context?: string
  /** The record this fact belongs to, by label, not id. */
  record?: { label: string; kind: RecordKind }
  /** Whether this is the default among facts that compete for the same field. */
  primary: boolean
  /**
   * The *shape* of the stored value, never the value. A resolver that knows a
   * field wants a date can decline to map it onto a fact holding an email,
   * which is most of the value a raw peek would have given it. This is the one
   * deliberate concession in this module: it leaks a format class and nothing
   * finer, and it is what keeps the no-values rule from making the payload
   * useless.
   */
  shape: ValueShape
}

export type ValueShape = 'empty' | 'email' | 'phone' | 'date' | 'number' | 'text'

export function describeProfile(profile: Profile): FactDescriptor[] {
  const records = new Map(profile.records.map((r) => [r.id, r]))

  return profile.entries.map((entry) => {
    const descriptor: FactDescriptor = {
      id: entry.id,
      key: entry.key,
      category: entry.category,
      label: entry.label,
      primary: Boolean(entry.primary),
      shape: shapeOf(entry.value),
    }
    if (entry.context) descriptor.context = entry.context
    const record = entry.recordId ? records.get(entry.recordId) : undefined
    if (record) descriptor.record = { label: record.label, kind: record.kind }
    return descriptor
  })
}

/**
 * Facts that compete for the same form field, grouped. A resolver reasoning
 * about "which of these three addresses does this form want" needs to see them
 * as a set; a flat list makes that its problem instead of ours.
 */
export function describeGroups(profile: Profile): { group: string; facts: FactDescriptor[] }[] {
  const byGroup = new Map<string, FactDescriptor[]>()
  const descriptors = new Map(describeProfile(profile).map((d) => [d.id, d]))

  for (const entry of profile.entries) {
    const group = groupKeyOf(entry)
    const held = byGroup.get(group) ?? []
    held.push(descriptors.get(entry.id)!)
    byGroup.set(group, held)
  }

  return [...byGroup.entries()].map(([group, facts]) => ({ group, facts }))
}

/**
 * Resolve a resolver's answer back to a real entry. The one supported way to
 * turn a reply into something fillable — it takes an id, not a value, so a
 * compromised or confused resolver can at worst point at a fact the user
 * already has, never introduce one.
 */
export function entryById(profile: Profile, id: string): Entry | undefined {
  return profile.entries.find((e) => e.id === id)
}

function shapeOf(value: string): ValueShape {
  const trimmed = value.trim()
  if (!trimmed) return 'empty'
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'email'
  // Dates are tested before phones on purpose: "1990-01-01" is ten characters
  // of digits and separators, which the phone pattern would happily claim.
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(trimmed)) {
    return 'date'
  }
  if (/^\+?[\d\s().-]{7,}$/.test(trimmed)) return 'phone'
  if (/^\d+$/.test(trimmed)) return 'number'
  return 'text'
}
