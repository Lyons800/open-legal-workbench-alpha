import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContract } from './index.js';
import { parseContract as browserParse } from './browser.js';
const id = '40000000-0000-4000-8000-000000000001',
  digest = 'a'.repeat(64),
  source = {
    documentVersionId: id,
    documentContentSha256: digest,
    extractionVersionId: id,
    extractionTextSha256: digest,
  };
const input = {
  runId: id,
  operationId: id,
  profileId: 'owned',
  configurationSha256: digest,
  question: 'What is stated?',
  sources: [source],
};
test('matter requests are explicit bounded closed commands in compiled and CSP validators', () => {
  for (const parse of [parseContract, browserParse]) {
    parse('create-matter-assistant-input', input);
    for (const change of [
      { sources: [] },
      {
        sources: Array.from({ length: 5 }, (_, n) => ({
          ...source,
          documentVersionId: `40000000-0000-4000-8000-${String(n + 2).padStart(12, '0')}`,
        })),
      },
      { sources: [source, source] },
      { sourceText: 'forged' },
      { question: ' ' },
      { question: 'x'.repeat(2001) },
      { tools: ['browse'] },
      { configurationSha256: 'unknown' },
      { profileId: '../provider' },
    ])
      assert.throws(() => parse('create-matter-assistant-input', { ...input, ...change }));
    parse('create-matter-note-input', {
      noteId: id,
      operationId: id,
      title: 'Manual',
      body: 'Human note',
      sources: [],
      origin: null,
    });
    assert.throws(() =>
      parse('revise-matter-note-input', {
        operationId: id,
        expectedVersion: 1,
        title: 'Manual',
        body: 'Human note',
        sources: [],
      }),
    );
  }
});
