# CLAUDE.md — FormVault: Local PDF Form Auto-Fill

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
- **Phase 2 — not started.** PDF/pdf.js AcroForm detection. `src/matcher/infer.ts` is deliberately DOM-agnostic (`FieldMeta` in, `Match` out) so the PDF path reuses it verbatim.

### Conventions
- Never `import` anything that opens a socket. The no-network claim is enforced by the CSP in `manifest.config.ts` (no `connect-src`) — keep it that way.
- The derived key lives only in `chrome.storage.session` (memory-backed, TRUSTED_CONTEXTS only, never readable by content scripts). Never write a key or plaintext to `chrome.storage.local`.
- Content scripts never see vault data except the single value being filled into a single field, at the moment of filling.
- `type="password"` fields are hard-skipped in the scanner. Not a password manager (see Non-Goals).
- No standing content script and no `host_permissions`. The scanner is injected per-click under `activeTab`. Preserving that is worth real inconvenience — it's most of the trust story.

### Traps worth knowing before you touch the build
- **`public/loader.js` is not compiled, on purpose.** `executeScript({files})` injects a *classic* script, so it cannot contain a static `import` — but `scanner.js` has one, because it shares `matcher/` with the popup and Rollup splits that into a chunk. `loader.js` bridges the gap with a dynamic `import()`, which classic scripts do allow. It can't live in `src/` because Vite would wrap that `import()` in `__vitePreload`, which references `import.meta` — a syntax error in a classic script, so the file wouldn't parse. `build.modulePreload: false` does not prevent this. If you move it into `src/`, the extension breaks silently and no unit test will notice: check `dist/loader.js` by eye.
- **The scanner loads async**, so it isn't listening when `executeScript` resolves. `popup/tab.ts` retries its first message; don't "simplify" that away.
- **Don't use `offsetParent === null` as a visibility test.** It's also null for `position: fixed`, which would skip every field in a fixed modal or sidebar. `isVisible()` uses `checkVisibility()`.
- Vitest must stay on a major that peers the installed Vite (4.x for Vite 8), or `vite.config.ts` fails to typecheck on two incompatible copies of Vite's `Plugin` type.

### Testing
`npm test` covers three levels: crypto round-trip (data-loss critical path), matcher inference by naming convention, and the scanner driven against `fixtures/sample-form.html` end to end. jsdom has no layout, so `isVisible()` is the one thing the suite cannot exercise — verify it in a browser.
