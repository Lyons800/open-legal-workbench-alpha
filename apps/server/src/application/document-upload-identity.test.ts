import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  documentUploadArgumentsIdentity,
  type DocumentUploadArguments,
} from './document-upload-identity.js';

const input: DocumentUploadArguments = {
  schemaVersion: 2,
  profile: 'mixed-docx-txt-pdf-v1',
  intakeProfile: 'native-pdf-intake-v1',
  filename: 'notice.pdf',
  mediaType: 'application/pdf',
  contentSha256: 'a'.repeat(64),
  byteLength: 1,
  configurationSha256: 'b'.repeat(64),
};
function invalid(raw: unknown) {
  assert.throws(() => documentUploadArgumentsIdentity(raw), TypeError);
}

test('upload arguments have a fixed canonical digest independent of supplied property order', () => {
  const result = documentUploadArgumentsIdentity(input);
  assert.equal(
    result.canonicalJson,
    '{"schemaVersion":2,"profile":"mixed-docx-txt-pdf-v1","intakeProfile":"native-pdf-intake-v1","filename":"notice.pdf","mediaType":"application/pdf","contentSha256":"' +
      'a'.repeat(64) +
      '","byteLength":1,"configurationSha256":"' +
      'b'.repeat(64) +
      '"}',
  );
  assert.equal(result.sha256, 'bb3e0ea08afb4421d32e4821b19c373e2e603299ee33e082d43b05282d4a10fe');
  assert.deepEqual(
    documentUploadArgumentsIdentity(Object.fromEntries(Object.entries(input).reverse())),
    result,
  );
  assert.ok(Object.isFrozen(result));
});

test('every upload intent field binds retries; server identities and clocks are excluded', () => {
  const original = documentUploadArgumentsIdentity(input).sha256;
  for (const patch of [
    { filename: 'notice  .pdf' },
    { filename: 'NOTICE.pdf' },
    { contentSha256: 'c'.repeat(64) },
    { byteLength: 2 },
    { configurationSha256: 'c'.repeat(64) },
    { intakeProfile: 'docx-txt-intake-v1', mediaType: 'text/plain', configurationSha256: null },
  ])
    assert.notEqual(documentUploadArgumentsIdentity({ ...input, ...patch }).sha256, original);
  for (const key of ['operationId', 'principalId', 'matterId', 'documentVersionId', 'createdAt']) {
    invalid({ ...input, [key]: '22a8dd45-9dc2-45ac-9c6d-100a506ce57b' });
  }
});

test('legacy operation identity is separate and cannot smuggle a PDF configuration', () => {
  const text: DocumentUploadArguments = {
    ...input,
    intakeProfile: 'docx-txt-intake-v1',
    mediaType: 'text/plain',
    configurationSha256: null,
  };
  const docx = {
    ...text,
    mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
  assert.notEqual(
    documentUploadArgumentsIdentity(text).sha256,
    documentUploadArgumentsIdentity(docx).sha256,
  );
  for (const patch of [
    { configurationSha256: input.configurationSha256 },
    { mediaType: 'application/pdf' },
    { intakeProfile: 'future-profile' },
    { profile: 'future-corpus' },
    { schemaVersion: 1 },
  ])
    invalid({ ...text, ...patch });
  for (const patch of [
    { mediaType: 'text/plain' },
    { configurationSha256: null },
    { configurationSha256: 'B'.repeat(64) },
    { configurationSha256: 'b'.repeat(63) },
  ]) {
    invalid({ ...input, ...patch });
  }
});

test('filename identity preserves whitespace, Unicode normalization and exact code points', () => {
  const sha = (filename: string) => documentUploadArgumentsIdentity({ ...input, filename }).sha256;
  assert.notEqual(sha(' Éire.pdf '), sha('Éire.pdf'));
  assert.notEqual(sha('é.pdf'), sha('e\u0301.pdf'));
  sha('👩'.repeat(255));
  for (const filename of [
    '',
    ' \n',
    'x/y.pdf',
    'x\\y.pdf',
    'x\u0000.pdf',
    'x\u007f.pdf',
    '\ud800',
    '👩'.repeat(256),
    'a'.repeat(511),
  ])
    invalid({ ...input, filename });
});

test('original size and content identity are bounded and exact', () => {
  documentUploadArgumentsIdentity({ ...input, byteLength: 5_242_880 });
  for (const byteLength of [0, -1, 1.5, NaN, Infinity, 5_242_881, '1'])
    invalid({ ...input, byteLength });
  for (const contentSha256 of ['A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64), null]) {
    invalid({ ...input, contentSha256 });
  }
});

test('only closed own-data snapshots are accepted without invoking property accessors', () => {
  let reads = 0;
  for (const key of Object.keys(input)) {
    const getter = { ...input };
    Object.defineProperty(getter, key, {
      enumerable: true,
      get() {
        reads++;
        return input[key as keyof DocumentUploadArguments];
      },
    });
    invalid(getter);
  }
  assert.equal(reads, 0);
  for (const raw of [
    null,
    [],
    Object.create(input),
    { ...input, extra: true },
    { ...input, [Symbol('hidden')]: true },
  ])
    invalid(raw);
  const hidden = { ...input };
  Object.defineProperty(hidden, 'filename', { value: input.filename, enumerable: false });
  invalid(hidden);
  const missing = { ...input } as Partial<DocumentUploadArguments>;
  Reflect.deleteProperty(missing, 'filename');
  invalid(missing);
  assert.deepEqual(
    documentUploadArgumentsIdentity(Object.assign(Object.create(null), input)),
    documentUploadArgumentsIdentity(input),
  );
});
