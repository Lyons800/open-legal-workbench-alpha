import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type {
  DocumentVersion,
  ExtractionVersion,
  PdfPageMap,
} from '@open-legal-workbench/contracts';
import {
  createSourceSpan,
  EvidenceError,
  PdfPageMapError,
  pdfPageMapDigest,
  pdfPageMapBodyBytes,
  projectPdfSourceSpan,
  validatePdfPageMap,
  type PdfPageMapBinding,
} from '../index.js';

// Authored strings only: no original PDF or parser/fidelity capability is represented.
const encoder = new TextEncoder();
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const hash = (text: string): string => sha256(encoder.encode(text));
const id = '22a8dd45-9dc2-45ac-9c6d-100a506ce57b';
const otherId = '6c7c5676-c113-45bb-aac8-13d187c7baa6';
const createdAt = '2026-11-05T04:00:00Z';

function fixture(texts: string[]): PdfPageMapBinding {
  const documentVersion: DocumentVersion = {
    schemaVersion: 1,
    id,
    matterId: otherId,
    contentSha256: hash('owned original identity'),
    mediaType: 'application/pdf',
    byteLength: 23,
    createdAt,
  };
  const normalizedText = texts.join('\n');
  const extractionVersion: ExtractionVersion = {
    schemaVersion: 1,
    id: otherId,
    documentVersionId: id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText,
    textSha256: hash(normalizedText),
    textEncoding: 'utf-8',
    extractorId: 'owned-synthetic-page-text',
    extractorVersion: '1',
    configurationSha256: hash('synthetic exact LF join'),
    createdAt,
  };
  let startByte = 0;
  const pages = texts.map((text, index): PdfPageMap['pages'][number] => {
    const page = {
      page: index + 1,
      startByte,
      endByte: startByte + encoder.encode(text).length,
      textSha256: hash(text),
      state: text.trim().length ? ('text-present' as const) : ('no-extractable-text' as const),
      warnings: [] as string[],
    };
    startByte = page.endByte + 1;
    return page;
  });
  const body: Omit<PdfPageMap, 'sha256'> = {
    schemaVersion: 1,
    id,
    documentVersionId: id,
    documentContentSha256: documentVersion.contentSha256,
    extractionVersionId: otherId,
    extractionTextSha256: extractionVersion.textSha256,
    extractorId: extractionVersion.extractorId,
    extractorVersion: extractionVersion.extractorVersion,
    configurationSha256: extractionVersion.configurationSha256,
    representationProfile: 'pdf-exact-page-text-lf-v1',
    offsetUnit: 'utf8-byte',
    pageCount: pages.length,
    pages,
    createdAt,
  };
  return {
    documentVersion,
    extractionVersion,
    pageMap: { ...body, sha256: pdfPageMapDigest(body, sha256) },
    limits: { maxPages: 128, maxTextBytes: 2 * 1024 * 1024 },
  };
}
function code(expected: string): (error: unknown) => boolean {
  return (error) =>
    (error instanceof PdfPageMapError || error instanceof EvidenceError) && error.code === expected;
}
function span(input: PdfPageMapBinding, startByte: number, endByte: number) {
  return createSourceSpan({ ...input, id, startByte, endByte, createdAt }, sha256);
}
function reseal(input: PdfPageMapBinding): void {
  input.pageMap.sha256 = pdfPageMapDigest(input.pageMap, sha256);
}

test('exact page bytes preserve BOM, decomposed accents, emoji and permitted controls', () => {
  const input = fixture(['\ufeffÉire e\u0301 😀\t\r\f', '', 'Second\nline', '']);
  const map = validatePdfPageMap(input, sha256);
  assert.equal(map.pages[0]!.endByte, encoder.encode('\ufeffÉire e\u0301 😀\t\r\f').length);
  assert.equal(map.pages[1]!.startByte, map.pages[1]!.endByte);
  assert.equal(
    map.pages[3]!.endByte,
    encoder.encode(input.extractionVersion.normalizedText).length,
  );
  assert.equal(
    input.extractionVersion.normalizedText,
    '\ufeffÉire e\u0301 😀\t\r\f\n\nSecond\nline\n',
  );
  assert.notEqual(hash('e\u0301'), hash('é'));
});

test('all empty and whitespace pages map exactly without becoming meaningful quotations', () => {
  for (const pages of [[''], ['', '', ''], [' \t', '\r\f']]) {
    const input = fixture(pages);
    assert.equal(
      validatePdfPageMap(input, sha256).pages.every((page) => page.state === 'no-extractable-text'),
      true,
    );
    const length = encoder.encode(input.extractionVersion.normalizedText).length;
    if (length)
      assert.throws(
        () =>
          projectPdfSourceSpan(
            {
              ...input,
              span: span(input, 0, length),
            },
            sha256,
          ),
        code('PAGE_MAP_NO_QUOTED_TEXT'),
      );
  }
});

test('repeated quotations project by exact historical offsets, not first text match', () => {
  const input = fixture(['Same clause.', '', 'Same clause.']);
  const page = input.pageMap.pages[2]!;
  const projected = projectPdfSourceSpan(
    {
      ...input,
      span: span(input, page.startByte, page.endByte),
    },
    sha256,
  );
  assert.deepEqual(projected.pages, [3]);
  assert.equal(projected.pageMapSha256, input.pageMap.sha256);
});

test('cross-page quotations retain physical ordinals and exclude empty-page intersections', () => {
  const input = fixture(['éA', '', '😀B']);
  assert.deepEqual(
    projectPdfSourceSpan(
      {
        ...input,
        span: span(input, 2, encoder.encode(input.extractionVersion.normalizedText).length),
      },
      sha256,
    ).pages,
    [1, 3],
  );
  const separator = input.pageMap.pages[0]!.endByte;
  assert.throws(
    () =>
      projectPdfSourceSpan(
        {
          ...input,
          span: span(input, separator, separator + 1),
        },
        sha256,
      ),
    code('PAGE_MAP_NO_QUOTED_TEXT'),
  );
});

test('exact single-LF separator accounting rejects gaps, overlaps, missing and trailing bytes', () => {
  const cases: ((input: PdfPageMapBinding) => void)[] = [
    (input) => {
      input.pageMap.pages[0]!.startByte = 1;
    },
    (input) => {
      input.pageMap.pages[1]!.startByte -= 1;
    },
    (input) => {
      input.pageMap.pages[1]!.startByte += 1;
    },
    (input) => {
      input.pageMap.pages[1]!.endByte -= 1;
    },
    (input) => {
      input.pageMap.pages[1]!.endByte += 1;
    },
    (input) => {
      input.pageMap.pages[1]!.endByte = 0;
    },
    (input) => {
      input.pageMap.pages[1]!.page = 1;
    },
    (input) => {
      input.pageMap.pageCount += 1;
    },
  ];
  for (const mutate of cases) {
    const input = fixture(['ab', 'cd']);
    mutate(input);
    reseal(input);
    assert.throws(() => validatePdfPageMap(input, sha256), code('PAGE_MAP_RANGE_MISMATCH'));
  }
  const wrongSeparator = fixture(['abXcd']);
  wrongSeparator.pageMap.pages = [
    { ...wrongSeparator.pageMap.pages[0]!, endByte: 2, textSha256: hash('ab') },
    {
      ...wrongSeparator.pageMap.pages[0]!,
      page: 2,
      startByte: 3,
      endByte: 5,
      textSha256: hash('cd'),
    },
  ];
  wrongSeparator.pageMap.pageCount = 2;
  reseal(wrongSeparator);
  assert.throws(() => validatePdfPageMap(wrongSeparator, sha256), code('PAGE_MAP_RANGE_MISMATCH'));
});

test('UTF-8 boundaries, per-page hashes, states and complete extraction hashes are authoritative', () => {
  const split = fixture(['é😀']);
  split.pageMap.pages[0]!.endByte = 1;
  reseal(split);
  assert.throws(() => validatePdfPageMap(split, sha256), code('PAGE_MAP_RANGE_MISMATCH'));
  for (const change of ['hash', 'state'] as const) {
    const input = fixture(['Text']);
    if (change === 'hash') input.pageMap.pages[0]!.textSha256 = '0'.repeat(64);
    else input.pageMap.pages[0]!.state = 'no-extractable-text';
    reseal(input);
    assert.throws(() => validatePdfPageMap(input, sha256), code('PAGE_MAP_TEXT_MISMATCH'));
  }
  const changed = fixture(['Text']);
  changed.extractionVersion.normalizedText = 'Other';
  assert.throws(() => validatePdfPageMap(changed, sha256), code('EXTRACTION_HASH_MISMATCH'));
});

test('original, extraction, extractor and configuration mismatches cannot retarget a map', () => {
  for (const key of [
    'documentVersionId',
    'documentContentSha256',
    'extractionVersionId',
    'extractionTextSha256',
    'extractorId',
    'extractorVersion',
    'configurationSha256',
  ] as const) {
    const input = fixture(['Text']);
    input.pageMap[key] =
      key.endsWith('Id') && key !== 'extractorId'
        ? otherId
        : key.endsWith('Sha256')
          ? '0'.repeat(64)
          : 'different';
    if (key === 'extractionVersionId') input.pageMap[key] = id;
    reseal(input);
    assert.throws(() => validatePdfPageMap(input, sha256), code('PAGE_MAP_IDENTITY_MISMATCH'));
  }
  const input = fixture(['Text']);
  input.documentVersion.mediaType = 'text/plain';
  assert.throws(() => validatePdfPageMap(input, sha256), code('PAGE_MAP_IDENTITY_MISMATCH'));
});

test('malformed Unicode and excluded controls fail without lossy encoding or stripping', () => {
  for (const text of ['bad\ud800', '\udc00bad']) {
    assert.throws(() => validatePdfPageMap(fixture([text]), sha256), code('INVALID_UNICODE'));
  }
  for (const text of ['a\0b', 'a\vb', 'a\u001fb', 'a\u007fb', 'a\u0085b']) {
    assert.throws(
      () => validatePdfPageMap(fixture([text]), sha256),
      code('PAGE_MAP_UNSUPPORTED_CONTROL'),
    );
  }
});

test('map digest binds warnings/metadata and ignores caller object insertion order', () => {
  const input = fixture(['Text']);
  const reordered = Object.fromEntries(Object.entries(input.pageMap).reverse()) as PdfPageMap;
  assert.equal(pdfPageMapDigest(reordered, sha256), input.pageMap.sha256);
  input.pageMap.pages[0]!.warnings.push('ORDER_UNASSESSED');
  assert.throws(() => validatePdfPageMap(input, sha256), code('PAGE_MAP_HASH_MISMATCH'));
  reseal(input);
  assert.equal(validatePdfPageMap(input, sha256).pages[0]!.warnings[0], 'ORDER_UNASSESSED');
  assert.throws(() => validatePdfPageMap(input, () => 'invalid'), code('INVALID_HASH_ADAPTER'));
});

test('limits are caller-owned, exact on bytes/pages and never imply an adopted runtime profile', () => {
  const input = fixture(['é', '😀']);
  const byteLength = encoder.encode(input.extractionVersion.normalizedText).length;
  validatePdfPageMap({ ...input, limits: { maxPages: 2, maxTextBytes: byteLength } }, sha256);
  for (const limits of [
    { maxPages: 1, maxTextBytes: byteLength },
    { maxPages: 2, maxTextBytes: byteLength - 1 },
  ]) {
    assert.throws(
      () => validatePdfPageMap({ ...input, limits }, sha256),
      code('PAGE_MAP_LIMIT_EXCEEDED'),
    );
  }
  for (const limits of [
    { maxPages: 0, maxTextBytes: 10 },
    { maxPages: 2, maxTextBytes: -1 },
    { maxPages: Number.MAX_SAFE_INTEGER + 1, maxTextBytes: 10 },
  ]) {
    assert.throws(
      () => validatePdfPageMap({ ...input, limits }, sha256),
      code('INVALID_PAGE_MAP_LIMITS'),
    );
  }
});

test('validated maps and projections are deeply frozen copies, leaving callers mutable', () => {
  const input = fixture(['Text']);
  const accepted = validatePdfPageMap(input, sha256);
  const projected = projectPdfSourceSpan({ ...input, span: span(input, 0, 4) }, sha256);
  assert.ok(Object.isFrozen(accepted));
  assert.ok(Object.isFrozen(accepted.pages));
  assert.ok(Object.isFrozen(accepted.pages[0]));
  assert.ok(Object.isFrozen(accepted.pages[0]!.warnings));
  assert.ok(Object.isFrozen(projected.pages));
  assert.equal(Object.isFrozen(input.pageMap.pages[0]), false);
  input.pageMap.pages[0]!.warnings.push('CALLER_CHANGED');
  input.pageMap.pages[0]!.endByte = 0;
  assert.equal(accepted.pages[0]!.endByte, 4);
  assert.deepEqual(accepted.pages[0]!.warnings, []);
  const changedSpan = span(fixture(['Text']), 0, 4);
  assert.throws(
    () =>
      projectPdfSourceSpan(
        {
          ...fixture(['Text']),
          span: { ...changedSpan, extractionVersionId: id },
        },
        sha256,
      ),
    code('EXTRACTION_VERSION_MISMATCH'),
  );
});

test('canonical map persistence bytes retain the historical digest and own their buffers', () => {
  const input = fixture(['Text']);
  const validated = validatePdfPageMap(input, sha256);
  const first = pdfPageMapBodyBytes(validated);
  const second = pdfPageMapBodyBytes(validated);
  const parsed = JSON.parse(new TextDecoder().decode(first)) as Record<string, unknown>;
  assert.equal(Object.hasOwn(parsed, 'sha256'), false);
  assert.deepEqual({ ...parsed, sha256: validated.sha256 }, validated);
  assert.equal(sha256(first), validated.sha256);
  assert.equal(sha256(first), '4b69c80471ae26be0f3442ab80fd6bce0b19823460927fd162a8b4982c3d0400');
  first.fill(0);
  assert.equal(sha256(second), validated.sha256);
  input.pageMap.pages[0]!.warnings.push('CALLER_CHANGED');
  assert.equal(sha256(pdfPageMapBodyBytes(validated)), validated.sha256);
});
