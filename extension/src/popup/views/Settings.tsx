import { useEffect, useState } from 'preact/hooks'
import { exportBackup } from '../../vault/storage'
import {
  getTrustedOrigins,
  hostFromPattern,
  originPatternFromUrl,
  trustSite,
  untrustSite,
} from '../../sites'
import { activeTabUrl } from '../tab'
import { RestorePanel } from './RestorePanel'
import { About } from './About'
import type { VaultData } from '../../vault/schema'

/**
 * The unlocked "Settings" tab: back up and restore the vault, and manage which
 * sites are allowed to show a badge. Restore lands you in the imported vault, so
 * it re-runs the whole unlock flow via onReplaced.
 */
export function Settings({ onReplaced }: { onReplaced: (key: CryptoKey, vault: VaultData) => void }) {
  const [importing, setImporting] = useState(false)

  return (
    <div class="stack">
      <section class="group">
        <h2>Backup</h2>
        <BackupControls importing={importing} setImporting={setImporting} onReplaced={onReplaced} />
      </section>

      <section class="group">
        <h2>Badge on these sites</h2>
        <SiteBadges />
      </section>

      <section class="group">
        <h2>About &amp; support</h2>
        <About />
      </section>
    </div>
  )
}

function BackupControls({
  importing,
  setImporting,
  onReplaced,
}: {
  importing: boolean
  setImporting: (v: boolean) => void
  onReplaced: (key: CryptoKey, vault: VaultData) => void
}) {
  const [error, setError] = useState<string | null>(null)

  async function download() {
    setError(null)
    try {
      const text = await exportBackup(Date.now())
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
      const stamp = new Date().toISOString().slice(0, 10)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `quillfill-backup-${stamp}.json`
      anchor.click()
      // Revoke on the next tick so the click has taken the URL first.
      setTimeout(() => URL.revokeObjectURL(url), 0)
    } catch {
      setError('Could not create a backup.')
    }
  }

  if (importing) {
    return (
      <div class="stack">
        <RestorePanel replacing onDone={onReplaced} onCancel={() => setImporting(false)} />
      </div>
    )
  }

  return (
    <div class="stack">
      <p class="muted small">
        The backup is the same encrypted file that's stored on this device — it can only be opened with
        your passphrase. It's the only way back if you forget it, so keep one somewhere safe.
      </p>
      <div class="row">
        <button class="primary small" onClick={() => void download()}>
          Export backup
        </button>
        <button class="link" onClick={() => setImporting(true)}>
          Restore from a backup
        </button>
      </div>
      {error && <p class="error small">{error}</p>}
    </div>
  )
}

function SiteBadges() {
  const [origins, setOrigins] = useState<string[] | null>(null)
  const [current, setCurrent] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    setOrigins(await getTrustedOrigins())
    setCurrent(originPatternFromUrl(await activeTabUrl()))
  }

  useEffect(() => {
    void refresh()
  }, [])

  async function add(origin: string) {
    setBusy(true)
    setError(null)
    try {
      const granted = await trustSite(origin)
      if (!granted) setError('Permission was declined, so no badge was added.')
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  async function remove(origin: string) {
    setBusy(true)
    setError(null)
    try {
      await untrustSite(origin)
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  if (origins === null) return <p class="muted small">Loading…</p>

  const currentTrusted = current !== null && origins.includes(current)

  return (
    <div class="stack">
      <p class="muted small">
        By default Quillfill only reads a page when you open it and click. Opt a site in here and it can
        show a badge when it spots fillable fields — you grant that one site, and only that one.
      </p>

      {current && !currentTrusted && (
        <button class="primary small" disabled={busy} onClick={() => void add(current)}>
          Always check {hostFromPattern(current)}
        </button>
      )}

      {origins.length === 0 ? (
        <p class="muted small">No sites yet.</p>
      ) : (
        <ul class="entries">
          {origins.map((origin) => (
            <li key={origin} class="entry">
              <span class="entry-value">{hostFromPattern(origin)}</span>
              <button class="link danger" disabled={busy} onClick={() => void remove(origin)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && <p class="error small">{error}</p>}
    </div>
  )
}
