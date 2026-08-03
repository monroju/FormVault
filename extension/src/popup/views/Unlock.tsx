import { useState } from 'preact/hooks'
import { destroyVault, unlockVault } from '../../vault/storage'
import { lock, setSessionKey } from '../../vault/session'
import { WrongPassphraseError } from '../../vault/crypto'
import type { VaultData } from '../../vault/schema'
import { RestorePanel } from './RestorePanel'

export function Unlock({
  onUnlocked,
  onReset,
}: {
  onUnlocked: (key: CryptoKey, vault: VaultData) => void
  /** Vault was erased; App should route back to first-run setup. */
  onReset: () => void
}) {
  const [mode, setMode] = useState<'unlock' | 'restore' | 'reset'>('unlock')
  const [passphrase, setPassphrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: Event) {
    event.preventDefault()
    if (!passphrase || busy) return
    setBusy(true)
    setError(null)
    try {
      const { key, vault } = await unlockVault(passphrase)
      await setSessionKey(key)
      onUnlocked(key, vault)
    } catch (e) {
      setError(e instanceof WrongPassphraseError ? 'Wrong passphrase.' : 'Could not open the vault.')
      setPassphrase('')
      setBusy(false)
    }
  }

  if (mode === 'restore') {
    return (
      <div class="pad stack">
        <h1>Restore a backup</h1>
        <p class="muted small">Import an encrypted backup and open it with its passphrase.</p>
        <RestorePanel replacing onDone={onUnlocked} onCancel={() => setMode('unlock')} />
      </div>
    )
  }

  if (mode === 'reset') {
    return <ResetConfirm onCancel={() => setMode('unlock')} onReset={onReset} />
  }

  return (
    <form class="pad stack" onSubmit={submit}>
      <h1>Unlock Quillfill</h1>
      <label>
        Passphrase
        <input
          type="password"
          autocomplete="current-password"
          value={passphrase}
          onInput={(e) => setPassphrase(e.currentTarget.value)}
          autoFocus
        />
      </label>
      {error && <p class="error">{error}</p>}
      <button type="submit" class="primary" disabled={!passphrase || busy}>
        {/* PBKDF2 at 600k iterations is ~half a second of deliberate work. Say
            so, or it reads as a hang. */}
        {busy ? 'Unlocking…' : 'Unlock'}
      </button>
      <p class="muted small">Locks itself again after 15 minutes.</p>

      <div class="row" style="justify-content: space-between; margin-top: 4px;">
        <button type="button" class="link" onClick={() => setMode('restore')}>
          Restore from a backup
        </button>
        <button type="button" class="link" onClick={() => setMode('reset')}>
          Forgot your passphrase?
        </button>
      </div>
    </form>
  )
}

/**
 * The escape hatch for a forgotten passphrase. There is no recovery by design,
 * so the only way out is to erase and start over — which is real data loss and
 * has to feel like it. Two deliberate steps: reveal, then confirm.
 */
function ResetConfirm({ onCancel, onReset }: { onCancel: () => void; onReset: () => void }) {
  const [busy, setBusy] = useState(false)

  async function erase() {
    setBusy(true)
    await destroyVault()
    await lock()
    onReset()
  }

  return (
    <div class="pad stack">
      <h1>Start over?</h1>
      <p class="muted">
        There's no way to recover a forgotten passphrase — not even for the developers. The only option
        is to erase this vault and set it up again from scratch.
      </p>
      <p class="error small">
        This permanently deletes everything saved on this device. If you have a backup, cancel and use
        “Restore from a backup” instead.
      </p>
      <div class="row">
        <button class="primary danger-btn" disabled={busy} onClick={() => void erase()}>
          {busy ? 'Erasing…' : 'Erase everything'}
        </button>
        <button class="link" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}
