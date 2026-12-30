/* global self, fetch, WebAssembly */
// Compilation/CSP only, not image/ICC decoder acceptance.
self.onmessage = async () => {
  let apiBlocked = false;
  try {
    await fetch('/api/proof-must-never-reach-server');
  } catch {
    apiBlocked = true;
  }
  try {
    for (const name of ['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm']) {
      const bytes = await fetch('/pdfjs/wasm/' + name).then((response) => response.arrayBuffer());
      await WebAssembly.compile(bytes);
    }
    self.postMessage({ compiled: 3, apiBlocked });
  } catch {
    self.postMessage({ compiled: 0, apiBlocked, refused: true });
  }
};
