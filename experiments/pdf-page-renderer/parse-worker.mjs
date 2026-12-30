/* global self */
// Safe-code diagnostics only; never forward raw parser/source strings.
for (const method of ['warn', 'error', 'log']) {
  const original = console[method].bind(console);
  console[method] = (...args) => {
    if (method !== 'log' || String(args[0]).startsWith('Warning:')) {
      self.postMessage({ ownedPdfProof: 'warning', role: 'parser' });
      return;
    }
    original(...args);
  };
}
await import(/* @vite-ignore */ new URL('/pdfjs/build/pdf.worker.mjs', self.location.origin).href);

self.postMessage({ ownedPdfProof: 'booted', role: 'parser' });
