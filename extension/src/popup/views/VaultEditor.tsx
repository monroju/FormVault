import { useState } from 'preact/hooks'
import { activeProfile, newId, type Entry, type VaultData } from '../../vault/schema'
import { CATEGORY_LABELS, FIELD_DEFS, type Category, type FieldKey } from '../../matcher/taxonomy'

const CATEGORY_ORDER: Category[] = ['identity', 'address', 'contact', 'custom']

export function VaultEditor({
  vault,
  onChange,
}: {
  vault: VaultData
  onChange: (next: VaultData) => Promise<void>
}) {
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const profile = activeProfile(vault)

  async function update(entries: Entry[]) {
    setError(null)
    const next: VaultData = {
      ...vault,
      profiles: vault.profiles.map((p) => (p.id === profile.id ? { ...p, entries } : p)),
    }
    try {
      await onChange(next)
    } catch {
      setError('Could not save. Your vault is unchanged.')
    }
  }

  const byCategory = CATEGORY_ORDER.map((category) => ({
    category,
    entries: profile.entries.filter((e) => e.category === category),
  })).filter((group) => group.entries.length > 0)

  return (
    <div class="stack">
      {profile.entries.length === 0 && !adding && (
        <p class="pad muted">
          Nothing saved yet. Add the things you retype constantly — name, address, phone.
        </p>
      )}

      {byCategory.map((group) => (
        <section key={group.category} class="group">
          <h2>{CATEGORY_LABELS[group.category]}</h2>
          <ul class="entries">
            {group.entries.map((entry) => (
              <EntryRow
                key={entry.id}
                entry={entry}
                onSave={(value) => update(profile.entries.map((e) => (e.id === entry.id ? { ...e, value } : e)))}
                onDelete={() => update(profile.entries.filter((e) => e.id !== entry.id))}
              />
            ))}
          </ul>
        </section>
      ))}

      {error && <p class="pad-x error small">{error}</p>}

      <div class="pad">
        {adding ? (
          <AddEntry
            existing={profile.entries}
            onCancel={() => setAdding(false)}
            onAdd={async (entry) => {
              await update([...profile.entries, entry])
              setAdding(false)
            }}
          />
        ) : (
          <button class="primary" onClick={() => setAdding(true)}>
            Add a field
          </button>
        )}
      </div>
    </div>
  )
}

function EntryRow({
  entry,
  onSave,
  onDelete,
}: {
  entry: Entry
  onSave: (value: string) => Promise<void>
  onDelete: () => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(entry.value)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  if (editing) {
    return (
      <li class="entry">
        <label class="small">{entry.label}</label>
        <input value={draft} onInput={(e) => setDraft(e.currentTarget.value)} autoFocus />
        <div class="row">
          <button
            class="primary small"
            onClick={async () => {
              await onSave(draft.trim())
              setEditing(false)
            }}
          >
            Save
          </button>
          <button
            class="link"
            onClick={() => {
              setDraft(entry.value)
              setEditing(false)
            }}
          >
            Cancel
          </button>
        </div>
      </li>
    )
  }

  return (
    <li class="entry">
      <div class="entry-main">
        <span class="small muted">{entry.label}</span>
        <span class="entry-value">{entry.value || <em class="muted">empty</em>}</span>
      </div>
      <div class="row">
        <button class="link" onClick={() => setEditing(true)}>
          Edit
        </button>
        {confirmingDelete ? (
          <>
            <button class="link danger" onClick={() => void onDelete()}>
              Delete
            </button>
            <button class="link" onClick={() => setConfirmingDelete(false)}>
              Keep
            </button>
          </>
        ) : (
          <button class="link" onClick={() => setConfirmingDelete(true)}>
            Remove
          </button>
        )}
      </div>
    </li>
  )
}

function AddEntry({
  existing,
  onAdd,
  onCancel,
}: {
  existing: Entry[]
  onAdd: (entry: Entry) => Promise<void>
  onCancel: () => void
}) {
  const [key, setKey] = useState<FieldKey | ''>('')
  const [customLabel, setCustomLabel] = useState('')
  const [value, setValue] = useState('')

  // One entry per known field type per profile. Two "Email" entries would give
  // the matcher no way to choose between them, and it would silently pick the
  // first. Multiple values per field type is a Phase 3 problem.
  const taken = new Set(existing.filter((e) => e.key !== 'custom').map((e) => e.key))
  const available = FIELD_DEFS.filter((def) => !taken.has(def.key))

  const isCustom = key === 'custom'
  const ready = key !== '' && value.trim() !== '' && (!isCustom || customLabel.trim() !== '')

  async function submit(event: Event) {
    event.preventDefault()
    if (!ready) return // narrows key to FieldKey: `ready` already excludes ''

    const def = FIELD_DEFS.find((d) => d.key === key)
    await onAdd({
      id: newId(),
      key,
      category: isCustom ? 'custom' : (def?.category ?? 'custom'),
      label: isCustom ? customLabel.trim() : (def?.label ?? customLabel.trim()),
      value: value.trim(),
    })
  }

  return (
    <form class="stack" onSubmit={submit}>
      <label>
        Field
        <select value={key} onChange={(e) => setKey(e.currentTarget.value as FieldKey | '')}>
          <option value="">Choose…</option>
          {available.map((def) => (
            <option key={def.key} value={def.key}>
              {def.label}
            </option>
          ))}
          {/* The escape hatch that keeps this general-purpose: anything we don't
              ship a definition for, the user names themselves. */}
          <option value="custom">Something else…</option>
        </select>
      </label>

      {isCustom && (
        <label>
          Label
          <input
            placeholder="e.g. Passport number"
            value={customLabel}
            onInput={(e) => setCustomLabel(e.currentTarget.value)}
          />
          <span class="muted small">
            Name it the way forms do. Quillfill matches custom fields on this label.
          </span>
        </label>
      )}

      <label>
        Value
        <input value={value} onInput={(e) => setValue(e.currentTarget.value)} />
      </label>

      <div class="row">
        <button type="submit" class="primary" disabled={!ready}>
          Save
        </button>
        <button type="button" class="link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
