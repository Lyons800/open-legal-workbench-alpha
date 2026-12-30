import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { canonicalPdfParserConfiguration } from '../../modules/evidence/index.js';
import { syntheticPdfParserConfiguration } from '../../test-support/pdf-parser-configuration.js';
import { createDocumentExtractor, DocumentExtractionError } from './extractor.js';
import {
  createPdfDocumentExtractor,
  parsePdfExtractionResponse,
  PdfExtractionError,
} from './pdf-extractor.js';
import type { VerifiedPdfRuntime } from './pdf-runtime.js';

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const encode = (text: string) => Buffer.from(text, 'utf8');
const input = encode('Owned protocol-only original identity, not a parsed PDF.');
const configuration = canonicalPdfParserConfiguration(syntheticPdfParserConfiguration(), hash);
// Protocol fixtures are synthetic metadata, never a registered/operational runtime capability.
const runtime: VerifiedPdfRuntime = {
  directory: '/owned-not-executed',
  configuration,
  isolationProfile: 'linux-bubblewrap-v1',
};
function fixture(texts = ['\ufeffCafé e\u0301 😀', '', 'Repeated', 'Repeated']) {
  let cursor = 0;
  const pages = texts.map((text, index) => {
    const bytes = encode(text);
    const page = {
      page: index + 1,
      startByte: cursor,
      endByte: cursor + bytes.length,
      textSha256: hash(bytes),
      state: text.trim() ? 'text-present' : 'no-extractable-text',
      warnings: [] as string[],
    };
    cursor += bytes.length + 1;
    return page;
  });
  const normalizedText = texts.join('\n');
  return {
    kind: 'pdf',
    profileId: 'pypdf-7.4.2-strict-plain-structure-v2',
    representationProfile: 'pdf-exact-page-text-lf-v1',
    extractorId: 'open-legal-workbench-pypdf-native-text',
    extractorVersion: '7.4.2',
    configurationSha256: configuration.sha256,
    inputSha256: hash(input),
    normalizedText,
    textSha256: hash(encode(normalizedText)),
    pages,
    warnings: [] as string[],
  };
}
const parse = (value: unknown) =>
  parsePdfExtractionResponse(encode(JSON.stringify(value)), input, runtime);
const invalid = (error: unknown) =>
  error instanceof PdfExtractionError && error.code === 'PDF_INVALID_RESPONSE';

test('PDF protocol preserves exact Unicode, repeated physical pages, blank pages and single LF join', () => {
  const value = fixture(),
    result = parse(value);
  assert.equal(result.normalizedText, '\ufeffCafé e\u0301 😀\n\nRepeated\nRepeated');
  assert.equal(result.pages[1]!.startByte, result.pages[1]!.endByte);
  assert.equal(result.pages[1]!.state, 'no-extractable-text');
  assert.equal(result.pages[2]!.textSha256, result.pages[3]!.textSha256);
  assert.notEqual(result.pages[2]!.startByte, result.pages[3]!.startByte);
  assert.equal(result.configuration, configuration);
  assert.equal('id' in result, false);
  assert.equal('createdAt' in result, false);
  assert.equal('documentVersionId' in result, false);
  assert.equal('extractionVersionId' in result, false);
  assert.ok(
    Object.isFrozen(result) &&
      Object.isFrozen(result.pages) &&
      Object.isFrozen(result.pages[0]) &&
      Object.isFrozen(result.pages[0]!.warnings),
  );
  value.pages[0]!.warnings.push('PARSER_WARNING_PRESENT');
  value.warnings.push('PARSER_WARNING_PRESENT');
  assert.deepEqual(result.pages[0]!.warnings, []);
});
test('PDF protocol rejects stale original/config/text identities and unknown or legacy shapes', () => {
  const source = fixture();
  for (const value of [
    { ...source, inputSha256: 'b'.repeat(64) },
    { ...source, configurationSha256: 'b'.repeat(64) },
    { ...source, textSha256: 'b'.repeat(64) },
    { ...source, extractorVersion: '6.21.3' },
    { ...source, profileId: 'unknown' },
    { ...source, kind: 'legacy' },
    { ...source, extra: 'foreign payload' },
    {
      normalizedText: source.normalizedText,
      warnings: [],
      extractorId: 'open-legal-workbench-stdlib-text',
      extractorVersion: '1.0.0',
    },
  ])
    assert.throws(() => parse(value), invalid);
});
test('resealed bad page order, range, UTF8 split, digest and blank-page states never become page evidence', () => {
  for (const change of [
    (value: ReturnType<typeof fixture>) => {
      value.pages[0]!.page = 2;
    },
    (value: ReturnType<typeof fixture>) => {
      value.pages[0]!.startByte = 1;
    },
    (value: ReturnType<typeof fixture>) => {
      value.pages[0]!.endByte = 1;
    },
    (value: ReturnType<typeof fixture>) => {
      value.pages[2]!.startByte--;
    },
    (value: ReturnType<typeof fixture>) => {
      value.pages[1]!.state = 'text-present';
    },
    (value: ReturnType<typeof fixture>) => {
      value.pages[0]!.textSha256 = 'b'.repeat(64);
    },
    (value: ReturnType<typeof fixture>) => {
      value.pages.at(-1)!.endByte--;
    },
  ]) {
    const value = fixture();
    change(value);
    assert.throws(() => parse(value), invalid);
  }
});
test('per-page omissions must be fixed codes included in the bounded global disclosure', () => {
  const source = fixture(['Owned body only']);
  source.pages[0]!.warnings = [
    'ANNOTATION_CONTENT_NOT_IN_TEXT',
    'STATIC_ANNOTATION_APPEARANCE_NOT_IN_TEXT',
  ];
  assert.throws(() => parse(source), invalid);
  source.warnings = [...source.pages[0]!.warnings];
  assert.deepEqual(parse(source).warnings, source.warnings);
  for (const warnings of [
    ['RAW_PRIVATE_WARNING'],
    ['PARSER_WARNING_PRESENT', 'PARSER_WARNING_PRESENT'],
  ]) {
    assert.throws(() => parse({ ...fixture(), warnings }), invalid);
  }
});
test('PDF text/page limits and malformed scalar strings fail before a usable result', () => {
  for (const source of [
    fixture(['x'.repeat(2 * 1024 * 1024 + 1)]),
    fixture(Array.from({ length: 129 }, () => 'owned')),
    fixture(['\u0000']),
    fixture(['\u000b']),
    fixture(['\u0085']),
    fixture(['\ud800']),
  ]) {
    assert.throws(() => parse(source), invalid);
  }
  assert.doesNotThrow(() => parse(fixture(['\t\r\f\ufeff'])));
});
test('fixed PDF refusals retain their meaning without carrying parser diagnostics', () => {
  for (const code of [
    'PDF_ENCRYPTED',
    'PDF_UNSUPPORTED_FORM_OR_XFA',
    'PDF_UNAPPLIED_REDACTION',
    'PDF_JAVASCRIPT_NOT_SUPPORTED',
    'PDF_OPTIONAL_FEATURE_UNAVAILABLE',
    'PDF_PAGE_LIMIT',
  ]) {
    assert.throws(
      () => parse({ error: code }),
      (error: unknown) => error instanceof PdfExtractionError && error.code === code,
    );
  }
  assert.throws(() => parse({ error: 'private source text' }), invalid);
  assert.throws(() => parse({ error: 'PDF_ENCRYPTED', detail: 'private source text' }), invalid);
});
test('an unregistered physical metadata object cannot authorize the actual PDF factory', async () => {
  await assert.rejects(
    createPdfDocumentExtractor(runtime)(input),
    (error: unknown) =>
      error instanceof PdfExtractionError && error.code === 'PDF_RUNTIME_UNAVAILABLE',
  );
  await assert.rejects(
    createPdfDocumentExtractor(runtime)(new Uint8Array(5 * 1024 * 1024 + 1)),
    (error: unknown) => error instanceof PdfExtractionError && error.code === 'PDF_INPUT_TOO_LARGE',
  );
});
test('the legacy factory still refuses PDF instead of widening its closed text/DOCX protocol', async () => {
  await assert.rejects(
    createDocumentExtractor('development-subprocess-v1')(input, 'application/pdf'),
    (error: unknown) =>
      error instanceof DocumentExtractionError && error.code === 'UNSUPPORTED_MEDIA_TYPE',
  );
});

for (const kind of ['Uint8Array', 'Buffer', 'offset view'] as const) {
  test(
    'factory snapshots intrinsic ' +
      kind +
      ' bytes without reading caller length/buffer/iterator properties',
    async () => {
      const raw =
        kind === 'Buffer'
          ? Buffer.alloc(16, 7)
          : kind === 'offset view'
            ? new Uint8Array(new ArrayBuffer(6 * 1024 * 1024), 17, 16).fill(7)
            : new Uint8Array(16).fill(7);
      let calls = 0;
      Object.defineProperty(raw, 'length', {
        get() {
          calls++;
          return 32;
        },
      });
      Object.defineProperty(raw, 'byteLength', {
        get() {
          calls++;
          return 1;
        },
      });
      Object.defineProperty(raw, 'buffer', {
        get() {
          calls++;
          return new ArrayBuffer(1);
        },
      });
      Object.defineProperty(raw, 'byteOffset', {
        get() {
          calls++;
          return 0;
        },
      });
      Object.defineProperty(raw, 'constructor', {
        get() {
          calls++;
          return Uint8Array;
        },
      });
      Object.defineProperty(raw, Symbol.iterator, {
        value: function* () {
          calls++;
          yield 255;
        },
      });
      await assert.rejects(
        createPdfDocumentExtractor(runtime)(raw),
        (error: unknown) =>
          error instanceof PdfExtractionError && error.code === 'PDF_RUNTIME_UNAVAILABLE',
      );
      assert.equal(calls, 0);
    },
  );
}
for (const [size, reported, code] of [
  [0, 16, 'PDF_INVALID_INPUT'],
  [5 * 1024 * 1024 + 1, 16, 'PDF_INPUT_TOO_LARGE'],
] as const) {
  test(
    'intrinsic original size ' + size + ' cannot be replaced by caller-reported length',
    async () => {
      const raw = new Uint8Array(size);
      let calls = 0;
      Object.defineProperty(raw, 'length', {
        get() {
          calls++;
          return reported;
        },
      });
      await assert.rejects(
        createPdfDocumentExtractor(runtime)(raw),
        (error: unknown) => error instanceof PdfExtractionError && error.code === code,
      );
      assert.equal(calls, 0);
    },
  );
}
test('own iterator is never used to copy a typed original', async () => {
  const raw = new Uint8Array(16);
  let calls = 0;
  Object.defineProperty(raw, Symbol.iterator, {
    value: function* () {
      calls++;
      yield 255;
    },
  });
  await assert.rejects(
    createPdfDocumentExtractor(runtime)(raw),
    (error: unknown) =>
      error instanceof PdfExtractionError && error.code === 'PDF_RUNTIME_UNAVAILABLE',
  );
  assert.equal(calls, 0);
});
