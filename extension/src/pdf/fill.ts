import { PDFDropdown, PDFTextField } from 'pdf-lib'
import type { ParsedPdf } from './parse'

/**
 * Apply chosen values into the PDF and hand back the filled bytes for download.
 *
 * Same safety model as the HTML fill: the caller has already shown the user
 * every value and where it goes, and this only writes the ones they kept. It
 * never submits or uploads anything — it returns bytes; saving the file is the
 * user's action, via the browser's own download.
 */

export interface PdfAssignment {
  /** Index into ParsedPdf.fields, i.e. the FieldMeta.id we handed the matcher. */
  fieldId: string
  value: string
}

export interface FillOutcome {
  bytes: Uint8Array
  filled: string[]
  failed: string[]
}

export async function fillPdf(parsed: ParsedPdf, assignments: PdfAssignment[]): Promise<FillOutcome> {
  const filled: string[] = []
  const failed: string[] = []

  for (const { fieldId, value } of assignments) {
    const target = parsed.fields[Number(fieldId)]
    if (!target) {
      failed.push(fieldId)
      continue
    }
    try {
      if (target.kind === 'text') {
        ;(target.field as PDFTextField).setText(value)
        filled.push(fieldId)
      } else if (target.kind === 'dropdown') {
        applyDropdown(target.field as PDFDropdown, value)
        filled.push(fieldId)
      } else {
        failed.push(fieldId) // checkbox/radio/signature — not something we fill
      }
    } catch {
      // A field that rejects its value (encoding, options) is skipped, not fatal.
      failed.push(fieldId)
    }
  }

  // Regenerate appearance streams so viewers show the values without needing to
  // focus each field. pdf-lib falls back to standard Helvetica, so this needs no
  // embedded font; guard it anyway so one unrenderable field can't lose the rest.
  try {
    parsed.doc.getForm().updateFieldAppearances()
  } catch {
    /* values are still stored in the field dicts even if appearances didn't regenerate */
  }

  const bytes = await parsed.doc.save()
  return { bytes, filled, failed }
}

/**
 * Pick the option that matches the value, case-insensitively. A value that
 * matches no option throws, and the caller records the field as failed rather
 * than guessing — putting the wrong country in a form is worse than leaving it
 * blank for the user to finish.
 */
function applyDropdown(dropdown: PDFDropdown, value: string): void {
  const wanted = value.trim().toLowerCase()
  const option = dropdown.getOptions().find((o) => o.toLowerCase() === wanted)
  if (!option) throw new Error('no matching option')
  dropdown.select(option)
}
