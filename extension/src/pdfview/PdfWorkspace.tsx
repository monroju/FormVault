import { useEffect, useState } from 'preact/hooks'
import { pdfjs } from './pdfjs'
import { getSessionKey } from '../vault/session'
import { loadVault } from '../vault/storage'
import { activeProfile, type VaultData } from '../vault/schema'
import { confidenceLabel, suggestFills, type Suggestion } from '../matcher/match'
import { EncryptedPdfError, NotAPdfError, parsePdf } from '../pdf/parse'
import { fillPdf } from '../pdf/fill'

/**
 * The full-page PDF workspace: renders the document with pdf.js, draws a green
 * box over every field it can fill (showing the value that will go there), and
 * lets the user review and download a filled copy. Same never-submit contract as
 * the popup — this only ever produces a download the user triggers.
 *
 * It reuses the popup's unlocked session (the key lives in chrome.storage.session,
 * readable by any extension page). Field detection + fill come from src/pdf/
 * (pdf-lib); pdf.js is used only to render pages and locate each field's box.
 */

interface Overlay {
  fieldName: string
  left: number
  top: number
  width: number
  height: number
  suggestion?: Suggestion
}
interface PageRender {
  src: string
  width: number
  height: number
  overlays: Overlay[]
}

type Doc = {
  fileName: string
  bytes: Uint8Array
  pages: PageRender[]
  suggestions: Suggestion[]
  fieldCount: number
}

export function PdfWorkspace() {
  const [vault, setVault] = useState<VaultData | null>(null)
  const [locked, setLocked] = useState(false)
  const [doc, setDoc] = useState<Doc | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  useEffect(() => {
    void refreshVault()
  }, [])

  async function refreshVault() {
    const key = await getSessionKey()
    if (!key) {
      setLocked(true)
      setVault(null)
      return
    }
    try {
      setVault(await loadVault(key))
      setLocked(false)
    } catch {
      setLocked(true)
    }
  }

  async function onFile(event: Event) {
    const file = (event.currentTarget as HTMLInputElement).files?.[0]
    if (!file || !vault) return
    setStatus('Reading…')
    setResult(null)
    setSkip(new Set())
    setDoc(null)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const parsed = await parsePdf(bytes)
      const suggestions = suggestFills(parsed.metas, activeProfile(vault).entries)
      setStatus('Rendering…')
      const pages = await renderPages(bytes, suggestions)
      setDoc({ fileName: file.name, bytes, pages, suggestions, fieldCount: parsed.fields.length })
      setStatus(null)
    } catch (e) {
      setStatus(
        e instanceof EncryptedPdfError || e instanceof NotAPdfError ? e.message : 'Could not read this PDF.',
      )
    }
  }

  async function download() {
    if (!doc || busy) return
    setBusy(true)
    setResult(null)
    try {
      const parsed = await parsePdf(doc.bytes)
      const assignments = doc.suggestions
        .filter((s) => !skip.has(s.field.id))
        .map((s) => ({ fieldId: s.field.id, value: s.entry.value }))
      const outcome = await fillPdf(parsed, assignments)
      triggerDownload(outcome.bytes, doc.fileName.replace(/\.pdf$/i, '') + '-filled.pdf')
      setResult(
        outcome.failed.length > 0
          ? `Filled ${outcome.filled.length}. ${outcome.failed.length} field(s) were left as they were.`
          : `Filled ${outcome.filled.length} field${outcome.filled.length === 1 ? '' : 's'}. Check your downloads.`,
      )
    } catch {
      setResult('Could not fill this PDF.')
    } finally {
      setBusy(false)
    }
  }

  if (locked) {
    return (
      <div class="pad stack">
        <h1>PDF workspace</h1>
        <p class="muted">Quillfill is locked.</p>
        <p class="muted small">Open the Quillfill popup and unlock it, then come back and press Retry.</p>
        <button class="primary" onClick={() => void refreshVault()}>Retry</button>
      </div>
    )
  }

  const entries = vault ? activeProfile(vault).entries : []
  const applied = doc ? doc.suggestions.filter((s) => !skip.has(s.field.id)) : []

  return (
    <div class="pad stack">
      <header class="pdfhead">
        <div class="brand"><span class="logo">▮</span> Quillfill — PDF</div>
        <label class="filebtn">
          {doc ? 'Choose a different PDF' : 'Choose a PDF'}
          <input type="file" accept="application/pdf,.pdf" onChange={onFile} />
        </label>
      </header>

      {status && <p class="muted small">{status}</p>}

      {!doc && !status && (
        <p class="muted small">
          Open a PDF form to see it filled from your vault. Every field Quillfill can fill is boxed in green
          with the value that will go there. You get a filled copy to download — nothing is uploaded.
        </p>
      )}

      {doc && entries.length === 0 && <p class="muted">Your vault is empty — add details in the popup first.</p>}

      {doc && (
        <div class="pdfwrap">
          <section class="pdfreview stack">
            <p class="muted small">{doc.fileName} · {doc.fieldCount} field{doc.fieldCount === 1 ? '' : 's'}</p>
            {doc.suggestions.length === 0 ? (
              <p class="muted small">Nothing here matches your vault.</p>
            ) : (
              <ul class="fields">
                {doc.suggestions.map((s) => {
                  const on = !skip.has(s.field.id)
                  return (
                    <li key={s.field.id} class={on ? 'field' : 'field done'}>
                      <label class="check">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={(e) => {
                            const next = new Set(skip)
                            e.currentTarget.checked ? next.delete(s.field.id) : next.add(s.field.id)
                            setSkip(next)
                          }}
                        />
                        <span class="field-body">
                          <span class="field-head">
                            <span class="field-label">{s.field.label ?? s.field.name ?? 'Field'}</span>
                            <span class={s.confidence >= 0.85 ? 'badge high' : 'badge'}>{confidenceLabel(s.confidence)}</span>
                          </span>
                          <span class="field-value">{s.entry.value}</span>
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
            {result && <p class="small ok">{result}</p>}
            <button class="primary" disabled={busy || applied.length === 0} onClick={() => void download()}>
              {busy ? 'Filling…' : `Download filled PDF${applied.length ? ` (${applied.length})` : ''}`}
            </button>
          </section>

          <section class="pdfpreview">
            {doc.pages.map((page, i) => (
              <div key={i} class="pdfpage" style={`width:${page.width}px`}>
                <img src={page.src} width={page.width} height={page.height} alt={`Page ${i + 1}`} />
                {page.overlays.map((ov, j) => {
                  const on = ov.suggestion && !skip.has(ov.suggestion.field.id)
                  return (
                    <div
                      key={j}
                      class={ov.suggestion ? (on ? 'ov match' : 'ov match off') : 'ov plain'}
                      style={`left:${ov.left}px;top:${ov.top}px;width:${ov.width}px;height:${ov.height}px`}
                      title={ov.suggestion ? `${ov.fieldName}: ${ov.suggestion.entry.value}` : ov.fieldName}
                    >
                      {ov.suggestion && on && <span class="ov-val">{ov.suggestion.entry.value}</span>}
                    </div>
                  )
                })}
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  )
}

async function renderPages(bytes: Uint8Array, suggestions: Suggestion[]): Promise<PageRender[]> {
  // pdf.js may transfer (detach) the buffer it's given, so hand it a copy and
  // keep the caller's `bytes` intact for the fill step.
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise
  const byName = new Map(suggestions.map((s) => [s.field.name, s]))
  const pages: PageRender[] = []

  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n)
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(1.4, 820 / base.width)
    const viewport = page.getViewport({ scale })

    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    const canvasContext = canvas.getContext('2d')!
    await page.render({ canvas, canvasContext, viewport }).promise

    const overlays: Overlay[] = []
    for (const a of await page.getAnnotations()) {
      const ann = a as { subtype?: string; fieldType?: string; fieldName?: string; rect?: number[] }
      if (ann.subtype !== 'Widget' || (ann.fieldType !== 'Tx' && ann.fieldType !== 'Ch') || !ann.rect) continue
      // v6 dropped convertToViewportRectangle; map the two opposite corners of
      // the field's PDF-space rect into canvas-pixel space ourselves.
      const [x1, y1] = viewport.convertToViewportPoint(ann.rect[0]!, ann.rect[1]!)
      const [x2, y2] = viewport.convertToViewportPoint(ann.rect[2]!, ann.rect[3]!)
      overlays.push({
        fieldName: ann.fieldName ?? '',
        left: Math.min(x1, x2),
        top: Math.min(y1, y2),
        width: Math.abs(x1 - x2),
        height: Math.abs(y1 - y2),
        suggestion: ann.fieldName ? byName.get(ann.fieldName) : undefined,
      })
    }
    pages.push({ src: canvas.toDataURL('image/png'), width: viewport.width, height: viewport.height, overlays })
  }
  return pages
}

function triggerDownload(bytes: Uint8Array, name: string): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
