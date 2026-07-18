// vitest/config re-exports Vite's defineConfig with the `test` block typed.
import { defineConfig } from 'vitest/config'
import preact from '@preact/preset-vite'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config'

export default defineConfig({
  plugins: [preact(), crx({ manifest })],
  build: {
    target: 'esnext',
    rollupOptions: {
      input: {
        // Injected programmatically rather than declared in the manifest, so it
        // needs to be its own entry point. Its classic-script loader is
        // public/loader.js, which is deliberately not built.
        scanner: 'src/content-scripts/scanner.ts',
        // Standalone extension page (the full PDF workspace). Not in the
        // manifest — opened in a tab via chrome.runtime.getURL / tabs.create.
        pdfview: 'src/pdfview/index.html',
      },
      output: {
        // public/loader.js hardcodes this filename in a getURL call.
        entryFileNames: (chunk) =>
          chunk.name === 'scanner' ? 'scanner.js' : 'assets/[name]-[hash].js',
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
