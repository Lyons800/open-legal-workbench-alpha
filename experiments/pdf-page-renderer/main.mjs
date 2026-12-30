/* global document, fetch, window, AbortController, crypto */
import { CandidatePageRenderer } from './renderer.mjs';

const host = document.querySelector('#page');
const { realmOrigin } = await fetch('/fixtures/proof-config.json').then((response) =>
  response.json(),
);
const renderer = new CandidatePageRenderer(host, realmOrigin);
let ownerRevision = 1;
let owner = 'owned-proof-owner:1';
let requestId = 0;
let pending = null;
const cases = await fetch('/fixtures/manifest.json').then((response) => response.json());
window.pdfRendererProof = {
  cases: cases.cases,
  get diagnostics() {
    return renderer.diagnostics;
  },
  async render(id, options = {}) {
    const entry = cases.cases.find((item) => item.id === id);
    if (!entry) throw new Error('UNKNOWN_OWNED_FIXTURE');
    const ownerAtStart = owner;
    const requestAtStart = ++requestId;
    pending?.abort();
    pending = new AbortController();
    renderer.clear('SOURCE_CHANGED');
    const response = await fetch('/fixtures/' + id + '.pdf', { signal: pending.signal });
    if (!response.ok) throw new Error('ORIGINAL_UNAVAILABLE');
    if (Number(response.headers.get('content-length')) > 5 * 1024 * 1024) {
      pending.abort();
      renderer.clear('INPUT_BOUND');
      throw new Error('INPUT_BOUND');
    }
    const original = new Uint8Array(await response.arrayBuffer());
    if (ownerAtStart !== owner || requestAtStart !== requestId) throw new Error('STALE_OWNER');
    return renderer.show({
      original,
      sha256: entry.sha256,
      ownerKey: owner + ':' + id + ':' + requestAtStart,
      pageNumber: options.pageNumber,
      scale: options.scale,
      annotations: options.annotations,
    });
  },
  async mutatingCallerControl() {
    const entry = cases.cases.find((item) => item.id === 'plain');
    const original = new Uint8Array(
      await fetch('/fixtures/plain.pdf').then((response) => response.arrayBuffer()),
    );
    const nativeDigest = crypto.subtle.digest.bind(crypto.subtle);
    let release;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    crypto.subtle.digest = (...args) => held.then(() => nativeDigest(...args));
    try {
      const pending = renderer.show({
        original,
        sha256: entry.sha256,
        ownerKey: owner + ':mutation-control',
      });
      original.fill(0);
      release();
      return await pending;
    } finally {
      crypto.subtle.digest = nativeDigest;
    }
  },
  clear(reason = 'DENIED') {
    owner = 'owned-proof-owner:' + ++ownerRevision;
    requestId++;
    pending?.abort();
    renderer.clear(reason);
  },
};
document.querySelector('#clear').addEventListener('click', () => window.pdfRendererProof.clear());
document.querySelector('#render').addEventListener('click', () => {
  void window.pdfRendererProof.render('plain').catch(() => {
    document.querySelector('#status').textContent =
      'Original preview unavailable; no fidelity claim.';
  });
});
document.querySelector('#status').textContent =
  'Isolated candidate proof; PDF intake remains unavailable.';
