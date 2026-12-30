import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  planSourceSearchPassages,
  resolveSourceSearchPassage,
  validateSourceSearchQuery,
  SourceSearchProjectionError,
  SourceSearchValidationError,
} from './index.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const encoder = new TextEncoder();
test('passages preserve BOM, decomposed accents, emoji and repeated literal source bytes', () => {
  const text = '\uFEFFCafé 🙂 repeated notice.\n'.repeat(240);
  const passages = planSourceSearchPassages(text);
  assert.ok(passages.length > 1);
  assert.equal(passages[0]?.startByte, 0);
  assert.equal(passages.at(-1)?.endByte, encoder.encode(text).length);
  for (const [i, passage] of passages.entries()) {
    assert.ok(passage.endByte - passage.startByte <= 4096);
    assert.equal(
      Buffer.from(text).subarray(passage.startByte, passage.endByte).toString('utf8'),
      passage.quote,
    );
    if (i) assert.ok(passage.startByte <= passages[i - 1]!.endByte);
    assert.equal(
      resolveSourceSearchPassage(text, passage, sha256(encoder.encode(text)), sha256).quote,
      passage.quote,
    );
  }
  assert.equal(passages[0]?.quote[0], '\uFEFF');
});
test('no source truncation, unsupported lexemes and forged/mid-byte ranges fail explicitly', () => {
  assert.throws(() => planSourceSearchPassages('a'.repeat(1025)), SourceSearchProjectionError);
  assert.throws(
    () => planSourceSearchPassages('a '.repeat(2_621_441)),
    SourceSearchProjectionError,
  );
  assert.throws(() => planSourceSearchPassages('\ud800'), SourceSearchProjectionError);
  assert.deepEqual(planSourceSearchPassages(''), []);
  const text = '🙂 source';
  const passage = planSourceSearchPassages(text)[0]!;
  const digest = sha256(encoder.encode(text));
  assert.throws(
    () => resolveSourceSearchPassage(text, { ...passage, startByte: 1 }, digest, sha256),
    SourceSearchProjectionError,
  );
  assert.throws(
    () => resolveSourceSearchPassage(text, { ...passage, quote: 'changed' }, digest, sha256),
    SourceSearchProjectionError,
  );
  assert.throws(
    () => resolveSourceSearchPassage(text, passage, '0'.repeat(64), sha256),
    SourceSearchProjectionError,
  );
});
test('query budget counts Unicode scalars and actual UTF8 bytes without rewriting the query', () => {
  assert.equal(validateSourceSearchQuery(' Notice period '), ' Notice period ');
  assert.equal(validateSourceSearchQuery('🙂'.repeat(128)), '🙂'.repeat(128));
  for (const query of ['', '  ', '\0notice', '\ud800', 'x'.repeat(201), '🙂'.repeat(129)])
    assert.throws(() => validateSourceSearchQuery(query), SourceSearchValidationError);
});
