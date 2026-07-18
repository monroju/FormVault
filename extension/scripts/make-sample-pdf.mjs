// Generates ../../fixtures/sample-form.pdf — a fillable AcroForm PDF whose
// fields are named the way real forms name them, to exercise FormVault's PDF
// path in a browser. Lives here (not in fixtures/) so it resolves pdf-lib from
// the extension's node_modules. Run from extension/:  node scripts/make-sample-pdf.mjs
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { writeFileSync } from 'node:fs'

const doc = await PDFDocument.create()
const page = doc.addPage([595, 842]) // A4
const font = await doc.embedFont(StandardFonts.Helvetica)
const form = doc.getForm()

page.drawText('FormVault fixture PDF', { x: 40, y: 800, size: 18, font, color: rgb(0.18, 0.43, 0.31) })
page.drawText('Every field is named the way some real form names it.', {
  x: 40, y: 780, size: 10, font, color: rgb(0.4, 0.4, 0.4),
})

const rows = [
  { name: 'First Name', label: 'First name' },
  { name: 'Last Name', label: 'Last name' },
  { name: 'Email Address', label: 'Email' },
  { name: 'Phone Number', label: 'Phone' },
  { name: 'Street Address', label: 'Address' },
  { name: 'City', label: 'City' },
  { name: 'Postal Code', label: 'Postal code' },
]

let y = 740
for (const row of rows) {
  page.drawText(row.label, { x: 40, y: y + 4, size: 11, font })
  const f = form.createTextField(row.name)
  f.addToPage(page, { x: 180, y, width: 360, height: 20, borderWidth: 1, borderColor: rgb(0.7, 0.7, 0.7) })
  y -= 44
}

page.drawText('Country', { x: 40, y: y + 4, size: 11, font })
const country = form.createDropdown('Country')
country.addOptions(['Spain', 'France', 'Germany', 'Portugal', 'Italy'])
country.addToPage(page, { x: 180, y, width: 360, height: 20, borderWidth: 1, borderColor: rgb(0.7, 0.7, 0.7) })

const bytes = await doc.save()
writeFileSync(new URL('../../fixtures/sample-form.pdf', import.meta.url), bytes)
console.log('wrote fixtures/sample-form.pdf with', form.getFields().length, 'fields')
