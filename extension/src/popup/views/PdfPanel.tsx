import { useState } from 'preact/hooks'
import { activeProfile, type VaultData } from '../../vault/schema'
import { confidenceLabel, suggestFills, type Suggestion } from '../../matcher/match'
import { EncryptedPdfError, NotAPdfError } from '../../pdf/errors'

// pdf-lib is ~190 KB; load it (via parse.ts / fill.ts) only when a PDF is
// actually opened, so it never weighs down normal popup startup.
const loadParse = () => import('../../pdf/parse').then((m) => m.parsePdf)
const loadFill = () => import('../../pdf/fill').then((m) => m.fillPdf)

/**
 * Fill a PDF the user hands us and give back the filled copy to download.
 *
 * Same review-first contract as the page filler: every value and where it goes
 * is shown before anything is written, filling is opt-out per field, and the
 * result is only ever a download the user triggers — nothing is submitted or
 * uploaded. See CLAUDE.md and PdfPanel's sibling FillPanel.
 */

type State =
  | { status: 'idle' }
  | { status: 'reading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready'
      fileName: string
      bytes: Uint8Array
      fieldCount: number
      suggestions: Suggestion[]
    }

export function PdfPanel({ vault }: { vault: VaultData }) {
  const [state, setState] = useState<State>({ status: 'idle' })
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  const entries = activeProfile(vault).entries

  async function onFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    setState({ status: 'reading' })
    setSkip(new Set())
    setResult(null)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const parsePdf = await loadParse()
      const parsed = await parsePdf(bytes)
      setState({
        status: 'ready',
        fileName: file.name,
        bytes,
        fieldCount: parsed.fields.length,
        suggestions: suggestFills(parsed.metas, entries),
      })
    } catch (e) {
      setState({ status: 'error', message: messageFor(e) })
    }
  }

  async function download() {
    if (state.status !== 'ready' || busy) return
    setBusy(true)
    setResult(null)
    try {
      // Re-parse from the original bytes so each download starts from a clean
      // document rather than re-applying onto a previously filled one.
      const [parsePdf, fillPdf] = await Promise.all([loadParse(), loadFill()])
      const parsed = await parsePdf(state.bytes)
      const assignments = state.suggestions
        .filter((s) => !skip.has(s.field.id))
        .map((s) => ({ fieldId: s.field.id, value: s.entry.value }))
      const outcome = await fillPdf(parsed, assignments)

      triggerDownload(outcome.bytes, filledName(state.fileName))
      setResult(
        outcome.failed.length > 0
          ? `Filled ${outcome.filled.length}. ${outcome.failed.length} field(s) wouldn’t accept a value and were left as they were.`
          : `Filled ${outcome.filled.length} field${outcome.filled.length === 1 ? '' : 's'}. Check your downloads.`,
      )
    } catch {
      setResult('Could not fill this PDF.')
    } finally {
      setBusy(false)
    }
  }

  if (state.status === 'idle' || state.status === 'reading') {
    return (
      <div class="pad stack">
        <p class="muted small">
          Fill a PDF form from your vault. Choose a PDF and Quillfill matches its fields, then gives you a
          filled copy to download. The file never leaves your device.
        </p>
        <label class="filebtn">
          {state.status === 'reading' ? 'Reading…' : 'Choose a PDF'}
          <input type="file" accept="application/pdf,.pdf" onChange={onFile} disabled={state.status === 'reading'} />
        </label>
        <button class="link" onClick={openWorkspace}>
          Open the visual PDF workspace ↗
        </button>
        <p class="muted small">
          The workspace opens the PDF in a full tab and shows each field boxed on the page.
        </p>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div class="pad stack">
        <p class="error">{state.message}</p>
        <PickAnother onFile={onFile} />
      </div>
    )
  }

  if (entries.length === 0) {
    return (
      <div class="pad stack">
        <p class="muted">Your vault is empty.</p>
        <p class="muted small">Add your details under “Vault” and they’ll show up here.</p>
      </div>
    )
  }

  if (state.suggestions.length === 0) {
    return (
      <div class="pad stack">
        <p class="muted">Nothing in this PDF matches your vault.</p>
        <p class="muted small">
          Found {state.fieldCount} form field{state.fieldCount === 1 ? '' : 's'} in “{state.fileName}”, but none
          look like anything you’ve saved. PDFs with cryptic field names and no tooltips are hard to read.
        </p>
        <PickAnother onFile={onFile} />
      </div>
    )
  }

  return (
    <div class="stack">
      <div class="pad-x">
        <p class="muted small">Review before filling. Quillfill gives you a filled copy — it never submits anything.</p>
        <p class="muted small">{state.fileName}</p>
      </div>

      <ul class="fields">
        {state.suggestions.map((s) => {
          const on = !skip.has(s.field.id)
          return (
            <li key={s.field.id} class={on ? 'field' : 'field done'}>
              <label class="check">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => {
                    const next = new Set(skip)
                    if (e.currentTarget.checked) next.delete(s.field.id)
                    else next.add(s.field.id)
                    setSkip(next)
                  }}
                />
                <span class="field-body">
                  <span class="field-head">
                    <span class="field-label">{s.field.label ?? s.field.name ?? 'Unnamed field'}</span>
                    <span class={s.confidence >= 0.85 ? 'badge high' : 'badge'}>{confidenceLabel(s.confidence)}</span>
                  </span>
                  <span class="field-value">{s.entry.value}</span>
                  <span class="muted small">from {s.entry.label} · matched on {s.reason}</span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>

      {result && <p class="pad-x small ok">{result}</p>}

      <div class="pad sticky stack">
        <button class="primary" disabled={busy || skip.size === state.suggestions.length} onClick={() => void download()}>
          {busy ? 'Filling…' : 'Download filled PDF'}
        </button>
        <PickAnother onFile={onFile} inline />
      </div>
    </div>
  )
}

function PickAnother({ onFile, inline }: { onFile: (e: Event) => void; inline?: boolean }) {
  return (
    <label class={inline ? 'link-file' : 'filebtn'}>
      {inline ? 'Choose a different PDF' : 'Choose a PDF'}
      <input type="file" accept="application/pdf,.pdf" onChange={onFile} />
    </label>
  )
}

function openWorkspace(): void {
  void chrome.tabs.create({ url: chrome.runtime.getURL('src/pdfview/index.html') })
}

function messageFor(e: unknown): string {
  if (e instanceof EncryptedPdfError || e instanceof NotAPdfError) return e.message
  return 'Could not read this PDF.'
}

function filledName(name: string): string {
  return name.replace(/\.pdf$/i, '') + '-filled.pdf'
}

function triggerDownload(bytes: Uint8Array, name: string): void {
  // pdf-lib's save() returns a freshly allocated, ArrayBuffer-backed array; the
  // cast just tells TS it isn't SharedArrayBuffer-backed, which Blob rejects.
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
