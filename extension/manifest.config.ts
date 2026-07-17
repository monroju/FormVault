import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json'

// Permission budget is deliberately tiny — every entry here has to be defensible
// in the Chrome Web Store listing. See "Distribution Notes" in CLAUDE.md.
//
//   storage    -> the encrypted vault (local) + the session-only derived key
//   activeTab  -> granted on popup click; lets the popup talk to the tab the user
//                 is looking at, without a standing <all_urls> host permission
//   scripting  -> inject the scanner on demand into the active tab
//   alarms     -> auto-lock timer
//
// Note there is NO "tabs" permission and no host_permissions. The content script
// is not statically declared; it is injected per-click via chrome.scripting.
export default defineManifest({
  manifest_version: 3,
  name: 'FormVault',
  version: pkg.version,
  description: pkg.description,
  minimum_chrome_version: '116',
  permissions: ['storage', 'activeTab', 'scripting', 'alarms'],
  action: {
    default_popup: 'src/popup/index.html',
    default_title: 'FormVault',
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  // No connect-src directive: the extension pages cannot open a network
  // connection of any kind. This is the technical backing for the
  // "Verify: 0 network requests" claim. Do not add one.
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'self'",
  },
  // The injected loader dynamic-imports scanner.js, and a page can only load an
  // extension resource that is declared web-accessible. This grants no access to
  // the page — it just makes our own code fetchable from a page context.
  //
  // use_dynamic_url gives the resource a rotating URL, so a site can't probe a
  // fixed extension URL to fingerprint FormVault users.
  web_accessible_resources: [
    {
      resources: ['scanner.js', 'assets/*.js'],
      matches: ['<all_urls>'],
      use_dynamic_url: true,
    },
  ],
})
