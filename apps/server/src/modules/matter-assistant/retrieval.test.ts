import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { MatterAssistantSource, CreateMatterAssistantManifest } from './domain.js';
import {
  createMatterAssistantManifest,
  createMatterAssistantContext,
  createMatterAssistantResult,
  createMatterAssistantRequest,
} from './domain.js';
import {
  createRetrievalPlan,
  assertRetrievalPlan,
  selectRetrievalPassages,
  selectRetrievalTerms,
  retrievalPlanDigest,
} from './retrieval.js';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const now = '2026-11-04T01:00:00.000Z';
function fixture() {
  const text = `\ufeff${'Unrelated background. '.repeat(4000)}Éire é notice is thirty days. Final separate secret.`,
    matterId = randomUUID(),
    principalId = randomUUID(),
    bytes = Buffer.from(text),
    document = {
      schemaVersion: 1 as const,
      id: randomUUID(),
      matterId: matterId,
      contentSha256: sha(bytes),
      byteLength: bytes.length,
      mediaType: 'text/plain' as const,
      createdAt: now,
    },
    extraction = {
      schemaVersion: 1 as const,
      id: randomUUID(),
      documentVersionId: document.id,
      documentContentSha256: document.contentSha256,
      normalizedText: text,
      textSha256: sha(bytes),
      textEncoding: 'utf-8' as const,
      extractorId: 'owned-retrieval',
      extractorVersion: '1',
      configurationSha256: 'a'.repeat(64),
      createdAt: now,
    },
    source: MatterAssistantSource = { document, extraction, warnings: ['Owned extraction note.'] },
    ref = {
      documentVersionId: document.id,
      documentContentSha256: document.contentSha256,
      extractionVersionId: extraction.id,
      extractionTextSha256: extraction.textSha256,
    },
    quote = 'Éire é notice is thirty days.',
    startByte = bytes.indexOf(Buffer.from(quote)),
    hit = {
      ...ref,
      filename: 'owned.txt',
      startByte,
      endByte: startByte + Buffer.byteLength(quote),
      quote,
      quoteSha256: sha(Buffer.from(quote)),
    },
    plan = createRetrievalPlan(
      {
        schemaVersion: 1,
        id: randomUUID(),
        matterId,
        requestedBy: principalId,
        question: 'What notice is stated?',
        profile: 'pg-ranked-terms-v1',
        terms: ['notice', 'stated'],
        scope: [ref],
        cappedSentinel: null,
        coverage: { total: 1, ready: 1, pending: 0, failed: 0, capped: false },
        candidates: [hit],
        passages: [hit],
        outcome: 'ready',
        budgets: { candidates: 20, passages: 4, passageBytes: 8192, scopeSources: 500 },
        selectedBytes: Buffer.byteLength(quote),
        selectionPolicy: 'ranked-whole-passage-prefix-v1',
        createdAt: now,
      },
      sha,
    ),
    input: CreateMatterAssistantManifest = {
      id: randomUUID(),
      firmId: randomUUID(),
      matterId,
      principalId,
      question: plan.question,
      sources: [ref],
      policyRevision: 1,
      processor: { profileId: 'owned', configurationSha256: 'b'.repeat(64) },
      budget: {
        currency: 'EUR',
        reservationMicros: 1,
        maxOutstandingMicros: 10,
        maxConcurrentInvocations: 1,
      },
      retrieval: plan,
    };
  return { text, source, ref, hit, plan, input };
}
test('retrieved context preserves genuine large extraction identity while supplying only immutable UTF8 passages', () => {
  const f = fixture(),
    manifest = createMatterAssistantManifest(f.input, sha),
    context = createMatterAssistantContext(manifest, [f.source], sha);
  assert.ok(Buffer.byteLength(f.text) > 65536);
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(context.segmentPolicyVersion, 'matter-retrieved-passages-v1');
  assert.equal(context.segments.length, 1);
  assert.equal(context.segments[0]!.text, f.hit.quote);
  assert.equal(context.segments[0]!.startByte, f.hit.startByte);
  assert.equal(context.segments[0]!.extractionTextSha256, f.source.extraction.textSha256);
  const request = createMatterAssistantRequest(manifest, [f.source], sha);
  assert.equal(request.inputBytes, Buffer.byteLength(request.body));
  assert.equal(request.body.includes('Final separate secret.'), false);
  const { retrieval: _, ...fullDocumentInput } = f.input;
  void _;
  assert.throws(() =>
    createMatterAssistantContext(
      createMatterAssistantManifest(fullDocumentInput, sha),
      [f.source],
      sha,
    ),
  );
});
test('a citation cannot escape the selected excerpt or substitute a plausible original-document quotation', () => {
  const f = fixture(),
    manifest = createMatterAssistantManifest(f.input, sha),
    context = createMatterAssistantContext(manifest, [f.source], sha),
    segment = context.segments[0]!;
  const output = {
    schemaVersion: 1,
    outcome: 'answered',
    answer: 'Owned answer.',
    explanation: 'Inspect the source.',
    limitations: [],
    citations: [{ segmentId: segment.id, quote: 'Éire é' }],
  };
  const author = {
    id: randomUUID(),
    invocationId: randomUUID(),
    responseSha256: 'c'.repeat(64),
    createdAt: now,
    processor: {
      ...f.input.processor,
      adapterVersion: 'owned',
      requestedModel: 'owned',
      returnedModel: 'owned',
    },
    providerResponseId: 'owned',
    newSpanId: randomUUID,
  };
  const result = createMatterAssistantResult(manifest, context, [f.source], output, author, sha);
  assert.equal(result.spans[0]!.startByte, f.hit.startByte);
  assert.equal(result.spans[0]!.quote, 'Éire é');
  assert.throws(
    () =>
      createMatterAssistantResult(
        manifest,
        context,
        [f.source],
        { ...output, citations: [{ segmentId: segment.id, quote: 'Final separate secret.' }] },
        author,
        sha,
      ),
    /INVALID_EVIDENCE/,
  );
  assert.throws(
    () =>
      createMatterAssistantResult(
        manifest,
        context,
        [f.source],
        { ...output, citations: [{ segmentId: `seg-${'0'.repeat(64)}`, quote: f.hit.quote }] },
        author,
        sha,
      ),
    /INVALID_EVIDENCE/,
  );
});
test('plan and context verification reject changed identities, unselected ranges, ambiguous bytes and incomplete scope', () => {
  const f = fixture();
  assert.throws(() => assertRetrievalPlan({ ...f.plan, question: 'Changed question.' }, sha));
  assert.throws(
    () => createMatterAssistantManifest({ ...f.input, question: 'Changed question.' }, sha),
    /INVALID_MANIFEST/,
  );
  const bad = { ...f.plan, scope: [{ ...f.ref, extractionTextSha256: 'f'.repeat(64) }] };
  bad.planSha256 = retrievalPlanDigest(bad, sha);
  assert.throws(() => assertRetrievalPlan(bad, sha));
  const partial = { ...f.plan, coverage: { ...f.plan.coverage, ready: 0, pending: 1 } };
  partial.planSha256 = retrievalPlanDigest(partial, sha);
  assert.throws(() => assertRetrievalPlan(partial, sha));
  const manifest = createMatterAssistantManifest(f.input, sha);
  assert.throws(
    () =>
      createMatterAssistantContext(
        manifest,
        [
          {
            ...f.source,
            extraction: { ...f.source.extraction, normalizedText: f.text + 'changed' },
          },
        ],
        sha,
      ),
    /INVALID_CONTEXT/,
  );
});
test('whole-passage prefix selection charges overlap and never trims or skips an over-budget hit', () => {
  const f = fixture();
  const make = (text: string, startByte: number) => ({
    ...f.hit,
    quote: text,
    startByte,
    endByte: startByte + Buffer.byteLength(text),
    quoteSha256: sha(Buffer.from(text)),
  });
  const hits = [
    make('a'.repeat(4000), 0),
    make('b'.repeat(4000), 3500),
    make('c'.repeat(1000), 7000),
    make('d', 8000),
  ];
  const result = selectRetrievalPassages(hits);
  assert.equal(result.selectedBytes, 8000);
  assert.deepEqual(result.passages, hits.slice(0, 2));
});
test('explicit function-word filtering preserves negation, obligations, defined terms and numbers', () => {
  assert.deepEqual(
    selectRetrievalTerms([
      'the',
      'notice',
      'not',
      'no',
      'without',
      'unless',
      'shall',
      'may',
      'must',
      'can',
      '30',
      'notice',
    ]),
    ['30', 'can', 'may', 'must', 'no', 'not', 'notice', 'shall', 'unless', 'without'],
  );
  assert.deepEqual(selectRetrievalTerms(['what', 'is', 'the']), []);
});
test('plan validation refuses repeated candidates and character-valid quotations over the passage UTF8 ceiling', () => {
  const f = fixture();
  const duplicate = {
    ...f.plan,
    candidates: [f.hit, f.hit],
    passages: [f.hit, f.hit],
    selectedBytes: f.plan.selectedBytes * 2,
  };
  duplicate.planSha256 = retrievalPlanDigest(duplicate, sha);
  assert.throws(() => assertRetrievalPlan(duplicate, sha));
  const quote = 'É'.repeat(3000),
    hit = {
      ...f.hit,
      startByte: 0,
      endByte: Buffer.byteLength(quote),
      quote,
      quoteSha256: sha(Buffer.from(quote)),
    };
  const oversized = {
    ...f.plan,
    candidates: [hit],
    passages: [hit],
    selectedBytes: Buffer.byteLength(quote),
  };
  oversized.planSha256 = retrievalPlanDigest(oversized, sha);
  assert.throws(() => assertRetrievalPlan(oversized, sha));
});
