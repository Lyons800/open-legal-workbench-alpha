import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContract, type WorkspaceContractName } from './index.js';
import * as browser from './browser.js';
import { OPENAI_PREVIEW, PDF_INTAKE_ERROR_CODES } from './documents-v2.js';
import {
  documentV2Fixtures,
  v2Job,
  v2Original,
  v2RetainedOriginal,
  v2Detail,
  v2Summary,
  v2Id,
  v2Digest,
} from './documents-v2.fixtures.js';

function accepts(name: WorkspaceContractName, value: unknown): void {
  assert.deepEqual(parseContract(name, value), value);
  assert.deepEqual(browser.parseContract(name, value), value);
}
function refuses(name: WorkspaceContractName, value: unknown): void {
  assert.throws(() => parseContract(name, value));
  assert.throws(() => browser.parseContract(name, value));
}

test('every named v2 shape has matching Node and CSP-safe browser acceptance', () => {
  for (const [name, value] of Object.entries(documentV2Fixtures)) {
    accepts(name as WorkspaceContractName, value);
    refuses(name as WorkspaceContractName, { ...(value as object), rawParserStderr: 'forbidden' });
  }
});

test('new intake requires an operation and exact PDF configuration without widening v1', () => {
  const input = documentV2Fixtures['upload-document-input-v2'] as Record<string, unknown>;
  const { configurationSha256, ...withoutConfiguration } = input;
  assert.equal(configurationSha256, v2Digest);
  refuses('upload-document-input-v2', withoutConfiguration);
  const { operationId, ...withoutOperation } = input;
  assert.equal(operationId, v2Id);
  refuses('upload-document-input-v2', withoutOperation);
  refuses('upload-document-input-v2', { ...input, schemaVersion: 1 });
  refuses('upload-document-input-v2', { ...input, configurationSha256: v2Digest.toUpperCase() });
  refuses('upload-document-input-v2', { ...input, mediaType: 'text/plain' });
  accepts('upload-document-input-v2', {
    ...withoutConfiguration,
    mediaType: 'text/plain',
    intakeProfile: 'docx-txt-intake-v1',
  });
  refuses('upload-document-input', {
    filename: 'synthetic.pdf',
    mediaType: 'application/pdf',
    contentBase64: 'YQ==',
  });
  accepts('upload-document-input', {
    filename: 'synthetic.txt',
    mediaType: 'text/plain',
    contentBase64: 'YQ==',
  });
});

test('new intake preserves exact Unicode filenames and bounded original envelope', () => {
  const input = documentV2Fixtures['upload-document-input-v2'] as Record<string, unknown>;
  accepts('upload-document-input-v2', { ...input, filename: '👩'.repeat(255) });
  refuses('upload-document-input-v2', { ...input, filename: '👩'.repeat(256) });
  for (const filename of ['', ' \t', '../x.pdf', 'x\\y.pdf', 'x\u0000.pdf', 'x\u007f.pdf']) {
    refuses('upload-document-input-v2', { ...input, filename });
  }
  for (const contentBase64 of ['', 'abc?', 'a'.repeat(6_990_509)]) {
    refuses('upload-document-input-v2', { ...input, contentBase64 });
  }
  refuses('ingestion-job-v2', { ...v2Job, byteLength: 5_242_881 });
  refuses('ingestion-job-v2', { ...v2Job, byteLength: 0 });
});

test('queued and cancelled generic error history remains representable; PDF detail is terminal only', () => {
  accepts('ingestion-job-v2', { ...v2Job, errorCode: 'EXTRACTION_TIMEOUT', attempt: 1 });
  accepts('ingestion-job-v2', { ...v2Job, status: 'cancelled', errorCode: 'ACCESS_REVOKED' });
  accepts('ingestion-job-v2', { ...v2Job, status: 'running', attempt: 1 });
  refuses('ingestion-job-v2', { ...v2Job, status: 'running', errorCode: 'INTERNAL_ERROR' });
  for (const status of ['queued', 'running', 'cancelled', 'succeeded']) {
    refuses('ingestion-job-v2', { ...v2Job, status, pdfErrorCode: 'PDF_ENCRYPTED' });
  }
  for (const pdfErrorCode of PDF_INTAKE_ERROR_CODES) {
    accepts('ingestion-job-v2', {
      ...v2Job,
      status: 'failed',
      errorCode: 'INVALID_DOCUMENT',
      pdfErrorCode,
    });
  }
  refuses('ingestion-job-v2', {
    ...v2Job,
    status: 'failed',
    errorCode: 'INVALID_DOCUMENT',
    pdfErrorCode: 'PDF_NEW_UNKNOWN_FAILURE',
  });
  refuses('ingestion-job-v2', { ...v2Job, status: 'failed' });
  refuses('ingestion-job-v2', { ...v2Job, status: 'failed', errorCode: 'PDF_ENCRYPTED' });
});

test('unfinished originals cannot pretend to be committed representations', () => {
  const retained = {
    schemaVersion: 2,
    kind: 'retained-intake',
    filename: v2Job.filename,
    original: v2RetainedOriginal,
    job: v2Job,
    representation: null,
  };
  accepts('document-summary-v2', retained);
  accepts('document-detail-v2', retained);
  refuses('document-detail-v2', { ...retained, representation: v2Detail.representation });
  refuses('document-detail-v2', { ...retained, original: v2Original });
  const success = { ...v2Job, status: 'succeeded', original: v2Original };
  accepts('ingestion-job-v2', success);
  refuses('retained-ingestion-job-v2', success);
  refuses('document-detail-v2', { ...retained, job: success });
  refuses('ingestion-job-v2', { ...v2Job, status: 'succeeded' });
  refuses('ingestion-job-v2', { ...v2Job, original: v2Original });
});

test('committed unsupported or missing representations remain visible without fake extraction', () => {
  for (const reason of [
    'missing-extraction',
    'missing-page-map',
    'unsupported-profile',
    'invalid-representation',
    'input-limit',
  ]) {
    const source = { ...v2Detail, representation: { state: 'unavailable', reason } };
    accepts('document-summary-v2', source);
    accepts('document-detail-v2', source);
    refuses('document-detail-v2', {
      ...source,
      representation: {
        ...source.representation,
        extractionVersion: v2Detail.representation.extractionVersion,
      },
    });
  }
  const legacyOriginal = {
    ...v2Original,
    documentVersion: { ...v2Original.documentVersion, mediaType: 'text/plain' },
  };
  refuses('document-detail-v2', { ...v2Detail, original: legacyOriginal });
  refuses('document-summary-v2', { ...v2Summary, original: legacyOriginal });
  accepts('document-detail-v2', {
    ...v2Detail,
    original: legacyOriginal,
    representation: {
      state: 'canonical-text',
      textState: 'no-extractable-text',
      warnings: [],
      extractionVersion: v2Detail.representation.extractionVersion,
    },
  });
});

test('no-extractable-text is distinct and bounded maps retain physical empty pages', () => {
  accepts('document-detail-v2', v2Detail);
  const representation = v2Detail.representation;
  const pageMap = representation.pageMap;
  accepts('pdf-page-map', { ...pageMap, pageCount: 129 });
  refuses('document-detail-v2', {
    ...v2Detail,
    representation: { ...representation, pageMap: { ...pageMap, pageCount: 129 } },
  });
  refuses('document-detail-v2', {
    ...v2Detail,
    representation: { ...representation, pageMap: { ...pageMap, pages: [] } },
  });
  refuses('document-detail-v2', {
    ...v2Detail,
    representation: {
      ...representation,
      pageMap: { ...pageMap, pages: Array(129).fill(pageMap.pages[0]) },
    },
  });
  for (const textState of ['scan', 'legally-empty', 'ready']) {
    refuses('document-detail-v2', {
      ...v2Detail,
      representation: { ...representation, textState },
    });
  }
  refuses('document-summary-v2', {
    ...v2Summary,
    representation: { ...v2Summary.representation, normalizedText: 'must not be listed' },
  });
});

test('collection pagination has an explicit bounded cursor without completeness claims', () => {
  const list = documentV2Fixtures['document-list-v2'] as Record<string, unknown>;
  accepts('document-list-v2', {
    ...list,
    documents: Array(500).fill(v2Summary),
    nextCursor: 'opaque',
  });
  refuses('document-list-v2', { ...list, documents: Array(501).fill(v2Summary) });
  refuses('document-list-v2', { ...list, complete: true });
  refuses('document-list-v2', { ...list, total: 1 });
  const { nextCursor, ...missingCursor } = list;
  assert.equal(nextCursor, null);
  refuses('document-list-v2', missingCursor);
  refuses('document-list-v2', { ...list, nextCursor: '' });
  refuses('document-list-v2', { ...list, nextCursor: 'a'.repeat(2049) });
});

test('capability cannot imply PDF availability without the exact bounded runtime binding', () => {
  const capabilities = documentV2Fixtures['document-capabilities-v2'] as Record<string, unknown>;
  const pdf = {
    available: true,
    configurationSha256: v2Digest,
    representationProfile: 'pdf-exact-page-text-lf-v1',
    maxInputBytes: 5_242_880,
    maxPages: 128,
    maxTextBytes: 2_097_152,
  };
  accepts('document-capabilities-v2', { ...capabilities, pdf });
  refuses('document-capabilities-v2', { ...capabilities, pdf: { available: true } });
  refuses('document-capabilities-v2', { ...capabilities, pdf: { ...pdf, maxPages: 129 } });
  refuses('document-capabilities-v2', {
    ...capabilities,
    pdf: { available: false, reason: 'unknown' },
  });
  const operation = documentV2Fixtures['ingestion-operation-response-v2'] as Record<
    string,
    unknown
  >;
  accepts('ingestion-operation-response-v2', {
    ...operation,
    outcome: { kind: 'staged', job: v2Job },
  });
  refuses('ingestion-operation-response-v2', {
    ...operation,
    outcome: { kind: 'not-staged', job: v2Job },
  });
});

test('committed read labels preserve historical names without loosening upload or retained names', () => {
  for (const filename of [
    'older/path.pdf',
    'older\\path.pdf',
    'é'.repeat(300),
    ' odd\tname.pdf ',
  ]) {
    accepts('document-summary-v2', { ...v2Summary, filename });
    accepts('document-detail-v2', { ...v2Detail, filename });
    refuses('upload-document-input-v2', {
      ...(documentV2Fixtures['upload-document-input-v2'] as object),
      filename,
    });
    refuses('ingestion-job-v2', { ...v2Job, filename });
  }
});

test('committed original reads preserve empty historical bytes without allowing empty intake', () => {
  const original = {
    ...v2Original,
    documentVersion: { ...v2Original.documentVersion, byteLength: 0 },
  };
  accepts('original-bytes-response-v2', {
    schemaVersion: 2,
    profile: 'mixed-docx-txt-pdf-v1',
    original,
    contentBase64: '',
  });
  refuses('original-bytes-response-v2', {
    schemaVersion: 2,
    profile: 'mixed-docx-txt-pdf-v1',
    original: v2RetainedOriginal,
    contentBase64: '',
  });
  refuses('upload-document-input-v2', {
    ...(documentV2Fixtures['upload-document-input-v2'] as object),
    contentBase64: '',
  });
});

test('committed read disclosures preserve historical warning text and order', () => {
  const warnings = ['x'.repeat(513), ...Array.from({ length: 33 }, () => 'same')];
  accepts('document-summary-v2', {
    ...v2Summary,
    representation: { ...v2Summary.representation, warnings },
  });
  accepts('document-detail-v2', {
    ...v2Detail,
    representation: { ...v2Detail.representation, warnings },
  });
});

test('cloud selection requires a separate affirmative field on each history write', () => {
  const local = documentV2Fixtures['local-turn-input-v2'] as object;
  const cloud = { ...local, processor: OPENAI_PREVIEW };
  accepts('local-turn-input-v2', { ...cloud, sendToOpenAI: true });
  refuses('local-turn-input-v2', cloud);
  refuses('local-turn-input-v2', { ...cloud, sendToOpenAI: false });
  refuses('local-turn-input-v2', { ...local, sendToOpenAI: true });
  refuses('local-question-input-v2', {
    ...(documentV2Fixtures['local-question-input-v2'] as object),
    processor: OPENAI_PREVIEW,
    sendToOpenAI: true,
  });
});
