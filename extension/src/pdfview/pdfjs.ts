import * as pdfjs from 'pdfjs-dist'
// ?worker gives a same-origin module-Worker constructor. pdf.js does its parsing
// off the main thread through it; loading the worker from the extension origin is
// allowed under script-src 'self' (no external fetch, no eval). Verified live.
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker'

pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker()

export { pdfjs }
export type PdfPage = Awaited<ReturnType<Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>['getPage']>>
