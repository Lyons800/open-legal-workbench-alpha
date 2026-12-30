import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pdfIngestionInputIdentity, type PdfIngestionInput } from './pdf-ingestion-input.js';

const fixture = (): PdfIngestionInput => ({
  principalId: '00000000-0000-4000-8000-000000000001',
  matterId: '00000000-0000-4000-8000-000000000002',
  filename: 'Owned Café e\u0301 🙂.pdf',
  documentId: '00000000-0000-4000-8000-000000000003',
  extractionId: '00000000-0000-4000-8000-000000000004',
  pageMapId: '00000000-0000-4000-8000-000000000005',
  contentSha256: 'a'.repeat(64),
  byteLength: 5242880,
  configurationSha256: 'b'.repeat(64),
});

test('reconstructed immutable PDF input has an exact deterministic versioned identity', () => {
  const value = fixture();
  const identity = pdfIngestionInputIdentity(value);
  assert.deepEqual(pdfIngestionInputIdentity({ ...value }), identity);
  const expected =
    '{"schemaVersion":2,"intakeProfile":"native-pdf-intake-v1","principalId":"00000000-0000-4000-8000-000000000001","matterId":"00000000-0000-4000-8000-000000000002","filename":"Owned Café é 🙂.pdf","mediaType":"application/pdf","documentId":"00000000-0000-4000-8000-000000000003","extractionId":"00000000-0000-4000-8000-000000000004","pageMapId":"00000000-0000-4000-8000-000000000005","contentSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","byteLength":5242880,"configurationSha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}';
  assert.equal(identity.canonicalJson, expected);
  assert.equal(identity.sha256, createHash('sha256').update(expected).digest('hex'));
  assert.ok(Object.isFrozen(identity) && Object.isFrozen(identity.input));
});

test('each actor/source/map/config binding participates in the input receipt', () => {
  const value = fixture();
  const expected = pdfIngestionInputIdentity(value).sha256;
  for (const key of ['principalId', 'matterId', 'documentId', 'extractionId', 'pageMapId'] as const)
    assert.notEqual(
      pdfIngestionInputIdentity({ ...value, [key]: 'f'.repeat(8) + value[key].slice(8) }).sha256,
      expected,
      key,
    );
  for (const key of ['contentSha256', 'configurationSha256'] as const)
    assert.notEqual(
      pdfIngestionInputIdentity({ ...value, [key]: 'c'.repeat(64) }).sha256,
      expected,
      key,
    );
  assert.notEqual(pdfIngestionInputIdentity({ ...value, byteLength: 1 }).sha256, expected);
  assert.notEqual(pdfIngestionInputIdentity({ ...value, filename: 'Other.pdf' }).sha256, expected);
  assert.notEqual(
    pdfIngestionInputIdentity({ ...value, filename: value.filename.normalize('NFC') }).sha256,
    expected,
  );
});

test('caller mutation cannot rewrite an identity held through an asynchronous handoff', async () => {
  const value = { ...fixture() };
  const identity = pdfIngestionInputIdentity(value);
  const expected = structuredClone(identity);
  const pending = Promise.resolve().then(() => identity);
  value.pageMapId = '00000000-0000-4000-8000-000000000099';
  value.filename = 'Changed.pdf';
  assert.deepEqual(await pending, expected);
});

test('rejects descriptor access without invoking it and rejects extra fields', () => {
  let invoked = false;
  const raw = Object.defineProperty({ ...fixture() }, 'filename', {
    get() {
      invoked = true;
      return 'Unexpected.pdf';
    },
  });
  assert.throws(() => pdfIngestionInputIdentity(raw));
  assert.equal(invoked, false);
  assert.throws(() => pdfIngestionInputIdentity(Object.assign(fixture(), { schemaVersion: 1 })));
  assert.throws(() =>
    pdfIngestionInputIdentity(Object.assign(fixture(), { [Symbol.iterator]: () => [] })),
  );
});

test('accepts exact Unicode filename/input bounds without trimming or normalization', () => {
  const filename = '🙂'.repeat(251) + '.pdf';
  assert.equal(
    pdfIngestionInputIdentity({ ...fixture(), filename, byteLength: 1 }).input.filename,
    filename,
  );
  const spaced = '  retained name.pdf ';
  assert.equal(
    pdfIngestionInputIdentity({ ...fixture(), filename: spaced }).input.filename,
    spaced,
  );
});

for (const [name, change] of [
  ['uppercase identity', { principalId: 'AAAAAAAA-0000-4000-8000-000000000001' }],
  ['invalid reserved map', { pageMapId: 'not-an-id' }],
  ['wrong content hash', { contentSha256: 'G'.repeat(64) }],
  ['wrong configuration hash', { configurationSha256: 'b'.repeat(63) }],
  ['zero bytes', { byteLength: 0 }],
  ['excess bytes', { byteLength: 5242881 }],
  ['fractional bytes', { byteLength: 1.5 }],
  ['empty filename', { filename: '  ' }],
  ['filename over cap', { filename: '🙂'.repeat(252) + '.pdf' }],
  ['path separator', { filename: 'folder/file.pdf' }],
  ['control', { filename: 'file\n.pdf' }],
  ['malformed UTF16', { filename: '\uD800.pdf' }],
] as const) {
  test('refuses ' + name + ' before creating a queue identity', () => {
    assert.throws(() => pdfIngestionInputIdentity({ ...fixture(), ...change }));
  });
}
