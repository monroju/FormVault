import { FIELD_DEFS, type FieldKey } from './taxonomy'

/**
 * A form field, stripped of everything DOM-specific.
 *
 * The PDF path (Phase 2) builds these out of AcroForm field names and reuses
 * this module verbatim, so nothing in here may touch the DOM or import from
 * content-scripts/.
 */
export interface FieldMeta {
  /** Opaque handle; only the producer of the FieldMeta knows what it points at. */
  id: string
  name?: string
  elementId?: string
  autocomplete?: string
  label?: string
  placeholder?: string
  ariaLabel?: string
  inputType?: string
  currentValue?: string
}

export interface Match {
  key: FieldKey
  confidence: number
  /** Human-readable reason, shown in the popup so the user can sanity-check us. */
  reason: string
}

/**
 * Signal weights, most to least trustworthy.
 *
 * `autocomplete` is an explicit, standardized declaration by the page author of
 * exactly what the field is — when present it is near-certain, and it outranks
 * everything else. The rest are guesses at intent from naming, so they cap well
 * below 1.0 and the UI shows them as "likely" rather than "match".
 */
const WEIGHTS = {
  autocomplete: 0.99,
  name: 0.8,
  elementId: 0.78,
  label: 0.72,
  ariaLabel: 0.7,
  placeholder: 0.55,
  inputType: 0.85,
} as const

/** Fields we refuse to look at, no matter what they're named. */
const SKIPPED_INPUT_TYPES = new Set([
  'password', // not a password manager — see CLAUDE.md Non-Goals
  'hidden',
  'submit',
  'button',
  'reset',
  'image',
  'file',
  'checkbox',
  'radio',
])

export function isFillable(meta: FieldMeta): boolean {
  return !SKIPPED_INPUT_TYPES.has((meta.inputType ?? 'text').toLowerCase())
}

/**
 * Best guess at what a field wants, or null if nothing scores high enough to be
 * worth showing. Never guesses 'custom' — custom entries match by exact label
 * only, handled in matchEntries().
 */
export function infer(meta: FieldMeta): Match | null {
  if (!isFillable(meta)) return null

  let best: Match | null = null
  const consider = (key: FieldKey, confidence: number, reason: string) => {
    if (!best || confidence > best.confidence) best = { key, confidence, reason }
  }

  const autocomplete = normalizeAutocomplete(meta.autocomplete)
  const inputType = (meta.inputType ?? '').toLowerCase()

  for (const def of FIELD_DEFS) {
    if (autocomplete && def.autocomplete.includes(autocomplete)) {
      consider(def.key, WEIGHTS.autocomplete, `autocomplete="${autocomplete}"`)
      continue // an explicit declaration ends the argument for this def
    }

    // input type="email"/"tel" is also an explicit declaration, just a coarser one.
    if ((inputType === 'email' && def.key === 'email') || (inputType === 'tel' && def.key === 'phone')) {
      consider(def.key, WEIGHTS.inputType, `input type="${inputType}"`)
      continue
    }
    if (inputType === 'date' && def.key === 'dateOfBirth' && matchesAny(def.patterns, [meta.name, meta.elementId, meta.label])) {
      consider(def.key, WEIGHTS.inputType, 'date input named like a birth date')
      continue
    }

    for (const [signal, weight] of [
      ['name', WEIGHTS.name],
      ['elementId', WEIGHTS.elementId],
      ['label', WEIGHTS.label],
      ['ariaLabel', WEIGHTS.ariaLabel],
      ['placeholder', WEIGHTS.placeholder],
    ] as const) {
      const value = meta[signal]
      if (value && matchesAny(def.patterns, [value])) {
        consider(def.key, weight, `${describeSignal(signal)} "${truncate(value)}"`)
        break // one hit per def per signal ladder; take the most trusted
      }
    }
  }

  return best
}

/**
 * Split "shipping given-name" or "section-a billing email" down to the field
 * token. The section/billing/shipping prefixes tell us *which* address, which
 * v1 does not model — a single profile has one of each.
 */
function normalizeAutocomplete(value: string | undefined): string | null {
  if (!value) return null
  const cleaned = value.trim().toLowerCase()
  if (!cleaned || cleaned === 'off' || cleaned === 'on') return null
  const tokens = cleaned.split(/\s+/).filter((t) => !t.startsWith('section-') && t !== 'shipping' && t !== 'billing')
  return tokens[tokens.length - 1] ?? null
}

function matchesAny(patterns: RegExp[], values: (string | undefined)[]): boolean {
  return values.some((value) => {
    if (!value) return false
    const normalized = normalizeText(value)
    return patterns.some((p) => p.test(normalized) || p.test(value))
  })
}

/** "customer_first_name*" and "Customer First Name" should look the same to a regex. */
function normalizeText(value: string): string {
  return value
    // Fold diacritics so "Región"/"Téléphone" match ASCII patterns. matchesAny
    // still tests the raw value too, so accented patterns keep working — this
    // only widens what matches, never narrows. (ß is not a combining mark and is
    // handled explicitly in the address patterns.)
    .normalize('NFD')
    .replace(new RegExp('[\\u0300-\\u036f]', 'g'), '') // strip combining diacritics
    .replace(/([a-z])([A-Z])/g, '$1 $2') // firstName -> first Name
    .replace(/[_\-.]+/g, ' ')
    .replace(/[*:?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function describeSignal(signal: string): string {
  switch (signal) {
    case 'name':
      return 'field name'
    case 'elementId':
      return 'field id'
    case 'ariaLabel':
      return 'aria-label'
    default:
      return signal
  }
}

function truncate(value: string, max = 32): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}
