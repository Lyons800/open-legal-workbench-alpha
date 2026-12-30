import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type {
  DocumentVersion,
  ExtractionVersion,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import {
  createSourceSpan,
  EvidenceError,
  resolveEvidence,
  type EvidenceErrorCode,
} from './index.js';

const encoder = new TextEncoder();
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const createdAt = '2026-10-26T12:00:00Z';
const documentVersion: DocumentVersion = {
  schemaVersion: 1,
  id: '62d39af1-1910-4fc4-8bf2-9804ba65336f',
  matterId: '21b7dc43-e611-41c4-9d12-1c1c905f6a7b',
  contentSha256: sha256(encoder.encode('owned synthetic original bytes')),
  mediaType: 'text/plain',
  byteLength: encoder.encode('owned synthetic original bytes').length,
  createdAt,
};

function extraction(text: string): ExtractionVersion {
  return {
    schemaVersion: 1,
    id: 'e14cc50f-21c8-4f29-a79e-c2ed20b06d81',
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText: text,
    textSha256: sha256(encoder.encode(text)),
    textEncoding: 'utf-8',
    extractorId: 'owned-synthetic-fixtures',
    extractorVersion: '1.0.0',
    configurationSha256: sha256(encoder.encode('configuration')),
    createdAt,
  };
}

function spanFor(extractionVersion: ExtractionVersion, quote: string): Readonly<SourceSpan> {
  const characterIndex = extractionVersion.normalizedText.indexOf(quote);
  assert.notEqual(characterIndex, -1);
  const startByte = encoder.encode(
    extractionVersion.normalizedText.slice(0, characterIndex),
  ).length;
  return createSourceSpan(
    {
      documentVersion,
      extractionVersion,
      id: '757d0630-88e7-4d62-89a6-58f2f9fd9ca5',
      startByte,
      endByte: startByte + encoder.encode(quote).length,
      createdAt,
    },
    sha256,
  );
}

function code(expected: EvidenceErrorCode): (error: unknown) => boolean {
  return (error) => error instanceof EvidenceError && error.code === expected;
}

test('UTF-8 anchors resolve accents, smart quotes and emoji exactly', () => {
  const extractionVersion = extraction('Éire: “café ☘️ 😀” — notice 30 days.');
  const quote = '“café ☘️ 😀”';
  const span = spanFor(extractionVersion, quote);
  assert.equal(span.startByte, encoder.encode('Éire: ').length);
  assert.equal(span.endByte - span.startByte, encoder.encode(quote).length);
  assert.notEqual(span.endByte - span.startByte, quote.length);
  assert.equal(resolveEvidence({ documentVersion, extractionVersion, span }, sha256).quote, quote);
});

test('leading and interior U+FEFF are preserved in exact quote and hash round trips', () => {
  for (const text of ['\uFEFFNotice is 30 days.', 'The agreement says: \uFEFFNotice is 30 days.']) {
    const extractionVersion = extraction(text);
    const quote = '\uFEFFNotice is 30 days.';
    const span = spanFor(extractionVersion, quote);
    assert.equal(span.endByte - span.startByte, encoder.encode(quote).length);
    assert.equal(span.quoteSha256, sha256(encoder.encode(quote)));
    assert.notEqual(span.quoteSha256, sha256(encoder.encode(quote.slice(1))));
    assert.equal(
      resolveEvidence({ documentVersion, extractionVersion, span }, sha256).quote,
      quote,
    );
  }
});

test('ranges cannot split code points or escape the exact extraction', () => {
  const extractionVersion = extraction('é😀z');
  for (const [startByte, endByte] of [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 6],
  ]) {
    assert.throws(
      () =>
        createSourceSpan(
          {
            documentVersion,
            extractionVersion,
            id: '757d0630-88e7-4d62-89a6-58f2f9fd9ca5',
            startByte: startByte!,
            endByte: endByte!,
            createdAt,
          },
          sha256,
        ),
      code('INVALID_UTF8_BOUNDARY'),
    );
  }
  for (const [startByte, endByte] of [
    [-1, 2],
    [0, 0],
    [3, 2],
    [0, 100],
    [0.5, 2],
    [0, Number.NaN],
    [0, Number.MAX_SAFE_INTEGER + 1],
  ]) {
    assert.throws(
      () =>
        createSourceSpan(
          {
            documentVersion,
            extractionVersion,
            id: '757d0630-88e7-4d62-89a6-58f2f9fd9ca5',
            startByte: startByte!,
            endByte: endByte!,
            createdAt,
          },
          sha256,
        ),
      code('INVALID_RANGE'),
    );
  }
});

test('document and extraction identity/hash mismatches fail closed', () => {
  const extractionVersion = extraction('The notice period is 30 days.');
  const span = spanFor(extractionVersion, '30 days');
  const otherId = 'a4d080b6-2fb4-4e74-afc2-40ac953c7f40';
  for (const [changed, expected] of [
    [{ ...span, documentVersionId: otherId }, 'DOCUMENT_VERSION_MISMATCH'],
    [{ ...span, documentContentSha256: '0'.repeat(64) }, 'DOCUMENT_HASH_MISMATCH'],
    [{ ...span, extractionVersionId: otherId }, 'EXTRACTION_VERSION_MISMATCH'],
    [{ ...span, extractionTextSha256: '0'.repeat(64) }, 'EXTRACTION_HASH_MISMATCH'],
  ] as const) {
    assert.throws(
      () => resolveEvidence({ documentVersion, extractionVersion, span: changed }, sha256),
      code(expected),
    );
  }
  assert.throws(
    () =>
      resolveEvidence(
        { documentVersion: { ...documentVersion, id: otherId }, extractionVersion, span },
        sha256,
      ),
    code('DOCUMENT_VERSION_MISMATCH'),
  );
  assert.throws(
    () =>
      resolveEvidence(
        {
          documentVersion,
          extractionVersion: { ...extractionVersion, documentContentSha256: '0'.repeat(64) },
          span,
        },
        sha256,
      ),
    code('DOCUMENT_HASH_MISMATCH'),
  );
});

test('quotes and digests are verified without Unicode normalization or fuzzy matching', () => {
  const extractionVersion = extraction('The café requires 30 days’ notice.');
  const span = spanFor(extractionVersion, 'café');
  assert.throws(
    () =>
      resolveEvidence(
        { documentVersion, extractionVersion, span: { ...span, quote: 'cafe\u0301' } },
        sha256,
      ),
    code('QUOTE_MISMATCH'),
  );
  assert.throws(
    () =>
      resolveEvidence(
        { documentVersion, extractionVersion, span: { ...span, quoteSha256: '0'.repeat(64) } },
        sha256,
      ),
    code('QUOTE_HASH_MISMATCH'),
  );
  assert.throws(
    () =>
      resolveEvidence(
        {
          documentVersion,
          extractionVersion: { ...extractionVersion, normalizedText: 'Different text' },
          span,
        },
        sha256,
      ),
    code('EXTRACTION_HASH_MISMATCH'),
  );
});

test('historical spans cannot silently retarget to a fresh extraction', () => {
  const historical = extraction('The notice period is 30 days.');
  const span = spanFor(historical, '30 days');
  const current = {
    ...extraction('The notice period is 60 days.'),
    id: '51f5ae1a-83d4-479a-a073-3a134c65cc39',
  };
  assert.throws(
    () => resolveEvidence({ documentVersion, extractionVersion: current, span }, sha256),
    code('EXTRACTION_VERSION_MISMATCH'),
  );
  assert.equal(
    resolveEvidence({ documentVersion, extractionVersion: historical, span }, sha256).quote,
    '30 days',
  );
});

test('validated output is an immutable snapshot without freezing caller records', () => {
  const document = { ...documentVersion };
  const extractionVersion = extraction('Notice is 30 days.');
  const span = { ...spanFor(extractionVersion, '30 days') };
  const resolved = resolveEvidence({ documentVersion: document, extractionVersion, span }, sha256);
  assert.ok(Object.isFrozen(resolved));
  assert.ok(Object.isFrozen(resolved.documentVersion));
  assert.ok(Object.isFrozen(resolved.extractionVersion));
  assert.ok(Object.isFrozen(resolved.span));
  assert.equal(Object.isFrozen(document), false);
  span.quote = '60 days';
  extractionVersion.normalizedText = 'Caller changed text';
  assert.equal(resolved.span.quote, '30 days');
  assert.equal(resolved.extractionVersion.normalizedText, 'Notice is 30 days.');
  assert.equal(Reflect.set(resolved.span, 'quote', '60 days'), false);
  assert.equal(resolved.span.quote, '30 days');
});

test('unpaired surrogates and malformed hash adapters cannot enter accepted evidence', () => {
  const extractionVersion = extraction('bad \ud800 text');
  assert.throws(() => spanFor(extractionVersion, 'bad'), code('INVALID_UNICODE'));
  const valid = extraction('Valid synthetic text.');
  const span = spanFor(valid, 'Valid');
  assert.throws(
    () => resolveEvidence({ documentVersion, extractionVersion: valid, span }, () => 'not-sha256'),
    code('INVALID_HASH_ADAPTER'),
  );
});
