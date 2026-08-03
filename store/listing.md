# Store listing copy — Quillfill

Draft copy for the Chrome Web Store and Firefox Add-ons (AMO) listings. Keep it
honest and privacy-first; the "0 network requests" claim is the growth hook and
must stay literally true (enforced by the CSP — see PRIVACY.md).

## Name

Quillfill — fill any form, locally

## Summary (one line)

Fill any form once. Never type your name, address, or details again — encrypted,
on‑device, zero network.

## Short description (≤132 chars, for cards)

Autofill web forms and PDFs from your own encrypted vault. Everything stays on
your device. No account, no cloud, no tracking.

## Full description

Quillfill fills the boring parts of any form — your name, address, email, phone,
and whatever custom fields you add — from a vault that lives only on your
computer.

**Private by design**
- Your vault is encrypted on your device (AES‑GCM‑256, key stretched from a
  passphrase you set). Nothing is uploaded.
- **Zero network requests.** No server, no account, no analytics, no tracking
  SDKs — enforced by the extension's own security policy, not just promised. The
  code is open source so you can check.
- Quillfill reads a page only when you open it and click. No standing access to
  your browsing unless you opt a single site in yourself.

**Fills what other tools skip**
- Standard HTML forms, matched by field name, label, and autocomplete — across
  naming conventions and languages.
- Custom JavaScript dropdowns (React‑Select, MUI, and other ARIA comboboxes),
  not just native selects.
- **PDF forms**: open a PDF, see each field it can fill boxed on the page, and
  download a filled copy — all on your device.

**Yours to control**
- Multiple profiles (Personal, Work, a family member's details).
- One‑click review before anything is filled. Quillfill never submits a form.
- Encrypted backup you can export and restore. There's no account to recover
  from, so keep a backup somewhere safe.

Quillfill is not a password manager and never stores passwords.

## Permissions — why each is needed

| Permission | Why |
| --- | --- |
| `storage` | Hold the encrypted vault (local) and the in‑memory unlock key. |
| `activeTab` | Read and fill the page you're on, only when you click — no standing access. |
| `scripting` | Inject the field scanner into the active tab on demand. |
| `alarms` | Auto‑lock the vault after inactivity. |
| Optional host access (per site) | Only if you opt a specific site into the "always check this site" badge. Requested one origin at a time, revocable. |

No `host_permissions` are requested at install. The install prompt is clean.

## Category

Productivity / Tools

## Notes for reviewers

- No remote code, no eval, no external network. CSP has no `connect-src`.
- The bundled `pdf-lib` (PDF fill) and `pdf.js` (PDF preview) run entirely
  locally; they are lazy‑loaded and never fetch anything.
- Source: https://github.com/monroju/FormVault (public). Privacy policy: https://github.com/monroju/FormVault/blob/master/PRIVACY.md
