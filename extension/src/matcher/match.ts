import { infer, type FieldMeta } from './infer'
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
