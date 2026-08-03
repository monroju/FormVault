# Quillfill

Fill any form once. Never type your own address again.

A browser extension that spots the fields on a form and fills them from your own saved details. Your data is
encrypted on your own machine with your own passphrase. There is no account, no sync, and no server.

## Why you can trust it

- **It cannot phone home.** The extension's content security policy declares no `connect-src`, so its pages are
  incapable of opening a network connection. Nothing in the code imports an analytics SDK, because nothing in
  the code can talk to one.
- **Encrypted at rest.** Your vault is sealed with AES-GCM-256 under a key stretched from your passphrase with
  PBKDF2-SHA256 at 600,000 iterations. The key exists only in memory while unlocked, and never touches disk.
- **No standing access to your browsing.** There is no `host_permissions` entry and no always-on content
  script. The scanner is injected into one tab, when you click the toolbar icon, under `activeTab`.
- **It never submits anything.** It fills fields. Reviewing and submitting stays your job, by design.
- **Read the source.** All of the above is checkable in an afternoon. That's the point.

There is no recovery path if you forget your passphrase. That is not an oversight — a recovery path is a copy
of your data somewhere you don't control.

## Status

| Phase | | |
|---|---|---|
| 0 | Scaffold, encrypted storage | done |
| 1 | HTML field detection, vault CRUD, fill | done |
| 2 | PDF forms via pdf.js | not started |
| 3 | Profiles, import/export | schema ready, no UI |
| 4 | Matcher accuracy pass | not started |
| 5 | Firefox port, store listing | not started |

## Develop

```bash
cd extension
npm install
npm run dev     # then load extension/dist as an unpacked extension
```

Load it via `chrome://extensions` → enable Developer mode → **Load unpacked** → pick `extension/dist`.

```bash
npm test        # matcher + crypto round-trip
npm run build   # typecheck + production bundle
```

Try it against `fixtures/sample-form.html`, which collects the field-naming conventions real forms use,
including several that must *not* be filled.

## Layout

```
extension/src/
  vault/           encryption, schema, storage, session key
  matcher/         DOM-agnostic field inference + vault pairing
  content-scripts/ injected scanner: find fields, fill fields
  background/      service worker: badge, auto-lock
  popup/           Preact UI
fixtures/          test forms
```

`matcher/` deliberately knows nothing about the DOM: it takes a `FieldMeta` and returns a match. The Phase 2
PDF path builds `FieldMeta` out of AcroForm field names and reuses it unchanged.

## License

MIT.
