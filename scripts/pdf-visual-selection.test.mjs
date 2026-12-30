import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  alignVisualText,
  admitsStandardPdfFonts,
  supportsVisualPaint,
  supportsVisualGlyphs,
  visualSelectionResult,
} from '../experiments/pdf-page-renderer/visual-text-layer.mjs';

const binding = (text) => ({
  byteLength: Buffer.byteLength(text),
  sha256: createHash('sha256').update(text).digest('hex'),
});

test('visual text binds repeated Unicode to distinct positions and preserves only the exact extraction terminator', async () => {
  const word = 'E\u0301ire 😀';
  const items = [
    { str: word, hasEOL: true },
    { str: word, hasEOL: false },
  ];
  const canonical = word + '\n' + word + '\n';
  assert.deepEqual(await alignVisualText(items, binding(canonical)), {
    canonical,
    starts: [0, word.length + 1],
  });
  assert.equal(await alignVisualText(items, binding(canonical.normalize())), null);
  assert.equal(await alignVisualText(items, binding(canonical.replace('\n', ' '))), null);
  assert.equal(await alignVisualText([{ str: '\uD800', hasEOL: false }], binding('\uFFFD')), null);
  assert.equal(await alignVisualText([], binding('')), null);
});

test('visual evidence refuses invisible, clipped and overpainted text operations', () => {
  const ops = {
    beginText: 1,
    showText: 2,
    endText: 3,
    setTextRenderingMode: 4,
    setFillRGBColor: 5,
    clip: 6,
    paintImageXObject: 7,
    setGState: 8,
  };
  const check = (code, args) =>
    supportsVisualPaint(ops, {
      fnArray: [ops.beginText, code, ops.showText, ops.endText],
      argsArray: [null, args, null, null],
    });
  assert.equal(check(ops.setTextRenderingMode, [0]), true);
  assert.equal(check(ops.setFillRGBColor, ['#000000']), true);
  assert.equal(check(ops.setTextRenderingMode, [3]), false);
  assert.equal(check(ops.setFillRGBColor, ['#ffffff']), false);
  assert.equal(check(ops.clip, []), false);
  assert.equal(check(ops.paintImageXObject, []), false);
  assert.equal(check(ops.setGState, [['ca', 0]]), false);
});

test('selection messages use a closed state and bounded exact endpoints', () => {
  const selected = { state: 'selected', start: 1, end: 3, quoteSha256: 'a'.repeat(64) };
  assert.equal(visualSelectionResult(selected), true);
  assert.equal(visualSelectionResult({ ...selected, quote: 'owned' }), false);
  assert.equal(visualSelectionResult({ ...selected, start: 3 }), false);
  assert.equal(visualSelectionResult({ ...selected, end: 2_097_153 }), false);
  assert.equal(visualSelectionResult({ state: 'ready' }), true);
  assert.equal(visualSelectionResult({ state: 'ready', quoteSha256: 'a'.repeat(64) }), false);
});

test('visual evidence refuses embedded font programs, encoded names and remapped characters', () => {
  const raw = (text) => Buffer.from(text, 'latin1');
  assert.equal(admitsStandardPdfFonts(raw('%PDF-1.4 /Type /Font /BaseFont /Helvetica')), true);
  assert.equal(admitsStandardPdfFonts(raw('/FontFile2 19 0 R')), false);
  assert.equal(admitsStandardPdfFonts(raw('/Font#46ile2 19 0 R')), false);
  assert.equal(admitsStandardPdfFonts(raw('/Type /ObjStm')), false);
  assert.equal(admitsStandardPdfFonts(raw('/ToUnicode 19 0 R')), false);
  const ops = { setFont: 1, showText: 2 };
  const draw = (unicode) => ({
    fnArray: [1, 2],
    argsArray: [['font'], [[{ unicode, originalCharCode: 65 }]]],
  });
  const standard = () => ({ name: 'Helvetica', isType3Font: false });
  assert.equal(supportsVisualGlyphs(ops, draw('A'), standard), true);
  assert.equal(supportsVisualGlyphs(ops, draw('B'), standard), false);
  assert.equal(
    supportsVisualGlyphs(ops, draw('A'), () => ({ name: 'Helvetica', isType3Font: true })),
    false,
  );
  assert.equal(
    supportsVisualGlyphs(ops, draw('A'), () => ({ name: 'Unknown', isType3Font: false })),
    false,
  );
});
