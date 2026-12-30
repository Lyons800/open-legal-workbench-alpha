import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  canonicalPdfParserConfiguration,
  parsePdfParserConfigurationBytes,
  pdfPageMapBodyBytes,
  projectPdfSourceSpan,
  createSourceSpan,
  PdfPageMapError,
  PDF_PARSER_EXTRACTOR_ID,
  PDF_PARSER_PROFILE_ID,
  PDF_PARSER_VERSION,
  PDF_REPRESENTATION_PROFILE,
} from '../modules/evidence/index.js';
import { syntheticPdfParserConfiguration } from '../test-support/pdf-parser-configuration.js';
import type { PdfExtractionPort } from './pdf-extractionports.js';
import {
  PdfIngestionArtifactError,
  buildPdfIngestionArtifacts,
  snapshotPdfExtractionResult,
  type BuildPdfIngestionArtifactsInput,
} from './pdf-ingestion-artifacts.js';

type Mutable<T> = T extends Uint8Array
  ? Uint8Array
  : T extends readonly (infer U)[]
    ? Mutable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Mutable<T[K]> }
      : T;
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const hashText = (text: string) => hash(Buffer.from(text, 'utf8'));

/** Authored identity bytes and extraction metadata, NOT a valid parsed PDF or runtime proof. */
function fixture(
  texts = ['\uFEFFOwned € 🙂 e\u0301\r\f clause', '', 'Repeated clause\nend'],
): Mutable<BuildPdfIngestionArtifactsInput> {
  const originalBytes = Buffer.from('owned synthetic PDF original identity, not parser truth');
  const record = canonicalPdfParserConfiguration(syntheticPdfParserConfiguration(), hash);
  const configuration = {
    ...record,
    configuration: {
      ...record.configuration,
      python: { ...record.configuration.python },
      package: { ...record.configuration.package },
      policy: { ...record.configuration.policy },
      closure: record.configuration.closure.map((file) => ({ ...file })),
    },
  };
  let start = 0;
  const pages = texts.map((text, index) => {
    const end = start + Buffer.byteLength(text, 'utf8');
    const page = {
      page: index + 1,
      startByte: start,
      endByte: end,
      textSha256: hashText(text),
      state: text.trim() ? ('text-present' as const) : ('no-extractable-text' as const),
      warnings: index === 0 ? ['ANNOTATION_CONTENT_NOT_IN_TEXT'] : [],
    };
    start = end + 1;
    return page;
  });
  const normalizedText = texts.join('\n');
  return structuredClone({
    documentVersionId: '11000000-0000-4000-8000-000000000001',
    extractionVersionId: '22000000-0000-4000-8000-000000000002',
    pageMapId: '33000000-0000-4000-8000-000000000003',
    matterId: '44000000-0000-4000-8000-000000000004',
    originalBytes,
    originalSha256: hash(originalBytes),
    documentCreatedAt: '2026-11-01T01:02:03.123Z',
    extractionCreatedAt: '2026-11-02T02:03:04.456Z',
    pageMapCreatedAt: '2026-11-03T03:04:05.789Z',
    result: {
      kind: 'pdf',
      profileId: PDF_PARSER_PROFILE_ID,
      representationProfile: PDF_REPRESENTATION_PROFILE,
      normalizedText,
      textSha256: hashText(normalizedText),
      inputSha256: hash(originalBytes),
      warnings: ['ANNOTATION_CONTENT_NOT_IN_TEXT'],
      pages,
      extractorId: PDF_PARSER_EXTRACTOR_ID,
      extractorVersion: PDF_PARSER_VERSION,
      configurationSha256: configuration.sha256,
      configuration,
    },
  } satisfies BuildPdfIngestionArtifactsInput);
}
function frozenTree(value: unknown): void {
  if (value && typeof value === 'object') {
    assert.equal(Object.isFrozen(value), true);
    for (const child of Object.values(value)) frozenTree(child);
  }
}

test('deterministic replay retains real reserved IDs/timestamps, exact text and canonical config bytes', () => {
  const input = fixture();
  const first = buildPdfIngestionArtifacts(input);
  assert.deepEqual(buildPdfIngestionArtifacts(structuredClone(input)), first);
  assert.equal(first.documentVersion.id, input.documentVersionId);
  assert.equal(first.extractionVersion.id, input.extractionVersionId);
  assert.equal(first.pageMap.id, input.pageMapId);
  assert.equal(first.documentVersion.matterId, input.matterId);
  assert.equal(first.documentVersion.createdAt, input.documentCreatedAt);
  assert.equal(first.extractionVersion.createdAt, input.extractionCreatedAt);
  assert.equal(first.pageMap.createdAt, input.pageMapCreatedAt);
  assert.equal(first.extractionVersion.normalizedText, input.result.normalizedText);
  assert.equal(first.extractionVersion.schemaVersion, 1);
  assert.equal(first.documentVersion.schemaVersion, 1);
  assert.equal(first.configurationCanonicalJson, input.result.configuration.canonicalJson);
  assert.equal(
    parsePdfParserConfigurationBytes(
      Buffer.from(first.configurationCanonicalJson),
      first.configurationSha256,
      hash,
    ).sha256,
    first.extractionVersion.configurationSha256,
  );
  assert.equal(hash(pdfPageMapBodyBytes(first.pageMap)), first.pageMap.sha256);
  frozenTree(first);
  assert.equal('originalBytes' in first, false);
});

test('changing retained map identity/time changes only map identity, not original/extraction bytes', () => {
  const input = fixture();
  const first = buildPdfIngestionArtifacts(input);
  const second = buildPdfIngestionArtifacts({
    ...input,
    pageMapId: '33000000-0000-4000-8000-000000000099',
    pageMapCreatedAt: '2026-11-04T03:04:05.789Z',
  });
  assert.deepEqual(second.documentVersion, first.documentVersion);
  assert.deepEqual(second.extractionVersion, first.extractionVersion);
  assert.notEqual(second.pageMap.sha256, first.pageMap.sha256);
});

test('snapshot owns nested configuration/pages/warnings before an asynchronous handoff', async () => {
  const input = fixture();
  const expected = snapshotPdfExtractionResult(input.result);
  const port: PdfExtractionPort = () => Promise.resolve(input.result);
  const snapshot = snapshotPdfExtractionResult(await port(input.originalBytes));
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const consume = async () => {
    await held;
    return snapshot;
  };
  const pending = consume();
  input.result.normalizedText = 'caller changed source';
  input.result.warnings[0] = 'PARSER_WARNING_PRESENT';
  input.result.pages[0]!.warnings[0] = 'PARSER_WARNING_PRESENT';
  input.result.pages[0]!.endByte = 0;
  input.result.pages.push({ ...input.result.pages[0]! });
  input.result.configuration.configuration.closure[0]!.sha256 = '0'.repeat(64);
  input.result.configuration.configuration.python.version = '3.13.9';
  input.result.configuration.canonicalJson = '{}';
  release();
  assert.deepEqual(await pending, expected);
  frozenTree(snapshot);
  assert.notEqual(snapshot.configuration, input.result.configuration);
  assert.notEqual(snapshot.pages[0], input.result.pages[0]);
});

test('artifact output owns metadata through a held async handoff without retaining original bytes', async () => {
  const input = fixture();
  const artifacts = buildPdfIngestionArtifacts(input);
  const expected = structuredClone(artifacts);
  const pending = Promise.resolve().then(() => artifacts);
  input.originalBytes.fill(0);
  input.documentVersionId = 'caller changed identity';
  input.pageMapCreatedAt = 'caller changed time';
  input.result.pages[0]!.textSha256 = '0'.repeat(64);
  input.result.warnings.push('PARSER_WARNING_PRESENT');
  assert.deepEqual(await pending, expected);
  assert.throws(
    () => Object.assign(artifacts.extractionVersion, { normalizedText: 'mutated' }),
    TypeError,
  );
});

test('page projection uses exact UTF8 bytes across Unicode, blank pages and literal LF separators', () => {
  const input = fixture();
  const output = buildPdfIngestionArtifacts(input);
  const startByte = Buffer.byteLength('\uFEFFOwned ', 'utf8');
  const span = createSourceSpan(
    {
      documentVersion: output.documentVersion,
      extractionVersion: output.extractionVersion,
      id: '55000000-0000-4000-8000-000000000005',
      startByte,
      endByte: Buffer.byteLength(input.result.normalizedText, 'utf8'),
      createdAt: '2026-11-04T00:00:00Z',
    },
    hash,
  );
  const pageMap = {
    ...output.pageMap,
    pages: output.pageMap.pages.map((page) => ({ ...page, warnings: [...page.warnings] })),
  };
  const projected = projectPdfSourceSpan(
    {
      documentVersion: output.documentVersion,
      extractionVersion: output.extractionVersion,
      pageMap,
      span,
      limits: { maxPages: 128, maxTextBytes: 2097152 },
    },
    hash,
  );
  assert.deepEqual(projected.pages, [1, 3]);
  assert.equal(span.quote, input.result.normalizedText.slice('\uFEFFOwned '.length));
});

for (const texts of [
  [''],
  ['', ''],
  [' \t\r\f', '\uFEFF'],
  ['x'.repeat(2097152)],
  Array<string>(128).fill(''),
]) {
  test(
    'accepts bounded empty/whitespace/exact-cap authored page metadata: ' +
      texts.length +
      '/' +
      texts.reduce((n, text) => n + text.length, 0),
    () => {
      const output = buildPdfIngestionArtifacts(fixture(texts));
      assert.equal(output.pageMap.pageCount, texts.length);
      assert.equal(output.extractionVersion.normalizedText, texts.join('\n'));
    },
  );
}

const invalidInputs: ReadonlyArray<
  readonly [string, (input: Mutable<BuildPdfIngestionArtifactsInput>) => void]
> = [
  [
    'sparse page array',
    (input) => {
      input.result.pages = new Array<(typeof input.result.pages)[number]>(1);
    },
  ],
  [
    'sparse global warning array',
    (input) => {
      input.result.warnings = new Array<string>(1);
    },
  ],
  [
    'sparse page warning array',
    (input) => {
      input.result.pages[0]!.warnings = new Array<string>(1);
    },
  ],
  [
    'oversized canonical configuration',
    (input) => {
      input.result.configuration.canonicalJson = 'x'.repeat(2097153);
    },
  ],
  [
    'wrong original digest',
    (input) => {
      input.originalSha256 = '0'.repeat(64);
    },
  ],
  [
    'wrong result input digest',
    (input) => {
      input.result.inputSha256 = '0'.repeat(64);
    },
  ],
  [
    'changed original bytes',
    (input) => {
      input.originalBytes[0] = 0;
    },
  ],
  [
    'empty original',
    (input) => {
      input.originalBytes = new Uint8Array();
    },
  ],
  [
    'oversized original',
    (input) => {
      input.originalBytes = new Uint8Array(5242881);
    },
  ],
  [
    'wrong text digest',
    (input) => {
      input.result.textSha256 = '0'.repeat(64);
    },
  ],
  [
    'unpaired UTF16 surrogate',
    (input) => {
      input.result.normalizedText = '\uD800';
    },
  ],
  [
    'oversized UTF8 text',
    (input) => {
      input.result.normalizedText = '€'.repeat(699051);
    },
  ],
  [
    'wrong configuration digest',
    (input) => {
      input.result.configurationSha256 = '0'.repeat(64);
    },
  ],
  [
    'wrong configuration record digest',
    (input) => {
      input.result.configuration.sha256 = '0'.repeat(64);
    },
  ],
  [
    'noncanonical configuration bytes',
    (input) => {
      input.result.configuration.canonicalJson += '\n';
      input.result.configuration.sha256 = input.result.configurationSha256 = hashText(
        input.result.configuration.canonicalJson,
      );
    },
  ],
  [
    'contradictory configuration object',
    (input) => {
      input.result.configuration.configuration.python.version = '3.13.9';
    },
  ],
  [
    'zero pages',
    (input) => {
      input.result.pages = [];
    },
  ],
  [
    '129 pages',
    (input) => {
      input.result.pages = Array.from({ length: 129 }, () =>
        structuredClone(input.result.pages[0]!),
      );
    },
  ],
  [
    'page ordinal',
    (input) => {
      input.result.pages[0]!.page = 2;
    },
  ],
  [
    'page digest',
    (input) => {
      input.result.pages[0]!.textSha256 = '0'.repeat(64);
    },
  ],
  [
    'page state',
    (input) => {
      input.result.pages[0]!.state = 'no-extractable-text';
    },
  ],
  [
    'UTF8 split boundary',
    (input) => {
      input.result.pages[0]!.endByte = 1;
    },
  ],
  [
    'overlap',
    (input) => {
      input.result.pages[1]!.startByte--;
    },
  ],
  [
    'missing final coverage',
    (input) => {
      input.result.pages[2]!.endByte--;
    },
  ],
  [
    'non-LF page separator',
    (input) => {
      const end = input.result.pages[0]!.endByte;
      const bytes = Buffer.from(input.result.normalizedText);
      bytes[end] = 0x0d;
      input.result.normalizedText = bytes.toString('utf8');
      input.result.textSha256 = hash(bytes);
    },
  ],
  [
    'unknown global warning',
    (input) => {
      input.result.warnings = ['INVENTED_WARNING'];
    },
  ],
  [
    'page warning absent globally',
    (input) => {
      input.result.pages[0]!.warnings = ['EXTERNAL_LINK_NOT_FOLLOWED'];
    },
  ],
  [
    'duplicate warning',
    (input) => {
      input.result.warnings.push(input.result.warnings[0]!);
    },
  ],
  [
    'wrong document ID',
    (input) => {
      input.documentVersionId = 'not-an-id';
    },
  ],
  [
    'wrong extraction ID',
    (input) => {
      input.extractionVersionId = 'not-an-id';
    },
  ],
  [
    'wrong map ID',
    (input) => {
      input.pageMapId = 'not-an-id';
    },
  ],
  [
    'wrong matter ID',
    (input) => {
      input.matterId = 'not-an-id';
    },
  ],
  [
    'missing retained time',
    (input) => {
      input.pageMapCreatedAt = '';
    },
  ],
];
for (const [name, change] of invalidInputs) {
  test('refuses ' + name + ' without repair or fresh identity', () => {
    const input = fixture();
    change(input);
    const pageCodes: Readonly<Record<string, string>> = {
      'page ordinal': 'PAGE_MAP_RANGE_MISMATCH',
      'page digest': 'PAGE_MAP_TEXT_MISMATCH',
      'page state': 'PAGE_MAP_TEXT_MISMATCH',
      'UTF8 split boundary': 'PAGE_MAP_RANGE_MISMATCH',
      overlap: 'PAGE_MAP_RANGE_MISMATCH',
      'missing final coverage': 'PAGE_MAP_RANGE_MISMATCH',
      'non-LF page separator': 'PAGE_MAP_RANGE_MISMATCH',
    };
    const expectedCode = pageCodes[name];
    if (expectedCode) {
      assert.throws(
        () => buildPdfIngestionArtifacts(input),
        (error: unknown) => error instanceof PdfPageMapError && error.code === expectedCode,
      );
    } else assert.throws(() => buildPdfIngestionArtifacts(input));
  });
}

for (const key of [
  'profileId',
  'representationProfile',
  'extractorId',
  'extractorVersion',
] as const) {
  test('refuses wrong extraction ' + key, () => {
    const input = fixture();
    Object.assign(input.result, { [key]: 'unsupported' });
    assert.throws(() => buildPdfIngestionArtifacts(input));
  });
}

test('refuses resealed forbidden control without normalizing it away', () => {
  assert.throws(() => buildPdfIngestionArtifacts(fixture(['literal\u0000control'])));
});

for (const kind of ['pages iterator', 'warnings iterator', 'page index accessor'] as const) {
  test('snapshot refuses caller-owned ' + kind + ' before executing caller code', () => {
    const input = fixture(['owned text']);
    const page = input.result.pages[0]!;
    let calls = 0;
    if (kind === 'pages iterator') {
      Object.defineProperty(input.result.pages, Symbol.iterator, {
        value: function* () {
          calls++;
          for (let index = 0; index < 129; index++) yield page;
        },
      });
    } else if (kind === 'warnings iterator') {
      Object.defineProperty(input.result.warnings, Symbol.iterator, {
        value: function* () {
          calls++;
          input.result.normalizedText = 'mutated after text validation';
          yield 'ANNOTATION_CONTENT_NOT_IN_TEXT';
        },
      });
    } else {
      Object.defineProperty(input.result.pages, '0', {
        get() {
          calls++;
          input.result.normalizedText = 'mutated through index accessor';
          return page;
        },
      });
    }
    let rejected = false;
    try {
      snapshotPdfExtractionResult(input.result);
    } catch (error) {
      assert.equal(error instanceof PdfIngestionArtifactError, true);
      rejected = true;
    }
    assert.equal(calls, 0, 'must reject own callable behavior without executing it');
    assert.equal(rejected, true);
    assert.equal(input.result.normalizedText, 'owned text');
  });
}

test('builder snapshots reserved scalar data without executing an identity getter', () => {
  const input = fixture();
  const id = input.documentVersionId;
  let calls = 0;
  Object.defineProperty(input, 'documentVersionId', {
    enumerable: true,
    get() {
      calls++;
      return id;
    },
  });
  assert.throws(() => buildPdfIngestionArtifacts(input), PdfIngestionArtifactError);
  assert.equal(calls, 0);
});

test('bridge refuses duplicate configuration closure callbacks before running them', () => {
  const input = fixture();
  const files = [...input.result.configuration.configuration.closure];
  let calls = 0;
  Object.defineProperty(input.result.configuration.configuration.closure, 'map', {
    value() {
      calls++;
      return files;
    },
  });
  assert.throws(() => snapshotPdfExtractionResult(input.result));
  assert.equal(calls, 0);
});

test('snapshot refuses scalar and nested configuration getters without executing them', () => {
  for (const kind of ['text', 'configuration-python'] as const) {
    const input = fixture();
    let calls = 0;
    const target = kind === 'text' ? input.result : input.result.configuration.configuration.python;
    const key = kind === 'text' ? 'normalizedText' : 'version';
    Object.defineProperty(target, key, {
      enumerable: true,
      get() {
        calls++;
        return kind === 'text' ? 'owned text' : '3.13.5';
      },
    });
    assert.throws(() => snapshotPdfExtractionResult(input.result));
    assert.equal(calls, 0);
  }
});

for (const kind of ['Uint8Array', 'Buffer', 'offset-view'] as const) {
  test('original ' + kind + ' length getter cannot change captured bytes or nested result', () => {
    const input = fixture(['owned text']);
    const backing = new Uint8Array(kind === 'offset-view' ? 6 * 1024 * 1024 : 16).fill(7);
    const bytes =
      kind === 'Buffer'
        ? Buffer.from(backing)
        : kind === 'offset-view'
          ? new Uint8Array(backing.buffer, 19, 16)
          : backing;
    const expected = new Uint8Array(bytes);
    input.originalBytes = bytes;
    input.originalSha256 = input.result.inputSha256 = hash(expected);
    let calls = 0;
    Object.defineProperty(bytes, 'length', {
      get() {
        calls++;
        input.result.normalizedText = 'mutated from length getter';
        return 32;
      },
    });
    let artifacts: ReturnType<typeof buildPdfIngestionArtifacts> | undefined;
    try {
      artifacts = buildPdfIngestionArtifacts(input);
    } catch {
      /* Assert observable ownership below. */
    }
    assert.equal(calls, 0, 'must not read caller-owned length');
    assert.equal(input.result.normalizedText, 'owned text');
    assert.ok(artifacts);
    assert.equal(artifacts.documentVersion.byteLength, 16);
    assert.equal(artifacts.documentVersion.contentSha256, hash(expected));
  });
}

test('oversized original view is refused by intrinsic length before caller accessor/copy', () => {
  const input = fixture();
  const bytes = new Uint8Array(5242881);
  input.originalBytes = bytes;
  let calls = 0;
  Object.defineProperty(bytes, 'length', {
    get() {
      calls++;
      return 1;
    },
  });
  assert.throws(() => buildPdfIngestionArtifacts(input), PdfIngestionArtifactError);
  assert.equal(calls, 0);
});

for (const key of ['buffer', 'byteOffset', 'byteLength', 'constructor', Symbol.iterator] as const) {
  test('native original copy does not consult caller ' + String(key), () => {
    const input = fixture();
    const bytes = new Uint8Array(16).fill(11);
    const expected = new Uint8Array(bytes);
    const normalValue: unknown = Reflect.get(bytes, key);
    input.originalBytes = bytes;
    input.originalSha256 = input.result.inputSha256 = hash(expected);
    let calls = 0;
    Object.defineProperty(bytes, key, {
      get() {
        calls++;
        return normalValue;
      },
    });
    const artifacts = buildPdfIngestionArtifacts(input);
    assert.equal(calls, 0);
    assert.equal(artifacts.documentVersion.byteLength, expected.length);
    assert.equal(artifacts.documentVersion.contentSha256, hash(expected));
  });
}

test('empty original view cannot spoof the nonempty bound through an own length getter', () => {
  const input = fixture();
  const bytes = new Uint8Array();
  input.originalBytes = bytes;
  let calls = 0;
  Object.defineProperty(bytes, 'length', {
    get() {
      calls++;
      return 1;
    },
  });
  assert.throws(() => buildPdfIngestionArtifacts(input), PdfIngestionArtifactError);
  assert.equal(calls, 0);
});

test('exact 5MiB original view retains its actual bytes/hash without exposing a mutable buffer', () => {
  const input = fixture();
  input.originalBytes = new Uint8Array(5242880).fill(13);
  input.originalSha256 = input.result.inputSha256 = hash(input.originalBytes);
  const artifacts = buildPdfIngestionArtifacts(input);
  assert.equal(artifacts.documentVersion.byteLength, 5242880);
  assert.equal(artifacts.documentVersion.contentSha256, input.originalSha256);
  assert.equal('originalBytes' in artifacts, false);
});
