import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertDocumentVersion,
  assertExtractionVersion,
  assertSourceSpan,
  ContractValidationError,
  isDocumentVersion,
  isExtractionVersion,
  isSourceSpan,
  type DocumentVersion,
  type ExtractionVersion,
  type SourceSpan,
} from './index.js';

const id = '22a8dd45-9dc2-45ac-9c6d-100a506ce57b';
const digest = 'a'.repeat(64);
const createdAt = '2026-10-26T10:00:00Z';
const documentVersion: DocumentVersion = {
  schemaVersion: 1,
  id,
  matterId: 'ddcd9909-8d04-443e-a307-91d62b2caf55',
  contentSha256: digest,
  mediaType: 'application/pdf',
  byteLength: 12,
  createdAt,
};
const extractionVersion: ExtractionVersion = {
  schemaVersion: 1,
  id: '6c7c5676-c113-45bb-aac8-13d187c7baa6',
  documentVersionId: id,
  documentContentSha256: digest,
  normalizedText: 'Synthetic evidence.',
  textSha256: digest,
  textEncoding: 'utf-8',
  extractorId: 'synthetic-fixture',
  extractorVersion: '1.0.0',
  configurationSha256: digest,
  createdAt,
};
const span: SourceSpan = {
  schemaVersion: 1,
  id: '09d6e920-d4d6-44be-a89c-247be277992c',
  documentVersionId: id,
  documentContentSha256: digest,
  extractionVersionId: extractionVersion.id,
  extractionTextSha256: digest,
  offsetUnit: 'utf8-byte',
  startByte: 0,
  endByte: 9,
  quote: 'Synthetic',
  quoteSha256: digest,
  createdAt,
};

test('all wire contracts accept their declared shapes and reject unknown fields', () => {
  for (const [value, validate] of [
    [documentVersion, isDocumentVersion],
    [extractionVersion, isExtractionVersion],
    [span, isSourceSpan],
  ] as const) {
    assert.equal(validate(value), true);
    assert.equal(validate({ ...value, unsupportedExtension: true }), false);
  }
});

test('UUIDs, timestamps and lowercase SHA-256 digests are strict without coercion', () => {
  for (const invalid of [
    { ...documentVersion, id: 'not-a-uuid' },
    { ...documentVersion, createdAt: '2026-10-26' },
    { ...documentVersion, createdAt: '2026-02-30T10:00:00Z' },
    { ...documentVersion, contentSha256: 'A'.repeat(64) },
    { ...documentVersion, byteLength: '12' },
    { ...documentVersion, byteLength: -1 },
    { ...documentVersion, byteLength: Number.MAX_SAFE_INTEGER + 1 },
    { ...documentVersion, schemaVersion: 2 },
  ]) {
    assert.throws(() => assertDocumentVersion(invalid), ContractValidationError);
  }
});

test('each contract assertion rejects malformed input', () => {
  assert.throws(() => assertExtractionVersion({ ...extractionVersion, textEncoding: 'utf-16' }));
  assert.throws(() => assertSourceSpan({ ...span, offsetUnit: 'utf16-unit' }));
  assert.throws(() => assertSourceSpan({ ...span, startByte: 0.5 }));
  assert.throws(() => assertSourceSpan({ ...span, startByte: Number.MAX_SAFE_INTEGER + 1 }));
  assert.throws(() => assertSourceSpan({ ...span, endByte: Number.MAX_SAFE_INTEGER + 1 }));
  assert.throws(() => assertSourceSpan({ ...span, quote: '' }));
  assert.throws(() => assertSourceSpan(null));
});

test('validation neither mutates input nor embeds source values in errors', () => {
  const confidential = 'PRIVATE CUSTOMER MATERIAL';
  const input = Object.freeze({ ...documentVersion, byteLength: confidential });
  assert.throws(
    () => assertDocumentVersion(input),
    (error: unknown) => {
      assert.ok(error instanceof ContractValidationError);
      assert.equal(JSON.stringify(error).includes(confidential), false);
      assert.equal(error.message.includes(confidential), false);
      assert.equal(Object.isFrozen(error.issues), true);
      return true;
    },
  );
  assert.equal(input.byteLength, confidential);
});
