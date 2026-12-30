import {
  isPageTextBinding,
  visualSelectionResult,
} from '../../apps/web/src/source-search/pdf-visual-protocol.mjs';
export { isPageTextBinding, visualSelectionResult };

const maxRuns = 4096;
const maxUnits = 2_097_152;
const utf8 = new globalThis.TextEncoder();
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const sha256 = async (text) =>
  Array.from(
    new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', utf8.encode(text))),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');

export async function alignVisualText(items, binding) {
  if (!isPageTextBinding(binding) || items.length > maxRuns) return null;
  const starts = [];
  let text = '';
  for (const item of items) {
    if (
      typeof item.str !== 'string' ||
      !item.str.isWellFormed() ||
      typeof item.hasEOL !== 'boolean'
    )
      return null;
    starts.push(text.length);
    text += item.str + (item.hasEOL ? '\n' : '');
    if (text.length > maxUnits) return null;
  }
  if (!text.trim()) return null;
  // Extraction may include its final line separator outside the selectable runs.
  for (const canonical of [text, text + '\n']) {
    if (
      utf8.encode(canonical).length === binding.byteLength &&
      (await sha256(canonical)) === binding.sha256
    )
      return { canonical, starts };
  }
  return null;
}

export function supportsVisualPaint(ops, { fnArray, argsArray }) {
  const ordinary = new Set([
    ops.dependency,
    ops.save,
    ops.restore,
    ops.transform,
    ops.beginText,
    ops.endText,
    ops.setCharSpacing,
    ops.setWordSpacing,
    ops.setHScale,
    ops.setLeading,
    ops.setFont,
    ops.setTextRise,
    ops.moveText,
    ops.setLeadingMoveText,
    ops.setTextMatrix,
    ops.nextLine,
    ops.showText,
  ]);
  if (
    !Array.isArray(fnArray) ||
    !Array.isArray(argsArray) ||
    fnArray.length > maxRuns * 4 ||
    fnArray.length !== argsArray.length ||
    !fnArray.includes(ops.showText)
  )
    return false;
  return fnArray.every((operation, index) => {
    if (!Number.isInteger(operation)) return false;
    if (operation === ops.setTextRenderingMode) return argsArray[index]?.[0] === 0;
    if (operation === ops.setFillRGBColor) {
      const color = argsArray[index];
      return JSON.stringify(color) === '[0,0,0]' || JSON.stringify(color) === '["#000000"]';
    }
    return ordinary.has(operation);
  });
}

// Without object streams, font descriptors are directly visible in the original PDF.
// Encoded names, font programs and custom encodings need a separate glyph proof.
export function admitsStandardPdfFonts(original) {
  const source = new globalThis.TextDecoder('latin1')
    .decode(original)
    .replaceAll(String.fromCharCode(0), ' ');
  return !/#[0-9a-f]{2}|\/(?:ObjStm|FontFile[23]?|FontDescriptor|ToUnicode|Differences|FontMatrix|Type3)(?=[\s()[\]<>/%]|$)/iu.test(
    source,
  );
}

const standardFonts = new Set([
  'Helvetica',
  'Helvetica-Bold',
  'Helvetica-Oblique',
  'Helvetica-BoldOblique',
  'Times-Roman',
  'Times-Bold',
  'Times-Italic',
  'Times-BoldItalic',
  'Courier',
  'Courier-Bold',
  'Courier-Oblique',
  'Courier-BoldOblique',
]);

export function supportsVisualGlyphs(ops, { fnArray, argsArray }, fontFor) {
  let hasVerifiedFont = false;
  try {
    for (const [index, operation] of fnArray.entries()) {
      if (operation === ops.setFont) {
        const font = fontFor(argsArray[index]?.[0]);
        if (
          !font ||
          !standardFonts.has(font.name) ||
          font.isType3Font !== false ||
          font.isInvalidPDFjsFont ||
          font.composite ||
          font.isSymbolicFont ||
          Object.keys(font.differences ?? {}).length !== 0
        )
          return false;
        hasVerifiedFont = true;
      }
      if (operation === ops.showText) {
        const glyphs = argsArray[index]?.[0];
        if (
          !hasVerifiedFont ||
          !Array.isArray(glyphs) ||
          !glyphs.every((glyph) =>
            typeof glyph === 'number'
              ? Number.isFinite(glyph)
              : glyph &&
                Number.isInteger(glyph.originalCharCode) &&
                glyph.originalCharCode >= 32 &&
                glyph.originalCharCode <= 126 &&
                glyph.unicode === String.fromCharCode(glyph.originalCharCode),
          )
        )
          return false;
      }
    }
    return hasVerifiedFont;
  } catch {
    return false;
  }
}

function visibleRuns(canvas, runs) {
  const bounds = canvas.getBoundingClientRect();
  if (bounds.width <= 0 || bounds.height <= 0) return false;
  const context = canvas.getContext('2d');
  if (!context) return false;
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const boxes = [];
  for (const span of runs) {
    if (!span.textContent) continue;
    const box = span.getBoundingClientRect();
    if (
      ![box.left, box.right, box.top, box.bottom].every(Number.isFinite) ||
      box.width < 1 ||
      box.height < 1 ||
      box.left < bounds.left - 1 ||
      box.top < bounds.top - 1 ||
      box.right > bounds.right + 1 ||
      box.bottom > bounds.bottom + 1 ||
      boxes.some(
        (other) =>
          Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 &&
          Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1,
      )
    )
      return false;
    boxes.push(box);
    if (!span.textContent.trim()) continue;
    const left = Math.max(0, Math.floor(((box.left - bounds.left) * canvas.width) / bounds.width));
    const top = Math.max(0, Math.floor(((box.top - bounds.top) * canvas.height) / bounds.height));
    const right = Math.min(
      canvas.width,
      Math.ceil(((box.right - bounds.left) * canvas.width) / bounds.width),
    );
    const bottom = Math.min(
      canvas.height,
      Math.ceil(((box.bottom - bounds.top) * canvas.height) / bounds.height),
    );
    let ink = false;
    for (let y = top; y < bottom && !ink; y += 1) {
      for (let x = left; x < right && !ink; x += 1) {
        const offset = (y * canvas.width + x) * 4;
        ink =
          pixels[offset + 3] > 127 &&
          pixels[offset] < 150 &&
          pixels[offset + 1] < 150 &&
          pixels[offset + 2] < 150;
      }
    }
    if (!ink) return false;
  }
  return boxes.length > 0;
}

export async function installVisualText({
  pdfjs,
  page,
  viewport,
  canvas,
  binding,
  signal,
  onSelection,
}) {
  const operators = await page.getOperatorList();
  if (
    signal.aborted ||
    !supportsVisualPaint(pdfjs.OPS, operators) ||
    !supportsVisualGlyphs(pdfjs.OPS, operators, (id) => page.commonObjs.get(id))
  )
    return false;
  const reader = page.streamTextContent({ disableNormalization: true }).getReader();
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', cancel, { once: true });
  const items = [];
  const styles = Object.create(null);
  let lang = null;
  let units = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done || signal.aborted) break;
      for (const item of value.items) {
        if (typeof item.str !== 'string' || items.length >= maxRuns) return false;
        units += item.str.length + 1;
        if (units > maxUnits) return false;
        items.push(item);
      }
      Object.assign(styles, value.styles);
      lang ??= value.lang;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }

  if (signal.aborted) return false;
  const aligned = await alignVisualText(items, binding);
  if (!aligned || signal.aborted) return false;
  const surface = globalThis.document.createElement('div');
  surface.className = 'visual-page';
  surface.style.width = `${canvas.width}px`;
  surface.style.height = `${canvas.height}px`;
  const container = globalThis.document.createElement('div');
  container.className = 'textLayer';
  container.style.setProperty('--total-scale-factor', String(viewport.scale));
  container.style.setProperty('--scale-factor', String(viewport.scale));
  const layer = new pdfjs.TextLayer({
    textContentSource: { items, styles, lang },
    container,
    viewport,
  });
  const stopLayer = () => layer.cancel();
  signal.addEventListener('abort', stopLayer, { once: true });
  try {
    await layer.render();
  } finally {
    signal.removeEventListener('abort', stopLayer);
  }
  if (signal.aborted || layer.textDivs.length !== items.length || !canvas.isConnected) return false;
  const offsets = new WeakMap();
  for (const [index, span] of layer.textDivs.entries()) {
    if (span.textContent !== items[index].str || !container.contains(span)) return false;
    if (!items[index].str) continue;
    if (!(span.firstChild instanceof globalThis.Text) || span.firstChild !== span.lastChild)
      return false;
    offsets.set(span.firstChild, aligned.starts[index]);
  }

  const controls = globalThis.document.createElement('div');
  controls.className = 'visual-page-controls';
  const capture = globalThis.document.createElement('button');
  capture.type = 'button';
  capture.textContent = 'Use selected text';
  capture.addEventListener('pointerdown', (event) => event.preventDefault());
  capture.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || !event.isTrusted || signal.aborted) return;
    event.preventDefault();
    onSelection({ state: 'handoff', direction: event.shiftKey ? 'backward' : 'forward' });
  });

  let revision = 0;
  capture.addEventListener('click', async () => {
    const captureRevision = ++revision;
    if (signal.aborted) return;
    const selection = globalThis.window.getSelection();
    const range = selection?.rangeCount === 1 ? selection.getRangeAt(0) : null;
    const first = range && offsets.get(range.startContainer);
    const last = range && offsets.get(range.endContainer);
    const start = first == null ? -1 : first + range.startOffset;
    const end = last == null ? -1 : last + range.endOffset;
    const atBoundary = (offset) =>
      offset === aligned.canonical.length ||
      segmenter.segment(aligned.canonical).containing(offset)?.index === offset;
    if (!range || start < 0 || end <= start || !atBoundary(start) || !atBoundary(end)) {
      onSelection({ state: 'invalid' });
      return;
    }
    const quoteSha256 = await sha256(aligned.canonical.slice(start, end));
    const latest = selection.rangeCount === 1 ? selection.getRangeAt(0) : null;
    if (
      !signal.aborted &&
      captureRevision === revision &&
      latest &&
      offsets.get(latest.startContainer) + latest.startOffset === start &&
      offsets.get(latest.endContainer) + latest.endOffset === end
    )
      onSelection({ state: 'selected', start, end, quoteSha256 });
  });
  controls.append(capture);
  canvas.replaceWith(surface);
  surface.append(canvas, container);
  try {
    if (!visibleRuns(canvas, layer.textDivs)) {
      surface.replaceWith(canvas);
      return false;
    }
  } catch {
    surface.replaceWith(canvas);
    return false;
  }
  surface.after(controls);
  return true;
}
