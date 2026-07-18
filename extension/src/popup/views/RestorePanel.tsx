import { useState } from 'preact/hooks'
import { importBackup } from '../../vault/storage'
import { setSessionKey } from '../../vault/session'
import { WrongPassphraseError } from '../../vault/crypto'
import { BadBackupError } from '../../vault/transfer'
import type { VaultData } from '../../vault/schema'

/**
 * Restore an encrypted backup. Used both before a vault exists (fresh machine)
 * and to replace an existing one from Settings — the flow is identical because
 * importBackup verifies the passphrase against the backup before it overwrites
 * anything, so this can never leave the device with an unopenable vault. On
 * success it drops straight into the unlocked vault via onDone.
 */
export function RestorePanel({
  onDone,
  onCancel,
  replacing,
}: {
  onDone: (key: CryptoKey, vault: VaultData) => void
  onCancel?: () => void
  /** True when a vault already exists and this import will overwrite it. */
  replacing?: boolean
}) {
  const [text, setText] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [passphrase, setPassphrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onFile(event: Event) {
    setError(null)
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    setFileName(file.name)
    try {
      setText(await file.text())
    } catch {
      setError("Couldn't read that file.")
      setText(null)
    }
  }

  async function submit(event: Event) {
    event.preventDefault()
    if (!text || !passphrase || busy) return
    setBusy(true)
    setError(null)
    try {
      const { key, vault } = await importBackup(text, passphrase)
      await setSessionKey(key)
      onDone(key, vault)
    } catch (e) {
      if (e instanceof WrongPassphraseError) {
        setError('That passphrase does not open this backup. Your current vault is unchanged.')
      } else if (e instanceof BadBackupError) {
        setError(e.message)
      } else {
        setError('Could not import this backup.')
      }
      setPassphrase('')
      setBusy(false)
    }
  }

  return (
    <form class="stack" onSubmit={submit}>
      <label>
        Backup file
        <input type="file" accept="application/json,.json" onChange={onFile} />
      </label>
      {fileName && <p class="muted small">{fileName}</p>}

      <label>
        Passphrase for this backup
        <input
          type="password"
          autocomplete="off"
          value={passphrase}
          onInput={(e) => setPassphrase(e.currentTarget.value)}
        />
      </label>

      {replacing && (
        <p class="muted small">
          This replaces the vault currently on this device. It only goes through if the passphrase opens
          the backup, so a wrong passphrase leaves your current vault untouched.
        </p>
      )}

      {error && <p class="error">{error}</p>}

      <div class="row">
        <button type="submit" class="primary" disabled={!text || !passphrase || busy}>
          {busy ? 'Restoring…' : 'Restore backup'}
        </button>
        {onCancel && (
          <button type="button" class="link" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
