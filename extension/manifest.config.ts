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
  name: 'Quillfill',
  version: pkg.version,
  description: pkg.description,
  minimum_chrome_version: '116',
  permissions: ['storage', 'activeTab', 'scripting', 'alarms'],
  // NOT host_permissions. These are OPTIONAL — nothing is granted at install, the
  // install prompt stays clean, and the pattern only widens when the user opts a
  // specific site into the badge (chrome.permissions.request narrows the actual
  // grant to that one origin). See sites.ts and CLAUDE.md. Never promote any of
  // this to a static host_permissions entry.
  optional_host_permissions: ['*://*/*'],
  icons: {
    16: 'icons/icon-16.png',
    32: 'icons/icon-32.png',
    48: 'icons/icon-48.png',
    128: 'icons/icon-128.png',
  },
  action: {
    default_popup: 'src/popup/index.html',
    default_title: 'Quillfill',
    default_icon: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png',
      128: 'icons/icon-128.png',
    },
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
  // use_dynamic_url MUST stay false. When true, Chrome serves the resource only
  // at a rotating dynamic URL, but chrome.runtime.getURL() still returns the
  // STATIC url — so loader.js's `import(getURL('scanner.js'))` loads the blocked
  // static url, the import rejects, the scanner never registers, and the popup
  // shows "can't read this page". This passes every jsdom test and fails in every
  // real browser. See https://issues.chromium.org/issues/40245983. The cost of
  // false: a site can probe the fixed chrome-extension://<id>/scanner.js URL to
  // detect Quillfill. That fingerprinting surface is acceptable; a broken core
  // feature is not. If a dynamic URL is ever wanted back, loader.js must obtain
  // the *dynamic* url (not via getURL) first.
  web_accessible_resources: [
    {
      resources: ['scanner.js', 'assets/*.js'],
      matches: ['<all_urls>'],
      use_dynamic_url: false,
    },
  ],
})
