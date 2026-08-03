// Produces dist-firefox/ from the Chrome build in dist/. Run after `vite build`
// (npm run build:firefox does both). The only real difference is the background:
// Chrome uses a service worker, Firefox MV3 uses a module event page pointing at
// the very same built loader. Everything else — popup, pdfview page, injected
// scanner, web-accessible resources — is identical bytes.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const SRC = 'dist'
const OUT = 'dist-firefox'

rmSync(OUT, { recursive: true, force: true })
cpSync(SRC, OUT, { recursive: true })

const manifest = JSON.parse(readFileSync(`${OUT}/manifest.json`, 'utf8'))

// Chrome-only key; Firefox warns on it.
delete manifest.minimum_chrome_version

// Firefox MV3 runs the background as a (non-persistent) event page, not a service
// worker. It's still an ES module and loads the same crxjs loader chunk.
manifest.background = { scripts: ['service-worker-loader.js'], type: 'module' }

// Firefox needs an explicit add-on id, and pins a floor with the APIs we use
// (scripting.registerContentScripts, storage.session, optional_host_permissions).
manifest.browser_specific_settings = {
  gecko: {
    // GUID is PERMANENT and must stay formvault@formvault.app: the AMO add-on
    // was first submitted under it (2026-07-20, in review). Changing it would
    // orphan that add-on and create an unrelated new one. The rename is the
    // display name (from `name`), not the GUID — an AMO GUID can never change.
    id: 'formvault@formvault.app',
    strict_min_version: '128.0',
    // Firefox now requires an explicit data-collection declaration. Quillfill
    // genuinely collects and transmits nothing — the whole point — so "none".
    data_collection_permissions: { required: ['none'] },
  },
}

// use_dynamic_url is a Chrome concept; drop it so Firefox doesn't warn. The
// default (a static, web-accessible URL) is exactly what loader.js needs anyway.
for (const entry of manifest.web_accessible_resources ?? []) delete entry.use_dynamic_url

writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2))
console.log('wrote dist-firefox/ (Firefox MV3, module event-page background)')
