import { useState } from 'preact/hooks'
import { createVault } from '../../vault/storage'
import { setSessionKey } from '../../vault/session'
import type { VaultData } from '../../vault/schema'
import { RestorePanel } from './RestorePanel'

const MIN_LENGTH = 10

export function Setup({ onReady }: { onReady: (key: CryptoKey, vault: VaultData) => void }) {
  const [restoring, setRestoring] = useState(false)
  const [passphrase, setPassphrase] = useState('')
  const [confirm, setConfirm] = useState('')
  const [understood, setUnderstood] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (restoring) {
    return (
      <div class="pad stack">
        <h1>Restore a backup</h1>
        <p class="muted small">
          Moving from another device? Import your encrypted backup and open it with its passphrase.
        </p>
        <RestorePanel onDone={onReady} onCancel={() => setRestoring(false)} />
      </div>
    )
  }

  const tooShort = passphrase.length > 0 && passphrase.length < MIN_LENGTH
  const mismatch = confirm.length > 0 && passphrase !== confirm
  const ready = passphrase.length >= MIN_LENGTH && passphrase === confirm && understood && !busy

  async function submit(event: Event) {
    event.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const { key, vault } = await createVault(passphrase)
      await setSessionKey(key)
      onReady(key, vault)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the vault.')
      setBusy(false)
    }
  }

  return (
    <form class="pad stack" onSubmit={submit}>
      <h1>Set a passphrase</h1>
      <p class="muted">
        Your vault is encrypted on this device with this passphrase. Nothing is uploaded and there is no
        account to recover from.
      </p>

      <label>
        Passphrase
        <input
          type="password"
          autocomplete="new-password"
          value={passphrase}
          onInput={(e) => setPassphrase(e.currentTarget.value)}
          autoFocus
        />
      </label>
      {tooShort && <p class="error">Use at least {MIN_LENGTH} characters.</p>}

      <label>
        Confirm passphrase
        <input
          type="password"
          autocomplete="new-password"
          value={confirm}
          onInput={(e) => setConfirm(e.currentTarget.value)}
        />
      </label>
      {mismatch && <p class="error">These don't match.</p>}

      {/* Deliberately a blocking checkbox, not a footnote. There is genuinely no
          backdoor, and a user who learns that after losing the passphrase has
          lost real data. See CLAUDE.md, Core Features #4. */}
      <label class="check">
        <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.currentTarget.checked)} />
        <span>
          I understand that if I forget this passphrase, my vault cannot be recovered by anyone, including
          the developers.
        </span>
      </label>

      {error && <p class="error">{error}</p>}

      <button type="submit" class="primary" disabled={!ready}>
        {busy ? 'Creating vault…' : 'Create vault'}
      </button>

      <button type="button" class="link" onClick={() => setRestoring(true)}>
        Already have a backup? Restore it instead
      </button>
    </form>
  )
}
