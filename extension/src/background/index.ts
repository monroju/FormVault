import { isAutoLockAlarm, lock } from '../vault/session'
import { reconcileSites } from '../sites'
import type { ContentToBackground } from '../messages'

/**
 * Service worker. Two jobs: keep the badge honest, and enforce auto-lock.
 *
 * It holds no vault state — MV3 tears this down after ~30s idle, so anything
 * kept in a module variable here would vanish unpredictably. The key lives in
 * chrome.storage.session instead (vault/session.ts).
 */

// The opt-in badge is driven entirely from here, not the popup: a granted host
// permission is adopted (standing script registered, list recorded) and a
// revoked one is torn down, by reconciling against the permissions actually
// held. This is the reliable half of the flow — the popup that calls
// permissions.request is usually destroyed by the prompt before its own
// continuation can run, so the grant has to be adopted by a context that
// outlives the popup. See sites.ts reconcileSites.
chrome.runtime.onStartup.addListener(() => void reconcileSites())
chrome.runtime.onInstalled.addListener(() => void reconcileSites())
chrome.permissions.onAdded.addListener(() => void reconcileSites())
chrome.permissions.onRemoved.addListener(() => void reconcileSites())

chrome.runtime.onMessage.addListener((message: ContentToBackground, sender) => {
  if (message.type === 'FIELD_COUNT' && sender.tab?.id !== undefined) {
    setBadge(sender.tab.id, message.count)
  }
  return false
})

chrome.alarms.onAlarm.addListener((alarm) => {
  if (isAutoLockAlarm(alarm)) void lock()
})

// Badges are per-tab but survive navigation within a tab, so a stale count from
// the previous page would linger until the new page's scanner reports in.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') void chrome.action.setBadgeText({ tabId, text: '' })
})

function setBadge(tabId: number, count: number): void {
  void chrome.action.setBadgeText({ tabId, text: count > 0 ? String(count) : '' })
  void chrome.action.setBadgeBackgroundColor({ tabId, color: '#2f6f4f' })
}
