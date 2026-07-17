import { infer, isFillable, type FieldMeta } from './infer'
import { fieldDef, type Category, type FieldKey } from './taxonomy'
import type { Entry } from '../vault/schema'

export interface Suggestion {
  field: FieldMeta
  entry: Entry
  confidence: number
  reason: string
}

/**
 * Pair detected fields with vault entries. A field with no confident match, or
 * no corresponding entry saved, simply doesn't appear — the popup shows the
 * user what we *can* fill, not a list of our failures.
 */
export function suggestFills(fields: FieldMeta[], entries: Entry[]): Suggestion[] {
  const suggestions: Suggestion[] = []

  for (const field of fields) {
    const custom = matchCustomEntry(field, entries)
    if (custom) {
      suggestions.push(custom)
      continue
    }

    const guess = infer(field)
    if (!guess || guess.confidence < MIN_CONFIDENCE) continue

    const entry = entries.find((e) => e.key === guess.key)
    if (!entry) continue

    suggestions.push({ field, entry, confidence: guess.confidence, reason: guess.reason })
  }

  return suggestions.sort((a, b) => b.confidence - a.confidence)
}

export const MIN_CONFIDENCE = 0.5

/**
 * The inverse of suggestFills: the user has typed values into a form, and we
 * offer to remember them. This is what makes the vault seed itself instead of
 * needing every value hand-entered first (CLAUDE.md, "Suggested next feature").
 *
 * A capture is only proposed when a field carries a value AND we can name where
 * it belongs — a known taxonomy key, or an existing custom entry's label. We do
 * NOT invent brand-new custom fields from unrecognized inputs: that would sweep
 * up search boxes and one-off values, and the safe default for a personal-data
 * tool is to capture only what it can confidently name.
 *
 * Writing still goes through the popup's review step; nothing here touches the
 * vault. `existingValue` present + different `value` means this would overwrite.
 */
export interface CaptureSuggestion {
  /** The field the value came from; its id is opaque to this module. */
  fieldId: string
  key: FieldKey
  category: Category
  label: string
  value: string
  confidence: number
  reason: string
  /** Set when the vault already holds an entry for this key/custom label. */
  existingEntryId?: string
  existingValue?: string
  kind: 'new' | 'update'
}

export function suggestCaptures(fields: FieldMeta[], entries: Entry[]): CaptureSuggestion[] {
  // Two fields can carry the same key ("name" appears twice); keep the most
  // confident so the user isn't asked the same question twice.
  const byTarget = new Map<string, CaptureSuggestion>()
  const keepBest = (id: string, candidate: CaptureSuggestion) => {
    const held = byTarget.get(id)
    if (!held || candidate.confidence > held.confidence) byTarget.set(id, candidate)
  }

  for (const field of fields) {
    const value = field.currentValue?.trim()
    if (!value) continue

    // Defense in depth: the scanner already drops password/hidden fields before
    // they get here, but capturing writes to the vault, so never trust that a
    // caller pre-filtered. A password field labelled like a custom entry must
    // not have its value stored — this is not a password manager.
    if (!isFillable(field)) continue

    // An existing custom entry the user already named — only worth surfacing if
    // the page value differs from what's saved.
    const custom = matchCustomEntry(field, entries)
    if (custom) {
      if (custom.entry.value === value) continue
      keepBest(`custom:${custom.entry.id}`, {
        fieldId: field.id,
        key: 'custom',
        category: 'custom',
        label: custom.entry.label,
        value,
        confidence: custom.confidence,
        reason: custom.reason,
        existingEntryId: custom.entry.id,
        existingValue: custom.entry.value,
        kind: 'update',
      })
      continue
    }

    const guess = infer(field)
    if (!guess || guess.confidence < MIN_CONFIDENCE) continue
    const def = fieldDef(guess.key)
    if (!def) continue

    const existing = entries.find((e) => e.key === guess.key)
    if (existing && existing.value === value) continue // already saved, nothing to do

    keepBest(`key:${guess.key}`, {
      fieldId: field.id,
      key: guess.key,
      category: def.category,
      label: def.label,
      value,
      confidence: guess.confidence,
      reason: guess.reason,
      existingEntryId: existing?.id,
      existingValue: existing?.value,
      kind: existing ? 'update' : 'new',
    })
  }

  return [...byTarget.values()].sort((a, b) => b.confidence - a.confidence)
}

/** Anything at or above this is stated as a match; below it, as a guess. */
export const HIGH_CONFIDENCE = 0.85

export function confidenceLabel(confidence: number): string {
  return confidence >= HIGH_CONFIDENCE ? 'Match' : 'Likely'
}

/**
 * Custom entries ("NIE Number", "Passport Expiry") have no patterns to match on
 * — the user typed the label, so we match that label against the field's own
 * text. Exact-ish only: a loose match here would fill a government ID number
 * into the wrong box, which is far worse than not filling it at all.
 */
function matchCustomEntry(field: FieldMeta, entries: Entry[]): (Suggestion & { entry: Entry }) | null {
  const customs = entries.filter((e) => e.key === 'custom')
  if (customs.length === 0) return null

  const haystacks = [field.label, field.ariaLabel, field.name, field.elementId, field.placeholder]
    .filter((v): v is string => Boolean(v))
    .map(canonical)

  for (const entry of customs) {
    const needle = canonical(entry.label)
    if (!needle) continue
    if (haystacks.some((h) => h === needle)) {
      return { field, entry, confidence: 0.9, reason: `your custom field "${entry.label}"` }
    }
    if (haystacks.some((h) => h.includes(needle) && needle.length >= 4)) {
      return { field, entry, confidence: 0.7, reason: `looks like your custom field "${entry.label}"` }
    }
  }
  return null
}

function canonical(value: string): string {
  return value
    .toLowerCase()
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[^a-z0-9]+/gi, '')
    .trim()
}
