import assert from 'node:assert/strict';
import test from 'node:test';
import { characterOffsets, locatePassage, passageFromOffsets } from './selection.ts';

test('converts accented text, smart quotes and emoji to exact UTF-8 byte offsets', () => {
  const text = 'Café: “hello 👩🏽‍⚖️”.';
  const quote = '“hello 👩🏽‍⚖️”';
  const span = locatePassage(text, quote);
  assert.equal(span.startByte, 7);
  assert.equal(span.endByte, 7 + new TextEncoder().encode(quote).length);
  assert.deepEqual(characterOffsets(text, span), {
    start: text.indexOf(quote),
    end: text.indexOf(quote) + quote.length,
  });
});

test('preserves leading and interior BOM, whitespace and composed/decomposed distinctions', () => {
  const text = '\ufeffFirst\n\ufeffCafé\r\n  End';
  assert.equal(locatePassage(text, '\ufeffCafé').startByte, 9);
  assert.equal(characterOffsets(text, locatePassage(text, '\ufeffFirst')).start, 0);
  assert.equal(locatePassage(text, '  End').quote, '  End');
  assert.throws(() => locatePassage(text, 'Cafe\u0301'), /exactly match/u);
});

test('rejects ambiguous including overlapping matches, empty and altered quotes', () => {
  assert.throws(() => locatePassage('aaaa', 'aa'), /more than once/u);
  assert.throws(() => locatePassage('A passage.', ''), /exact passage/u);
  assert.throws(() => locatePassage('A passage.', 'a passage.'), /exactly match/u);
  assert.throws(() => locatePassage('A  passage.', 'A passage.'), /exactly match/u);
});

test('rejects UTF-16 boundaries inside emoji and malformed range offsets', () => {
  assert.throws(() => passageFromOffsets('a😀z', 1, 2), /complete passage/u);
  for (const [start, end] of [
    [-1, 1],
    [0, 0],
    [2, 1],
    [0, 8],
    [0.5, 1],
  ]) {
    assert.throws(() => passageFromOffsets('text', start ?? 0, end ?? 0), /complete passage/u);
  }
});

test('rejects a historical quote whose bytes no longer match the displayed extraction', () => {
  const span = locatePassage('Original clause', 'clause');
  assert.throws(() => characterOffsets('Original change', span), /different extraction/u);
  assert.throws(() => characterOffsets('short', span), /outside/u);
});
