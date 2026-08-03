import { exportKey, importKey } from './crypto'

/**
 * Where the derived key lives while the vault is unlocked.
 *
 * chrome.storage.session is memory-backed (never hits disk) and defaults to
 * TRUSTED_CONTEXTS, so a content script on a hostile page cannot read it even
 * though it shares the extension's storage namespace. That default is load-
 * bearing — never call setAccessLevel() on this namespace.
 *
 * The MV3 service worker gets torn down after ~30s idle, which is exactly why
 * the key can't just be a module-level variable: the popup would find itself
 * locked again every time the worker died.
 */
const SESSION_KEY = 'derivedKey'
const UNLOCKED_AT = 'unlockedAt'
const AUTO_LOCK_ALARM = 'quillfill-auto-lock'

export const AUTO_LOCK_MS = 15 * 60 * 1000

export async function setSessionKey(key: CryptoKey): Promise<void> {
  await chrome.storage.session.set({
    [SESSION_KEY]: await exportKey(key),
    [UNLOCKED_AT]: Date.now(),
  })
  await chrome.alarms.create(AUTO_LOCK_ALARM, { delayInMinutes: AUTO_LOCK_MS / 60_000 })
}

/** Returns null if locked, never unlocked, or idle past the auto-lock window. */
export async function getSessionKey(): Promise<CryptoKey | null> {
  const stored = await chrome.storage.session.get([SESSION_KEY, UNLOCKED_AT])
  const raw = stored[SESSION_KEY] as string | undefined
  const unlockedAt = stored[UNLOCKED_AT] as number | undefined
  if (!raw || !unlockedAt) return null

  // The alarm is the primary lock trigger, but alarms don't fire while the
  // browser is closed. Check the deadline on read too, or a vault unlocked at
  // 5pm would still be open when the browser reopens the next morning.
  if (Date.now() - unlockedAt > AUTO_LOCK_MS) {
    await lock()
    return null
  }
  return importKey(raw)
}

export async function lock(): Promise<void> {
  await chrome.storage.session.remove([SESSION_KEY, UNLOCKED_AT])
  await chrome.alarms.clear(AUTO_LOCK_ALARM)
}

export function isAutoLockAlarm(alarm: chrome.alarms.Alarm): boolean {
  return alarm.name === AUTO_LOCK_ALARM
}
