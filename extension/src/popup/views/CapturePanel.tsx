import { useEffect, useMemo, useState } from 'preact/hooks'
import { activeProfile, newId, type Entry, type VaultData } from '../../vault/schema'
import { confidenceLabel, suggestCaptures, type CaptureSuggestion } from '../../matcher/match'
import { NoPageAccessError, scanActiveTab } from '../tab'
import type { FieldMeta } from '../../matcher/infer'

type State =
  | { status: 'scanning' }
  | { status: 'no-access' }
  | { status: 'ready'; fields: FieldMeta[] }

/**
 * The inverse of the Fill tab: read the values the user has typed into the page
 * and offer to remember them. Writing lands in the vault, not the page, but the
 * review step is kept for the same reason Fill keeps it — the user sees every
 * value and where it will be stored before anything is written, and overwrites
 * are never silent.
 */
export function CapturePanel({
  vault,
  onSave,
}: {
  vault: VaultData
  onSave: (next: VaultData) => Promise<void>
}) {
  const [state, setState] = useState<State>({ status: 'scanning' })
  const [saved, setSaved] = useState<Set<string>>(new Set())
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
    () => (state.status === 'ready' ? suggestCaptures(state.fields, entries) : []),
    [state, entries],
  )

  async function save(items: CaptureSuggestion[]) {
    setError(null)
    try {
      await onSave(applyCaptures(vault, items))
      setSaved((prev) => new Set([...prev, ...items.map((s) => s.fieldId)]))
    } catch {
      setError('Could not save to your vault. Nothing was changed.')
    }
  }

  if (state.status === 'scanning') return <div class="pad muted">Reading this page…</div>

  if (state.status === 'no-access') {
    return (
      <div class="pad stack">
        <p class="muted">FormVault can't read this page.</p>
        <p class="muted small">Browser pages, the extensions gallery, and PDFs are off limits.</p>
      </div>
    )
  }

  if (suggestions.length === 0) {
    return (
      <div class="pad stack">
        <p class="muted">Nothing new to save.</p>
        <p class="muted small">
          Fill in a form on this page, then come back here and FormVault will offer to remember the values it
          recognizes.
        </p>
      </div>
    )
  }

  const pending = suggestions.filter((s) => !saved.has(s.fieldId))

  return (
    <div class="stack">
      <div class="pad-x">
        <p class="muted small">
          These were typed into this page. Review them — FormVault only stores what you approve.
        </p>
      </div>

      <ul class="fields">
        {suggestions.map((s) => {
          const done = saved.has(s.fieldId)
          return (
            <li key={s.fieldId} class={done ? 'field done' : 'field'}>
              <div class="field-head">
                <span class="field-label">{s.label}</span>
                <span class={s.kind === 'update' ? 'badge' : 'badge high'}>
                  {s.kind === 'update' ? 'Update' : 'New'}
                </span>
              </div>
              <div class="field-value">{s.value}</div>
              {s.kind === 'update' && s.existingValue !== undefined && (
                <div class="muted small pad-x">replaces “{s.existingValue}”</div>
              )}
              <div class="field-foot">
                <span class="muted small">
                  {confidenceLabel(s.confidence)} · matched on {s.reason}
                </span>
                {done ? (
                  <span class="small ok">Saved</span>
                ) : (
                  <button class="link" onClick={() => void save([s])}>
                    Save
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {error && <p class="pad-x error small">{error}</p>}

      <div class="pad sticky">
        <button class="primary" disabled={pending.length === 0} onClick={() => void save(pending)}>
          {pending.length === 0 ? 'All saved' : `Save all ${pending.length}`}
        </button>
      </div>
    </div>
  )
}

/**
 * Fold the approved captures into the active profile. Updates overwrite the
 * named entry in place; new captures are appended. Suggestions are deduped by
 * target upstream, so no two here collide on the same key.
 */
function applyCaptures(vault: VaultData, selected: CaptureSuggestion[]): VaultData {
  const profile = activeProfile(vault)
  let entries = profile.entries

  for (const s of selected) {
    if (s.kind === 'update' && s.existingEntryId) {
      entries = entries.map((e) => (e.id === s.existingEntryId ? { ...e, value: s.value } : e))
    } else {
      const entry: Entry = {
        id: newId(),
        key: s.key,
        category: s.category,
        label: s.label,
        value: s.value,
      }
      entries = [...entries, entry]
    }
  }

  return {
    ...vault,
    profiles: vault.profiles.map((p) => (p.id === profile.id ? { ...p, entries } : p)),
  }
}
