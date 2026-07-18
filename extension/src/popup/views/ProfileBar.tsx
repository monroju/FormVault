import { useState } from 'preact/hooks'
import {
  activeProfile,
  addProfile,
  deleteProfile,
  renameProfile,
  switchProfile,
  type VaultData,
} from '../../vault/schema'

/**
 * Switch and manage profiles. Sits above the tabs because the active profile is
 * what every tab acts on — Fill, Save, and My vault all read
 * activeProfile(vault), so which one is selected here changes what they show and
 * write. All edits go through the single commit path.
 */
export function ProfileBar({
  vault,
  onChange,
}: {
  vault: VaultData
  onChange: (next: VaultData) => Promise<void>
}) {
  const [mode, setMode] = useState<'idle' | 'new' | 'edit'>('idle')
  const [name, setName] = useState('')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const profile = activeProfile(vault)
  const canDelete = vault.profiles.length > 1

  async function apply(next: VaultData) {
    setError(null)
    try {
      await onChange(next)
    } catch {
      setError('Could not save.')
    }
  }

  function reset() {
    setMode('idle')
    setName('')
    setConfirmingDelete(false)
    setError(null)
  }

  if (mode === 'new') {
    return (
      <Editor
        title="New profile"
        value={name}
        placeholder="e.g. Work, Child's info"
        onInput={setName}
        onCancel={reset}
        onSubmit={async () => {
          if (!name.trim()) return
          await apply(addProfile(vault, name))
          reset()
        }}
        error={error}
      />
    )
  }

  if (mode === 'edit') {
    return (
      <div class="profilebar stack">
        <Editor
          title="Rename profile"
          value={name}
          onInput={setName}
          onCancel={reset}
          onSubmit={async () => {
            if (!name.trim()) return
            await apply(renameProfile(vault, profile.id, name))
            reset()
          }}
          error={error}
        />
        {canDelete && (
          <div class="row pad-x">
            {confirmingDelete ? (
              <>
                <span class="small muted">Delete "{profile.name}" and everything in it?</span>
                <button
                  class="link danger"
                  onClick={async () => {
                    await apply(deleteProfile(vault, profile.id))
                    reset()
                  }}
                >
                  Delete
                </button>
                <button class="link" onClick={() => setConfirmingDelete(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button class="link danger" onClick={() => setConfirmingDelete(true)}>
                Delete this profile
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div class="profilebar row">
      <select
        aria-label="Active profile"
        value={profile.id}
        onChange={(e) => void apply(switchProfile(vault, e.currentTarget.value))}
      >
        {vault.profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <button
        class="link"
        onClick={() => {
          setName(profile.name)
          setMode('edit')
        }}
      >
        Edit
      </button>
      <button
        class="link"
        onClick={() => {
          setName('')
          setMode('new')
        }}
      >
        + New
      </button>
    </div>
  )
}

function Editor({
  title,
  value,
  placeholder,
  onInput,
  onSubmit,
  onCancel,
  error,
}: {
  title: string
  value: string
  placeholder?: string
  onInput: (v: string) => void
  onSubmit: () => void | Promise<void>
  onCancel: () => void
  error: string | null
}) {
  return (
    <form
      class="profilebar stack"
      onSubmit={(e) => {
        e.preventDefault()
        void onSubmit()
      }}
    >
      <label>
        {title}
        <input
          value={value}
          placeholder={placeholder}
          onInput={(e) => onInput(e.currentTarget.value)}
          autoFocus
        />
      </label>
      {error && <p class="error small">{error}</p>}
      <div class="row">
        <button type="submit" class="primary small" disabled={!value.trim()}>
          Save
        </button>
        <button type="button" class="link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
