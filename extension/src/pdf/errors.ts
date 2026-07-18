/**
 * PDF error types, kept in their own module free of any pdf-lib import so the
 * popup can static-import them for `instanceof` checks without pulling the whole
 * ~190 KB library into its startup chunk. parse.ts / fill.ts (which do import
 * pdf-lib) are loaded on demand — only when the user actually opens a PDF.
 */

export class NotAPdfError extends Error {
  constructor() {
    super("That doesn't look like a PDF.")
    this.name = 'NotAPdfError'
  }
}

export class EncryptedPdfError extends Error {
  constructor() {
    super('This PDF is password-protected, so its fields can’t be read.')
    this.name = 'EncryptedPdfError'
  }
}
