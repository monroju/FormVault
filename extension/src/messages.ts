import type { FieldMeta } from './matcher/infer'

/**
 * The full message surface between popup, background, and content script.
 *
 * Note what is *not* here: no message carries the vault, a profile, or the
 * derived key. The only personal data that ever crosses into a content script
 * is the individual values in a FillRequest, at the moment the user asks for
 * them to be filled.
 */

export type PopupToContent = { type: 'SCAN' } | FillRequest

export interface FillRequest {
  type: 'FILL'
  items: { fieldId: string; value: string }[]
}

export interface ScanResult {
  type: 'SCAN_RESULT'
  fields: FieldMeta[]
}

export interface FillResult {
  type: 'FILL_RESULT'
  filled: string[]
  failed: string[]
}

export type ContentToBackground = { type: 'FIELD_COUNT'; count: number }

export function isScanResult(value: unknown): value is ScanResult {
  return (value as ScanResult | undefined)?.type === 'SCAN_RESULT'
}

export function isFillResult(value: unknown): value is FillResult {
  return (value as FillResult | undefined)?.type === 'FILL_RESULT'
}
