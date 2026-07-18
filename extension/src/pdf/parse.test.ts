import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { parsePdf, NotAPdfError } from './parse'
import { fillPdf } from './fill'
import { suggestFills } from '../matcher/match'
import type { Entry } from '../vault/schema'

/** A PDF with a couple of text fields, a dropdown, and a checkbox to skip. */
async function samplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([600, 800])
  const form = doc.getForm()

  const first = form.createTextField('First Name')
  first.addToPage(page, { x: 50, y: 700, width: 200, height: 20 })

  const email = form.createTextField('Email Address')
  email.addToPage(page, { x: 50, y: 650, width: 200, height: 20 })

  const country = form.createDropdown('Country')
  country.addOptions(['Spain', 'France', 'Germany'])
  country.addToPage(page, { x: 50, y: 600, width: 200, height: 20 })

  const subscribe = form.createCheckBox('Subscribe')
  subscribe.addToPage(page, { x: 50, y: 550, width: 20, height: 20 })

  return doc.save()
}

const entries: Entry[] = [
  { id: '1', key: 'givenName', category: 'identity', label: 'First name', value: 'Ada' },
  { id: '2', key: 'email', category: 'contact', label: 'Email', value: 'ada@example.io' },
  { id: '3', key: 'country', category: 'address', label: 'Country', value: 'Spain' },
]

describe('PDF field detection', () => {
  it('rejects bytes that are not a PDF', async () => {
    await expect(parsePdf(new TextEncoder().encode('just some text'))).rejects.toBeInstanceOf(NotAPdfError)
  })

  it('turns AcroForm fields into FieldMeta the matcher can read', async () => {
    const { metas } = await parsePdf(await samplePdf())
    expect(metas.map((m) => m.name)).toEqual(['First Name', 'Email Address', 'Country', 'Subscribe'])
    expect(metas.find((m) => m.name === 'Country')!.inputType).toBe('select')
    expect(metas.find((m) => m.name === 'Subscribe')!.inputType).toBe('checkbox')
  })

  it('matches detected fields to vault entries, skipping the checkbox', async () => {
    const { metas } = await parsePdf(await samplePdf())
    const suggestions = suggestFills(metas, entries)
    const byName = new Map(suggestions.map((s) => [s.field.name, s.entry.value]))
    expect(byName.get('First Name')).toBe('Ada')
    expect(byName.get('Email Address')).toBe('ada@example.io')
    expect(byName.get('Country')).toBe('Spain')
    expect(byName.has('Subscribe')).toBe(false) // checkbox is never fillable
  })
})

describe('PDF fill round-trip', () => {
  it('writes chosen values and they survive a reload', async () => {
    const parsed = await parsePdf(await samplePdf())
    const suggestions = suggestFills(parsed.metas, entries)
    const outcome = await fillPdf(
      parsed,
      suggestions.map((s) => ({ fieldId: s.field.id, value: s.entry.value })),
    )
    expect(outcome.failed).toHaveLength(0)
    expect(outcome.filled).toHaveLength(3)

    const reloaded = await PDFDocument.load(outcome.bytes)
    const form = reloaded.getForm()
    expect(form.getTextField('First Name').getText()).toBe('Ada')
    expect(form.getTextField('Email Address').getText()).toBe('ada@example.io')
    expect(form.getDropdown('Country').getSelected()).toContain('Spain')
  })

  it('reports a dropdown value that matches no option as failed, without touching others', async () => {
    const parsed = await parsePdf(await samplePdf())
    const country = parsed.fields.find((f) => f.meta.name === 'Country')!
    const first = parsed.fields.find((f) => f.meta.name === 'First Name')!
    const outcome = await fillPdf(parsed, [
      { fieldId: first.meta.id, value: 'Grace' },
      { fieldId: country.meta.id, value: 'Atlantis' }, // not an option
    ])
    expect(outcome.filled).toContain(first.meta.id)
    expect(outcome.failed).toContain(country.meta.id)

    const reloaded = await PDFDocument.load(outcome.bytes)
    expect(reloaded.getForm().getTextField('First Name').getText()).toBe('Grace')
  })
})
