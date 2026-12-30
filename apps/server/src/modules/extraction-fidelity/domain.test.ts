import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  FIDELITY_DIMENSIONS,
  FIDELITY_EXPORT_MAX_BYTES,
  type CreateFidelityReviewInput,
  type DocumentDetail,
} from '@open-legal-workbench/contracts';
import {
  createFidelityReview,
  FidelityError,
  fidelityBinding,
  fidelitySubmissionSha256,
  validateFidelityReview,
  createFidelityExport,
  validateFidelityExport,
} from './index.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const text = 'Éire 😀 e\u0301 = exact wording.';
const documentId = randomUUID();
const document: DocumentDetail = {
  id: documentId,
  matterId: randomUUID(),
  filename: 'owned.docx',
  mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  byteLength: 3,
  createdAt: '2026-10-27T00:00:00.000Z',
  status: 'ready',
  warnings: [],
  documentVersion: {
    schemaVersion: 1,
    id: documentId,
    matterId: '',
    mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    byteLength: 3,
    contentSha256: 'a'.repeat(64),
    createdAt: '2026-10-27T00:00:00.000Z',
  },
  extractionVersion: {
    schemaVersion: 1,
    id: randomUUID(),
    documentVersionId: documentId,
    documentContentSha256: 'a'.repeat(64),
    normalizedText: text,
    textSha256: sha256(Buffer.from(text)),
    textEncoding: 'utf-8',
    extractorId: 'owned-extractor',
    extractorVersion: '1',
    configurationSha256: 'b'.repeat(64),
    createdAt: '2026-10-27T00:00:00.000Z',
  },
};
document.documentVersion.matterId = document.matterId;
const author = {
  id: randomUUID(),
  principalId: randomUUID(),
  createdAt: '2026-10-27T01:00:00.000Z',
};
function input(source = document): CreateFidelityReviewInput {
  return {
    requestId: randomUUID(),
    binding: { ...fidelityBinding(source, sha256) },
    scope: {
      revisionState: 'insertions-included-deletions-omitted',
      revisionNotes: 'Stored state; no fields updated.',
      contentScope: 'Owned synthetic complete source.',
    },
    display: { limitationsAcknowledged: true },
    review: {
      completion: 'complete',
      coverage: 'whole-source',
      application: { name: 'Synthetic comparison viewer', version: '1' },
      revisionView: 'no-markup',
      revisionNotes: 'No field refresh.',
      originalOpened: true,
      extractedTextRead: true,
      warningsReviewed: true,
      comparedExactOriginal: true,
      checks: FIDELITY_DIMENSIONS.map((dimension) => ({
        dimension,
        status: 'matches-for-scope',
        reason: 'Synthetic observed match.',
      })),
      findings: [],
      notes: '',
    },
  };
}
const rejected =
  (code = 'INVALID_FIDELITY_REVIEW') =>
  (error: unknown) =>
    error instanceof FidelityError && error.code === code;

test('fidelity exports seal complete ordered history without selecting a preferred opinion', () => {
  const first = createFidelityReview(document, input(), author, sha256);
  const partial = input();
  partial.review.completion = 'partial';
  partial.review.checks[0]!.status = 'not-assessed';
  partial.review.checks[0]!.reason = '';
  const second = createFidelityReview(
    document,
    partial,
    {
      ...author,
      id: randomUUID(),
      createdAt: '2026-10-27T02:00:00.000Z',
    },
    sha256,
  );
  const workspace = {
    document,
    binding: fidelityBinding(document, sha256),
    records: [first, second],
  };
  const exported = createFidelityExport(
    workspace,
    {
      principalId: author.principalId,
      exportedAt: '2026-10-27T03:00:00.000Z',
    },
    sha256,
  );
  assert.deepEqual(validateFidelityExport(exported, sha256), exported);
  assert.deepEqual(
    exported.records.map((record) => record.status),
    ['scope-reviewed-no-discrepancy', 'partial'],
  );
  assert.equal(exported.exportedBy, author.principalId);
  assert.equal(exported.semantics.admission, 'not-assessed');
  assert.equal(exported.semantics.integrity, 'content-digest-not-signature');
  for (const tamper of [
    (value: typeof exported) => {
      value.records.pop();
    },
    (value: typeof exported) => {
      value.records[0]!.review.notes = 'Altered observation';
    },
    (value: typeof exported) => {
      value.document.extractionVersion.normalizedText += 'changed';
    },
    (value: typeof exported) => {
      value.document.warnings.push('COMMENTS_OMITTED');
    },
    (value: typeof exported) => {
      value.exportedBy = randomUUID();
    },
    (value: typeof exported) => {
      value.records.reverse();
    },
  ]) {
    const altered = structuredClone(exported);
    tamper(altered);
    assert.throws(() => validateFidelityExport(altered, sha256));
  }
  assert.throws(
    () =>
      createFidelityExport(
        { ...workspace, records: [second, first] },
        {
          principalId: author.principalId,
          exportedAt: exported.exportedAt,
        },
        sha256,
      ),
    rejected('INVALID_FIDELITY_EXPORT'),
  );
  assert.throws(
    () =>
      createFidelityExport(
        { ...workspace, records: [first, first] },
        {
          principalId: author.principalId,
          exportedAt: exported.exportedAt,
        },
        sha256,
      ),
    rejected('INVALID_FIDELITY_EXPORT'),
  );
  assert.equal(
    createFidelityExport(
      { ...workspace, records: [] },
      {
        principalId: author.principalId,
        exportedAt: exported.exportedAt,
      },
      sha256,
    ).records.length,
    0,
  );
});

test('oversize fidelity exports reject the complete snapshot instead of dropping records', () => {
  const large = structuredClone(document);
  large.extractionVersion.normalizedText = 'x'.repeat(FIDELITY_EXPORT_MAX_BYTES);
  large.extractionVersion.textSha256 = sha256(Buffer.from(large.extractionVersion.normalizedText));
  assert.throws(
    () =>
      createFidelityExport(
        {
          document: large,
          binding: fidelityBinding(large, sha256),
          records: [],
        },
        { principalId: author.principalId, exportedAt: author.createdAt },
        sha256,
      ),
    rejected('FIDELITY_EXPORT_LIMIT'),
  );
});

test('fidelity records retain exact source identities, server attribution and descriptive scope', () => {
  const request = input();
  const record = createFidelityReview(document, request, author, sha256);
  assert.equal(record.createdBy, author.principalId);
  assert.equal(record.status, 'scope-reviewed-no-discrepancy');
  assert.equal(record.legalAcceptance, 'not-assessed');
  assert.equal(record.display.previewPolicyVersion, 'browser-docx-preview-v1');
  assert.deepEqual(validateFidelityReview(record, document, sha256), record);
  request.review.notes = 'Caller mutation after return';
  assert.equal(record.review.notes, '');
  const sampled = input();
  sampled.review.coverage = 'sample';
  assert.equal(
    createFidelityReview(document, sampled, author, sha256).status,
    'sample-reviewed-no-discrepancy',
  );
  const excluded = input();
  excluded.review.checks[2]!.status = 'outside-scope';
  assert.equal(
    createFidelityReview(document, excluded, author, sha256).status,
    'scope-reviewed-with-exclusions',
  );
});

test('fidelity submission hashes are key-order stable and distinguish arguments from retry tokens', () => {
  const a = input(),
    b = structuredClone(a);
  b.requestId = randomUUID();
  assert.equal(fidelitySubmissionSha256(a, sha256), fidelitySubmissionSha256(b, sha256));
  const reordered = JSON.parse(
    JSON.stringify(a, (key, value: unknown) =>
      key === 'application' ? { version: '1', name: 'Synthetic comparison viewer' } : value,
    ),
  ) as CreateFidelityReviewInput;
  assert.equal(fidelitySubmissionSha256(a, sha256), fidelitySubmissionSha256(reordered, sha256));
  b.review.notes = 'Changed substantive submission';
  assert.notEqual(fidelitySubmissionSha256(a, sha256), fidelitySubmissionSha256(b, sha256));
});

test('fidelity rejects changed original, extraction, warning and configuration bindings', () => {
  for (const key of [
    'documentContentSha256',
    'extractionTextSha256',
    'warningsSha256',
    'configurationSha256',
  ] as const) {
    const request = input();
    request.binding[key] = 'c'.repeat(64);
    assert.throws(
      () => createFidelityReview(document, request, author, sha256),
      rejected('FIDELITY_BINDING_MISMATCH'),
    );
  }
  const request = input();
  request.binding.extractionVersionId = randomUUID();
  assert.throws(
    () => createFidelityReview(document, request, author, sha256),
    rejected('FIDELITY_BINDING_MISMATCH'),
  );
  const corrupt = structuredClone(document);
  corrupt.extractionVersion.normalizedText += 'changed';
  assert.throws(() => fidelityBinding(corrupt, sha256), rejected());
});

test('fidelity preserves exact Unicode anchors, rejects split codepoints and never normalizes quotations', () => {
  const request = input();
  request.review.checks[0]!.status = 'discrepancy';
  request.review.findings = [
    {
      id: randomUUID(),
      dimension: 'body-and-unicode',
      severity: 'minor',
      originalLocator: 'First paragraph',
      description: 'Owned synthetic discrepancy.',
      extractionEvidence: { startByte: 0, endByte: Buffer.byteLength('Éire 😀'), quote: 'Éire 😀' },
    },
  ];
  assert.equal(
    createFidelityReview(document, request, author, sha256).status,
    'discrepancies-recorded',
  );
  request.review.findings[0]!.extractionEvidence!.startByte = 1;
  assert.throws(() => createFidelityReview(document, request, author, sha256), rejected());
  request.review.findings[0]!.extractionEvidence = {
    startByte: Buffer.byteLength('Éire 😀 '),
    endByte: Buffer.byteLength('Éire 😀 e\u0301'),
    quote: 'é',
  };
  assert.throws(() => createFidelityReview(document, request, author, sha256), rejected());
  request.review.findings[0]!.extractionEvidence = null;
  assert.equal(
    createFidelityReview(document, request, author, sha256).status,
    'discrepancies-recorded',
  );
});

test('fidelity keeps sampling, partial review and missing attestations visible and rejects false completion', () => {
  const request = input();
  request.review.completion = 'partial';
  request.review.checks[0]!.status = 'not-assessed';
  request.review.coverage = 'unknown';
  assert.equal(createFidelityReview(document, request, author, sha256).status, 'partial');
  request.review.completion = 'complete';
  assert.throws(() => createFidelityReview(document, request, author, sha256), rejected());
  for (const field of [
    'originalOpened',
    'extractedTextRead',
    'warningsReviewed',
    'comparedExactOriginal',
  ] as const) {
    const complete = input();
    complete.review[field] = false;
    assert.throws(() => createFidelityReview(document, complete, author, sha256), rejected());
  }
  const noAcknowledgement = input();
  noAcknowledgement.display.limitationsAcknowledged = false;
  assert.throws(
    () => createFidelityReview(document, noAcknowledgement, author, sha256),
    rejected(),
  );
});

test('fidelity requires fixed complete checklist, reasons and matching discrepancy findings', () => {
  const request = input();
  [request.review.checks[0], request.review.checks[1]] = [
    request.review.checks[1]!,
    request.review.checks[0]!,
  ];
  assert.throws(() => createFidelityReview(document, request, author, sha256), rejected());
  const missingReason = input();
  missingReason.review.checks[0]!.reason = '  ';
  assert.throws(() => createFidelityReview(document, missingReason, author, sha256), rejected());
  const missingFinding = input();
  missingFinding.review.checks[0]!.status = 'discrepancy';
  assert.throws(() => createFidelityReview(document, missingFinding, author, sha256), rejected());
  for (const dimension of ['body-and-unicode', 'revisions-and-moves']) {
    const hidden = input();
    hidden.review.checks.find((check) => check.dimension === dimension)!.status = 'outside-scope';
    assert.throws(() => createFidelityReview(document, hidden, author, sha256), rejected());
  }
});

test('known warnings prevent not-applicable labels and incompatible original revision views', () => {
  const source = structuredClone(document);
  source.warnings = [
    'COMMENTS_OMITTED',
    'TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED',
  ];
  const request = input(source);
  request.review.checks.find((check) => check.dimension === 'comments')!.status = 'not-applicable';
  assert.throws(() => createFidelityReview(source, request, author, sha256), rejected());
  request.review.checks.find((check) => check.dimension === 'comments')!.status =
    'matches-for-scope';
  request.review.revisionView = 'original';
  assert.throws(() => createFidelityReview(source, request, author, sha256), rejected());
  request.review.checks.find((check) => check.dimension === 'revisions-and-moves')!.status =
    'discrepancy';
  request.review.findings = [
    {
      id: randomUUID(),
      dimension: 'revisions-and-moves',
      severity: 'material',
      description: 'View does not match insertion scope.',
      originalLocator: 'Clause 1',
      extractionEvidence: null,
    },
  ];
  assert.equal(
    createFidelityReview(source, request, author, sha256).status,
    'discrepancies-recorded',
  );
});

test('historical validation rejects altered summaries or stored material instead of trusting status', () => {
  const record = createFidelityReview(document, input(), author, sha256);
  record.status = 'partial';
  assert.throws(() => validateFidelityReview(record, document, sha256), rejected());
  const changed = createFidelityReview(document, input(), author, sha256);
  changed.review.notes = 'Changed historical content';
  assert.throws(() => validateFidelityReview(changed, document, sha256), rejected());
});

test('fidelity treats a leading BOM as literal extraction evidence', () => {
  const source = structuredClone(document);
  source.extractionVersion.normalizedText = '\ufeff' + text;
  source.extractionVersion.textSha256 = sha256(
    Buffer.from(source.extractionVersion.normalizedText),
  );
  const request = input(source);
  request.review.checks[0]!.status = 'discrepancy';
  request.review.findings = [
    {
      id: randomUUID(),
      dimension: 'body-and-unicode',
      severity: 'minor',
      originalLocator: 'Opening body',
      description: 'Literal BOM observation.',
      extractionEvidence: {
        startByte: 0,
        endByte: Buffer.byteLength('\ufeffÉire'),
        quote: '\ufeffÉire',
      },
    },
  ];
  assert.equal(
    createFidelityReview(source, request, author, sha256).status,
    'discrepancies-recorded',
  );
});
