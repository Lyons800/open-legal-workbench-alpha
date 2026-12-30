import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { ReviewTableCriterion, TableAssistanceOutput } from '@open-legal-workbench/contracts';
import {
  createCriteriaSet,
  createReviewTable,
  reviewCriteriaVersionDigest,
  changeReviewTableCell,
  emptyReviewTableCells,
} from '../review-tables/index.js';
import { resolveEvidence } from '../evidence/index.js';
import {
  createTableAssistanceManifest,
  createTableAssistanceRequest,
  createTableAssistanceResult,
  tableAssistanceResultDigest,
  TableAssistanceDomainError,
  TableAssistanceSaveError,
  tableAssistanceAnswerChange,
  createTableAssistanceSave,
  type TableAssistanceSource,
  type TableAssistanceResultAuthor,
} from './index.js';

// Owned synthetic material, never provider output or client data.
const id = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-11-02T10:00:00.000Z';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const encoder = new TextEncoder();
const textHash = (text: string) => sha(encoder.encode(text));
const text = '\ufeffCafé “notice” 👩🏽‍⚖️ e\u0301.\r\nNo renewal. Repeated. Repeated.';
function fixture(
  normalizedText = text,
  criterion: ReviewTableCriterion = {
    id: id(10),
    question: 'Is renewal automatic?',
    answerType: 'boolean',
  },
) {
  const source: TableAssistanceSource = {
    document: {
      schemaVersion: 1,
      id: id(6),
      matterId: id(3),
      contentSha256: textHash('owned original'),
      mediaType: 'text/plain',
      byteLength: 14,
      createdAt: at,
    },
    extraction: {
      schemaVersion: 1,
      id: id(7),
      documentVersionId: id(6),
      documentContentSha256: textHash('owned original'),
      normalizedText,
      textSha256: textHash(normalizedText),
      textEncoding: 'utf-8',
      extractorId: 'owned',
      extractorVersion: '1',
      configurationSha256: 'a'.repeat(64),
      createdAt: at,
    },
    warnings: ['Owned extraction caveat.'],
  };
  const row = {
    documentVersionId: source.document.id,
    documentContentSha256: source.document.contentSha256,
    extractionVersionId: source.extraction.id,
    extractionTextSha256: source.extraction.textSha256,
  };
  const criteria = createCriteriaSet(
    {
      setId: id(8),
      operationId: id(9),
      title: 'Owned renewal check',
      instructions: 'Read the exact source.',
      provenance: 'Owned synthetic criteria.',
      criteria: [criterion],
      sourceDocumentIds: [],
    },
    { matterId: id(3), principalId: id(5), createdAt: at, sourceDocuments: [], sha256: textHash },
  ).versions[0]!;
  const table = createReviewTable(
    {
      tableId: id(4),
      operationId: id(11),
      title: 'Owned table',
      criteriaSetId: criteria.setId,
      criteriaVersion: 1,
      documentIds: [id(6)],
    },
    {
      matterId: id(3),
      principalId: id(5),
      createdAt: at,
      inputDocuments: [row],
      criteriaVersion: criteria,
      sha256: textHash,
    },
  );
  const manifest = createTableAssistanceManifest(
    {
      id: id(1),
      firmId: id(2),
      matterId: id(3),
      principalId: id(5),
      table,
      criteriaVersion: criteria,
      criterionId: criterion.id,
      row,
      expectedCellRevision: 0,
      origin: null,
      policyRevision: 4,
      processor: { profileId: 'owned', configurationSha256: 'b'.repeat(64) },
      budget: {
        currency: 'EUR',
        reservationMicros: 100,
        maxOutstandingMicros: 1000,
        maxConcurrentInvocations: 1,
      },
    },
    sha,
  );
  const request = createTableAssistanceRequest(manifest, source, sha);
  return { source, manifest, request };
}
function author(): TableAssistanceResultAuthor {
  let next = 100;
  return {
    id: id(20),
    invocationId: id(21),
    responseSha256: textHash('owned response'),
    createdAt: at,
    processor: {
      profileId: 'owned',
      configurationSha256: 'b'.repeat(64),
      adapterVersion: 'owned-v1',
      requestedModel: 'owned',
      returnedModel: 'owned',
    },
    providerResponseId: 'owned-response',
    newSpanId: () => id(next++),
  };
}
const output = (segmentId: string): TableAssistanceOutput => ({
  schemaVersion: 1,
  outcome: 'suggested',
  value: { type: 'boolean', boolean: false },
  explanation: 'Owned observation requiring human review.',
  limitations: ['Citation matching does not prove support.'],
  citations: [{ segmentId, quote: 'No renewal.' }],
});
const fails = (action: () => unknown, code: TableAssistanceDomainError['code']) =>
  assert.throws(
    action,
    (error: unknown) => error instanceof TableAssistanceDomainError && error.code === code,
  );

test('false remains a typed source-cited value; immutable result binds every exact coordinate', () => {
  const { manifest, source, request } = fixture();
  const result = createTableAssistanceResult(
    manifest,
    request.context,
    source,
    output(request.context.segments[0]!.id),
    author(),
    sha,
  );
  assert.equal(result.outcome, 'suggested');
  assert.deepEqual(result.value, { type: 'boolean', boolean: false });
  assert.equal(result.contentSha256, tableAssistanceResultDigest(result, sha));
  assert.equal(result.manifestSha256, manifest.manifestSha256);
  assert.equal(result.contextSha256, request.context.contextSha256);
  assert.equal(result.expectedCellRevision, 0);
  assert.deepEqual(result.warnings, source.warnings);
  assert.ok(Object.isFrozen(result.warnings));
  assert.equal(result.spans[0]!.offsetUnit, 'utf8-byte');
  assert.equal(
    result.spans[0]!.startByte,
    encoder.encode(text.slice(0, text.indexOf('No renewal.'))).byteLength,
  );
  assert.equal(
    resolveEvidence(
      {
        span: result.spans[0]!,
        documentVersion: source.document,
        extractionVersion: source.extraction,
      },
      sha,
    ).quote,
    'No renewal.',
  );
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.spans));
  assert.ok(Object.isFrozen(manifest.table));
});
test('segments cover all UTF-8 bytes with BOM emoji combining marks and no truncation', () => {
  const owned = '\ufeff' + 'é👩🏽‍⚖️e\u0301\r\n'.repeat(1800);
  const { request } = fixture(owned);
  assert.equal(request.context.segments.map((segment) => segment.text).join(''), owned);
  let position = 0;
  for (const segment of request.context.segments) {
    assert.equal(segment.startByte, position);
    assert.ok(segment.endByte - segment.startByte <= 4096);
    assert.equal(segment.textSha256, textHash(segment.text));
    assert.ok(segment.text.isWellFormed());
    position = segment.endByte;
  }
  assert.equal(position, encoder.encode(owned).byteLength);
  assert.equal(request.inputBytes, position);
});
test('over-limit sources and changed immutable hashes fail closed, never silently truncate', () => {
  fails(() => fixture('a'.repeat(65537)), 'INVALID_CONTEXT');
  const { manifest, source } = fixture();
  fails(
    () =>
      createTableAssistanceRequest(
        manifest,
        {
          ...source,
          extraction: {
            ...source.extraction,
            normalizedText: source.extraction.normalizedText + 'changed',
          },
        },
        sha,
      ),
    'INVALID_CONTEXT',
  );
  fails(
    () =>
      createTableAssistanceRequest(
        manifest,
        { ...source, document: { ...source.document, matterId: id(99) } },
        sha,
      ),
    'INVALID_CONTEXT',
  );
});
test('frozen context and manifest cannot be relabelled to another cell, processor or question', () => {
  const { manifest, source, request } = fixture();
  for (const changed of [
    { ...manifest, criterionId: id(99) },
    { ...manifest, expectedCellRevision: 1 },
    { ...manifest, processor: { ...manifest.processor, configurationSha256: 'c'.repeat(64) } },
  ])
    fails(() => createTableAssistanceRequest(changed, source, sha), 'INVALID_MANIFEST');
  fails(
    () =>
      createTableAssistanceResult(
        manifest,
        { ...request.context, warnings: [] },
        source,
        output(request.context.segments[0]!.id),
        author(),
        sha,
      ),
    'INVALID_CONTEXT',
  );
  fails(
    () =>
      createTableAssistanceResult(
        manifest,
        request.context,
        source,
        output(request.context.segments[0]!.id),
        { ...author(), processor: { ...author().processor, profileId: 'foreign' } },
        sha,
      ),
    'INVALID_CONTEXT',
  );
});
test('literal citations reject ambiguous repeated text, foreign segments, normalization and malformed Unicode', () => {
  const { manifest, source, request } = fixture();
  for (const citation of [
    { segmentId: request.context.segments[0]!.id, quote: 'Repeated.' },
    { segmentId: 'seg-' + 'f'.repeat(64), quote: 'No renewal.' },
    { segmentId: request.context.segments[0]!.id, quote: 'Cafe “notice”' },
    { segmentId: request.context.segments[0]!.id, quote: '\ud800' },
  ]) {
    const candidate = { ...output(request.context.segments[0]!.id), citations: [citation] };
    assert.throws(
      () =>
        createTableAssistanceResult(manifest, request.context, source, candidate, author(), sha),
      TableAssistanceDomainError,
    );
  }
});
test('unassessed outcomes cannot carry a negative value, fabricated evidence or source-backed implication', () => {
  const { manifest, source, request } = fixture();
  for (const reason of ['insufficient-evidence', 'not-found'] as const) {
    const candidate = {
      schemaVersion: 1,
      outcome: 'unassessed',
      reason,
      value: null,
      explanation: 'No supported conclusion.',
      limitations: ['Limited to the selected source.'],
      citations: [],
    };
    const result = createTableAssistanceResult(
      manifest,
      request.context,
      source,
      candidate,
      author(),
      sha,
    );
    assert.equal(result.outcome, 'unassessed');
    assert.equal(result.value, null);
    assert.deepEqual(result.spans, []);
    fails(
      () =>
        createTableAssistanceResult(
          manifest,
          request.context,
          source,
          { ...candidate, value: { type: 'boolean', boolean: false } },
          author(),
          sha,
        ),
      'INVALID_RESULT',
    );
  }
});
test('answer types, actual calendar dates and declared choices are enforced independently of provider schema', () => {
  const values = [
    {
      criterion: { id: id(10), question: 'When?', answerType: 'date' } as ReviewTableCriterion,
      good: { type: 'date', date: '2024-02-29' },
      bad: { type: 'date', date: '2025-02-29' },
    },
    {
      criterion: {
        id: id(10),
        question: 'Which?',
        answerType: 'choice',
        choices: ['Yes', 'No'],
      } as ReviewTableCriterion,
      good: { type: 'choice', choice: 'No' },
      bad: { type: 'choice', choice: 'Maybe' },
    },
    {
      criterion: { id: id(10), question: 'Explain?', answerType: 'text' } as ReviewTableCriterion,
      good: { type: 'text', text: 'A supported observation.' },
      bad: { type: 'boolean', boolean: false },
    },
  ];
  for (const { criterion, good, bad } of values) {
    const { manifest, source, request } = fixture(text, criterion);
    const candidate = { ...output(request.context.segments[0]!.id), value: good };
    assert.doesNotThrow(() =>
      createTableAssistanceResult(manifest, request.context, source, candidate, author(), sha),
    );
    fails(
      () =>
        createTableAssistanceResult(
          manifest,
          request.context,
          source,
          { ...candidate, value: bad },
          author(),
          sha,
        ),
      'INVALID_RESULT',
    );
  }
});
test('wire output is closed; supplied offsets and tool destinations are rejected', () => {
  const { manifest, source, request } = fixture();
  for (const extra of [
    { startByte: 0 },
    { tool: 'send' },
    { criterionId: id(99) },
    { processor: 'other' },
  ])
    fails(
      () =>
        createTableAssistanceResult(
          manifest,
          request.context,
          source,
          { ...output(request.context.segments[0]!.id), ...extra },
          author(),
          sha,
        ),
      'INVALID_RESULT',
    );
});
test('prepared body carries exact selected context and untrusted-data instruction, not unsent row text', () => {
  const { request, manifest } = fixture();
  const body = JSON.parse(request.body) as Record<string, unknown>;
  assert.equal(request.requestSha256, textHash(request.body));
  assert.equal(body['manifestSha256'], manifest.manifestSha256);
  assert.equal(body['contextSha256'], request.context.contextSha256);
  assert.ok(!Object.hasOwn(body, 'table'));
  assert.ok(!Object.hasOwn(body, 'principalId'));
  assert.match(String(body['expectedOutput']), /untrusted data/);
  assert.equal(createTableAssistanceRequest(manifest, fixture().source, sha).body, request.body);
});

test('segment identity disambiguates repeated passages in different segments but cannot cite across boundaries', () => {
  const { manifest, source, request } = fixture(
    'Owned clause.' + ' '.repeat(4096 - 'Owned clause.'.length) + 'Owned clause.',
  );
  assert.equal(request.context.segments.length, 2);
  const candidate = {
    ...output(request.context.segments[0]!.id),
    citations: [{ segmentId: request.context.segments[1]!.id, quote: 'Owned clause.' }],
  };
  const result = createTableAssistanceResult(
    manifest,
    request.context,
    source,
    candidate,
    author(),
    sha,
  );
  assert.equal(result.spans[0]!.startByte, 4096);
  const cross = {
    ...candidate,
    citations: [{ segmentId: request.context.segments[0]!.id, quote: ' Owned clause.' }],
  };
  fails(
    () => createTableAssistanceResult(manifest, request.context, source, cross, author(), sha),
    'INVALID_EVIDENCE',
  );
});
test('result content hashes bind explanation, typed value, citations and response metadata', () => {
  const { manifest, source, request } = fixture();
  const result = createTableAssistanceResult(
    manifest,
    request.context,
    source,
    output(request.context.segments[0]!.id),
    author(),
    sha,
  );
  if (result.outcome !== 'suggested') throw new Error('Expected synthetic suggestion');
  for (const changed of [
    { ...result, explanation: 'Relabelled explanation.' },
    { ...result, value: { type: 'boolean' as const, boolean: true } },
    { ...result, providerResponseId: 'other' },
    { ...result, spans: [{ ...result.spans[0]!, startByte: 0 }] },
  ])
    assert.notEqual(tableAssistanceResultDigest(changed, sha), result.contentSha256);
  fails(
    () =>
      createTableAssistanceResult(
        manifest,
        request.context,
        source,
        output(request.context.segments[0]!.id),
        { ...author(), processor: { ...author().processor, returnedModel: '\ud800' } },
        sha,
      ),
    'INVALID_RESULT',
  );
});

test('locally revised adopted criteria preserve the initial origin and bind the exact later local version', () => {
  const { manifest, source } = fixture();
  const initialOrigin = {
    schemaVersion: 1 as const,
    firmId: manifest.firmId,
    matterId: manifest.matterId,
    criteriaSetId: manifest.criteriaVersion.setId,
    criteriaVersion: 1 as const,
    criteriaSha256: manifest.criteriaVersion.sha256,
    itemId: id(40),
    itemVersion: 1,
    itemSha256: 'c'.repeat(64),
    adoptedBy: manifest.principalId,
    adoptedAt: at,
  };
  const revised = {
    ...manifest.criteriaVersion,
    version: 2,
    instructions: 'Owned local revision.',
  };
  revised.sha256 = reviewCriteriaVersionDigest(revised, textHash);
  const table = createReviewTable(
    {
      tableId: id(41),
      operationId: id(42),
      title: 'Owned revised criteria table',
      criteriaSetId: revised.setId,
      criteriaVersion: 2,
      documentIds: [source.document.id],
    },
    {
      matterId: manifest.matterId,
      principalId: manifest.principalId,
      createdAt: at,
      inputDocuments: [manifest.row],
      criteriaVersion: revised,
      sha256: textHash,
    },
  );
  const next = createTableAssistanceManifest(
    { ...manifest, id: id(43), table, criteriaVersion: revised, origin: initialOrigin },
    sha,
  );
  assert.equal(next.criteriaVersion.version, 2);
  assert.equal(next.origin?.criteriaVersion, 1);
  assert.equal(next.origin?.criteriaSha256, manifest.criteriaVersion.sha256);
  assert.notEqual(next.criteriaVersion.sha256, next.origin?.criteriaSha256);
  assert.doesNotThrow(() => createTableAssistanceRequest(next, source, sha));
  fails(
    () =>
      createTableAssistanceManifest(
        { ...manifest, origin: { ...initialOrigin, criteriaSha256: 'd'.repeat(64) } },
        sha,
      ),
    'INVALID_MANIFEST',
  );
});

test('human save accepts an edited false value and exact result-owned evidence without an inherited decision', () => {
  const { manifest, source, request } = fixture();
  const result = createTableAssistanceResult(
    manifest,
    request.context,
    source,
    output(request.context.segments[0]!.id),
    author(),
    sha,
  );
  const input = {
    operationId: id(200),
    resultId: result.id,
    resultContentSha256: result.contentSha256,
    expectedCellRevision: 0,
    value: { type: 'boolean' as const, boolean: true },
    rationale: 'Reviewed and corrected by a human.',
  };
  const command = tableAssistanceAnswerChange(result, input, sha);
  assert.deepEqual(command.answer, {
    state: 'answered',
    value: input.value,
    rationale: input.rationale,
    spanIds: result.spans.map((span) => span.id),
  });
  const empty = emptyReviewTableCells(manifest.table, manifest.criteriaVersion)[0]!;
  const cell = changeReviewTableCell(empty, manifest.criteriaVersion.criteria[0]!, command, {
    principalId: id(5),
    createdAt: at,
  });
  const saved = createTableAssistanceSave(
    result,
    input,
    cell,
    { id: id(201), principalId: id(5), createdAt: at },
    sha,
  );
  assert.equal(saved.sourceCellRevision, 0);
  assert.equal(saved.appliedCellRevision, 1);
  assert.equal(saved.answerVersion, 1);
  assert.deepEqual(saved.spans, result.spans);
  assert.deepEqual(saved.value, input.value);
  assert.deepEqual(result.value, { type: 'boolean', boolean: false });
  assert.equal(cell.decision, null);
});
test('human save refuses rewritten results, silent rebasing and unassessed promotion', () => {
  const { manifest, source, request } = fixture();
  const result = createTableAssistanceResult(
    manifest,
    request.context,
    source,
    output(request.context.segments[0]!.id),
    author(),
    sha,
  );
  const input = {
    operationId: id(200),
    resultId: result.id,
    resultContentSha256: result.contentSha256,
    expectedCellRevision: 0,
    value: { type: 'boolean' as const, boolean: false },
    rationale: 'Reviewed.',
  };
  const refuse = (
    value: typeof result,
    command: typeof input,
    code: TableAssistanceSaveError['code'],
  ) =>
    assert.throws(
      () => tableAssistanceAnswerChange(value, command, sha),
      (error: unknown) => error instanceof TableAssistanceSaveError && error.code === code,
    );
  refuse(result, { ...input, resultId: id(300) }, 'RESULT_CHANGED');
  refuse(result, { ...input, resultContentSha256: 'b'.repeat(64) }, 'RESULT_CHANGED');
  refuse({ ...result, explanation: 'Substituted history' }, input, 'RESULT_CHANGED');
  refuse(result, { ...input, expectedCellRevision: 1 }, 'RESULT_CELL_CHANGED');
  const unassessed = createTableAssistanceResult(
    manifest,
    request.context,
    source,
    {
      schemaVersion: 1,
      outcome: 'unassessed',
      reason: 'not-found',
      value: null,
      explanation: 'No supported conclusion.',
      limitations: [],
      citations: [],
    },
    author(),
    sha,
  );
  refuse(
    unassessed,
    { ...input, resultId: unassessed.id, resultContentSha256: unassessed.contentSha256 },
    'RESULT_NOT_SUGGESTED',
  );
});
