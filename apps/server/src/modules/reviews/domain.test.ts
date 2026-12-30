import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  ContractValidationError,
  type DocumentVersion,
  type ExtractionVersion,
  type ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import { createSourceSpan } from '../evidence/index.js';
import {
  addReviewFinding,
  createReviewCase,
  currentFindingDisposition,
  recordReviewDecision,
  reviewInputSetSha256,
  ReviewError,
} from './domain.js';

const id = (value: number) => `00000000-0000-4000-8000-${value.toString(16).padStart(12, '0')}`;
const time = '2026-10-26T12:00:00.000Z';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const hashText = (text: string) => sha256(new TextEncoder().encode(text));

function evidence(documentId: number, extractionId: number, spanId: number, text: string) {
  const documentVersion: DocumentVersion = {
    schemaVersion: 1,
    id: id(documentId),
    matterId: id(1),
    contentSha256: hashText(`original:${text}`),
    mediaType: 'text/plain',
    byteLength: new TextEncoder().encode(`original:${text}`).length,
    createdAt: time,
  };
  const extractionVersion: ExtractionVersion = {
    schemaVersion: 1,
    id: id(extractionId),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText: text,
    textSha256: hashText(text),
    textEncoding: 'utf-8',
    extractorId: 'owned-test-extractor',
    extractorVersion: '1',
    configurationSha256: hashText('config'),
    createdAt: time,
  };
  const span = createSourceSpan(
    {
      id: id(spanId),
      documentVersion,
      extractionVersion,
      startByte: 0,
      endByte: new TextEncoder().encode(text).length,
      createdAt: time,
    },
    sha256,
  );
  const input: ReviewInputDocument = {
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    extractionVersionId: extractionVersion.id,
    extractionTextSha256: extractionVersion.textSha256,
  };
  return { input, span };
}

const contract = evidence(10, 11, 12, 'Éire e\u0301 ≠ é 😀: notice requires 30 days.');
const amendment = evidence(20, 21, 22, 'The amendment changes notice to 60 days.');
const makeReview = () =>
  createReviewCase(
    {
      id: id(2),
      matterId: id(1),
      title: '  Notice review  ',
      inputDocuments: [contract.input, amendment.input],
      playbookText: 'Compare notice terms with the amendment.',
      createdBy: id(3),
      createdAt: time,
    },
    sha256,
  );
const findingInput = () => ({
  id: id(30),
  title: 'Notice period differs',
  details: 'Check the contract against the amendment before relying on this period.',
  spanIds: [contract.span.id, amendment.span.id],
  createdBy: id(3),
  createdAt: time,
  expectedRevision: 0,
});
const makeFinding = () =>
  addReviewFinding(makeReview(), findingInput(), [contract.span, amendment.span]);

test('ordinary review text validates, title trims, and whitespace-only fields fail', () => {
  const review = makeReview();
  assert.equal(review.title, 'Notice review');
  assert.equal(review.revision, 0);
  assert.throws(
    () =>
      createReviewCase(
        { ...review, title: ' \n\t ', inputDocuments: review.inputDocuments },
        sha256,
      ),
    ContractValidationError,
  );
  assert.throws(
    () => createReviewCase({ ...review, playbookText: ' \n ' }, sha256),
    ContractValidationError,
  );
  assert.throws(
    () =>
      addReviewFinding(review, { ...findingInput(), details: '\t' }, [
        contract.span,
        amendment.span,
      ]),
    ContractValidationError,
  );
});

test('canonical input identity is order-independent and binds exact playbook and all version hashes', () => {
  const inputs = [contract.input, amendment.input];
  const expected = reviewInputSetSha256(inputs, 'Éire e\u0301 😀', sha256);
  const reverseKeys = { ...amendment.input };
  assert.equal(
    reviewInputSetSha256([reverseKeys, contract.input], 'Éire e\u0301 😀', sha256),
    expected,
  );
  for (const changed of [
    { ...contract.input, documentVersionId: id(90) },
    { ...contract.input, extractionVersionId: id(91) },
    { ...contract.input, documentContentSha256: 'a'.repeat(64) },
    { ...contract.input, extractionTextSha256: 'b'.repeat(64) },
  ])
    assert.notEqual(
      reviewInputSetSha256([changed, amendment.input], 'Éire e\u0301 😀', sha256),
      expected,
    );
  for (const changed of ['Éire é 😀', 'Éire e\u0301 😀 ', undefined])
    assert.notEqual(reviewInputSetSha256(inputs, changed, sha256), expected);
  assert.equal(
    createReviewCase({ ...makeReview(), title: 'Different display title' }, sha256).inputSetSha256,
    makeReview().inputSetSha256,
  );
});

test('input sets reject empty, excessive, repeated document or extraction identities', () => {
  const invalid = [
    [],
    Array.from({ length: 9 }, (_, offset) => ({
      ...contract.input,
      documentVersionId: id(100 + offset),
      extractionVersionId: id(200 + offset),
    })),
    [contract.input, { ...contract.input, extractionVersionId: id(99) }],
    [
      contract.input,
      { ...amendment.input, extractionVersionId: contract.input.extractionVersionId },
    ],
  ];
  for (const inputs of invalid)
    assert.throws(() => reviewInputSetSha256(inputs, undefined, sha256), ReviewError);
  assert.throws(
    () =>
      reviewInputSetSha256(
        [{ ...contract.input, documentVersionId: 'not-a-uuid' }],
        undefined,
        sha256,
      ),
    ContractValidationError,
  );
  assert.throws(
    () => reviewInputSetSha256([contract.input], undefined, () => 'INVALID'),
    (error: unknown) => error instanceof ReviewError && error.code === 'INVALID_HASH_ADAPTER',
  );
});

test('review snapshots freeze nested copies without freezing or retaining caller objects', () => {
  const inputs = [{ ...contract.input }, { ...amendment.input }];
  const review = createReviewCase({ ...makeReview(), inputDocuments: inputs }, sha256);
  inputs[0]!.extractionTextSha256 = 'f'.repeat(64);
  inputs.pop();
  assert.equal(review.inputDocuments.length, 2);
  assert.equal(review.inputDocuments[0]!.extractionTextSha256, contract.input.extractionTextSha256);
  assert.ok(Object.isFrozen(review));
  assert.ok(Object.isFrozen(review.inputDocuments));
  assert.ok(Object.isFrozen(review.inputDocuments[0]));
  assert.ok(!Object.isFrozen(inputs));
});

test('findings bind exact validated Unicode spans while retaining every review input dependency', () => {
  const original = makeReview();
  const request = { ...findingInput(), spanIds: [contract.span.id] };
  const result = addReviewFinding(original, request, [contract.span]);
  request.spanIds.push(amendment.span.id);
  assert.equal(result.finding.spanIds.length, 1);
  assert.equal(result.finding.contentVersion, 1);
  assert.equal(result.review.revision, 1);
  assert.equal(original.revision, 0);
  assert.equal(result.finding.inputSetSha256, original.inputSetSha256);
  assert.deepEqual(result.review.inputDocuments, original.inputDocuments);
  assert.equal(currentFindingDisposition(result.finding, []), 'unreviewed');
  assert.ok(Object.isFrozen(result.finding));
  assert.ok(Object.isFrozen(result.finding.spanIds));
});

test('missing, extra, duplicated or foreign-version evidence cannot be attached', () => {
  for (const spans of [
    [],
    [contract.span],
    [contract.span, amendment.span, { ...amendment.span, id: id(98) }],
    [contract.span, contract.span],
    [contract.span, { ...amendment.span, documentVersionId: id(99) }],
    [contract.span, { ...amendment.span, documentContentSha256: 'f'.repeat(64) }],
    [contract.span, { ...amendment.span, extractionVersionId: id(99) }],
    [contract.span, { ...amendment.span, extractionTextSha256: 'f'.repeat(64) }],
  ])
    assert.throws(
      () => addReviewFinding(makeReview(), findingInput(), spans),
      (error: unknown) => error instanceof ReviewError && error.code === 'EVIDENCE_MISMATCH',
    );
  assert.throws(
    () =>
      addReviewFinding(
        makeReview(),
        { ...findingInput(), spanIds: [contract.span.id, contract.span.id] },
        [contract.span],
      ),
    ContractValidationError,
  );
});

test('finding creation and decisions reject stale revisions and exhausted counters without mutation', () => {
  const result = makeFinding();
  assert.throws(
    () => addReviewFinding(result.review, findingInput(), [contract.span, amendment.span]),
    (error: unknown) => error instanceof ReviewError && error.code === 'REVISION_CONFLICT',
  );
  assert.throws(
    () =>
      recordReviewDecision(result.review, result.finding, {
        id: id(40),
        createdBy: id(3),
        createdAt: time,
        disposition: 'retained',
        expectedRevision: 0,
      }),
    (error: unknown) => error instanceof ReviewError && error.code === 'REVISION_CONFLICT',
  );
  assert.throws(
    () =>
      addReviewFinding(
        { ...makeReview(), revision: Number.MAX_SAFE_INTEGER },
        { ...findingInput(), expectedRevision: Number.MAX_SAFE_INTEGER },
        [contract.span, amendment.span],
      ),
    (error: unknown) => error instanceof ReviewError && error.code === 'REVISION_CONFLICT',
  );
  assert.equal(result.review.revision, 1);
  assert.equal(result.finding.inputSetSha256, makeReview().inputSetSha256);
});

test('decisions append version-bound retained, dismissed and reopened dispositions', () => {
  const { review, finding } = makeFinding();
  const retained = recordReviewDecision(review, finding, {
    id: id(40),
    createdBy: id(3),
    createdAt: time,
    disposition: 'retained',
    expectedRevision: 1,
  });
  const dismissed = recordReviewDecision(retained.review, finding, {
    id: id(41),
    createdBy: id(3),
    createdAt: time,
    disposition: 'dismissed',
    expectedRevision: 2,
    note: 'The amendment resolves this issue.',
  });
  const reopened = recordReviewDecision(dismissed.review, finding, {
    id: id(42),
    createdBy: id(3),
    createdAt: time,
    disposition: 'unreviewed',
    expectedRevision: 3,
  });
  assert.equal(
    currentFindingDisposition(finding, [dismissed.decision, retained.decision]),
    'dismissed',
  );
  assert.equal(
    currentFindingDisposition(finding, [reopened.decision, retained.decision, dismissed.decision]),
    'unreviewed',
  );
  assert.equal(reopened.review.revision, 4);
  assert.equal(retained.decision.reviewRevision, 2);
  assert.equal(finding.contentVersion, 1);
  assert.ok(Object.isFrozen(retained.decision));
  assert.equal(review.revision, 1);
});

test('decisions cannot target a different review or changed input identity', () => {
  const { review, finding } = makeFinding();
  const input = {
    id: id(40),
    createdBy: id(3),
    createdAt: time,
    disposition: 'retained' as const,
    expectedRevision: 1,
  };
  for (const invalid of [
    { ...finding, reviewId: id(99) },
    { ...finding, inputSetSha256: 'f'.repeat(64) },
  ])
    assert.throws(
      () => recordReviewDecision(review, invalid, input),
      (error: unknown) => error instanceof ReviewError && error.code === 'FINDING_MISMATCH',
    );
  const { decision } = recordReviewDecision(review, finding, input);
  for (const invalid of [
    { ...decision, reviewId: id(99) },
    { ...decision, inputSetSha256: 'f'.repeat(64) },
  ])
    assert.throws(
      () => currentFindingDisposition(finding, [invalid]),
      (error: unknown) => error instanceof ReviewError && error.code === 'DECISION_MISMATCH',
    );
  assert.throws(() => currentFindingDisposition(finding, [decision, decision]), ReviewError);
  assert.equal(
    currentFindingDisposition(finding, [{ ...decision, findingId: id(99) }]),
    'unreviewed',
  );
});
