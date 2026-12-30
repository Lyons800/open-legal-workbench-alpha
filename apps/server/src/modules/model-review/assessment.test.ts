import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type {
  CriterionAssessmentsOutput,
  DocumentVersion,
  ExtractionVersion,
} from '@open-legal-workbench/contracts';
import { resolveEvidence } from '../evidence/index.js';
import { reviewInputSetSha256 } from '../reviews/index.js';
import {
  AssessmentValidationError,
  canPromoteAssessmentRow,
  createAssessmentContext,
  createAssessmentResult,
  createModelReviewManifest,
  type AssessmentContext,
  type AssessmentResultAuthor,
  type AssessmentSource,
  type CreateModelReviewManifest,
} from './index.js';

// All text and original-byte labels below are owned synthetic fixtures.
const id = (suffix: number) => `20000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const at = '2026-10-27T00:00:00.000Z';
const encoder = new TextEncoder();
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const hashText = (text: string) => sha(encoder.encode(text));
const text =
  '\uFEFFCafé “notice” 👩🏽‍⚖️ e\u0301.\nNotice requires 30 days.\nRepeated clause. Repeated clause.';
function source(number: number, normalizedText: string, warnings: string[] = []): AssessmentSource {
  const original = `owned-original-${number}`;
  const document: DocumentVersion = {
    schemaVersion: 1,
    id: id(number),
    matterId: id(3),
    contentSha256: hashText(original),
    byteLength: encoder.encode(original).byteLength,
    mediaType: 'text/plain',
    createdAt: at,
  };
  const extraction: ExtractionVersion = {
    schemaVersion: 1,
    id: id(number + 10),
    documentVersionId: document.id,
    documentContentSha256: document.contentSha256,
    normalizedText,
    textSha256: hashText(normalizedText),
    textEncoding: 'utf-8',
    extractorId: 'owned-synthetic',
    extractorVersion: '1',
    configurationSha256: 'a'.repeat(64),
    createdAt: at,
  };
  return { document, extraction, warnings };
}
function fixture(
  contractText = text,
  amendmentText = 'The notice requirement is amended to 60 days.',
) {
  const sources = [
    source(6, contractText, ['Tables were flattened.']),
    source(7, amendmentText, ['Header omitted.']),
  ];
  const inputs = sources.map((item, index) => ({
    documentVersionId: item.document.id,
    documentContentSha256: item.document.contentSha256,
    extractionVersionId: item.extraction.id,
    extractionTextSha256: item.extraction.textSha256,
    role: index === 0 ? ('contract' as const) : ('amendment' as const),
  }));
  const input: CreateModelReviewManifest = {
    id: id(1),
    firmId: id(2),
    matterId: id(3),
    reviewId: id(4),
    principalId: id(5),
    reviewRevision: 3,
    policyRevision: 9,
    jurisdictionProfile: 'ireland',
    playbookText: 'Check both documents.',
    criteria: [
      { id: 'notice', text: 'Check the notice period.' },
      { id: 'termination', text: 'Check termination.' },
    ],
    inputs,
    inputSetSha256: reviewInputSetSha256(
      inputs.map(({ role, ...binding }) => {
        void role;
        return binding;
      }),
      'Check both documents.',
      sha,
    ),
    processor: { profileId: 'review', configurationSha256: 'b'.repeat(64) },
    promptVersion: 'contract-review-segments-v1',
    responseSchemaVersion: 'criterion-assessments-v1',
    budget: {
      currency: 'EUR',
      reservationMicros: 100,
      maxOutstandingMicros: 1000,
      maxConcurrentInvocations: 2,
    },
  };
  const manifest = createModelReviewManifest(input, sha);
  const context = createAssessmentContext(manifest, sources, sha);
  return { manifest, context, sources };
}
function author(overrides: Partial<AssessmentResultAuthor> = {}): AssessmentResultAuthor {
  let next = 100;
  return {
    id: id(30),
    invocationId: id(31),
    responseSha256: hashText('owned response bytes'),
    createdAt: at,
    providerResponseId: 'response-owned',
    providerRequestId: 'request-trace-owned',
    processor: {
      profileId: 'review',
      configurationSha256: 'b'.repeat(64),
      adapterVersion: 'owned-adapter-v1',
      requestedModel: 'requested-model',
      returnedModel: 'returned-model',
    },
    newSpanId: () => id(next++),
    ...overrides,
  };
}
function output(context: AssessmentContext): CriterionAssessmentsOutput {
  return {
    schemaVersion: 1,
    assessments: [
      {
        criterionId: 'notice',
        outcome: 'evidenced-issue',
        explanation: 'Owned explanation; human review required.',
        limitations: ['Not a legal correctness assessment.'],
        citations: [{ segmentId: context.segments[0]!.id, quote: 'Café “notice” 👩🏽‍⚖️ e\u0301.' }],
        suggestion: { title: 'Review notice', details: 'Reconcile both documents.' },
      },
      {
        criterionId: 'termination',
        outcome: 'unassessed',
        explanation: 'No conclusion was reached.',
        limitations: ['Insufficient context.'],
        citations: [],
        suggestion: null,
      },
    ],
  };
}
function rejects(code: AssessmentValidationError['code'], action: () => unknown): void {
  assert.throws(
    action,
    (error: unknown) => error instanceof AssessmentValidationError && error.code === code,
  );
}

test('segments partition every UTF-8 byte including BOM, emoji, combining marks and boundary text', () => {
  const long = '\uFEFF' + 'x'.repeat(4089) + '👩🏽‍⚖️ café e\u0301\uFEFF' + 'z'.repeat(4200);
  const { manifest, context, sources } = fixture(long, '');
  const segments = context.segments.filter((segment) => segment.documentVersionId === id(6));
  assert.ok(segments.length >= 3);
  assert.equal(segments.map((segment) => segment.text).join(''), long);
  let position = 0;
  for (const segment of segments) {
    assert.equal(segment.startByte, position);
    assert.equal(segment.endByte - segment.startByte, encoder.encode(segment.text).byteLength);
    assert.ok(segment.endByte - segment.startByte <= 4096);
    assert.equal(segment.textSha256, hashText(segment.text));
    assert.match(segment.id, /^seg-[a-f0-9]{64}$/);
    assert.equal(segment.text.isWellFormed(), true);
    position = segment.endByte;
  }
  assert.equal(position, encoder.encode(long).byteLength);
  assert.equal(context.warnings.length, 2); // The empty amendment remains an input.
  assert.equal(
    context.segments.some((segment) => segment.documentVersionId === id(7)),
    false,
  );
  assert.deepEqual(createAssessmentContext(manifest, sources.toReversed(), sha), context);
  for (const part of [
    context,
    context.segments,
    ...context.segments,
    context.warnings,
    ...context.warnings,
    ...context.warnings.map((item) => item.warnings),
  ])
    assert.equal(Object.isFrozen(part), true);
});

test('context binds all exact source versions, warning content and the C prompt version', () => {
  const { manifest, sources, context } = fixture();
  const changedWarnings = sources.map((item, index) =>
    index === 1 ? { ...item, warnings: ['Different warning.'] } : item,
  );
  assert.notEqual(
    createAssessmentContext(manifest, changedWarnings, sha).contextSha256,
    context.contextSha256,
  );
  for (const changed of [
    sources.slice(0, 1),
    [sources[0]!, sources[0]!],
    sources.map((item, index) =>
      index === 0 ? { ...item, extraction: { ...item.extraction, id: id(90) } } : item,
    ),
    sources.map((item, index) =>
      index === 0
        ? { ...item, document: { ...item.document, contentSha256: 'f'.repeat(64) } }
        : item,
    ),
    sources.map((item, index) =>
      index === 0
        ? { ...item, extraction: { ...item.extraction, normalizedText: 'changed bytes' } }
        : item,
    ),
  ])
    rejects('INVALID_CONTEXT', () => createAssessmentContext(manifest, changed, sha));
  const legacy = createModelReviewManifest(
    { ...manifest, promptVersion: 'contract-review-v1' },
    sha,
  );
  rejects('INVALID_CONTEXT', () => createAssessmentContext(legacy, sources, sha));
});

test('exact Unicode citations produce canonical half-open byte spans with immutable provenance', () => {
  const { manifest, context, sources } = fixture();
  const value = createAssessmentResult(manifest, context, sources, output(context), author(), sha);
  const span = value.spans[0]!;
  assert.equal(span.startByte, 3); // Leading BOM is three real bytes.
  assert.equal(span.endByte, 3 + encoder.encode('Café “notice” 👩🏽‍⚖️ e\u0301.').byteLength);
  assert.equal(span.quote, 'Café “notice” 👩🏽‍⚖️ e\u0301.');
  assert.equal(span.quoteSha256, hashText(span.quote));
  assert.equal(span.documentContentSha256, sources[0]!.document.contentSha256);
  assert.equal(span.extractionVersionId, sources[0]!.extraction.id);
  assert.equal(
    resolveEvidence(
      { documentVersion: sources[0]!.document, extractionVersion: sources[0]!.extraction, span },
      sha,
    ).quote,
    span.quote,
  );
  assert.equal(value.result.assessments[0]?.spanIds[0], span.id);
  assert.equal(value.result.assessments[0]?.criterionText, manifest.criteria[0]?.text);
  assert.deepEqual(value.result.warnings, context.warnings);
  assert.equal(value.result.warnings[1]?.documentVersionId, id(7)); // Uncited amendment retained.
  assert.equal(value.result.providerResponseId, 'response-owned');
  assert.equal(value.result.providerRequestId, 'request-trace-owned');
  assert.equal(value.result.usage, null);
  const { contentSha256, ...content } = value.result;
  assert.equal(contentSha256, hashText(JSON.stringify(content)));
  for (const part of [
    value,
    value.result,
    value.spans,
    span,
    value.result.processor,
    value.result.assessments,
    ...value.result.assessments,
    ...value.result.assessments.map((row) => row.spanIds),
    ...value.result.assessments.map((row) => row.limitations),
    value.result.assessments[0]?.suggestion,
    value.result.warnings,
    ...value.result.warnings,
  ])
    assert.equal(Object.isFrozen(part), true);
});

test('result reconstruction is stable across JSONB key ordering and provider row ordering', () => {
  const { manifest, context, sources } = fixture();
  const value = output(context);
  const first = createAssessmentResult(manifest, context, sources, value, author(), sha);
  function reverseKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(reverseKeys);
    if (typeof value === 'object' && value !== null)
      return Object.fromEntries(
        Object.entries(value)
          .toReversed()
          .map(([key, item]) => [key, reverseKeys(item)]),
      );
    return value;
  }
  const reordered = reverseKeys(context) as AssessmentContext;
  const second = createAssessmentResult(
    manifest,
    reordered,
    sources.toReversed(),
    { ...value, assessments: value.assessments.toReversed() },
    author(),
    sha,
  );
  assert.deepEqual(second, first);
});

test('every criterion is accounted for exactly once and the whole result rejects invalid rows', () => {
  const { manifest, context, sources } = fixture();
  const value = output(context);
  const first = value.assessments[0]!;
  for (const assessments of [
    [],
    [first],
    [first, first],
    [...value.assessments, { ...first, criterionId: 'unknown' }],
    [{ ...first, criterionId: 'unknown' }, value.assessments[1]!],
  ])
    rejects('INVALID_ASSESSMENT', () =>
      createAssessmentResult(manifest, context, sources, { ...value, assessments }, author(), sha),
    );
  for (const change of [
    { unsupported: true },
    { schemaVersion: 2 },
    { assessments: [{ ...first, unsupported: true }, value.assessments[1]!] },
  ])
    rejects('INVALID_ASSESSMENT', () =>
      createAssessmentResult(manifest, context, sources, { ...value, ...change }, author(), sha),
    );
});

test('unassessed criteria cannot suggest promotion, and evidenced conclusions require a citation', () => {
  const { manifest, context, sources } = fixture();
  const value = output(context);
  const row = value.assessments[0]!;
  rejects('INVALID_EVIDENCE', () =>
    createAssessmentResult(
      manifest,
      context,
      sources,
      { ...value, assessments: [{ ...row, citations: [] }, value.assessments[1]!] },
      author(),
      sha,
    ),
  );
  rejects('INVALID_ASSESSMENT', () =>
    createAssessmentResult(
      manifest,
      context,
      sources,
      {
        ...value,
        assessments: [
          row,
          {
            ...value.assessments[1]!,
            suggestion: { title: 'Invalid', details: 'Unassessed suggestion.' },
          },
        ],
      },
      author(),
      sha,
    ),
  );
  const result = createAssessmentResult(manifest, context, sources, value, author(), sha).result;
  assert.equal(canPromoteAssessmentRow(result.assessments[0]!), true);
  assert.equal(canPromoteAssessmentRow(result.assessments[1]!), false);
  assert.equal(canPromoteAssessmentRow({ ...result.assessments[0]!, suggestion: null }), false);
  assert.equal(
    canPromoteAssessmentRow({ ...result.assessments[0]!, outcome: 'evidenced-nonissue' }),
    true,
  );
});

test('citations reject repeated, missing, fuzzy, wrong-segment and cross-boundary quotes', () => {
  const { manifest, context, sources } = fixture();
  const value = output(context);
  const row = value.assessments[0]!;
  for (const citation of [
    { segmentId: context.segments[0]!.id, quote: 'Repeated clause.' },
    { segmentId: context.segments[0]!.id, quote: 'Cafe “notice”' },
    { segmentId: context.segments[1]!.id, quote: row.citations[0]!.quote },
    { segmentId: 'seg-' + 'f'.repeat(64), quote: row.citations[0]!.quote },
  ])
    rejects('INVALID_EVIDENCE', () =>
      createAssessmentResult(
        manifest,
        context,
        sources,
        { ...value, assessments: [{ ...row, citations: [citation] }, value.assessments[1]!] },
        author(),
        sha,
      ),
    );
  const large = fixture('x'.repeat(4094) + 'ABCD');
  const cross = output(large.context);
  cross.assessments[0]!.citations = [{ segmentId: large.context.segments[0]!.id, quote: 'ABCD' }];
  rejects('INVALID_EVIDENCE', () =>
    createAssessmentResult(large.manifest, large.context, large.sources, cross, author(), sha),
  );
});

test('segments disambiguate repeated clauses across segments and shared evidence deduplicates canonical spans', () => {
  const { manifest, context, sources } = fixture(
    'Owned clause.' + 'x'.repeat(4096) + 'Owned clause.',
  );
  const value = output(context);
  const citation = { segmentId: context.segments[0]!.id, quote: 'Owned clause.' };
  value.assessments[0]!.citations = [citation, citation];
  value.assessments[1] = {
    ...value.assessments[0]!,
    criterionId: 'termination',
    outcome: 'evidenced-nonissue',
  };
  const result = createAssessmentResult(manifest, context, sources, value, author(), sha);
  assert.equal(result.spans.length, 1);
  assert.deepEqual(result.result.assessments[0]?.spanIds, [id(100)]);
  assert.deepEqual(result.result.assessments[1]?.spanIds, [id(100)]);
});

test('changed context bytes, segments, warning lineage and profile cannot be relabelled as the original', () => {
  const { manifest, context, sources } = fixture();
  for (const changed of [
    { ...context, contextSha256: 'f'.repeat(64) },
    { ...context, segments: context.segments.slice(1) },
    {
      ...context,
      segments: context.segments.map((segment, index) =>
        index === 0 ? { ...segment, startByte: 1 } : segment,
      ),
    },
    { ...context, warnings: context.warnings.slice(0, 1) },
  ])
    rejects('INVALID_CONTEXT', () =>
      createAssessmentResult(manifest, changed, sources, output(context), author(), sha),
    );
  rejects('INVALID_CONTEXT', () =>
    createAssessmentResult(
      manifest,
      context,
      sources,
      output(context),
      author({ processor: { ...author().processor, configurationSha256: 'c'.repeat(64) } }),
      sha,
    ),
  );
});

test('new span IDs must be valid and unique for different ranges', () => {
  const { manifest, context, sources } = fixture();
  const value = output(context);
  value.assessments[0]!.citations.push({ segmentId: context.segments[1]!.id, quote: '60 days.' });
  for (const newSpanId of [() => id(100), () => 'invalid-id'])
    rejects('INVALID_EVIDENCE', () =>
      createAssessmentResult(manifest, context, sources, value, author({ newSpanId }), sha),
    );
});

test('known zero usage remains distinguishable from unknown and published data detaches caller mutations', () => {
  const { manifest, context, sources } = fixture();
  const value = output(context);
  const usage = { inputTokens: 0, outputTokens: 0 };
  const result = createAssessmentResult(
    manifest,
    context,
    sources,
    value,
    author({ usage }),
    sha,
  ).result;
  usage.inputTokens = 90;
  value.assessments[0]!.limitations.push('Later mutation.');
  value.assessments[0]!.suggestion!.title = 'Later title.';
  (sources[1]!.warnings as string[]).push('Later warning.');
  assert.deepEqual(result.usage, { inputTokens: 0, outputTokens: 0 });
  assert.equal(Object.isFrozen(result.usage), true);
  assert.equal(result.assessments[0]?.limitations.length, 1);
  assert.equal(result.assessments[0]?.suggestion?.title, 'Review notice');
  assert.deepEqual(result.warnings[1]?.warnings, ['Header omitted.']);
});

test('unpaired surrogates and oversized structured responses reject before publication', () => {
  const { manifest, context, sources } = fixture();
  const value = output(context);
  rejects('INVALID_ASSESSMENT', () =>
    createAssessmentResult(
      manifest,
      context,
      sources,
      {
        ...value,
        assessments: [{ ...value.assessments[0]!, explanation: '\ud800' }, value.assessments[1]!],
      },
      author(),
      sha,
    ),
  );
  const huge = value.assessments.map((row) => ({
    ...row,
    explanation: '😀'.repeat(12000),
    limitations: Array.from({ length: 8 }, () => '😀'.repeat(2048)),
  }));
  huge[0]!.suggestion = { title: 'Large proposal', details: '😀'.repeat(12000) };
  assert.ok(encoder.encode(JSON.stringify({ ...value, assessments: huge })).byteLength > 262_144);
  rejects('INVALID_ASSESSMENT', () =>
    createAssessmentResult(
      manifest,
      context,
      sources,
      { ...value, assessments: huge },
      author(),
      sha,
    ),
  );
});

test('malformed provenance and metadata reject with a safe assessment error', () => {
  const { manifest, context, sources } = fixture();
  for (const change of [
    { providerResponseId: '' },
    { providerResponseId: '\ud800' },
    { providerRequestId: 'bad\ntrace' },
    { usage: { inputTokens: -1, outputTokens: 0 } },
    { processor: { ...author().processor, returnedModel: '\ud800' } },
  ])
    rejects('INVALID_ASSESSMENT', () =>
      createAssessmentResult(manifest, context, sources, output(context), author(change), sha),
    );
  rejects('INVALID_CONTEXT', () =>
    createAssessmentResult(
      manifest,
      { ...context, warnings: [null] } as unknown as AssessmentContext,
      sources,
      output(context),
      author(),
      sha,
    ),
  );
  rejects('INVALID_CONTEXT', () =>
    createAssessmentResult(
      manifest,
      { ...context, hidden: 'ignored' } as AssessmentContext,
      sources,
      output(context),
      author(),
      sha,
    ),
  );
});

test('ten explicit criterion results are retained, including evidenced nonissues and unassessed rows', () => {
  const { manifest: base, sources } = fixture();
  const criteria = Array.from({ length: 10 }, (_, index) => ({
    id: `criterion-${index}`,
    text: `Owned criterion ${index}.`,
  }));
  const manifest = createModelReviewManifest({ ...base, criteria }, sha);
  const context = createAssessmentContext(manifest, sources, sha);
  const assessments = criteria.map((criterion) => ({
    criterionId: criterion.id,
    outcome: 'unassessed' as const,
    explanation: 'No conclusion.',
    limitations: [],
    citations: [],
    suggestion: null,
  }));
  const value = createAssessmentResult(
    manifest,
    context,
    sources,
    { schemaVersion: 1, assessments },
    author(),
    sha,
  );
  assert.equal(value.result.assessments.length, 10);
  assert.deepEqual(
    value.result.assessments.map((row) => row.criterionId),
    criteria.map((criterion) => criterion.id),
  );
  assert.equal(value.spans.length, 0);
  assert.equal(value.result.assessments.some(canPromoteAssessmentRow), false);
});
