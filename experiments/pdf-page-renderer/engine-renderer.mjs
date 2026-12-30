import { admitsStandardPdfFonts, installVisualText } from './visual-text-layer.mjs';
/* global crypto, document, Worker, location */
import { PROFILE } from './profile.mjs';

const digest = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (value) =>
    value.toString(16).padStart(2, '0'),
  ).join('');
// Install before engine import: FontLoader/main warnings must not certify silent fallback.
const warningHandlers = new Set();
let importWarning = false;
let engineReady = false;
for (const name of ['warn', 'error', 'log']) {
  const originalConsole = console[name].bind(console);
  console[name] = (...args) => {
    if (name !== 'log' || String(args[0]).startsWith('Warning:')) {
      if (!engineReady && !warningHandlers.size) importWarning = true;
      for (const handler of [...warningHandlers]) handler();
      return; // never forward PDF/font payload strings
    }
    originalConsole(...args);
  };
}
const enginePromise = import(/* @vite-ignore */ '/pdfjs/build/pdf.mjs').then((engine) => {
  engineReady = true;
  return engine;
});

/** Experimental byte/owner lifecycle adapter only; it cannot authorize product source reads. */
export class CandidateEngineRenderer {
  generation = 0;
  active = null;
  diagnostics = [];
  constructor(host, onFault) {
    this.host = host;
    this.onFault = onFault;
  }

  clear(code = 'CLEARED') {
    this.generation++;
    const active = this.active;
    this.active = null;
    this.host.replaceChildren();
    if (active) {
      clearTimeout(active.timer);
      active.abort(new Error(code));
      warningHandlers.delete(active.mainWarning);
      active.visualText?.abort();
      active.renderTask?.cancel();
      // Terminate owned ports synchronously before any asynchronous engine cleanup/fallback.
      active.parser?.terminate();
      active.renderer?.terminate();
      active.canvas && (active.canvas.width = active.canvas.height = 0);
      // This entire realm is removed by its parent, including engine/font/cache globals.
      // Do not wait on a Terminate acknowledgement from a dead worker.
    }
    this.diagnostics.push({ code, generation: this.generation });
    if (active?.ready) this.onFault(code);
  }

  async show({
    original,
    sha256,
    ownerKey,
    pageNumber = 1,
    scale = 1,
    annotations = true,
    pageText,
    onVisualSelection,
  }) {
    this.clear('REPLACED');
    const generation = this.generation;
    const active = { ownerKey, generation, canvas: null, renderTask: null, frames: 0, warnings: 0 };
    active.aborted = new Promise((_, reject) => {
      active.abort = reject;
    });
    active.aborted.catch(() => {});
    const wait = (promise) => Promise.race([promise, active.aborted]);
    this.active = active;
    const current = () => this.active === active && generation === this.generation;
    const fail = (code) => {
      if (current()) this.clear(code);
      throw new Error(code);
    };
    const requireCurrent = () => {
      if (!current()) throw new Error('STALE_OWNER');
    };
    let phase = 'INPUT';
    try {
      if (
        !(original instanceof Uint8Array) ||
        !original.length ||
        original.length > PROFILE.maxInputBytes
      ) {
        return fail('INPUT_BOUND');
      }
      if (
        typeof ownerKey !== 'string' ||
        !ownerKey ||
        !Number.isInteger(pageNumber) ||
        pageNumber < 1 ||
        !Number.isFinite(scale) ||
        scale <= 0 ||
        scale > 2
      )
        return fail('INVALID_REQUEST');
      // Copy synchronously before the first await; hash and render the same owned bytes.
      const snapshot = new Uint8Array(original);
      const canSelectVisual = Boolean(pageText && admitsStandardPdfFonts(snapshot));
      active.mainWarning = () => {
        if (current()) this.clear('MAIN_RENDER_WARNING');
      };
      warningHandlers.add(active.mainWarning);
      if (importWarning) return fail('MAIN_IMPORT_WARNING');
      active.timer = setTimeout(() => {
        if (current()) this.clear('LOAD_TIMEOUT');
      }, PROFILE.loadTimeoutMs);
      if ((await wait(digest(snapshot))) !== sha256) return fail('ORIGINAL_HASH_MISMATCH');
      requireCurrent();
      phase = 'IMPORT';
      const pdfjs = await wait(enginePromise);
      requireCurrent();
      if (
        pdfjs.version !== PROFILE.version ||
        typeof OffscreenCanvas === 'undefined' ||
        !document.fonts
      ) {
        return fail('WORKER_RENDER_UNAVAILABLE');
      }
      phase = 'WORKERS';
      active.parser = new Worker(new URL('./parse-worker.mjs', import.meta.url), {
        type: 'module',
      });
      active.renderer = new Worker(new URL('./render-worker.mjs', import.meta.url), {
        type: 'module',
      });
      const rejectWorker = () => {
        if (current()) this.clear('WORKER_FAILED');
      };
      const bootReady = [];
      for (const [worker, role] of [
        [active.parser, 'parser'],
        [active.renderer, 'renderer'],
      ]) {
        bootReady.push(
          new Promise((resolve) => {
            const onBooted = ({ data }) => {
              if (data?.ownedPdfProof === 'booted' && data.role === role) {
                worker.removeEventListener('message', onBooted);
                resolve();
              }
            };
            worker.addEventListener('message', onBooted);
          }),
        );
        worker.addEventListener('error', rejectWorker);
        worker.addEventListener('messageerror', rejectWorker);
        worker.addEventListener('message', ({ data }) => {
          if (data?.ownedPdfProof === 'warning') {
            active.warnings++;
            if (current()) this.clear('UNSUPPORTED_RENDER_WARNING');
          }
          if (worker === active.renderer && data?.action === 'RenderFrame') active.frames++;
        });
      }
      await wait(Promise.all(bootReady));
      requireCurrent();
      const parser = new pdfjs.PDFWorker({ port: active.parser });
      pdfjs.GlobalWorkerOptions.rendererPorts = [active.renderer];
      // Fixed owned URLs only; never accept document-controlled URLs or a renderer substitute.
      phase = 'LOAD';
      active.loading = pdfjs.getDocument({
        data: snapshot,
        worker: parser,
        cMapUrl: new URL('/pdfjs/cmaps/', location.origin).href,
        cMapPacked: true,
        standardFontDataUrl: new URL('/pdfjs/standard_fonts/', location.origin).href,
        iccUrl: new URL('/pdfjs/iccs/', location.origin).href,
        wasmUrl: new URL('/pdfjs/wasm/', location.origin).href,
        useWorkerFetch: true,
        useWasm: true,
        enableXfa: false,
        fontExtraProperties: canSelectVisual,
        useSystemFonts: false,
        enableHWA: false,
        enableWebGPU: false,
        disableWorkerRendering: false,
        isOffscreenCanvasSupported: true,
        isImageDecoderSupported: false,
        disableAutoFetch: true,
        disableRange: true,
        disableStream: true,
        stopAtErrors: true,
        maxImageSize: PROFILE.maxImagePixels,
        canvasMaxAreaInBytes: PROFILE.canvasMaxAreaInBytes,
        disableFontFace: false,
        verbosity: 1,
      });
      const doc = await wait(active.loading.promise);
      requireCurrent();
      if (doc.numPages > PROFILE.maxPages || pageNumber > doc.numPages) return fail('PAGE_BOUND');
      phase = 'METADATA';
      const { info } = await wait(doc.getMetadata());
      requireCurrent();
      if (info.IsAcroFormPresent) return fail('UNSUPPORTED_FORM_DOCUMENT');
      if (info.EncryptFilterName || info.IsXFAPresent || (await wait(doc.hasJSActions())))
        return fail('UNSUPPORTED_ACTIVE_DOCUMENT');
      requireCurrent();
      clearTimeout(active.timer);
      active.timer = setTimeout(() => {
        if (current()) this.clear('RENDER_TIMEOUT');
      }, PROFILE.renderTimeoutMs);
      phase = 'PAGE';
      const page = await wait(doc.getPage(pageNumber));
      requireCurrent();
      const viewport = page.getViewport({ scale });
      const width = Math.ceil(viewport.width),
        height = Math.ceil(viewport.height);
      if (
        !Number.isSafeInteger(width) ||
        !Number.isSafeInteger(height) ||
        width <= 0 ||
        height <= 0 ||
        width > PROFILE.maxEdge ||
        height > PROFILE.maxEdge ||
        width * height > PROFILE.maxPixels
      ) {
        return fail('CANVAS_BOUND');
      }
      const canvas = document.createElement('canvas');
      active.canvas = canvas;
      canvas.width = width;
      canvas.height = height;
      canvas.setAttribute('aria-label', 'Original physical page ' + pageNumber);
      const context = canvas.getContext('2d');
      // Renderer-worker final blitting is allowed; source operators on main thread fail closed.
      for (const name of [
        'fillText',
        'strokeText',
        'fill',
        'stroke',
        'bezierCurveTo',
        'quadraticCurveTo',
      ]) {
        context[name] = () => {
          throw new Error('MAIN_THREAD_RENDER_FORBIDDEN');
        };
      }
      phase = 'RENDER';
      active.renderTask = page.render({
        // Pinned createRenderTask refuses worker rendering when canvasContext is supplied.
        canvas,
        viewport,
        annotationMode: annotations ? pdfjs.AnnotationMode.ENABLE : pdfjs.AnnotationMode.DISABLE,
      });
      await wait(active.renderTask.promise);
      requireCurrent();
      if (!active.frames || active.warnings) return fail('WORKER_RENDER_NOT_PROVED');
      clearTimeout(active.timer);
      phase = 'PRESENT';
      this.host.replaceChildren(canvas);
      if (pageText && onVisualSelection && !canSelectVisual)
        onVisualSelection({ state: 'unavailable' });
      if (canSelectVisual && onVisualSelection) {
        const controller = new globalThis.AbortController();
        active.visualText = controller;
        const deadline = setTimeout(() => {
          controller.abort();
          if (current()) onVisualSelection({ state: 'unavailable' });
        }, 4000);
        void installVisualText({
          pdfjs,
          page,
          viewport,
          canvas,
          binding: pageText,
          signal: controller.signal,
          onSelection: onVisualSelection,
        })
          .then(
            (ready) => {
              if (current() && !controller.signal.aborted)
                onVisualSelection({ state: ready ? 'ready' : 'unavailable' });
            },
            () => {
              if (current() && !controller.signal.aborted)
                onVisualSelection({ state: 'unavailable' });
            },
          )
          .finally(() => clearTimeout(deadline));
      }

      const result = {
        state: 'ready',
        ownerKey,
        pageNumber,
        pageCount: doc.numPages,
        width,
        height,
        frames: active.frames,
        annotations: annotations ? 'static-appearances' : 'omitted-control',
        sha256,
        version: pdfjs.version,
        acroFormStaticOnly: info.IsAcroFormPresent === true,
      };
      active.ready = true;
      this.diagnostics.push(result);
      return result;
    } catch (error) {
      const staticErrors = new Map([
        ['MAIN_THREAD_RENDER_FORBIDDEN', 'MAIN_THREAD_RENDER_FORBIDDEN'],
        ['No "GlobalWorkerOptions.rendererSrc" specified.', 'RENDERER_SRC_MISSING'],
        ['Render task was aborted in the renderer worker.', 'RENDER_WORKER_ABORTED'],
        ['Renderer worker was destroyed during rendering.', 'RENDER_WORKER_DESTROYED'],
        ['Context is already forwarding operations.', 'CONTEXT_ALREADY_FORWARDING'],
        ['Invalid canvas size', 'INVALID_CANVAS_SIZE'],
      ]);
      if (current()) this.clear(staticErrors.get(error?.message) ?? 'ENGINE_' + phase + '_FAILED');
      throw error;
    }
  }
}
