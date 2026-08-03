import { useCallback, useEffect, useState } from 'preact/hooks'
import { isInitialized, loadVault, saveVault } from '../vault/storage'
import { getSessionKey, lock } from '../vault/session'
import type { VaultData } from '../vault/schema'
import { Setup } from './views/Setup'
import { Unlock } from './views/Unlock'
import { FillPanel } from './views/FillPanel'
import { CapturePanel } from './views/CapturePanel'
import { VaultEditor } from './views/VaultEditor'
import { Settings } from './views/Settings'
import { ProfileBar } from './views/ProfileBar'

type Screen = 'loading' | 'setup' | 'locked' | 'unlocked'
type Tab = 'fill' | 'capture' | 'vault' | 'settings'

export function App() {
  const [screen, setScreen] = useState<Screen>('loading')
  const [tab, setTab] = useState<Tab>('fill')
  const [key, setKey] = useState<CryptoKey | null>(null)
  const [vault, setVault] = useState<VaultData | null>(null)

  useEffect(() => {
    void (async () => {
      if (!(await isInitialized())) return setScreen('setup')

      const sessionKey = await getSessionKey()
      if (!sessionKey) return setScreen('locked')

      // The key survived in session but the vault ciphertext might not decrypt
      // if storage was tampered with or a migration failed. Fall back to the
      // passphrase prompt rather than showing a broken empty vault.
      try {
        setVault(await loadVault(sessionKey))
        setKey(sessionKey)
        setScreen('unlocked')
      } catch {
        await lock()
        setScreen('locked')
      }
    })()
  }, [])

  const onUnlocked = useCallback((k: CryptoKey, v: VaultData) => {
    setKey(k)
    setVault(v)
    setScreen('unlocked')
  }, [])

  const onLock = useCallback(async () => {
    await lock()
    setKey(null)
    setVault(null)
    setScreen('locked')
  }, [])

  // The vault was erased from the Unlock screen. Nothing to lock; drop back to
  // first-run setup with no key or data in hand.
  const onReset = useCallback(() => {
    setKey(null)
    setVault(null)
    setTab('fill')
    setScreen('setup')
  }, [])

  /** Single write path, so no view can persist without re-encrypting. */
  const commit = useCallback(
    async (next: VaultData) => {
      if (!key) throw new Error('Vault is locked.')
      await saveVault(key, next)
      setVault(next)
    },
    [key],
  )

  if (screen === 'loading') return <div class="pad muted">Opening vault…</div>
  if (screen === 'setup') return <Setup onReady={onUnlocked} />
  if (screen === 'locked') return <Unlock onUnlocked={onUnlocked} onReset={onReset} />
  if (!vault) return <div class="pad muted">Opening vault…</div>

  return (
    <div class="app">
      <header>
        <div class="brand">
          <span class="logo" aria-hidden="true">▮</span>
          <span>Quillfill</span>
        </div>
        <button class="link" onClick={() => void onLock()}>
          Lock
        </button>
      </header>

      <ProfileBar vault={vault} onChange={commit} />

      <nav class="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'fill'} class={tab === 'fill' ? 'on' : ''} onClick={() => setTab('fill')}>
          Fill
        </button>
        <button role="tab" aria-selected={tab === 'capture'} class={tab === 'capture' ? 'on' : ''} onClick={() => setTab('capture')}>
          Save
        </button>
        <button role="tab" aria-selected={tab === 'vault'} class={tab === 'vault' ? 'on' : ''} onClick={() => setTab('vault')}>
          Vault
        </button>
        <button role="tab" aria-selected={tab === 'settings'} class={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>
          Settings
        </button>
      </nav>

      {tab === 'fill' ? (
        <FillPanel vault={vault} />
      ) : tab === 'capture' ? (
        <CapturePanel vault={vault} onSave={commit} />
      ) : tab === 'vault' ? (
        <VaultEditor vault={vault} onChange={commit} />
      ) : (
        <Settings onReplaced={onUnlocked} />
      )}
    </div>
  )
}
