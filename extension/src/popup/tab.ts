import { isFillResult, isScanResult, type FillResult } from '../messages'
import type { FieldMeta } from '../matcher/infer'

/**
 * The popup's side of the conversation with the active tab.
 *
 * The scanner is injected here, on popup open, rather than declared in the
 * manifest. That trades a few milliseconds for not holding a standing
 * <all_urls> content script — under activeTab we only ever touch the page the
 * user was looking at when they clicked us, which is a much easier story to
 * tell in a store review and a much smaller thing to trust.
 */

export class NoPageAccessError extends Error {
  constructor() {
    super("FormVault can't read this page.")
    this.name = 'NoPageAccessError'
  }
}

async function activeTabId(): Promise<number> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (tab?.id === undefined) throw new NoPageAccessError()
  return tab.id
}

/**
 * The active tab's URL, for deciding whether the current site can be badged.
 * Available under activeTab once the popup is open; undefined on tabs we can't
 * see (e.g. no tab focused). Reads only the address, never the page.
 */
export async function activeTabUrl(): Promise<string | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  return tab?.url
}

export async function scanActiveTab(): Promise<FieldMeta[]> {
  const tabId = await activeTabId()
  try {
    // loader.js, not scanner.js: executeScript injects a classic script, which
    // cannot carry the static import Rollup leaves in scanner.js. See
    // content-scripts/loader.ts.
    //
    // The path is root-absolute ('/loader.js', not 'loader.js') on purpose.
    // Chrome resolves a bare `files` path against the extension root either way,
    // but Firefox resolves it against the CALLING document's URL — from the
    // popup at src/popup/ that becomes src/popup/loader.js, which doesn't exist,
    // and executeScript fails with "Unable to load script" before the scanner is
    // ever injected. A leading slash forces extension-root resolution in both.
    await chrome.scripting.executeScript({ target: { tabId }, files: ['/loader.js'] })
    const response = await sendWithRetry(tabId, { type: 'SCAN' })
    return isScanResult(response) ? response.fields : []
  } catch {
    // chrome:// pages, the Web Store, PDFs, and files without file-access all
    // reject injection. Nothing is wrong; there is just nothing to fill.
    throw new NoPageAccessError()
  }
}

/**
 * The loader imports the scanner asynchronously, so executeScript resolves
 * before the scanner's message listener exists. Until it does, sendMessage
 * rejects with "Receiving end does not exist" — which is a race, not a failure,
 * so retry briefly before believing it.
 */
async function sendWithRetry(tabId: number, message: unknown, attempts = 12): Promise<unknown> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await chrome.tabs.sendMessage(tabId, message)
    } catch (error) {
      if (attempt === attempts - 1) throw error
      await delay(25)
    }
  }
  throw new NoPageAccessError()
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function fillActiveTab(items: { fieldId: string; value: string }[]): Promise<FillResult> {
  const tabId = await activeTabId()
  const response = await chrome.tabs.sendMessage(tabId, { type: 'FILL', items })
  if (!isFillResult(response)) throw new NoPageAccessError()
  return response
}
