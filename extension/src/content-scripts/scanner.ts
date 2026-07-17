import { isFillable, type FieldMeta } from '../matcher/infer'
import type { FillResult, PopupToContent, ScanResult } from '../messages'

/**
 * Injected into the active tab on demand (see background/index.ts). Finds
 * fillable fields, reports how many, and fills the ones the user picks.
 *
 * This script runs on pages we don't trust, so it holds no vault state — it
 * receives one value at a time and writes it to one element. Everything here is
 * fire-and-forget from the popup's side.
 */

type FillableElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

/**
 * FieldMeta.id is an index into this array rather than a selector: selectors go
 * stale on re-render, and a stale selector means filling the wrong box. The
 * array is rebuilt on every scan and the popup always scans before it fills.
 */
let tracked: FillableElement[] = []

// Guard against double-injection: chrome.scripting.executeScript on a tab that
// already has the scanner would otherwise register a second listener and
// double-fill every field.
const INJECTED_FLAG = '__formvaultScannerInjected'
type FlaggedWindow = Window & { [INJECTED_FLAG]?: boolean }

if (!(window as FlaggedWindow)[INJECTED_FLAG]) {
  ;(window as FlaggedWindow)[INJECTED_FLAG] = true
  main()
}

function main(): void {
  chrome.runtime.onMessage.addListener((message: PopupToContent, _sender, sendResponse) => {
    if (message.type === 'SCAN') {
      sendResponse({ type: 'SCAN_RESULT', fields: scan() } satisfies ScanResult)
      return false
    }
    if (message.type === 'FILL') {
      sendResponse(fill(message.items))
      return false
    }
    return false
  })

  scanAndReport()

  // SPA-safe: a form that renders after hydration, or a wizard that swaps step
  // 1 for step 2, has to re-badge. Debounced because a busy page can fire
  // hundreds of mutations per second and each scan walks the whole DOM.
  const observer = new MutationObserver(debounce(scanAndReport, 400))
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributeFilter: ['type', 'name', 'autocomplete', 'hidden'],
  })
}

function scanAndReport(): void {
  const count = scan().length
  chrome.runtime.sendMessage({ type: 'FIELD_COUNT', count }).catch(() => {
    // Service worker asleep or extension reloading. The next scan re-reports.
  })
}

function scan(): FieldMeta[] {
  tracked = []
  const fields: FieldMeta[] = []

  const elements = document.querySelectorAll<FillableElement>('input, select, textarea')
  for (const element of elements) {
    if (!isCandidate(element)) continue
    const meta = describe(element, String(tracked.length))
    if (!isFillable(meta)) continue
    tracked.push(element)
    fields.push(meta)
  }
  return fields
}

function isCandidate(element: FillableElement): boolean {
  // readOnly is on input/textarea but not select, hence the `in` guard.
  if (element.disabled) return false
  if ('readOnly' in element && element.readOnly) return false
  if (element.type === 'password') return false
  if (element.hidden || element.getAttribute('aria-hidden') === 'true') return false
  if (!isVisible(element)) return false
  return true
}

/**
 * Chrome 105+, and minimum_chrome_version is 116, so this is always present in
 * production; the guard is for jsdom under test, which doesn't implement it.
 *
 * Deliberately not `offsetParent === null`, the usual shortcut: offsetParent is
 * also null for position:fixed, which would silently skip every field on a form
 * in a fixed sidebar or modal.
 *
 * opacityProperty means an opacity:0 field reads as invisible. That's wanted —
 * invisible fields are frequently spam honeypots, and filling one is how you
 * get flagged as a bot on the user's own form submission.
 */
function isVisible(element: FillableElement): boolean {
  if (typeof element.checkVisibility !== 'function') return true
  return element.checkVisibility({
    checkVisibilityCSS: true,
    contentVisibilityAuto: true,
    opacityProperty: true,
  })
}

function describe(element: FillableElement, id: string): FieldMeta {
  return {
    id,
    name: element.name || undefined,
    elementId: element.id || undefined,
    autocomplete: element.getAttribute('autocomplete') ?? undefined,
    label: findLabel(element),
    placeholder: (element as HTMLInputElement).placeholder || undefined,
    ariaLabel: element.getAttribute('aria-label') ?? undefined,
    inputType: element instanceof HTMLInputElement ? element.type : element.tagName.toLowerCase(),
    currentValue: element.value || undefined,
  }
}

/** Label resolution, most to least reliable. */
function findLabel(element: FillableElement): string | undefined {
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((refId) => document.getElementById(refId)?.textContent ?? '')
      .join(' ')
      .trim()
    if (text) return clean(text)
  }

  if (element.labels && element.labels.length > 0) {
    const text = Array.from(element.labels)
      .map((l) => l.textContent ?? '')
      .join(' ')
      .trim()
    if (text) return clean(text)
  }

  const wrapping = element.closest('label')
  if (wrapping?.textContent) return clean(wrapping.textContent)

  // Last resort: many hand-rolled forms put bare text in the containing cell or
  // div with no <label> at all. Only trust it if it's short enough to plausibly
  // be a label and not a paragraph of instructions.
  const container = element.closest('td, th, div, p, li')
  const text = container?.textContent?.trim()
  if (text && text.length <= 60) return clean(text)

  return undefined
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/[:*]\s*$/, '').trim()
}

function fill(items: { fieldId: string; value: string }[]): FillResult {
  const filled: string[] = []
  const failed: string[] = []

  for (const item of items) {
    const element = tracked[Number(item.fieldId)]
    if (!element) {
      failed.push(item.fieldId)
      continue
    }
    try {
      setValue(element, item.value)
      filled.push(item.fieldId)
    } catch {
      failed.push(item.fieldId)
    }
  }
  return { type: 'FILL_RESULT', filled, failed }
}

/**
 * Write a value the way a user typing would.
 *
 * Assigning element.value directly is invisible to React and Vue: they patch
 * the value property on the instance and watch for input events. Calling the
 * *prototype's* native setter writes through to the real value and lets the
 * framework's own handler observe the change, so controlled components don't
 * revert the field on next render.
 */
function setValue(element: FillableElement, value: string): void {
  if (element instanceof HTMLSelectElement) {
    const option = matchOption(element, value)
    if (!option) throw new Error('no matching option')
    element.value = option.value
    dispatch(element)
    return
  }

  const prototype =
    element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
  if (setter) setter.call(element, value)
  else element.value = value

  dispatch(element)
}

function matchOption(select: HTMLSelectElement, value: string): HTMLOptionElement | null {
  const wanted = value.trim().toLowerCase()
  const options = Array.from(select.options)
  return (
    options.find((o) => o.value.toLowerCase() === wanted) ??
    options.find((o) => o.text.trim().toLowerCase() === wanted) ??
    options.find((o) => o.text.trim().toLowerCase().startsWith(wanted)) ??
    null
  )
}

function dispatch(element: FillableElement): void {
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
}

function debounce(fn: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  return () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(fn, ms)
  }
}
