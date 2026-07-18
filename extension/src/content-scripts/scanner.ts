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
 * A field the scanner is prepared to fill. `combobox` marks an ARIA
 * combobox/listbox widget (React-Select, MUI, Headless UI, or any spec-following
 * custom dropdown) — those can't take a value assignment; they're filled by
 * opening the popup listbox and clicking the matching option. See fillCombobox.
 */
interface Tracked {
  el: HTMLElement
  combobox: boolean
}

/**
 * FieldMeta.id is an index into this array rather than a selector: selectors go
 * stale on re-render, and a stale selector means filling the wrong box. The
 * array is rebuilt on every scan and the popup always scans before it fills.
 */
let tracked: Tracked[] = []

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
      // Combobox fills are async (open the listbox, wait for options, click one),
      // so return the result on the async channel. Native-only fills still
      // resolve synchronously inside fill().
      const result = fill(message.items)
      if (result instanceof Promise) {
        void result.then(sendResponse)
        return true
      }
      sendResponse(result)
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
  const seen = new Set<Element>()

  const push = (el: HTMLElement, meta: FieldMeta, combobox: boolean) => {
    seen.add(el)
    tracked.push({ el, combobox })
    fields.push(meta)
  }

  const elements = document.querySelectorAll<FillableElement>('input, select, textarea')
  for (const element of elements) {
    if (!isCandidate(element)) continue
    // A native <input> can itself be an ARIA combobox (MUI/Headless render one).
    // Setting its value wouldn't pick an option, so treat it as a combobox.
    const combobox = isComboboxTrigger(element)
    const meta = describe(element, String(tracked.length))
    if (combobox) meta.inputType = 'combobox'
    if (!isFillable(meta)) continue
    push(element, meta, combobox)
  }

  // Non-native custom dropdowns: a div/button acting as a combobox. Native
  // <select> never matches [role="combobox"] (its role is implicit), so it stays
  // on the value-setting path above.
  for (const element of document.querySelectorAll<HTMLElement>('[role="combobox"], [aria-haspopup="listbox"]')) {
    if (seen.has(element) || !isComboboxCandidate(element)) continue
    push(element, describeCombobox(element, String(tracked.length)), true)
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
function isVisible(element: HTMLElement): boolean {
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

/** Label resolution, most to least reliable. Works for any element, so custom
 * combobox widgets (which have no `.labels`) resolve a label the same way. */
function findLabel(element: HTMLElement): string | undefined {
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((refId) => document.getElementById(refId)?.textContent ?? '')
      .join(' ')
      .trim()
    if (text) return clean(text)
  }

  const labels = 'labels' in element ? (element as HTMLInputElement).labels : null
  if (labels && labels.length > 0) {
    const text = Array.from(labels)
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

/** Is this native control actually an ARIA combobox (so value-setting won't work)? */
function isComboboxTrigger(element: HTMLElement): boolean {
  return element.getAttribute('role') === 'combobox' || element.getAttribute('aria-haspopup') === 'listbox'
}

/** Whether a non-native combobox element is worth offering to fill. */
function isComboboxCandidate(element: HTMLElement): boolean {
  if (element.getAttribute('aria-disabled') === 'true') return false
  if (element.getAttribute('aria-hidden') === 'true') return false
  if (!isVisible(element)) return false
  return true
}

function describeCombobox(element: HTMLElement, id: string): FieldMeta {
  return {
    id,
    name: element.getAttribute('name') || undefined,
    elementId: element.id || undefined,
    label: findLabel(element),
    ariaLabel: element.getAttribute('aria-label') ?? undefined,
    inputType: 'combobox',
    currentValue: comboValue(element),
  }
}

/** The combobox's currently-shown value: its input value, or its own short text. */
function comboValue(element: HTMLElement): string | undefined {
  if (element instanceof HTMLInputElement) return element.value || undefined
  const active = element.getAttribute('aria-activedescendant')
  const selected = active ? document.getElementById(active)?.textContent : undefined
  const text = (selected ?? element.textContent ?? '').trim()
  return text && text.length <= 80 ? text : undefined
}

type FillItem = { fieldId: string; value: string }

/** Sync for native fields; async only when a combobox is in the batch. */
function fill(items: FillItem[]): FillResult | Promise<FillResult> {
  const needsAsync = items.some((it) => tracked[Number(it.fieldId)]?.combobox)
  return needsAsync ? fillAsync(items) : fillSync(items)
}

function fillSync(items: FillItem[]): FillResult {
  const filled: string[] = []
  const failed: string[] = []
  for (const item of items) {
    const target = tracked[Number(item.fieldId)]
    if (!target) {
      failed.push(item.fieldId)
      continue
    }
    try {
      setValue(target.el as FillableElement, item.value)
      filled.push(item.fieldId)
    } catch {
      failed.push(item.fieldId)
    }
  }
  return { type: 'FILL_RESULT', filled, failed }
}

async function fillAsync(items: FillItem[]): Promise<FillResult> {
  const filled: string[] = []
  const failed: string[] = []
  for (const item of items) {
    const target = tracked[Number(item.fieldId)]
    if (!target) {
      failed.push(item.fieldId)
      continue
    }
    try {
      if (target.combobox) await fillCombobox(target.el, item.value)
      else setValue(target.el as FillableElement, item.value)
      filled.push(item.fieldId)
    } catch {
      failed.push(item.fieldId)
    }
  }
  return { type: 'FILL_RESULT', filled, failed }
}

/**
 * Fill an ARIA combobox: open its listbox, wait for the options to appear, and
 * click the one whose text matches. A combobox has no settable value — the
 * widget owns its state — so the only honest way to pick a value is to drive the
 * same interaction a user would. Editable comboboxes (an <input role=combobox>)
 * also get the value typed first, which both filters the list and, if there is
 * no fixed option list, stands as a free-text answer.
 *
 * Throws if nothing matched, so the popup reports the field as unfilled rather
 * than leaving the user believing a value was set.
 */
async function fillCombobox(element: HTMLElement, value: string): Promise<void> {
  openCombobox(element, value)
  const option = await waitForOption(element, value)
  if (option) {
    pointerClick(option)
    return
  }
  // Free-text combobox: the typed value is the answer, no option needed.
  if (element instanceof HTMLInputElement && element.value.trim()) return
  throw new Error('no matching option')
}

function openCombobox(element: HTMLElement, value: string): void {
  element.focus?.()
  if (element instanceof HTMLInputElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    if (setter) setter.call(element, value)
    else element.value = value
    element.dispatchEvent(new Event('input', { bubbles: true }))
  }
  pointerClick(element)
}

async function waitForOption(element: HTMLElement, value: string, timeoutMs = 600): Promise<HTMLElement | null> {
  const start = timestamp()
  for (;;) {
    const option = findOption(element, value)
    if (option) return option
    if (timestamp() - start >= timeoutMs) return null
    await delay(30)
  }
}

function findOption(element: HTMLElement, value: string): HTMLElement | null {
  const scope = listboxFor(element) ?? document
  const options = Array.from(scope.querySelectorAll<HTMLElement>('[role="option"]')).filter(isVisible)
  const wanted = value.trim().toLowerCase()
  const text = (o: HTMLElement) => (o.getAttribute('aria-label') || o.textContent || '').trim().toLowerCase()
  return options.find((o) => text(o) === wanted) ?? options.find((o) => text(o).startsWith(wanted)) ?? null
}

/** The listbox a combobox controls, so we read options from it and not the page. */
function listboxFor(element: HTMLElement): ParentNode | null {
  const ids = element.getAttribute('aria-controls') || element.getAttribute('aria-owns')
  if (!ids) return null
  for (const id of ids.split(/\s+/)) {
    const node = document.getElementById(id)
    if (node) return node
  }
  return null
}

function pointerClick(element: HTMLElement): void {
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click'] as const) {
    element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// setTimeout-based, so jsdom fake-timer-free tests still advance real time.
function timestamp(): number {
  return typeof performance !== 'undefined' ? performance.now() : new Date().getTime()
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
