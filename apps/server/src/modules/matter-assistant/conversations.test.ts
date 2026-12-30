import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type {
  MatterConversationContextTurn,
  MatterConversationRunStatus,
  ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import {
  createMatterAssistantManifest,
  createMatterAssistantRequest,
  createRetrievalPlan,
  createMatterConversationPlan,
  assertMatterConversationPlan,
  createMatterConversationRequest,
  createMatterConversationResult,
  resolveMatterConversationPassages,
  matterConversationContinuation,
  matterAssistantDigest,
  MatterConversationDomainError,
  type MatterAssistantSource,
  type MatterAssistantResultAuthor,
} from './index.js';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
interface RequestBody {
  question: string;
  transcript: {
    question: string;
    outcome: string;
    reason: string | null;
    answer: string | null;
    [key: string]: unknown;
  }[];
  context: { segments: { text: string }[] };
}
const requestBody = (body: string) => JSON.parse(body) as RequestBody;
let sequence = 100;
const id = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
const matter = id(),
  actor = id(),
  firm = id(),
  conversationId = id(),
  now = '2026-11-04T12:00:00.000Z',
  configuration = 'b'.repeat(64);
const ref = (source: MatterAssistantSource): ReviewInputDocument => ({
  documentVersionId: source.document.id,
  documentContentSha256: source.document.contentSha256,
  extractionVersionId: source.extraction.id,
  extractionTextSha256: source.extraction.textSha256,
});
function source(text: string): MatterAssistantSource {
  const document = {
    schemaVersion: 1 as const,
    id: id(),
    matterId: matter,
    contentSha256: sha(Buffer.from(text)),
    mediaType: 'text/plain',
    byteLength: Buffer.byteLength(text),
    createdAt: now,
  };
  return {
    document,
    extraction: {
      schemaVersion: 1,
      id: id(),
      documentVersionId: document.id,
      documentContentSha256: document.contentSha256,
      normalizedText: text,
      textSha256: sha(Buffer.from(text)),
      textEncoding: 'utf-8',
      extractorId: 'owned',
      extractorVersion: '1',
      configurationSha256: configuration,
      createdAt: now,
    },
    warnings: ['Owned extraction limitation'],
  };
}
function retrieval(
  sources: readonly MatterAssistantSource[],
  selected: readonly MatterAssistantSource[],
  question: string,
  outcome: 'ready' | 'no-matches' | 'no-searchable-terms' = selected.length
    ? 'ready'
    : 'no-matches',
) {
  const hits = selected.map((value) => ({
    ...ref(value),
    filename: 'Owned source.txt',
    startByte: 0,
    endByte: Buffer.byteLength(value.extraction.normalizedText),
    quote: value.extraction.normalizedText,
    quoteSha256: value.extraction.textSha256,
  }));
  return createRetrievalPlan(
    {
      schemaVersion: 1,
      id: id(),
      matterId: matter,
      requestedBy: actor,
      question,
      profile: 'pg-ranked-terms-v1',
      terms: outcome === 'no-searchable-terms' ? [] : ['notice'],
      scope: sources
        .map(ref)
        .sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId)),
      cappedSentinel: null,
      coverage: {
        total: sources.length,
        ready: sources.length,
        pending: 0,
        failed: 0,
        capped: false,
      },
      candidates: hits,
      passages: hits,
      outcome,
      budgets: { candidates: 20, passages: 4, passageBytes: 8192, scopeSources: 500 },
      selectedBytes: hits.reduce((sum, hit) => sum + Buffer.byteLength(hit.quote), 0),
      selectionPolicy: 'ranked-whole-passage-prefix-v1',
      createdAt: now,
    },
    sha,
  );
}
function preview(
  sources: readonly MatterAssistantSource[],
  selected: readonly MatterAssistantSource[],
  question: string,
  history: readonly MatterConversationContextTurn[] = [],
  outcome?: 'ready' | 'no-matches' | 'no-searchable-terms',
) {
  const plan = retrieval(sources, selected, question, outcome);
  return createMatterConversationPlan(
    {
      id: plan.id,
      matterId: matter,
      conversationId,
      requestedBy: actor,
      expectedRevision: history.length,
      expectedHeadTurnId: history.at(-1)?.turn.id ?? null,
      question,
      retrieval: plan,
      history: [...history],
      createdAt: now,
    },
    sha,
  );
}
function manifest(plan: ReturnType<typeof preview>) {
  return createMatterAssistantManifest(
    {
      id: id(),
      firmId: firm,
      matterId: matter,
      principalId: actor,
      question: plan.question,
      sources: plan.contextSources,
      policyRevision: 1,
      processor: { profileId: 'owned', configurationSha256: configuration },
      budget: {
        currency: 'EUR',
        reservationMicros: 1,
        maxOutstandingMicros: 100,
        maxConcurrentInvocations: 2,
      },
      conversation: { turnId: id(), turnNumber: plan.expectedRevision + 1, plan },
    },
    sha,
  );
}
function complete(
  plan: ReturnType<typeof preview>,
  sources: readonly MatterAssistantSource[],
  unassessed = false,
) {
  const requestManifest = manifest(plan),
    materials = requestManifest.sources.flatMap((wanted) =>
      resolveMatterConversationPassages(
        requestManifest,
        sources.find((value) => value.document.id === wanted.documentVersionId)!,
        sha,
      ),
    ),
    request = createMatterConversationRequest(requestManifest, materials, sha);
  const author: MatterAssistantResultAuthor = {
    id: id(),
    invocationId: id(),
    responseSha256: configuration,
    createdAt: now,
    processor: {
      profileId: 'owned',
      configurationSha256: configuration,
      requestedModel: 'owned',
      returnedModel: 'owned',
      adapterVersion: 'owned',
    },
    providerResponseId: 'owned-synthetic',
    newSpanId: id,
  };
  const output = unassessed
    ? {
        schemaVersion: 1,
        outcome: 'unassessed',
        reason: 'insufficient-evidence',
        answer: null,
        explanation: 'Owned insufficient-evidence result.',
        limitations: ['Synthetic engineering fixture, not model quality.'],
        citations: [],
      }
    : {
        schemaVersion: 1,
        outcome: 'answered',
        answer: 'Owned answer, not legal quality.',
        explanation: 'Owned explanation.',
        limitations: [],
        citations: [
          { segmentId: request.context.segments[0]!.id, quote: request.context.segments[0]!.text },
        ],
      };
  const result = createMatterConversationResult(
    requestManifest,
    request.context,
    materials,
    output,
    author,
    sha,
  );
  const run: MatterConversationRunStatus = {
    id: requestManifest.id,
    matterId: matter,
    requestedBy: actor,
    question: plan.question,
    sources: plan.contextSources,
    manifestSha256: requestManifest.manifestSha256,
    profileId: 'owned',
    configurationSha256: configuration,
    status: 'completed',
    phase: 'validated',
    attempt: 1,
    createdAt: now,
    updatedAt: now,
  };
  const entry: MatterConversationContextTurn = {
    turn: {
      id: requestManifest.conversation!.turnId,
      conversationId,
      number: plan.expectedRevision + 1,
      runId: run.id,
      planId: plan.id,
      planSha256: plan.planSha256,
      createdBy: actor,
      createdAt: now,
    },
    run,
    retrieval: plan.retrieval,
    result,
    contextDisposition: 'included',
  };
  return { requestManifest, materials, request, result, run, entry };
}
test('a pronoun follow-up reuses exact ancestor passages without silently rewriting the new question', () => {
  const canonical = source('\uFEFFÉire 😀: notice is thirty days.\r\ne\u0301'),
    uncited = source('Owned uncited source.');
  const first = preview([canonical, uncited], [canonical], 'What is the notice period?'),
    completed = complete(first, [canonical, uncited]);
  const follow = preview(
    [canonical, uncited],
    [],
    'What does that mean?',
    [completed.entry],
    'no-matches',
  );
  assert.equal(follow.retrieval.outcome, 'no-matches');
  assert.equal(follow.outcome, 'ready');
  assert.equal(follow.dependencies.length, 2);
  assert.equal(follow.contextSources.length, 1);
  const next = complete(follow, [canonical, uncited]),
    body = requestBody(next.request.body);
  assert.equal(body.question, 'What does that mean?');
  assert.equal(body.transcript[0]!.answer, completed.result.answer);
  assert.equal(body.transcript[0]!.question, first.question);
  assert.equal(body.context.segments[0]!.text, canonical.extraction.normalizedText);
  assert.equal(body.transcript[0]!.retrieval, undefined);
  assert.equal(body.transcript[0]!.warnings, undefined);
  assert.equal(body.transcript[0]!.citations, undefined);
  assert.deepEqual(
    next.result.spans.map((span) => span.quote),
    [canonical.extraction.normalizedText],
  );
  assert.throws(() => createMatterAssistantRequest(next.requestManifest, [], sha));
  assertMatterConversationPlan(follow, sha);
});
test('new context adds genuinely new sources beyond four while retaining the complete uncited union', () => {
  const sources = Array.from({ length: 6 }, (_, index) => source(`Owned notice source ${index}.`));
  const first = preview(sources, sources.slice(0, 4), 'What do the first sources say?'),
    one = complete(first, sources);
  const second = preview(sources, sources.slice(4), 'What do the other sources say?', [one.entry]);
  assert.equal(second.contextSources.length, 6);
  assert.equal(second.dependencies.length, 6);
  const two = complete(second, sources);
  assert.equal(two.result.sources.length, 6);
  assert.equal(two.request.context.segments.length, 6);
  assert.equal(two.request.inputBytes, Buffer.byteLength(two.request.body));
});
test('failed and cancelled attempts remain ordered dependencies but cannot become conversation evidence', () => {
  const secret = source('Owned failed-attempt source.'),
    allowed = source('Owned current source.');
  const first = preview([secret], [secret], 'Owned failed question.'),
    completed = complete(first, [secret]);
  const failed: MatterConversationContextTurn = {
    ...completed.entry,
    run: {
      ...completed.run,
      status: 'failed',
      phase: 'not-dispatched',
      errorCode: 'PROCESSOR_UNAVAILABLE',
    },
    result: null,
    contextDisposition: 'excluded-failed',
  };
  const next = preview([allowed], [allowed], 'Current question.', [failed]);
  assert.equal(next.dependencies.length, 2);
  assert.deepEqual(next.contextSources, [ref(allowed)]);
  assert.equal(next.history[0]!.contextDisposition, 'excluded-failed');
  assert.deepEqual(requestBody(complete(next, [allowed]).request.body).transcript, []);
  const cancelled: MatterConversationContextTurn = {
    ...failed,
    run: { ...failed.run, status: 'cancelled' },
    contextDisposition: 'excluded-cancelled',
  };
  assert.equal(preview([allowed], [allowed], 'After cancellation.', [cancelled]).outcome, 'ready');
});
test('pending and possibly dispatched unknown attempts block new previews rather than being silently skipped', () => {
  const canonical = source('Owned current source.'),
    first = preview([canonical], [canonical], 'First?'),
    completed = complete(first, [canonical]);
  for (const state of [
    { status: 'running' as const, phase: 'dispatching' as const, expected: 'CONVERSATION_PENDING' },
    { status: 'failed' as const, phase: 'unknown' as const, expected: 'CONVERSATION_UNKNOWN' },
  ]) {
    const entry = {
      ...completed.entry,
      run: { ...completed.run, status: state.status, phase: state.phase },
      result: null,
      contextDisposition: 'excluded-failed' as const,
    };
    assert.throws(
      () => preview([canonical], [canonical], 'Follow-up?', [entry]),
      (error) => error instanceof MatterConversationDomainError && error.code === state.expected,
    );
    assert.equal(matterConversationContinuation([entry.run]).allowed, false);
  }
});
test('unassessed completed ancestors carry explicit outcome/reason without fabricating an answer', () => {
  const canonical = source('Owned current source.'),
    first = preview([canonical], [canonical], 'First?'),
    completed = complete(first, [canonical], true);
  const follow = preview([canonical], [], 'Why?', [completed.entry], 'no-searchable-terms');
  const transcript = requestBody(complete(follow, [canonical], true).request.body).transcript;
  assert.equal(follow.outcome, 'ready');
  assert.equal(transcript[0]!.outcome, 'unassessed');
  assert.equal(transcript[0]!.reason, 'insufficient-evidence');
  assert.equal(transcript[0]!.answer, null);
});
test('exact ancestor hashes, ordinal, source ranges and current immutable plan hashes cannot be substituted', () => {
  const canonical = source('Owned Éire 😀 source.'),
    first = preview([canonical], [canonical], 'First?'),
    completed = complete(first, [canonical]);
  if (completed.result.outcome !== 'answered') throw new Error('Expected owned answered fixture.');
  for (const entry of [
    { ...completed.entry, result: { ...completed.result, answer: 'Substituted answer.' } },
    { ...completed.entry, turn: { ...completed.entry.turn, number: 2 } },
    {
      ...completed.entry,
      retrieval: { ...completed.entry.retrieval, question: 'Different question.' },
    },
  ])
    assert.throws(() => preview([canonical], [], 'Follow-up?', [entry]));
  const follow = preview([canonical], [], 'Follow-up?', [completed.entry]);
  assert.throws(() =>
    assertMatterConversationPlan({ ...follow, question: 'Changed after preview.' }, sha),
  );
});
test('source material requires genuine complete extraction identity, exact UTF8 and the entire selected segment set', () => {
  const canonical = source('\uFEFFÉire 😀: owned notice.'),
    plan = preview([canonical], [canonical], 'What notice?'),
    completed = complete(plan, [canonical]);
  assert.throws(() =>
    resolveMatterConversationPassages(
      completed.requestManifest,
      {
        ...canonical,
        extraction: { ...canonical.extraction, normalizedText: 'Shortened fake extraction.' },
      },
      sha,
    ),
  );
  assert.throws(() => createMatterConversationRequest(completed.requestManifest, [], sha));
  assert.throws(() =>
    createMatterConversationRequest(
      completed.requestManifest,
      [...completed.materials, ...completed.materials],
      sha,
    ),
  );
  assert.throws(() =>
    createMatterConversationRequest(
      completed.requestManifest,
      completed.materials.map((material) => ({ ...material, text: material.text.slice(1) })),
      sha,
    ),
  );
});
test('prior answer prose cannot be cited as new source evidence even when its text is known', () => {
  const canonical = source('Owned literal source.'),
    first = preview([canonical], [canonical], 'First?'),
    completed = complete(first, [canonical]);
  const follow = preview([canonical], [], 'What follows?', [completed.entry]),
    next = complete(follow, [canonical]);
  assert.throws(() =>
    createMatterConversationResult(
      next.requestManifest,
      next.request.context,
      next.materials,
      {
        schemaVersion: 1,
        outcome: 'answered',
        answer: 'Owned answer.',
        explanation: 'Owned.',
        limitations: [],
        citations: [
          { segmentId: next.request.context.segments[0]!.id, quote: completed.result.answer },
        ],
      },
      {
        id: id(),
        invocationId: id(),
        responseSha256: configuration,
        createdAt: now,
        processor: next.result.processor,
        providerResponseId: 'owned',
        newSpanId: id,
      },
      sha,
    ),
  );
});

test('publication rejects lone surrogate output and metadata while valid astral quotations retain canonical UTF8 coordinates', () => {
  const canonical = source('Owned 😀 and Éire.'),
    plan = preview([canonical], [canonical], 'What notice?'),
    done = complete(plan, [canonical]);
  const author: MatterAssistantResultAuthor = {
    id: id(),
    invocationId: id(),
    responseSha256: configuration,
    createdAt: now,
    processor: done.result.processor,
    providerResponseId: 'owned',
    newSpanId: id,
  };
  const output = {
    schemaVersion: 1,
    outcome: 'answered',
    answer: 'Owned answer.',
    explanation: 'Owned explanation.',
    limitations: [],
    citations: [{ segmentId: done.request.context.segments[0]!.id, quote: '😀' }],
  };
  const publish = (value: unknown, writer = author) =>
    createMatterConversationResult(
      done.requestManifest,
      done.request.context,
      done.materials,
      value,
      writer,
      sha,
    );
  const valid = publish(output),
    span = valid.spans[0]!;
  assert.equal(span.quote, '😀');
  assert.equal(span.startByte, Buffer.byteLength('Owned '));
  assert.equal(span.endByte - span.startByte, 4);
  assert.equal(
    Buffer.from(canonical.extraction.normalizedText)
      .subarray(span.startByte, span.endByte)
      .toString('utf8'),
    '😀',
  );
  for (const malformed of ['\uD83D', '\uDE00', '\u0000']) {
    for (const bad of [
      { ...output, citations: [{ ...output.citations[0]!, quote: malformed }] },
      { ...output, answer: malformed },
      { ...output, explanation: malformed },
      { ...output, limitations: [malformed] },
    ])
      assert.throws(
        () => publish(bad),
        (error) =>
          error instanceof MatterConversationDomainError &&
          error.code === 'INVALID_CONVERSATION_RESULT',
      );
    for (const writer of [
      { ...author, providerResponseId: malformed },
      { ...author, providerRequestId: malformed },
      { ...author, processor: { ...author.processor, returnedModel: malformed } },
    ])
      assert.throws(
        () => publish(output, writer),
        (error) =>
          error instanceof MatterConversationDomainError &&
          error.code === 'INVALID_CONVERSATION_RESULT',
      );
  }
});

test('whole-passage overflow remains explicit and preserves every planned excerpt without truncation', () => {
  const sources = Array.from({ length: 10 }, (_, index) =>
    source(`Owned source ${index}. ` + 'x'.repeat(4080)),
  );
  // Keep each complete owned source exactly at the canonical whole-passage ceiling.
  const bounded = sources.map((value) => source(value.extraction.normalizedText.slice(0, 4096)));
  const history: MatterConversationContextTurn[] = [];
  for (let index = 0; index < 4; index++) {
    const plan = preview(
      bounded,
      bounded.slice(index * 2, index * 2 + 2),
      `Owned turn ${index}.`,
      history,
    );
    assert.equal(plan.outcome, 'ready');
    history.push(complete(plan, bounded).entry);
  }
  const full = preview(bounded, bounded.slice(8), 'One more source?', history);
  assert.equal(full.outcome, 'context-limit');
  assert.equal(full.passages.length, 10);
  assert.equal(full.passageBytes, 40960);
  assert.equal(full.dependencies.length, 10);
  assert.throws(() => manifest(full));
});

test('verbatim transcript overflow refuses a further turn while retaining all exact prior answer fields', () => {
  const canonical = source('Owned current source.'),
    history: MatterConversationContextTurn[] = [];
  for (let index = 0; index < 3; index++) {
    const plan = preview([canonical], [canonical], `Owned question ${index}?`, history);
    assert.equal(plan.outcome, 'ready');
    const done = complete(plan, [canonical]);
    if (done.result.outcome !== 'answered') throw new Error('Expected owned answered fixture.');
    const { contentSha256: _, ...base } = done.result;
    void _;
    const enlarged = {
      ...base,
      answer: 'a'.repeat(12000),
      explanation: 'e'.repeat(4000),
      limitations: Array.from({ length: 8 }, (_, limit) => `${limit}` + 'l'.repeat(2047)),
    };
    const result = { ...enlarged, contentSha256: matterAssistantDigest(enlarged, sha) };
    history.push({ ...done.entry, result });
  }
  const full = preview([canonical], [], 'And now?', history);
  assert.equal(full.outcome, 'context-limit');
  assert.ok(full.transcriptBytes > 65536);
  assert.equal(full.history.length, 3);
  assert.equal(full.history[0]!.result!.answer!.length, 12000);
});

test('nine attempts and a 501-source dependency union are refused rather than clipped', () => {
  const canonical = source('Owned current source.'),
    history: MatterConversationContextTurn[] = [];
  for (let index = 0; index < 8; index++) {
    const plan = preview([canonical], [canonical], `Owned question ${index}?`, history);
    history.push(complete(plan, [canonical]).entry);
  }
  assert.deepEqual(matterConversationContinuation(history.map((value) => value.run)), {
    allowed: false,
    reason: 'attempt-limit',
  });
  assert.throws(() => preview([canonical], [], 'Ninth?', history));
  const many = Array.from({ length: 500 }, (_, index) => source(`Owned dependency ${index}.`));
  const first = preview(many, [many[0]!], 'First?', []),
    done = complete(first, many);
  assert.throws(
    () => preview([canonical], [canonical], 'One more dependency?', [done.entry]),
    (error) =>
      error instanceof MatterConversationDomainError && error.code === 'CONVERSATION_CONTEXT_LIMIT',
  );
});
