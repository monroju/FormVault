import { useState } from 'preact/hooks'
import { unlockVault } from '../../vault/storage'
import { setSessionKey } from '../../vault/session'
import { WrongPassphraseError } from '../../vault/crypto'
import type { VaultData } from '../../vault/schema'

export function Unlock({ onUnlocked }: { onUnlocked: (key: CryptoKey, vault: VaultData) => void }) {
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

  return (
    <form class="pad stack" onSubmit={submit}>
      <h1>Unlock FormVault</h1>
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
    </form>
  )
}
