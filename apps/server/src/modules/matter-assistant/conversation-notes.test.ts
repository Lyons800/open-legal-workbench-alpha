import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  assertContract,
  type MatterConversation,
  type MatterConversationResult,
  type MatterConversationRunStatus,
  type ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import { createSourceSpan } from '../evidence/index.js';
import {
  createRetrievalPlan,
  createMatterConversationPlan,
  createMatterConversationNoteOrigin,
  createMatterConversationNoteVersion,
  validateMatterConversationNoteSource,
  matterAssistantDigest,
  type MatterAssistantSource,
} from './index.js';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
let sequence = 100;
const id = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
const now = '2026-11-04T12:00:00.000Z';
const digest = 'a'.repeat(64);
const sourceRef = (source: MatterAssistantSource): ReviewInputDocument => ({
  documentVersionId: source.document.id,
  documentContentSha256: source.document.contentSha256,
  extractionVersionId: source.extraction.id,
  extractionTextSha256: source.extraction.textSha256,
});
function fixture() {
  const matter = id(),
    actor = id(),
    conversationId = id();
  const text = '\uFEFFÉire 😀 e\u0301 notice; notice';
  const source: MatterAssistantSource = {
    document: {
      schemaVersion: 1,
      id: id(),
      matterId: matter,
      contentSha256: sha(Buffer.from(text)),
      mediaType: 'text/plain',
      byteLength: Buffer.byteLength(text),
      createdAt: now,
    },
    extraction: {
      schemaVersion: 1,
      id: id(),
      documentVersionId: '',
      documentContentSha256: sha(Buffer.from(text)),
      normalizedText: text,
      textSha256: sha(Buffer.from(text)),
      textEncoding: 'utf-8',
      extractorId: 'owned',
      extractorVersion: '1',
      configurationSha256: digest,
      createdAt: now,
    },
    warnings: ['Owned extraction limitation.'],
  };
  source.extraction.documentVersionId = source.document.id;
  const refs = [sourceRef(source)];
  const hit = {
    ...refs[0]!,
    filename: 'Owned.txt',
    startByte: 0,
    endByte: Buffer.byteLength(text),
    quote: text,
    quoteSha256: sha(Buffer.from(text)),
  };
  const retrieval = createRetrievalPlan(
    {
      schemaVersion: 1,
      id: id(),
      matterId: matter,
      requestedBy: actor,
      question: 'What notice?',
      profile: 'pg-ranked-terms-v1',
      terms: ['notice'],
      scope: refs,
      cappedSentinel: null,
      coverage: { total: 1, ready: 1, pending: 0, failed: 0, capped: false },
      candidates: [hit],
      passages: [hit],
      outcome: 'ready',
      budgets: { candidates: 20, passages: 4, passageBytes: 8192, scopeSources: 500 },
      selectedBytes: hit.endByte,
      selectionPolicy: 'ranked-whole-passage-prefix-v1',
      createdAt: now,
    },
    sha,
  );
  const plan = createMatterConversationPlan(
    {
      id: retrieval.id,
      matterId: matter,
      conversationId,
      requestedBy: actor,
      expectedRevision: 0,
      expectedHeadTurnId: null,
      question: retrieval.question,
      retrieval,
      history: [],
      createdAt: now,
    },
    sha,
  );
  const runId = id();
  const turn = {
    id: id(),
    conversationId,
    number: 1,
    runId,
    planId: plan.id,
    planSha256: plan.planSha256,
    createdBy: actor,
    createdAt: now,
  };
  const start = Buffer.byteLength(text.slice(0, text.lastIndexOf('notice')));
  const span = createSourceSpan(
    {
      documentVersion: source.document,
      extractionVersion: source.extraction,
      id: id(),
      startByte: start,
      endByte: start + 6,
      createdAt: now,
    },
    sha,
  );
  const resultBody = {
    schemaVersion: 1 as const,
    id: id(),
    runId,
    matterId: matter,
    question: plan.question,
    sources: refs,
    manifestSha256: digest,
    contextSha256: digest,
    invocationId: id(),
    responseSha256: digest,
    providerResponseId: 'owned',
    providerRequestId: null,
    usage: null,
    processor: {
      profileId: 'owned',
      configurationSha256: digest,
      adapterVersion: 'owned',
      requestedModel: 'owned',
      returnedModel: 'owned',
    },
    explanation: 'Owned explanation.',
    limitations: ['Synthetic proof only.'],
    warnings: ['Owned extraction limitation.'],
    createdAt: now,
    outcome: 'answered' as const,
    answer: 'An original answer 😀.',
    spans: [span],
  };
  const result: MatterConversationResult = {
    ...resultBody,
    contentSha256: matterAssistantDigest(resultBody, sha),
  };
  const run: MatterConversationRunStatus = {
    id: runId,
    matterId: matter,
    requestedBy: actor,
    profileId: 'owned',
    configurationSha256: digest,
    question: plan.question,
    sources: refs,
    manifestSha256: digest,
    status: 'completed',
    phase: 'validated',
    attempt: 1,
    createdAt: now,
    updatedAt: now,
  };
  const conversation: MatterConversation = {
    schemaVersion: 1,
    id: conversationId,
    matterId: matter,
    title: 'Private conversation',
    createdBy: actor,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    headTurnId: turn.id,
    dependencies: refs,
    continuation: { allowed: true, reason: 'ready' },
  };
  const originInput = { conversation, turn, run, plan, result };
  const origin = createMatterConversationNoteOrigin(originInput, sha);
  const input = {
    noteId: id(),
    matterId: matter,
    version: 1,
    title: 'Human note',
    body: 'Edited opinion 😀 e\u0301',
    sources: refs,
    origin,
    createdBy: actor,
    createdAt: now,
  };
  return { originInput, input, source, span };
}

test('conversation note deliberately retains selected answer and qualifications without ancestor transcript', () => {
  const { input, originInput } = fixture();
  const made = createMatterConversationNoteVersion(input, sha);
  assert.equal(made.schemaVersion, 3);
  assert.equal(made.body, input.body);
  assert.equal(made.origin.answer, originInput.result.answer);
  assert.deepEqual(made.origin.warnings, originInput.result.warnings);
  assert.deepEqual(made.origin.limitations, originInput.result.limitations);
  assert.deepEqual(made.origin.processor, originInput.result.processor);
  assert.ok(!('history' in made.origin));
  assertContract('matter-note-version-v3', made);
  assert.throws(() => assertContract('matter-note-version-v2', made));
  assert.throws(() => assertContract('matter-note-version', made));
});

test('frozen note union retains 500 uncited dependencies independently of 32-source context', () => {
  const { originInput, input } = fixture();
  const extra = Array.from({ length: 499 }, () => ({
    ...input.sources[0]!,
    documentVersionId: id(),
    extractionVersionId: id(),
  }));
  originInput.conversation.dependencies = [...input.sources, ...extra].sort((a, b) =>
    a.documentVersionId.localeCompare(b.documentVersionId),
  );
  const origin = createMatterConversationNoteOrigin(originInput, sha);
  const made = createMatterConversationNoteVersion(
    { ...input, sources: originInput.conversation.dependencies, origin },
    sha,
  );
  assert.equal(made.sources.length, 500);
  assert.equal(made.origin.contextSources.length, 1);
  assert.notEqual(
    made.contentSha256,
    createMatterConversationNoteVersion(input, sha).contentSha256,
  );
  assert.throws(() =>
    createMatterConversationNoteVersion(
      { ...input, origin, sources: [...made.sources, { ...extra[0]!, documentVersionId: id() }] },
      sha,
    ),
  );
  const before = structuredClone(made);
  originInput.conversation.revision = 2;
  originInput.conversation.headTurnId = id();
  originInput.conversation.dependencies = [input.sources[0]!];
  assert.deepEqual(made, before);
});

test('exact origin refuses foreign creator, wrong turn/result/digest/context and unassessed result', () => {
  const { originInput } = fixture();
  for (const change of [
    { conversation: { ...originInput.conversation, createdBy: id() } },
    { turn: { ...originInput.turn, runId: id() } },
    { run: { ...originInput.run, status: 'failed' as const, phase: 'not-dispatched' as const } },
    { run: { ...originInput.run, manifestSha256: 'f'.repeat(64) } },
    { result: { ...originInput.result, contentSha256: 'f'.repeat(64) } },
    { conversation: { ...originInput.conversation, dependencies: [] } },
    { conversation: { ...originInput.conversation, headTurnId: id() } },
  ])
    assert.throws(() => createMatterConversationNoteOrigin({ ...originInput, ...change }, sha));
  const unassessed = {
    ...originInput.result,
    outcome: 'unassessed' as const,
    reason: 'not-found' as const,
    answer: null,
    spans: [],
  };
  const { contentSha256: ignored, ...body } = unassessed;
  void ignored;
  assert.throws(() =>
    createMatterConversationNoteOrigin(
      {
        ...originInput,
        result: {
          ...body,
          contentSha256: matterAssistantDigest(body, sha),
        },
      },
      sha,
    ),
  );
});

test('human revisions change only prose and retain owned immutable nested provenance', () => {
  const { input } = fixture();
  const mutable = structuredClone(input);
  const first = createMatterConversationNoteVersion(mutable, sha);
  const second = createMatterConversationNoteVersion(
    { ...input, version: 2, body: 'Later human opinion' },
    sha,
  );
  assert.deepEqual(second.origin, first.origin);
  assert.deepEqual(second.sources, first.sources);
  assert.notEqual(second.contentSha256, first.contentSha256);
  mutable.origin.answer = 'Caller changed';
  mutable.origin.spans[0]!.quote = 'Caller changed';
  mutable.sources[0]!.extractionTextSha256 = 'f'.repeat(64);
  assert.equal(first.origin.answer, input.origin.answer);
  assert.equal(first.origin.spans[0]!.quote, input.origin.spans[0]!.quote);
  assert.ok(Object.isFrozen(first.origin.spans[0]));
  assert.ok(Object.isFrozen(first.origin.processor));
  assert.throws(() => Object.assign(first.origin, { answer: 'Returned changed' }));
});

test('canonical citation verification preserves BOM, astral, combining and repeated exact occurrence', () => {
  const { input, source, span } = fixture();
  validateMatterConversationNoteSource(input.matterId, input.sources[0]!, source, [span], sha);
  const exact = createSourceSpan(
    {
      documentVersion: source.document,
      extractionVersion: source.extraction,
      id: id(),
      startByte: 0,
      endByte: Buffer.byteLength('\uFEFFÉire 😀 e\u0301'),
      createdAt: now,
    },
    sha,
  );
  validateMatterConversationNoteSource(input.matterId, input.sources[0]!, source, [exact], sha);
  for (const changed of [
    { ...span, startByte: span.startByte - 1 },
    { ...span, quote: 'Notice', quoteSha256: sha(Buffer.from('Notice')) },
    { ...span, extractionVersionId: id() },
    { ...span, documentContentSha256: 'f'.repeat(64) },
  ])
    assert.throws(() =>
      validateMatterConversationNoteSource(
        input.matterId,
        input.sources[0]!,
        source,
        [changed],
        sha,
      ),
    );
  assert.throws(() =>
    validateMatterConversationNoteSource(id(), input.sources[0]!, source, [span], sha),
  );
});

test('conversation note refuses malformed Unicode and forged quotation bytes before save', () => {
  const { input } = fixture();
  for (const body of ['\ud800', '\udfff', 'NUL\u0000'])
    assert.throws(() => createMatterConversationNoteVersion({ ...input, body }, sha));
  for (const changed of [
    { ...input.origin.spans[0]!, quote: '\ud800' },
    { ...input.origin.spans[0]!, endByte: input.origin.spans[0]!.endByte + 1 },
    { ...input.origin.spans[0]!, quoteSha256: 'f'.repeat(64) },
  ])
    assert.throws(() =>
      createMatterConversationNoteVersion(
        { ...input, origin: { ...input.origin, spans: [changed] } },
        sha,
      ),
    );
  assert.throws(() =>
    createMatterConversationNoteVersion(
      {
        ...input,
        sources: [...input.sources, { ...input.sources[0]!, extractionVersionId: id() }],
      },
      sha,
    ),
  );
});
