# CLAUDE.md — Quillfill: Local PDF Form Auto-Fill

> **Renamed 2026-07-21: FormVault → Quillfill** (the Chrome store already had 5 "FormVault"/"Form Vault" extensions, incl. an exact "OneFill" form-filler, so both of those were ruled out; "Quillfill" verified clear on Chrome Web Store + AMO). The store-facing name, package name, Firefox gecko id (`quillfill@quillfill.app`), backup magic string (`quillfill-backup`), and all UI/doc copy are now "Quillfill". Intentionally NOT changed: the GitHub repo is still `monroju/FormVault` (`REPO_URL` in `src/links.ts` + the two URLs in `store/listing.md`) — rename the repo separately if wanted; GitHub redirects the old URL. Older log entries below still say "FormVault" as historical record.
>
> **⚠️ The Chrome extension is ALREADY LIVE** (published 2026-07-21 by dev `luxextenebries`, extension id `pgipgdjaeknoakoiklikbfpaomofjgeg`, was v0.1.0, 0 users). Renaming a *published* extension = edit manifest name → bump version (now `0.2.0`) → re-upload zip → submit for review. The **extension id never changes**; the store URL slug updates to `/quillfill/<id>` after approval and the old `/formvault/` URL redirects. Firefox/AMO was NOT yet submitted (only unrelated "Local Form Vault" exists there), so the fresh gecko id is safe.

## Project Overview
A browser extension + local encrypted vault that detects fillable PDF and HTML forms and auto-fills them from the user's own saved field data. General-purpose — works on any form (government, medical, HR, school), not tied to any specific country or use case. No cloud sync by default; everything stays on-device.

**One-line pitch:** "Fill any form once. Never type your own address again."

## Goals
- Detect fillable PDF forms (AcroForm fields) opened in-browser or uploaded locally, and standard HTML `<form>` fields on any website.
- Offer one-click autofill from a local, encrypted "vault" of personal field values (name, DOB, address, ID numbers, email, phone, etc.).
- Let the user maintain multiple profiles (e.g., "Personal", "Work", "Child's info") and multiple saved values per field type.
- Zero data leaves the device unless the user explicitly exports/backs up.

## Non-Goals (MVP)
- No cloud account, no server-side storage, no telemetry.
- No form *submission* automation — this fills fields, the user still reviews and submits manually.
- No OCR of scanned/flattened (non-fillable) PDFs in v1 — that's a stretch goal (see below).
- Not a password manager — don't scope-creep into credentials.

## Target Platform
- **Primary:** Chrome/Edge extension (Manifest V3), ported to Firefox second.
- **Secondary (stretch):** Safari extension via Xcode wrapper for macOS/iOS.

## Tech Stack
- **Extension:** TypeScript, Manifest V3, `pdf.js` (Mozilla) for in-browser PDF field detection and rendering, vanilla or Preact for the popup UI (keep bundle small).
- **Storage:** `chrome.storage.local` with field values encrypted at rest using WebCrypto (AES-GCM), key derived from a user-set local passphrase via PBKDF2. No key ever leaves the device.
- **Build:** Vite + `@crxjs/vite-plugin` for MV3 hot-reload dev experience.

## Architecture
```
/extension
  /src
    /background      -- service worker: form detection dispatch, encryption helpers
    /content-scripts  -- injected into pages: HTML form field scanner + PDF field overlay
    /popup             -- vault UI: add/edit/view saved values, profile switcher
    /vault              -- storage layer: encrypt/decrypt, schema, migrations
    /pdf                -- pdf.js integration: parse AcroForm fields, map to vault keys
  /public
    manifest.json
  vite.config.ts
```

## Core Features (MVP)
1. **Field detection**
   - HTML forms: scan `<input>`, `<select>`, `<textarea>` on page load and on DOM mutation (SPA-safe). Use `autocomplete` attributes, `name`, `id`, and nearby `<label>` text to infer field type (name, email, address line 1, city, postal code, phone, DOB, generic ID number, etc.).
   - PDF forms: when a PDF is opened via `pdf.js` viewer (either the browser's own or an injected one), enumerate `AcroForm` fields via `pdf.js` API and apply the same inference logic to field names/labels.
2. **Vault**
   - CRUD UI for field values, grouped by a small fixed taxonomy (Identity, Address, Contact, Custom) plus a free-form "Custom fields" bucket for anything country/domain-specific the user adds themselves (e.g., "NIE Number", "SSN", "Passport Expiry") — **this is how the tool stays general-purpose: users define their own custom field labels rather than the tool hardcoding any country's bureaucracy.**
   - Multiple profiles, switchable from the popup.
3. **Fill flow**
   - Extension icon badge shows a count when fillable fields are detected.
   - Click icon → popup shows matched fields with confidence indicator → "Fill All" or per-field fill → user reviews before submitting.
   - Never auto-submits.
4. **Encryption & passphrase**
   - First run: user sets a local passphrase. Vault is encrypted with a key derived from it. If they forget it, vault is unrecoverable (document this clearly in UI — no backdoor).
5. **Import/Export**
   - Manual encrypted JSON export/import for backup or moving between machines. No auto-sync.

## Stretch Goals (post-MVP)
- OCR fallback for flattened/scanned PDFs using an on-device OCR lib (e.g., `tesseract.js`) — flag as slower and lower-confidence.
- Firefox and Safari ports.
- Optional local-network sync between the user's own devices (no third-party server) via WebRTC or a self-hosted relay — explicitly opt-in.
- Smart field-matching improvements using a small local classifier instead of pure heuristics.

## Privacy & Security Requirements (non-negotiable)
- No network calls containing vault data, ever.
- No analytics/telemetry SDKs.
- All storage encrypted at rest.
- Clear, visible "Fill All" review step — never fill and submit in one action.
- Open source the extension (recommend MIT or AGPL) so users can verify the no-network claim themselves — this is a major trust/differentiation lever for a personal-data tool.

## Build Phases
1. **Phase 0** — Scaffold MV3 extension with Vite, basic popup, storage layer with encryption.
2. **Phase 1** — HTML form field detection + manual vault CRUD + basic fill.
3. **Phase 2** — PDF field detection via pdf.js + fill overlay.
4. **Phase 3** — Profiles, custom fields, import/export.
5. **Phase 4** — Field-matching accuracy pass (test against 15-20 real-world forms across categories: govt, medical, HR, school, shipping).
6. **Phase 5** — Firefox port, polish UI, write privacy-first README for store listing.

## Testing Notes
- Build a fixture set of anonymized/sample forms (HTML + PDF) covering common field-naming conventions to regression-test the matcher.
- Test PBKDF2/AES-GCM round-trip explicitly; a bug here is a data-loss bug, treat it as critical path.

## Distribution Notes
- Chrome Web Store review will flag "form filling" + "personal data" categories — be ready to explain the local-only storage model clearly in the listing and privacy policy.
- Consider a "Verify: 0 network requests" claim backed by a public source repo link, as the core trust hook for organic growth.

---

## Implementation Status (living section — update as phases land)

- **Phase 0 — done.** Vite + `@crxjs/vite-plugin` MV3 scaffold, Preact popup, `src/vault/` encryption layer (PBKDF2-SHA256 → AES-GCM-256), vitest round-trip tests.
- **Phase 1 — done.** `src/content-scripts/` HTML field scanner (MutationObserver, SPA-safe), `src/matcher/` heuristic inference, vault CRUD popup, per-field and Fill-All flow with review step.
- **Phase 2 + 2.1 — done 2026-07-18, browser-verified.** PDF AcroForm detection + fill + download (`src/pdf/`, pdf-lib) via a "PDF file" toggle in the Fill tab (`PdfPanel.tsx`), PLUS a full-page visual workspace (`src/pdfview/`, pdf.js) that renders the document and overlays each fillable field in green with its value. `src/matcher/infer.ts` reused verbatim — the PDF path just builds `FieldMeta` out of AcroForm field names + tooltips. See "Phase 2 shape" below.
- **Capture-from-page — done (2026-07-17).** "Save from page" tab; the vault now seeds itself from filled forms. See its section below.
- **Phase 4 — matching-accuracy pass done 2026-07-18.** `src/matcher/accuracy.test.ts` is a 62-case labeled corpus of how real forms across categories (shipping/gov/medical/HR/school) + languages name fields, with negatives that must decline. Drove it from 90%→100% by fixing real gaps: diacritic-folding in `normalizeText` (so "Región"/"Téléphone" match ASCII patterns), a "Home/Mailing/… Address"→addressLine1 pattern (qualifier-gated so "Email Address" never lands there), and French Nom/Courriel/Pays. The corpus is the regression net — a new pattern that widens recall must not flip any negative to a match.
- **Import/Export, reset path, icons, opt-in badge — done (2026-07-18), build+typecheck+105 tests green, browser-verified 2026-07-18 (Chrome, Default profile).** See "2026-07-18 wave" below. The browser pass caught and fixed a real popup-teardown bug in the badge flow.
- **Vault schema 2 — done 2026-08-03, typecheck + 219 tests + both builds green, NOT browser-verified.** Data-model groundwork for contextual matching: several saved values per field, named records, per-entry context notes, and `vault/describe.ts` as an explicit privacy boundary. See "Schema 2" below.

### Schema 2 — a vault that can hold a life, not a row (2026-08-03)

The premise of contextual filling ("read a 10-page medical intake, answer it from what you already know") fails on a vault that stores exactly one value per field. Real forms ask for the *previous* address, the employer *before this one*, a *dependent's* date of birth. Schema 2 is the data model for that, and nothing more — no matching layer, no network, no UI yet.

Everything added is optional, so **a schema-1 entry is already a valid schema-2 entry** and the migration is additive. `SCHEMA_VERSION` 1 → 2.

- **`Entry.context?`** — the user's own disambiguating note ("employer 2019-2022", "my daughter, born 2015"). Free-form on purpose: this is the field a future resolver reasons over, and the user must be able to say anything.
- **`Entry.recordId?` + `Profile.records`** — `FactRecord { id, label, kind }` names a grouping ("Previous address (2018-2021)", kind `address`), so the label is stored once rather than repeated on every member entry. **`deleteRecord` unlinks its members, it does not delete them** — dropping a label must never silently destroy the address behind it.
- **`Entry.primary?`** — the default among entries that compete for the same field. Competition is by `groupKeyOf`: the taxonomy key, except custom entries which group by *label* (two "NIE Number" entries compete; "NIE Number" and "Passport Expiry" do not).
- **Readers stay tolerant.** `normalizeProfile` guarantees exactly one primary per group and drops dangling `recordId`s, but `primaryOf` degrades to "first in the list" when nothing is flagged. A vault edited outside these helpers (the popup views still splice `profile.entries` directly) must still fill *an* address rather than none. `normalizeProfile` never overrules a primary the user already chose, and is idempotent.
- **Matcher.** `suggestFills` fills the group default and reports the siblings as `Suggestion.alternatives` (absent, not empty, in the one-value case) — choosing between them is the user's call, and eventually a resolver's, never a heuristic's. `suggestCaptures` writes over the *default*, never a sibling: capturing a current address over a past one would be silent data loss.

#### `vault/describe.ts` is the privacy boundary — keep it that way

Its own file so the boundary is something you can point at in a diff. The rule for any contextual matching layer added later:

> **Send the questions, never the answers.**

`describeProfile` emits `FactDescriptor`s carrying id, key, label, context, record label and `primary` — and a coarse `shape` (`email`/`date`/`phone`/`number`/`text`/`empty`) instead of the value. A resolver is told the vault holds a fact labelled "NIE Number" in the record "Spanish residency"; it is never told the number. It answers with an **entry id**, `entryById` resolves it against the same profile, and the substitution happens locally in the popup exactly as it does today. **A resolver's reply is a reference, not a value — never accept a value back and fill it**, or a compromised resolver becomes an injection path straight into the user's forms.

`shape` is the one deliberate concession: it leaks a format class and nothing finer, and without it the payload is too weak to map anything. `describe.test.ts` asserts that no saved value appears anywhere in the payload of either `describeProfile` or `describeGroups`; that test is what keeps the claim above true, so keep it passing.

Note this changes nothing about the shipped extension's behaviour: **there is still no `connect-src`, no network call, and the "0 network requests" claim in the store listing holds.** Wiring an actual resolver would break that claim and requires a re-disclosure on both stores — that is a separate, explicit decision.

### The resolver layer — `src/resolver/` (2026-08-03, typecheck + 254 tests + both builds green, NOT browser-verified, NOT wired to any UI)

The contextual-matching seam, with a working on-device implementation behind it. Still zero network: nothing here opens a socket, `connect-src` is still absent, and the "0 network requests" claim holds.

**`types.ts` — the `Resolver` contract.** Out goes a `ResolveRequest` (the form's *questions* + value-free `FactDescriptor`s). Back comes references, by **entry id**, never values. That asymmetry is the whole security model: a resolver can at worst point at the wrong fact the user already saved, so it is not an injection path, and it never learns the answers it helps place. `resolveFills` enforces both halves at runtime rather than trusting them.

**`resolve.ts` — orchestration + validation.** Runs the deterministic matcher first and keeps everything it answers, so `accuracy.test.ts` stays meaningful. Two kinds of field then go to the resolver:
1. **Leftovers** the heuristics declined.
2. **Contested** fields — matched, but the vault holds several values for that key and the matcher just took the default. *"Previous employer" matches the `organization` pattern with total confidence and then fills the current employer, because patterns cannot read tense.* A `Suggestion` with `alternatives` is by definition a question worth asking. This was found by a test, not by inspection.

⚠️ **On a contested field the resolver may only re-point within the group the heuristics chose** — at one of the user's own siblings. It can never overrule *which kind of thing* a field wants. That bound is what lets this run in front of a 100%-accurate corpus without endangering it. Do not loosen it.

Validation drops an answer that names a question we never asked, a fact the profile doesn't hold, a sibling group it wasn't invited to re-point, or a confidence under `RESOLVER_MIN_CONFIDENCE` (0.4). A resolver returning a *value* where an id belongs simply fails to resolve, which is the intended outcome and is tested. Under `RESOLVER_AUTO_CONFIDENCE` (0.85) a fill arrives `needsReview` and the UI must not auto-apply it. A resolver that throws, times out, or is offline degrades to the heuristic result, never to a broken popup.

⚠️ **`buildRequest` is the only place an outbound payload is constructed.** It re-checks `isFillable` (a password field's *label* must never be sent either) and copies the four descriptive properties across **explicitly, field by field** — not a spread-and-delete — so a property added to `FieldMeta` later cannot silently start being transmitted. `currentValue` is deliberately absent from `FieldQuestion`: what the user already typed is as sensitive as the vault and nothing needs it.

**`local.ts` — an on-device resolver, no network, no model.** Word overlap between question and fact, weighing the user's `context` notes and reading **temporal qualifiers** ("previous"/"current") to choose between competing facts. That last part is what schema 2 exists for and what a regex matcher structurally cannot do. It caps itself at `LOCAL_MAX_CONFIDENCE` (0.8) — below the auto threshold on purpose, so every answer it gives is reviewed. `LOCAL_MIN_SCORE` is *tied to* `RESOLVER_MIN_CONFIDENCE` rather than hand-tuned separately; an earlier independent value (0.34) sat in a dead band under the caller's floor (0.4) and emitted answers that were silently discarded. Keep them coupled.

### 2026-07-18 wave — the four remaining gaps

1. **Import/Export (MVP #5).** `vault/transfer.ts` wraps the on-disk `VaultFile` (already-encrypted ciphertext, no plaintext) in a versioned header; `parseBackup` is strict so a malformed file can't clobber a good vault. `storage.ts` gains `exportBackup`/`importBackup`. **Import verifies the passphrase against the backup's own KDF+envelope BEFORE writing** — a wrong passphrase throws `WrongPassphraseError` and leaves the current vault untouched, so restoring can never strand you with an unopenable vault. On success it drops straight into the unlocked vault. UI: a new **Settings** tab (Export + Restore), plus a "Restore from a backup" path on both Setup (fresh machine) and Unlock. Round-trip + strict-parse tests in `transfer.test.ts` (7 tests).
2. **Reset path.** `destroyVault()` is now wired to a two-step "Forgot your passphrase? → Erase everything" confirm on the Unlock screen (`Unlock.tsx` `ResetConfirm`). App routes back to Setup via `onReset`.
3. **Icons.** `public/icons/icon-{16,32,48,128}.png` (green form-card mark, generated with PIL), wired into `manifest.icons` + `action.default_icon`.
4. **Opt-in per-site badge.** Implemented exactly as the settled decision below. `src/sites.ts` owns it: `optional_host_permissions: ['*://*/*']` in the manifest (**NOT** host_permissions — still absent, invariant intact), `chrome.permissions.request` for a single origin from a popup click, then `registerContentScripts({js:['loader.js']})` for that origin only. Background `reconcileSites()` on startup keeps the registration set == (trusted ∩ permissions held); `permissions.onRemoved` tears down a script when the grant is revoked from chrome://settings. UI: a discovery toggle under the fill list (`SiteBadgeToggle.tsx`) + a managed list in Settings.

**Browser-verified 2026-07-18** (Chrome, unpacked from `dist`, Default profile, driven with the terminator UIA automation MCP which *can* click native dialogs):
- Loads with no errors; the icon renders on the card.
- Setup → create vault → add an Email entry → **Export** downloads `formvault-backup-YYYY-MM-DD.json` (693 B). The file is the format below with a real AES-GCM envelope and **zero plaintext** (grepped for the email/labels/keys — none present); it decrypts back to the exact vault with the passphrase and rejects a wrong one.
- **Reset**: Unlock → "Forgot your passphrase?" → "Erase everything" → returns to first-run Setup (storage cleared).
- **Restore** from Setup: file picker → passphrase → lands unlocked with the Email entry intact (full export→erase→restore round-trip).
- **Badge**: on a real `http://localhost` form page, the popup toggle "Always check localhost" fires `permissions.request` → the native "FormVault has requested… Read and change your data on localhost" prompt → Allow. A plain page reload (popup never opened) then shows the badge count, Settings lists the site, Remove tears it all back down and the badge stops appearing on reload.

### ⚠️ Trap found in that browser pass: `permissions.request` destroys the popup

The badge opt-in was originally written so the popup's `trustSite()` did `await chrome.permissions.request(...)` and then registered the content script + wrote storage. **In a real browser the permission prompt closes the popup, tearing down its JS context before the code after the await runs** — so the grant landed but nothing was registered or recorded, and the badge silently never worked. All 105 jsdom tests passed; only the in-browser drive caught it (exactly like the `use_dynamic_url` trap before it).

Fix: the popup only *asks*; the **background service worker owns the outcome**. `sites.ts reconcileSites()` is permission-authoritative — it reads `chrome.permissions.getAll()`, registers a standing script for every held http(s) origin, tears down any of ours whose grant is gone, and caches the list. `background/index.ts` calls it on `onInstalled`/`onStartup`/`permissions.onAdded`/`permissions.onRemoved`. Because it keys off the permissions actually held (not a storage flag the dead popup was supposed to set), it self-heals a grant whose popup died. Never move the register/record step back into the popup's request continuation.

### Phase 2 shape — PDF is "open a file", not "fill the viewer"

Chrome's built-in PDF viewer is a closed plugin a content script can't reach, and reaching it would need the broad host permissions the trust story forbids. So the PDF path is: the user hands us a file, we fill it locally with **pdf-lib**, and they download the filled copy. No new permissions, nothing leaves the device.

- **pdf-lib writes; pdf.js renders.** pdf-lib reads AND writes AcroForm fields and saves (the fill engine); pdf.js is used only in the 2.1 full-page workspace to render pages and locate each field's box for the overlay. The popup keeps a lighter field-list-only path with no pdf.js.
- **2.1 full-page workspace (done 2026-07-18, browser-verified):** `src/pdfview/` is a standalone extension page (`index.html` + `PdfWorkspace.tsx`), opened in a tab from the popup's PDF panel via `chrome.tabs.create` — NOT in the manifest and NOT web-accessible; direct navigation to it works because Chrome serves unpacked pages by path. It reuses the popup's unlocked session (`chrome.storage.session` key, readable by any extension page; shows a locked→Retry state otherwise). It renders each page with pdf.js and draws a green overlay box (with the value) over every field it will fill — geometry via `viewport.convertToViewportPoint` on the field's annotation rect (v6 dropped `convertToViewportRectangle`). pdf.js + its module worker (imported `?worker`, run from the extension origin) load fine under `script-src 'self'` — verified live. pdf.js and pdf-lib are page-only chunks; the popup startup is untouched.
- `src/pdf/parse.ts` maps each AcroForm field to a `FieldMeta` (name = field name, label = the `TU` tooltip, inputType = text/select/checkbox) so the whole matcher applies unchanged. Government forms with cryptic names (`f1_01[0]`) match poorly unless they carry tooltips — acceptable, documented in the UI copy.
- `src/pdf/fill.ts` writes text + dropdown values, regenerates appearances (Helvetica, no fontkit needed), and returns bytes. A dropdown value matching no option is reported failed, not force-set — wrong-country is worse than blank.
- **pdf-lib (~190 KB gzip) is lazy-loaded.** `PdfPanel` static-imports only the tiny `src/pdf/errors.ts`; `parse.ts`/`fill.ts` come in via `import()` when a PDF is actually opened, so normal popup startup stays ~15 KB gzip. Error classes live in their own pdf-lib-free module precisely so the `instanceof` checks don't drag the library into the startup chunk. Verified in-browser that the dynamic chunk loads under the `script-src 'self'` CSP. Regenerate the test fixture with `node scripts/make-sample-pdf.mjs`.

### Settled decision: the badge is opt-in per site

Core Features #3 wants a badge count when fillable fields are detected. That requires a standing content script on every page — i.e. `<all_urls>` host permissions, the install-time "read and change all your data on all websites" warning, and the loss of the trust story that Distribution Notes calls the core growth hook.

The scanner is currently injected per-click under `activeTab`, so **the badge only appears after the click it exists to invite**. The code in `background/index.ts` works; it just can't fire at a useful time. It is not dead code, but it is not the feature either.

**Resolved 2026-07-17 by the operator: option 3, optional per-site permissions.** Default stays `activeTab` with no host permissions and a clean install prompt. The popup grows an "always check this site" control that calls `chrome.permissions.request` for that one origin; granted origins get a standing registered content script (`chrome.scripting.registerContentScripts`) that can drive the badge. Users buy the badge one domain at a time, with the permission cost visible at the moment they choose it.

This preserves the invariant in Conventions below: no `host_permissions` in the manifest, ever. `optional_host_permissions` is how the per-site grant is declared, and a revoked origin must tear its registered script back down.

### Known gaps (deliberate, not oversights)

- ~~**No reset path.**~~ **Done 2026-07-18** — two-step erase on the Unlock screen (`Unlock.tsx`).
- ~~**No icons in the manifest.**~~ **Done 2026-07-18** — `public/icons/*`, all four sizes.
- ~~**No import/export**~~ **Done 2026-07-18** — see the "2026-07-18 wave" section above.
- ~~**No profile switcher**~~ **Done 2026-07-18, browser-verified** — `ProfileBar` above the tabs (switch/add/rename/delete), pure helpers + 7 tests in `schema.ts`/`schema.test.ts`. Delete is guarded (never zero profiles; removing the active one repoints to a survivor). With all four MVP-scope UI gaps closed, the next real work is Phase 2 (PDF).
- **Auto-lock is absolute, not idle.** 15 minutes from unlock, so a long form can lock mid-fill. `vault/session.ts`. The UI states this honestly; changing it to refresh-on-use is a judgement call, not a bug fix.
- ~~**Nothing has been verified in a real browser.**~~ **Browser-verified 2026-07-17** against `fixtures/sample-form.html` in Chrome. Scan/match/fill work end to end across all five naming conventions; the password-named-"email" trap, disabled, readonly, hidden, and the `dependents` lookalike are all correctly skipped; vault persistence + unlock round-trip confirmed. This run caught and fixed a real bug (see below). Event dispatch on fill is covered by `scanner.test.ts` and behaves identically in jsdom, so it needs no separate browser check; `checkVisibility` was the true jsdom gap and it now passes in a real engine.

### Capture from a page — DONE (2026-07-17, browser-verified)

The inverse of Fill: read the values already typed into a form and offer to remember them, so the vault seeds itself instead of every value being hand-entered first. Shipped as a third popup tab, **"Save from page"** (`popup/views/CapturePanel.tsx`), backed by `suggestCaptures()` in `matcher/match.ts`. It reuses `scanActiveTab` and the scanner's existing `currentValue`, so **no content-script change was needed**.

Design decisions worth keeping:
- Only captures fields it can *name*: a known taxonomy key, or an existing custom entry's label. It deliberately does **not** invent brand-new custom fields from unrecognized inputs — that would sweep up search boxes and one-off values into a personal-data store. Seeding new custom fields stays a manual "My vault" action.
- `isFillable` guard at the top of `suggestCaptures` (defence in depth): a password field labelled like a custom entry must never have its value stored, even though the scanner already drops password fields upstream.
- Same sacred review step as Fill. Writing lands in the vault (via App's single `commit` path), overwrites are shown as `replaces "<old>"`, nothing is silent.
- Suggestions dedupe by target key, keeping the highest-confidence field when two map to the same key.

Verified in Chrome end to end: new captures (phone/city/postal not previously in the vault) persisted and then filled back; an Update overwrote an existing email; an unchanged value was correctly skipped. Native `<select>` autofill was also confirmed live (saved "Spain" → selected the `ES` option by visible text; `scanner.ts` `matchOption`).

### Custom (ARIA) dropdowns — done 2026-07-18, browser-verified

Beyond native `input/select/textarea`, the scanner now also detects ARIA comboboxes — `[role="combobox"]` and `[aria-haspopup="listbox"]` (React-Select, MUI, Headless UI, any spec-following custom dropdown), including an `<input role=combobox>` (marked combobox so it isn't value-set). They carry `inputType: 'combobox'` and match on label/aria-label/name like anything else.

A combobox has no settable value — the widget owns its state — so `fillCombobox` drives the real interaction: open the trigger, wait (polled, ~600ms) for the `[role="option"]` list (found via `aria-controls`/`aria-owns`, else document-wide), and click the option whose text matches. An editable combobox also gets the value typed first, which filters the list and stands as a free-text answer if there's no fixed option. No match → reported failed, never force-set. This makes FILL async: `fill()` returns a Promise only when a combobox is in the batch (native-only stays sync so nothing else changed), and the message handler returns `true` to keep the channel open.

Traps: dispatch synthetic clicks with `new MouseEvent(type, {bubbles, cancelable})` — do NOT pass `view: window` (jsdom rejects it and it's unnecessary). Limits: only ARIA-compliant widgets; a fully div-based dropdown with no roles is invisible to this. Browser-verified against `fixtures/combobox.html` (a real vanilla-JS ARIA combobox): the Spain option was selected and the widget's own onSelect fired.

### Phase 5 — Firefox port (build validated 2026-07-18; **interactively verified 2026-07-19, one real bug found + fixed**)

**2026-07-19 clean-session smoke test (Firefox 152.0.6, fresh `web-ext run` profile, driven with terminator UIA).** Popup boots, vault create/unlock/CRUD + PBKDF2/AES-GCM round-trip, and the **content-script scan pipeline all work in Firefox** — the FormVault toolbar badge lit up "26" on `fixtures/sample-form.html`, which the background only sets after the injected scanner reports its field count, so it proves the whole chain (`executeScript` → `/loader.js` → the loader's dynamic `import('scanner.js')` in a Firefox content-script sandbox → DOM scan → message back). **The feared dynamic-`import()`-in-a-content-script limitation is NOT a problem in modern Firefox** — it works.

⚠️ **The real Firefox bug (now fixed): `executeScript({files})` resolves a bare path against the CALLING DOCUMENT, not the extension root.** `popup/tab.ts` injected `files: ['loader.js']`. Chrome resolves that to `/loader.js` (root); Firefox resolved it to `src/popup/loader.js` (relative to the popup at `src/popup/`), which doesn't exist — so `executeScript` failed with **"Unable to load script: moz-extension://…/src/popup/loader.js"** *before* the scanner was ever injected, the 12 send-retries in `scanActiveTab` exhausted, and every page showed the generic "FormVault can't read this page." All 184 jsdom tests passed; only the in-browser drive caught it (same shape as the old `use_dynamic_url` and popup-teardown traps). **Fix: root-absolute path `files: ['/loader.js']`, which forces extension-root resolution in both browsers.** `sites.ts` `registerContentScripts({ js: ['loader.js'] })` does NOT have this bug — content-script `js` paths resolve against the extension root regardless of caller — so it was left unchanged. **Chrome re-smoke (2026-07-19, fresh dev-mode profile, `dist` loaded unpacked): PASS, the leading slash is a no-op in Chrome** — the badge lit "26" on sample-form.html and the Fill tab showed "Your vault is empty" (i.e. the scan succeeded, it just had nothing to match), not "can't read this page." So `/loader.js` injects correctly in both browsers.

`npm run build:firefox` builds Chrome (`dist/`) then runs `scripts/build-firefox.mjs` to emit `dist-firefox/`. The only real difference is the background: Chrome uses a service worker, Firefox MV3 uses a **module event page** (`background: { scripts: ['service-worker-loader.js'], type: 'module' }`) pointing at the same built crxjs loader. The transform also adds `browser_specific_settings.gecko` (id `formvault@formvault.app`, `strict_min_version: 128.0`, and `data_collection_permissions: { required: ['none'] }` — FormVault collects nothing), drops `minimum_chrome_version`, and strips the Chrome-only `use_dynamic_url` (its `false` default is what loader.js needs anyway).

- **Validated:** `web-ext lint` → **0 errors** (warnings are the expected `import()`/innerHTML notices from bundled libs + our loader). `web-ext run` **installs it as a temporary add-on with no load errors** — the module event-page background loads clean.
- **API layer confirmed compatible:** per MDN, in MV3 Firefox's `chrome.*` returns **promises** on async methods ("Firefox and Safari have full support"), so the codebase's `await chrome.*` works unchanged — no webextension-polyfill needed.
- **⚠️ Not yet interactively verified:** the popup fill flow and specifically the **`loader.js` dynamic-import in a Firefox content script** (the one Firefox-specific runtime unknown). This couldn't be automated safely here because the operator's personal Firefox was open and terminator can't reliably isolate the `web-ext` test instance from it — driving the wrong Firefox is a privacy risk. Next: a clean-session `web-ext run` smoke test — open the popup, create/unlock a vault, and fill `fixtures/sample-form.html` + `fixtures/combobox.html`. If the loader path fails in Firefox, the fix is to fall back to a declared/inlined content script for the FF build rather than the executeScript+dynamic-import trick.

Store-submission assets: `PRIVACY.md` (repo root) and `store/listing.md` (Chrome Web Store + AMO copy, permission justifications). The "0 network requests" hook is literally true and CSP-enforced — keep it that way.

### Conventions
- Never `import` anything that opens a socket. The no-network claim is enforced by the CSP in `manifest.config.ts` (no `connect-src`) — keep it that way.
- The derived key lives only in `chrome.storage.session` (memory-backed, TRUSTED_CONTEXTS only, never readable by content scripts). Never write a key or plaintext to `chrome.storage.local`.
- Content scripts never see vault data except the single value being filled into a single field, at the moment of filling.
- `type="password"` fields are hard-skipped in the scanner. Not a password manager (see Non-Goals).
- No standing content script and no `host_permissions`. The scanner is injected per-click under `activeTab`. Preserving that is worth real inconvenience — it's most of the trust story.

### Traps worth knowing before you touch the build
- **`web_accessible_resources` must keep `use_dynamic_url: false`.** With it `true` (which crxjs/Vite-family tooling likes to set by default), Chrome serves `scanner.js` only at a rotating dynamic URL, but `chrome.runtime.getURL('scanner.js')` returns the *static* URL — which is then blocked. `loader.js`'s `import()` rejects, the scanner never registers, and the popup shows the generic "can't read this page" (the `catch` in `popup/tab.ts` swallows the real cause). Passes all 90 jsdom tests, fails in every real browser. Found and fixed during the 2026-07-17 browser test. See https://issues.chromium.org/issues/40245983.
- **`executeScript({files})` paths must be root-absolute (`'/loader.js'`, not `'loader.js'`) for Firefox.** Chrome resolves a bare `files` path against the extension root; Firefox resolves it against the *calling document's* URL, so from the popup at `src/popup/` a bare `'loader.js'` became `src/popup/loader.js` → "Unable to load script" → scanner never injected → "FormVault can't read this page." The leading slash forces root resolution in both. Found and fixed in the 2026-07-19 Firefox smoke test. (Only affects `scripting.executeScript` `files`; `registerContentScripts` `js` paths are already root-relative everywhere, so `sites.ts` is fine.)
- **A rename must never change what `parseBackup` accepts.** The FormVault → Quillfill rename moved `BACKUP_FORMAT` to `'quillfill-backup'`, and `parseBackup` compared against it with strict equality — so every backup exported by the live v0.1.0 would have been rejected with "This isn't a Quillfill backup file." On the one path this repo documents as data-loss critical, telling a user their own backup is not a backup. `ACCEPTED_BACKUP_FORMATS` now lists every string the tool has ever written and `parseBackup` reads them all, while `serializeBackup` still writes only the current one. **Never remove an entry from that list**; add to it if the product is renamed again. A rename is cosmetic, a file format is a promise. Covered by "a rename must never orphan a backup" in `transfer.test.ts`, including that a foreign marker is still refused and the version ceiling still applies to old-format files.
- **`public/loader.js` is not compiled, on purpose.** `executeScript({files})` injects a *classic* script, so it cannot contain a static `import` — but `scanner.js` has one, because it shares `matcher/` with the popup and Rollup splits that into a chunk. `loader.js` bridges the gap with a dynamic `import()`, which classic scripts do allow. It can't live in `src/` because Vite would wrap that `import()` in `__vitePreload`, which references `import.meta` — a syntax error in a classic script, so the file wouldn't parse. `build.modulePreload: false` does not prevent this. If you move it into `src/`, the extension breaks silently and no unit test will notice: check `dist/loader.js` by eye.
- **The scanner loads async**, so it isn't listening when `executeScript` resolves. `popup/tab.ts` retries its first message; don't "simplify" that away.
- **Don't use `offsetParent === null` as a visibility test.** It's also null for `position: fixed`, which would skip every field in a fixed modal or sidebar. `isVisible()` uses `checkVisibility()`.
- Vitest must stay on a major that peers the installed Vite (4.x for Vite 8), or `vite.config.ts` fails to typecheck on two incompatible copies of Vite's `Plugin` type.

### Testing
`npm test` covers three levels: crypto round-trip (data-loss critical path), matcher inference by naming convention, and the scanner driven against `fixtures/sample-form.html` end to end. jsdom has no layout, so `isVisible()` is the one thing the suite cannot exercise — verify it in a browser.
