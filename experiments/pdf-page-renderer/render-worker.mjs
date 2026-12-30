/* global self */
// No viewer, scripting sandbox or annotation-layer code is imported.
for (const method of ['warn', 'error', 'log']) {
  const original = console[method].bind(console);
  console[method] = (...args) => {
    if (method !== 'log' || String(args[0]).startsWith('Warning:')) {
      self.postMessage({ ownedPdfProof: 'warning', role: 'renderer' });
      return;
    }
    original(...args);
  };
}
await import(
  /* @vite-ignore */ new URL('/pdfjs/build/pdf.renderer.mjs', self.location.origin).href
);

self.postMessage({ ownedPdfProof: 'booted', role: 'renderer' });
