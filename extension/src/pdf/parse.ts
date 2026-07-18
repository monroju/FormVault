import {
  PDFDocument,
  PDFTextField,
  PDFDropdown,
  PDFOptionList,
  PDFName,
  PDFString,
  PDFHexString,
  type PDFField,
} from 'pdf-lib'
import type { FieldMeta } from '../matcher/infer'
import { EncryptedPdfError, NotAPdfError } from './errors'

/**
 * Turn a PDF's AcroForm fields into the same DOM-free FieldMeta the HTML scanner
 * produces, so the whole matcher (matcher/) applies to PDFs unchanged.
 *
 * This is the "open a PDF file" path, not "fill the PDF you're viewing": Chrome's
 * built-in PDF viewer is a closed plugin a content script can't reach, and
 * reaching it would need the broad host permissions the trust story forbids. So
 * the user hands us a file, we fill it locally, and they download the result.
 * Nothing here touches the network — pdf-lib is pure computation.
 *
 * This module and fill.ts are the only things that import pdf-lib; the popup
 * loads them with a dynamic import so the library stays out of its startup
 * chunk. Error types live in ./errors (pdf-lib-free) for the same reason.
 */

// Re-export so callers can import the types alongside parsePdf if convenient;
// the popup imports them from ./errors directly to avoid pulling pdf-lib in.
export { EncryptedPdfError, NotAPdfError }

/** A detected field paired with the live pdf-lib handle used to fill it. */
export interface PdfField {
  meta: FieldMeta
  field: PDFField
  kind: 'text' | 'dropdown' | 'other'
}

export interface ParsedPdf {
  doc: PDFDocument
  fields: PdfField[]
  /** Just the metas, for handing straight to suggestFills(). */
  metas: FieldMeta[]
}

export async function parsePdf(bytes: Uint8Array): Promise<ParsedPdf> {
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (error) {
    // pdf-lib throws EncryptedPDFError by name for password-protected files;
    // everything else means the bytes weren't a PDF we can read.
    if (error instanceof Error && error.name === 'EncryptedPDFError') throw new EncryptedPdfError()
    throw new NotAPdfError()
  }

  const form = doc.getForm()
  const fields: PdfField[] = form.getFields().map((field, index) => {
    const kind = kindOf(field)
    return {
      field,
      kind,
      meta: {
        id: String(index),
        // The AcroForm field name is the primary signal. Government forms often
        // name fields cryptically (f1_01[0]); the tooltip below is what rescues
        // those, since it usually carries the human label.
        name: field.getName() || undefined,
        label: readTooltip(field),
        inputType: inputTypeOf(kind),
        currentValue: currentValue(field, kind),
      },
    }
  })

  return { doc, fields, metas: fields.map((f) => f.meta) }
}

function kindOf(field: PDFField): PdfField['kind'] {
  if (field instanceof PDFTextField) return 'text'
  if (field instanceof PDFDropdown || field instanceof PDFOptionList) return 'dropdown'
  return 'other'
}

/**
 * Map to the same inputType vocabulary the HTML scanner uses, so isFillable()
 * skips the field types we never fill (checkbox, radio) with no PDF-specific
 * logic in the matcher.
 */
function inputTypeOf(kind: PdfField['kind']): string {
  return kind === 'dropdown' ? 'select' : kind === 'text' ? 'text' : 'checkbox'
}

function currentValue(field: PDFField, kind: PdfField['kind']): string | undefined {
  try {
    if (kind === 'text') return (field as PDFTextField).getText() || undefined
    if (field instanceof PDFDropdown) return field.getSelected()[0] || undefined
    if (field instanceof PDFOptionList) return field.getSelected()[0] || undefined
  } catch {
    // A malformed field value shouldn't sink the whole parse.
  }
  return undefined
}

function readTooltip(field: PDFField): string | undefined {
  try {
    const tu = field.acroField.dict.lookup(PDFName.of('TU'))
    if (tu instanceof PDFString || tu instanceof PDFHexString) {
      return tu.decodeText().trim() || undefined
    }
  } catch {
    // No tooltip, or an unreadable one; the field name still carries the signal.
  }
  return undefined
}
