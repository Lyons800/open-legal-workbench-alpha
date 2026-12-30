import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidateCanonical } from './domain.js';

test('candidate identities are deterministic without normalizing Unicode or request text', () => {
  assert.equal(candidateCanonical({ b: 1, a: '💼' }), candidateCanonical({ a: '💼', b: 1 }));
  assert.notEqual(candidateCanonical({ text: 'é' }), candidateCanonical({ text: 'é' }));
  assert.notEqual(
    candidateCanonical({ replacement: '' }),
    candidateCanonical({ replacement: ' ' }),
  );
});
test('candidate receipts refuse values JSON would silently lose or disguise', () => {
  for (const value of [
    undefined,
    NaN,
    Infinity,
    new Date(),
    { value: undefined },
    () => 1,
    Array(1),
  ])
    assert.throws(() => candidateCanonical(value));
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  assert.throws(() => candidateCanonical(cyclic));
});
