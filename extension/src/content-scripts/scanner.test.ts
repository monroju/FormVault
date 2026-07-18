// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FieldMeta } from '../matcher/infer'
import { suggestFills } from '../matcher/match'
import type { Entry } from '../vault/schema'

/**
 * Drives the real scanner against the real fixture form.
 *
 * This exists because the matcher tests pass field metadata in by hand, which
 * proves nothing about whether the scanner produces the right metadata from an
 * actual document — the part that decides whether a password field gets touched.
 *
 * Not covered here: jsdom implements no layout, so isVisible() short-circuits
 * to true and the visibility filter goes unexercised. Verify that one in a
 * browser against the fixture's hidden fields.
 */

type Listener = (message: unknown, sender: unknown, respond: (response: unknown) => void) => void

let listener: Listener
// Resolved from the project root, not import.meta.url: under the jsdom
// environment import.meta.url is an http: URL, not a file: one.
const fixture = readFileSync(resolve(process.cwd(), '../fixtures/sample-form.html'), 'utf8')

beforeAll(async () => {
  Object.defineProperty(globalThis, 'chrome', {
    value: {
      runtime: {
        onMessage: {
          addListener: (fn: Listener) => {
            listener = fn
          },
        },
        sendMessage: () => Promise.resolve(),
      },
    },
    writable: true,
  })

  loadFixture()
  await import('./scanner') // registers the listener as a side effect of import
})

beforeEach(loadFixture)

function loadFixture(): void {
  document.body.innerHTML = new DOMParser().parseFromString(fixture, 'text/html').body.innerHTML
}

function scan(): FieldMeta[] {
  let fields: FieldMeta[] = []
  listener({ type: 'SCAN' }, {}, (response) => {
    fields = (response as { fields: FieldMeta[] }).fields
  })
  return fields
}

function fill(items: { fieldId: string; value: string }[]): { filled: string[]; failed: string[] } {
  let result = { filled: [] as string[], failed: [] as string[] }
  listener({ type: 'FILL', items }, {}, (response) => {
    result = response as { filled: string[]; failed: string[] }
  })
  return result
}

function fillAsync(items: { fieldId: string; value: string }[]): Promise<{ filled: string[]; failed: string[] }> {
  return new Promise((resolve) => {
    listener({ type: 'FILL', items }, {}, (response) => resolve(response as { filled: string[]; failed: string[] }))
  })
}

const value = (selector: string): string =>
  document.querySelector<HTMLInputElement>(selector)?.value ?? '__missing__'

/**
 * A spec-following ARIA combobox: a div trigger controlling a listbox of
 * options, the shape React-Select / MUI / Headless UI produce. Clicking an
 * option records the choice, standing in for the widget's own onSelect.
 */
function addCombobox(opts: { editable?: boolean } = {}): { chosen: () => string } {
  const wrap = document.createElement('div')
  wrap.innerHTML = `
    <span id="cb-label">Country</span>
    ${opts.editable ? '<input id="cb" role="combobox" aria-controls="lb" aria-labelledby="cb-label" />'
                    : '<div id="cb" role="combobox" aria-controls="lb" aria-labelledby="cb-label" tabindex="0">Choose…</div>'}
    <ul id="lb" role="listbox">
      <li role="option" id="o-fr">France</li>
      <li role="option" id="o-es">Spain</li>
      <li role="option" id="o-de">Germany</li>
    </ul>`
  document.body.appendChild(wrap)
  let chosen = ''
  for (const opt of wrap.querySelectorAll<HTMLElement>('[role="option"]')) {
    opt.addEventListener('click', () => {
      chosen = opt.textContent ?? ''
    })
  }
  return { chosen: () => chosen }
}

describe('custom (ARIA) comboboxes', () => {
  const entries: Entry[] = [{ id: '5', key: 'country', category: 'address', label: 'Country', value: 'Spain' }]

  it('detects a div combobox and reads its label', () => {
    addCombobox()
    const field = scan().find((f) => f.elementId === 'cb')
    expect(field).toBeTruthy()
    expect(field!.label).toBe('Country')
    expect(field!.inputType).toBe('combobox')
  })

  it('fills a combobox by clicking the matching option', async () => {
    const box = addCombobox()
    const suggestions = suggestFills(scan(), entries)
    const country = suggestions.find((s) => s.field.elementId === 'cb')!
    const result = await fillAsync([{ fieldId: country.field.id, value: 'Spain' }])
    expect(result.filled).toContain(country.field.id)
    expect(box.chosen()).toBe('Spain')
  })

  it('also drives an editable input combobox', async () => {
    const box = addCombobox({ editable: true })
    const suggestions = suggestFills(scan(), entries)
    const country = suggestions.find((s) => s.field.elementId === 'cb')!
    await fillAsync([{ fieldId: country.field.id, value: 'Spain' }])
    expect(value('#cb')).toBe('Spain') // typed into the input…
    expect(box.chosen()).toBe('Spain') // …and the option was clicked
  })

  it('reports failure when no option matches and there is nothing to type into', async () => {
    addCombobox()
    const country = suggestFills(scan(), entries).find((s) => s.field.elementId === 'cb')!
    const result = await fillAsync([{ fieldId: country.field.id, value: 'Atlantis' }])
    expect(result.failed).toContain(country.field.id)
  })
})

describe('scanning the fixture form', () => {
  it('finds the fields a form actually offers', () => {
    const names = scan().map((f) => f.name)
    expect(names).toContain('fname')
    expect(names).toContain('emailAddress')
    expect(names).toContain('country')
    expect(names).toContain('dob')
  })

  it('never reports a password field, however it is named', () => {
    // The fixture's password input is named "email" on purpose.
    const fields = scan()
    expect(fields.some((f) => f.inputType === 'password')).toBe(false)
    expect(fields.filter((f) => f.name === 'email').every((f) => f.inputType !== 'password')).toBe(true)
  })

  it('skips fields the user cannot type into', () => {
    const names = scan().map((f) => f.name)
    expect(names).not.toContain('first_name') // disabled
    expect(names).not.toContain('city') // readonly
    expect(names).not.toContain('last_name') // hidden
  })

  it('reads a label when the field name is generated garbage', () => {
    const fields = scan()
    expect(fields.find((f) => f.elementId === 'ctl00_txt1')?.label).toBe('First Name')
    expect(fields.find((f) => f.elementId === 'ctl00_txt2')?.label).toBe('Postal code')
    expect(fields.find((f) => f.elementId === 'ctl00_txt3')?.label).toBe('Email')
  })

  it('reads non-English labels', () => {
    const fields = scan()
    expect(fields.find((f) => f.name === 'f1')?.label).toBe('Nombre')
    expect(fields.find((f) => f.name === 'f4')?.label).toBe('Código postal')
  })

  it('reports the field type', () => {
    const fields = scan()
    expect(fields.find((f) => f.name === 'country')?.inputType).toBe('select')
    expect(fields.find((f) => f.name === 'dob')?.inputType).toBe('date')
    expect(fields.find((f) => f.name === 'a3')?.inputType).toBe('email')
  })
})

describe('filling the fixture form end to end', () => {
  const entries: Entry[] = [
    { id: '1', key: 'givenName', category: 'identity', label: 'First name', value: 'Alex' },
    { id: '2', key: 'familyName', category: 'identity', label: 'Last name', value: 'Rivera' },
    { id: '3', key: 'email', category: 'contact', label: 'Email', value: 'me@example.com' },
    { id: '4', key: 'postalCode', category: 'address', label: 'Postal code', value: '29601' },
    { id: '5', key: 'country', category: 'address', label: 'Country', value: 'Spain' },
    { id: '6', key: 'dateOfBirth', category: 'identity', label: 'Date of birth', value: '1990-05-02' },
    { id: '7', key: 'custom', category: 'custom', label: 'NIE Number', value: 'X1234567L' },
  ]

  function fillAll(): void {
    const suggestions = suggestFills(scan(), entries)
    fill(suggestions.map((s) => ({ fieldId: s.field.id, value: s.entry.value })))
  }

  it('fills well-behaved autocomplete fields', () => {
    fillAll()
    expect(value('[name=a1]')).toBe('Alex')
    expect(value('[name=a3]')).toBe('me@example.com')
    expect(value('[name=a7]')).toBe('29601')
  })

  it('fills legacy-named fields', () => {
    fillAll()
    expect(value('[name=fname]')).toBe('Alex')
    expect(value('[name=lname]')).toBe('Rivera')
    expect(value('[name=emailAddress]')).toBe('me@example.com')
    expect(value('[name=zip]')).toBe('29601')
  })

  it('fills fields whose only signal is their label', () => {
    fillAll()
    expect(value('#ctl00_txt1')).toBe('Alex')
    expect(value('#ctl00_txt2')).toBe('29601')
    expect(value('#ctl00_txt3')).toBe('me@example.com')
  })

  it('fills non-English fields', () => {
    fillAll()
    expect(value('[name=f1]')).toBe('Alex')
    expect(value('[name=f4]')).toBe('29601')
  })

  it('resolves a select by its option text, not its value', () => {
    fillAll()
    expect(value('[name=country]')).toBe('ES') // entry says "Spain"
  })

  it('fills a date input', () => {
    fillAll()
    expect(value('[name=dob]')).toBe('1990-05-02')
  })

  it('fills a custom field and leaves the lookalike alone', () => {
    fillAll()
    expect(value('[name=nie_number]')).toBe('X1234567L')
    expect(value('[name=dependents]')).toBe('')
  })

  it('leaves the password field empty', () => {
    fillAll()
    expect(value('input[type=password]')).toBe('')
  })

  it('fires input and change so frameworks see the value', () => {
    // React and friends ignore a direct .value assignment; without these events
    // a controlled component reverts the field on its next render.
    const events: string[] = []
    const target = document.querySelector('[name=fname]')!
    target.addEventListener('input', () => events.push('input'))
    target.addEventListener('change', () => events.push('change'))

    const field = scan().find((f) => f.name === 'fname')!
    fill([{ fieldId: field.id, value: 'Alex' }])

    expect(events).toEqual(['input', 'change'])
  })

  it('reports failure instead of throwing when a field is gone', () => {
    const field = scan().find((f) => f.name === 'fname')!
    document.querySelector('[name=fname]')!.remove()
    // The scan is stale but the ids still resolve, so this is really asserting
    // the fill path survives a page that changed under it.
    const result = fill([{ fieldId: field.id, value: 'Alex' }, { fieldId: '9999', value: 'x' }])
    expect(result.failed).toContain('9999')
  })
})
