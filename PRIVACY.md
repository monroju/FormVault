# Quillfill Privacy Policy

_Last updated: 2026-07-18_

Quillfill is built around one promise: **your data never leaves your device.**
This policy describes exactly what that means. It is deliberately short, because
there is deliberately little to say.

## What Quillfill stores

Quillfill keeps a "vault" of field values you choose to save — things like your
name, address, email, phone, and any custom fields you add. This vault lives on
your own computer, inside your browser's local extension storage.

The vault is **encrypted at rest** with a key derived from a passphrase you set.
The encryption is AES‑GCM‑256 with a key stretched from your passphrase using
PBKDF2‑SHA256 (600,000 iterations). The passphrase and the derived key are never
written to disk; the key exists only in memory while the vault is unlocked, and
the vault locks itself automatically.

If you forget your passphrase, no one — including the developers — can recover
your vault. There is no backdoor and no account.

## What Quillfill sends over the network

**Nothing.** Quillfill makes no network requests that carry your data, ever. It
has no server, no account, no analytics, and no telemetry. It bundles no
tracking SDKs.

This is enforced technically, not just promised: the extension's Content
Security Policy contains no `connect-src` directive, so the extension's own
pages cannot open a network connection of any kind. You can verify this yourself
in the open source code and in your browser's developer tools.

## What Quillfill reads

- **Only when you click it.** By default Quillfill reads a web page only after
  you open the popup and act on it (the browser's `activeTab` permission), and
  only the page you are looking at. It has no standing access to your browsing.
- **Optional per‑site badge.** You may grant Quillfill ongoing access to a
  specific site so it can show a badge when that site has fillable fields. This
  is opt‑in, one site at a time, and you can revoke it at any time. Quillfill
  never requests access to all sites.
- **PDF files you choose.** When you fill a PDF, you pick the file yourself; it
  is read and filled entirely on your device and you download the filled copy.
  The file is never uploaded.

## What Quillfill fills

Quillfill only ever writes a value into a form field when you ask it to, after
showing you the value and where it will go. It never submits or sends a form for
you — reviewing and submitting stays your job.

## Data you export

You can export an encrypted backup of your vault to a file. That file is the same
encrypted data that lives on your device; it contains no readable personal
information without your passphrase. Where you keep that file is up to you.

## Changes

If this policy ever changes, the updated version will be published in the
extension's source repository with a new date above.

## Contact

Questions: open an issue on the source repository.
