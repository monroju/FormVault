// The thing chrome.scripting.executeScript actually injects.
//
// executeScript({files}) injects a *classic* script, which cannot carry the
// static `import` that Rollup leaves at the top of scanner.js (the matcher is
// shared with the popup, so it gets split into a chunk). A dynamic import() is
// legal in a classic script, so this is the shim between the two.
//
// It lives in public/ and NOT in src/ on purpose: anything Vite compiles gets
// its dynamic imports wrapped in __vitePreload, which references import.meta —
// a syntax error in a classic script, so the file would fail to parse before
// running a line. public/ is copied to dist verbatim, which is the whole point.
// Keep it plain ES5-ish JS with no imports and no build-time anything.
//
// The scanner loads asynchronously, so it is not listening the moment
// executeScript resolves. popup/tab.ts retries its first message to cover that.
import(chrome.runtime.getURL('scanner.js'))
