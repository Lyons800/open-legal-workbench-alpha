import { isPageTextBinding } from './visual-text-layer.mjs';
/* global document, window, requestAnimationFrame */
import { CandidateEngineRenderer } from './engine-renderer.mjs';

const { parentOrigin } = await import(/* @vite-ignore */ '/realm-config.mjs');
let admittedIdentity = null;
const renderer = new CandidateEngineRenderer(document.querySelector('#page'), (code) => {
  if (!admittedIdentity) return;
  window.parent.postMessage({ type: 'realm-fault', ...admittedIdentity, code }, parentOrigin);
});
let admitted = false;
let rafProgress = 0;
const observeFrame = () => {
  rafProgress++;
  if (rafProgress < 2) requestAnimationFrame(observeFrame);
};
requestAnimationFrame(observeFrame);
const keys = [
  'annotations',
  'generation',
  'original',
  'ownerKey',
  'pageNumber',
  'scale',
  'sha256',
  'type',
];
window.addEventListener('message', async (event) => {
  if (event.origin !== parentOrigin || event.source !== window.parent || admitted) return;
  const value = event.data;
  if (
    !value ||
    typeof value !== 'object' ||
    (Object.keys(value).sort().join() !== keys.join() &&
      (!isPageTextBinding(value.pageText) ||
        Object.keys(value)
          .filter((key) => key !== 'pageText')
          .sort()
          .join() !== keys.join())) ||
    value.type !== 'render-owned-original' ||
    !(value.original instanceof ArrayBuffer) ||
    typeof value.generation !== 'string' ||
    value.generation.length > 100 ||
    !/^[a-f0-9]{64}$/.test(value.sha256)
  )
    return;
  admitted = true;
  admittedIdentity = { generation: value.generation, sha256: value.sha256 };
  try {
    const result = await renderer.show({
      ...value,
      original: new Uint8Array(value.original),
      onVisualSelection: (selection) =>
        window.parent.postMessage(
          {
            type: 'owned-pdf-visual-selection',
            generation: value.generation,
            sha256: value.sha256,
            pageNumber: value.pageNumber,
            selection,
          },
          parentOrigin,
        ),
    });
    // Only closed scalar metadata leaves this realm. No engine, document, fonts, ports or bytes.
    window.parent.postMessage(
      {
        type: 'render-result',
        state: 'ready',
        generation: value.generation,
        sha256: value.sha256,
        version: result.version,
        pageNumber: result.pageNumber,
        pageCount: result.pageCount,
        width: result.width,
        height: result.height,
        frames: result.frames,
        realmFonts: document.fonts.size,
        acroFormStaticOnly: result.acroFormStaticOnly,
      },
      parentOrigin,
    );
  } catch {
    let code = renderer.diagnostics.at(-1)?.code ?? 'RENDER_REFUSED';
    if (code === 'RENDER_TIMEOUT' && rafProgress === 0) code = 'RENDER_TIMEOUT_NO_RAF';
    window.parent.postMessage(
      {
        type: 'render-result',
        state: 'refused',
        generation: value.generation,
        sha256: value.sha256,
        code: /^[A-Z_]{1,64}$/.test(code) ? code : 'RENDER_REFUSED',
      },
      parentOrigin,
    );
  }
});
window.parent.postMessage({ type: 'realm-ready' }, parentOrigin);
