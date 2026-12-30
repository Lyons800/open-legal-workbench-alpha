import { isPageTextBinding, visualSelectionResult } from './pdf-visual-protocol.mjs';
/* global crypto, location, window, document */
import { PROFILE } from './pdf-renderer-profile.mjs';

const digest = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (value) =>
    value.toString(16).padStart(2, '0'),
  ).join('');

/** Parent owns bytes and a disposable realm only. No PDF.js import/global/font/port lives here. */
export class CandidatePageRenderer {
  generation = 0;
  active = null;
  diagnostics = [];
  constructor(host, realmOrigin, onVisualSelection, onFault) {
    this.host = host;
    this.realmOrigin = realmOrigin;
    this.onVisualSelection = onVisualSelection;
    this.onFault = onFault;
    const realm = new URL(realmOrigin);
    if (realm.origin !== realmOrigin || realm.hostname === location.hostname) {
      throw new Error('Distinct owned renderer host required');
    }
  }
  clear(code = 'CLEARED') {
    this.generation++;
    const active = this.active;
    this.active = null;
    this.host.replaceChildren();
    if (active) {
      clearTimeout(active.timer);
      window.removeEventListener('message', active.onMessage);
      active.abort(new Error(code));
      active.original = null;
      // Removing the entire cross-origin owner document is the force-disposal boundary.
      active.frame?.remove();
      active.frame = null;
    }
    this.diagnostics.push({ code, generation: this.generation });
  }
  async show({
    original,
    sha256,
    ownerKey,
    pageNumber = 1,
    scale = 1,
    annotations = true,
    pageText,
    expectedPageCount,
  }) {
    this.clear('REPLACED');
    const generation = String(this.generation) + ':' + crypto.randomUUID();
    const active = { generation, frame: null, original: null };
    active.aborted = new Promise((_, reject) => {
      active.abort = reject;
    });
    active.aborted.catch(() => {});
    this.active = active;
    const current = () => this.active === active;
    const fail = (code) => {
      if (current()) this.clear(code);
      throw new Error(code);
    };
    try {
      if (
        !(original instanceof Uint8Array) ||
        !original.length ||
        original.length > PROFILE.maxInputBytes
      ) {
        return fail('INPUT_BOUND');
      }
      // Snapshot before either digest/import wait; caller mutation cannot change verified input.
      active.original = new Uint8Array(original);
      if (
        typeof ownerKey !== 'string' ||
        !ownerKey ||
        ownerKey.length > 240 ||
        !/^[a-f0-9]{64}$/.test(sha256) ||
        !Number.isInteger(pageNumber) ||
        pageNumber < 1 ||
        !Number.isFinite(scale) ||
        scale <= 0 ||
        scale > 2 ||
        typeof annotations !== 'boolean'
      ) {
        return fail('INVALID_REQUEST');
      }
      if (pageText !== undefined && !isPageTextBinding(pageText))
        return fail('PAGE_TEXT_BINDING_INVALID');
      active.timer = setTimeout(() => {
        if (current()) this.clear('REALM_TIMEOUT');
      }, PROFILE.loadTimeoutMs + PROFILE.renderTimeoutMs);
      if ((await Promise.race([digest(active.original), active.aborted])) !== sha256) {
        return fail('ORIGINAL_HASH_MISMATCH');
      }
      if (!current()) throw new Error('STALE_OWNER');
      const result = new Promise((resolve, reject) => {
        active.onMessage = (event) => {
          if (
            !current() ||
            event.origin !== this.realmOrigin ||
            event.source !== active.frame?.contentWindow
          )
            return;
          const data = event.data;
          if (data?.type === 'owned-pdf-visual-selection') {
            if (
              pageText &&
              data.generation === generation &&
              data.sha256 === sha256 &&
              data.pageNumber === pageNumber &&
              Object.keys(data).sort().join(',') ===
                'generation,pageNumber,selection,sha256,type' &&
              visualSelectionResult(data.selection) &&
              ((data.selection.state !== 'selected' && data.selection.state !== 'handoff') ||
                (active.renderReady && active.visualReady))
            ) {
              active.visualReady =
                data.selection.state === 'ready' ||
                (active.visualReady && data.selection.state !== 'unavailable');
              if (active.renderReady && active.frame)
                active.frame.tabIndex = active.visualReady ? 0 : -1;
              this.onVisualSelection?.(data.selection);
            }
            return;
          }
          if (!data || typeof data !== 'object') return;
          if (data.type === 'realm-ready' && Object.keys(data).length === 1 && !active.sent) {
            active.sent = true;
            const buffer = active.original.buffer;
            active.frame.contentWindow.postMessage(
              {
                type: 'render-owned-original',
                generation,
                original: buffer,
                sha256,
                ownerKey,
                pageNumber,
                scale,
                annotations,
                ...(pageText ? { pageText } : {}),
              },
              this.realmOrigin,
              [buffer],
            );
            active.original = null;
            return;
          }
          if (
            data.type === 'realm-fault' &&
            Object.keys(data).sort().join() === ['code', 'generation', 'sha256', 'type'].join() &&
            data.generation === generation &&
            data.sha256 === sha256 &&
            /^[A-Z_]{1,64}$/.test(data.code)
          ) {
            this.clear(data.code);
            this.onFault?.();
            return;
          }
          if (
            data.type !== 'render-result' ||
            data.generation !== generation ||
            data.sha256 !== sha256
          )
            return;
          const allowed =
            data.state === 'refused'
              ? ['code', 'generation', 'sha256', 'state', 'type']
              : [
                  'acroFormStaticOnly',
                  'frames',
                  'generation',
                  'height',
                  'pageCount',
                  'pageNumber',
                  'realmFonts',
                  'sha256',
                  'state',
                  'type',
                  'version',
                  'width',
                ];
          if (Object.keys(data).sort().join() !== allowed.join()) return;
          if (data.state === 'refused') {
            const code = /^[A-Z_]{1,64}$/.test(data.code) ? data.code : 'RENDER_REFUSED';
            if (current()) this.clear(code);
            reject(new Error(code));
            return;
          }
          if (
            data.state !== 'ready' ||
            data.version !== PROFILE.version ||
            data.pageNumber !== pageNumber ||
            !Number.isInteger(data.pageCount) ||
            data.pageCount < pageNumber ||
            data.pageCount > PROFILE.maxPages ||
            (expectedPageCount !== undefined && data.pageCount !== expectedPageCount) ||
            !Number.isInteger(data.width) ||
            !Number.isInteger(data.height) ||
            data.width < 1 ||
            data.height < 1 ||
            data.width > PROFILE.maxEdge ||
            data.height > PROFILE.maxEdge ||
            data.width * data.height > PROFILE.maxPixels ||
            !Number.isInteger(data.frames) ||
            data.frames < 1 ||
            !Number.isInteger(data.realmFonts) ||
            data.realmFonts < 0 ||
            typeof data.acroFormStaticOnly !== 'boolean'
          ) {
            if (current()) this.clear('INVALID_REALM_RESULT');
            reject(new Error('INVALID_REALM_RESULT'));
            return;
          }
          clearTimeout(active.timer);
          active.renderReady = true;
          active.frame.classList.remove('pdf-owner-pending');
          active.frame.inert = false;
          active.frame.removeAttribute('aria-hidden');
          if (pageText) active.frame.tabIndex = active.visualReady ? 0 : -1;
          else active.frame.removeAttribute('tabindex');
          active.frame.width = String(data.width);
          active.frame.height = String(data.height + (pageText ? 48 : 0));
          const accepted = {
            state: 'ready',
            generation,
            sha256,
            pageNumber,
            pageCount: data.pageCount,
            width: data.width,
            height: data.height,
            frames: data.frames,
            realmFonts: data.realmFonts,
            version: data.version,
            annotations: annotations ? 'static-appearances' : 'omitted-control',
            acroFormStaticOnly: data.acroFormStaticOnly === true,
          };
          this.diagnostics.push(accepted);
          resolve(accepted);
        };
        window.addEventListener('message', active.onMessage);
        const frame = document.createElement('iframe');
        active.frame = frame;
        frame.className = 'pdf-owner-realm pdf-owner-pending';
        frame.inert = true;
        frame.setAttribute('aria-hidden', 'true');
        frame.tabIndex = pageText ? 0 : -1;
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
        frame.referrerPolicy = 'no-referrer';
        frame.title = 'Isolated original PDF page';
        frame.src = this.realmOrigin + '/realm.html';
        this.host.replaceChildren(frame);
      });
      return await Promise.race([result, active.aborted]);
    } catch (error) {
      if (current())
        this.clear(
          [
            'TypeError',
            'ReferenceError',
            'RangeError',
            'SecurityError',
            'InvalidStateError',
            'DataCloneError',
          ].includes(error?.name)
            ? 'PARENT_' + error.name.replace(/Error$/, '_ERROR').toUpperCase()
            : 'FAILED',
        );
      throw error;
    }
  }
}
