import { useEffect, useMemo, useState } from 'preact/hooks'
import { activeProfile, type VaultData } from '../../vault/schema'
import { confidenceLabel, suggestFills, type Suggestion } from '../../matcher/match'
import { fillActiveTab, NoPageAccessError, scanActiveTab } from '../tab'
import { SiteBadgeToggle } from './SiteBadgeToggle'
import type { FieldMeta } from '../../matcher/infer'

type State =
  | { status: 'scanning' }
  | { status: 'no-access' }
  | { status: 'ready'; fields: FieldMeta[] }

export function FillPanel({ vault }: { vault: VaultData }) {
  const [state, setState] = useState<State>({ status: 'scanning' })
  const [filled, setFilled] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        setState({ status: 'ready', fields: await scanActiveTab() })
      } catch (e) {
        setState(e instanceof NoPageAccessError ? { status: 'no-access' } : { status: 'ready', fields: [] })
      }
    })()
  }, [])

  const entries = activeProfile(vault).entries
  const suggestions = useMemo(
    () => (state.status === 'ready' ? suggestFills(state.fields, entries) : []),
    [state, entries],
  )

  async function fill(items: Suggestion[]) {
    setError(null)
    try {
      const result = await fillActiveTab(
        items.map((s) => ({ fieldId: s.field.id, value: s.entry.value })),
      )
      setFilled((prev) => new Set([...prev, ...result.filled]))
      if (result.failed.length > 0) {
        setError(`${result.failed.length} field(s) wouldn't accept a value. The page may have changed.`)
      }
    } catch {
      setError("Lost contact with the page. Close this and click FormVault again.")
    }
  }

  if (state.status === 'scanning') return <div class="pad muted">Looking for fields…</div>

  if (state.status === 'no-access') {
    return (
      <div class="pad stack">
        <p class="muted">FormVault can't read this page.</p>
        <p class="muted small">
          Browser pages, the extensions gallery, and PDFs are off limits. PDF support is coming.
        </p>
      </div>
    )
  }

  if (entries.length === 0) {
    return (
      <div class="pad stack">
        <p class="muted">Your vault is empty.</p>
        <p class="muted small">Add your details under "My vault" and they'll show up here.</p>
      </div>
    )
  }

  if (suggestions.length === 0) {
    return (
      <div class="pad stack">
        <p class="muted">Nothing here matches your vault.</p>
        <p class="muted small">
          Found {state.fields.length} field{state.fields.length === 1 ? '' : 's'} on this page, but none look
          like anything you've saved.
        </p>
        <SiteBadgeToggle />
      </div>
    )
  }

  const unfilled = suggestions.filter((s) => !filled.has(s.field.id))

  return (
    <div class="stack">
      <div class="pad-x">
        {/* The review step is the product's whole safety story: the user sees
            every value and where it's going before anything is written, and
            submitting stays their job. Never collapse this into one click. */}
        <p class="muted small">
          Review before filling. FormVault never submits a form for you.
        </p>
      </div>

      <ul class="fields">
        {suggestions.map((s) => {
          const done = filled.has(s.field.id)
          return (
            <li key={s.field.id} class={done ? 'field done' : 'field'}>
              <div class="field-head">
                <span class="field-label">{s.field.label ?? s.field.name ?? 'Unlabelled field'}</span>
                <span class={s.confidence >= 0.85 ? 'badge high' : 'badge'}>{confidenceLabel(s.confidence)}</span>
              </div>
              <div class="field-value">{s.entry.value}</div>
              <div class="field-foot">
                <span class="muted small">from {s.entry.label} · matched on {s.reason}</span>
                {done ? (
                  <span class="small ok">Filled</span>
                ) : (
                  <button class="link" onClick={() => void fill([s])}>
                    Fill
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {error && <p class="pad-x error small">{error}</p>}

      <SiteBadgeToggle />

      <div class="pad sticky">
        <button class="primary" disabled={unfilled.length === 0} onClick={() => void fill(unfilled)}>
          {unfilled.length === 0 ? 'All filled' : `Fill all ${unfilled.length}`}
        </button>
      </div>
    </div>
  )
}
