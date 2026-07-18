/**
 * Per-site badge opt-in.
 *
 * The default posture is unchanged: no host_permissions, no standing content
 * script, the scanner injected per-click under activeTab. That is most of the
 * trust story and it stays intact for every site the user hasn't explicitly
 * opted in (see CLAUDE.md, "the badge is opt-in per site").
 *
 * A user who wants a live badge on one site grants FormVault that ONE origin
 * via chrome.permissions.request (an optional host permission, requested from a
 * popup click — the API needs a user gesture). Granting registers a standing
 * content script for that origin only; the scanner it loads reports a field
 * count and the badge lights up. Revoking tears the script back down and drops
 * the permission. The permission cost is visible at the moment the user chooses
 * it, one domain at a time.
 *
 * The registered script is loader.js, not scanner.js, for the same reason the
 * injected path uses it: a registered content script is a classic script and
 * cannot carry scanner.js's static import. loader.js dynamic-imports it.
 */

const TRUSTED_ORIGINS_KEY = 'trustedOrigins'
const SCRIPT_ID_PREFIX = 'formvault-site-'

/** `https://example.com/*` from a tab URL, or null for pages we can't badge. */
export function originPatternFromUrl(url: string | undefined): string | null {
  if (!url) return null
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  return `${u.protocol}//${u.hostname}/*`
}

export function hostFromPattern(pattern: string): string {
  return pattern.replace(/^https?:\/\//, '').replace(/\/\*$/, '')
}

export async function getTrustedOrigins(): Promise<string[]> {
  const stored = await chrome.storage.local.get(TRUSTED_ORIGINS_KEY)
  return (stored[TRUSTED_ORIGINS_KEY] as string[] | undefined) ?? []
}

export async function isTrusted(originPattern: string): Promise<boolean> {
  return (await getTrustedOrigins()).includes(originPattern)
}

async function setTrustedOrigins(origins: string[]): Promise<void> {
  await chrome.storage.local.set({ [TRUSTED_ORIGINS_KEY]: [...new Set(origins)] })
}

// Content-script ids allow letters, digits, and _ only, and must not start with
// '_' — so an origin can't be the id directly. Encode it reversibly enough to
// stay unique per host without decoding it back (we key on the stored list).
function scriptIdFor(originPattern: string): string {
  return SCRIPT_ID_PREFIX + originPattern.replace(/[^a-zA-Z0-9]/g, '_')
}

async function registerSite(originPattern: string): Promise<void> {
  const script: chrome.scripting.RegisteredContentScript = {
    id: scriptIdFor(originPattern),
    matches: [originPattern],
    js: ['loader.js'],
    runAt: 'document_idle',
  }
  try {
    await chrome.scripting.registerContentScripts([script])
  } catch {
    // Already registered (a leftover grant, or a persisted script from a prior
    // session). Update it in place rather than failing the opt-in.
    await chrome.scripting.updateContentScripts([script])
  }
}

async function unregisterSite(originPattern: string): Promise<void> {
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [scriptIdFor(originPattern)] })
  } catch {
    // Not registered (already gone, or a fresh worker). Nothing to undo.
  }
}

/**
 * Opt the current site in. MUST be called from a user gesture (a popup click) —
 * chrome.permissions.request requires one. Returns false if the user declines.
 *
 * It does NOT register the script or write storage itself, and deliberately so:
 * on most platforms the permission prompt closes the popup, which tears down
 * this JS context before any code after the await could run. The background
 * worker's permissions.onAdded listener is what actually adopts the grant (see
 * reconcileSites) — that runs no matter what happens to the popup. The best-
 * effort reconcile here just makes the Settings list update instantly on the
 * platforms where the popup does survive; it is redundant with the background,
 * and both paths are idempotent.
 */
export async function trustSite(originPattern: string): Promise<boolean> {
  const granted = await chrome.permissions.request({ origins: [originPattern] })
  if (granted) await reconcileSites().catch(() => {})
  return granted
}

/** Opt a site back out: drop the grant; the rest follows from reconcile. */
export async function untrustSite(originPattern: string): Promise<void> {
  await chrome.permissions.remove({ origins: [originPattern] })
  await unregisterSite(originPattern)
  await reconcileSites().catch(() => {})
}

function isHttpOrigin(origin: string): boolean {
  return origin.startsWith('http://') || origin.startsWith('https://')
}

/**
 * Bring the registered scripts and the stored list into line with the ONE thing
 * that can't drift: the host permissions actually granted. Every optional host
 * permission FormVault holds is a site the user opted into, so the granted
 * origins ARE the trusted set — register a standing script for each, tear down
 * any of ours whose grant is gone, and cache the list for the popup to show.
 *
 * Being permission-authoritative (not storage-authoritative) is what makes this
 * self-healing: it recovers a grant whose popup died before it could record
 * itself, and it drops a script whose permission was revoked from
 * chrome://settings while the browser was closed. Safe to call on startup, on
 * permissions.onAdded, and on permissions.onRemoved alike.
 */
export async function reconcileSites(): Promise<void> {
  const granted = await chrome.permissions.getAll()
  const held = (granted.origins ?? []).filter(isHttpOrigin)
  const heldIds = new Set(held.map(scriptIdFor))

  const existing = await chrome.scripting.getRegisteredContentScripts()
  const existingIds = new Set(existing.map((s) => s.id))

  for (const origin of held) {
    if (!existingIds.has(scriptIdFor(origin))) await registerSite(origin)
  }
  for (const script of existing) {
    if (script.id.startsWith(SCRIPT_ID_PREFIX) && !heldIds.has(script.id)) {
      try {
        await chrome.scripting.unregisterContentScripts({ ids: [script.id] })
      } catch {
        // Racing another reconcile; the survivor's state is still correct.
      }
    }
  }

  await setTrustedOrigins(held)
}
