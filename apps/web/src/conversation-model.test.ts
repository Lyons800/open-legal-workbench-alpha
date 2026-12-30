import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  MatterConversationPlan,
  MatterConversationResult,
  MatterConversationRunStatus,
  MatterRetrievalPlan,
  ReviewInputDocument,
  SourceSearchHit,
} from '@open-legal-workbench/contracts';
import { canonical } from './tables/model.ts';
import { textDigest } from './assistant/model.ts';
import {
  conversationContinuation,
  conversationLimits,
  conversationPassages,
  conversationSourceUnion,
  conversationTranscript,
  validateConversationDetail,
  validateConversationIdentity,
  validateConversationPlanHistory,
  validateConversationPlan,
  validateConversationResult,
  validateConversationTurnResponse,
  type ConversationDetail,
  type ConversationTurnSnapshot,
} from './assistant/conversations/model.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const matter = id(1),
  owner = id(2),
  conversation = id(3),
  hash = 'a'.repeat(64);
const stamp = '2026-11-04T12:00:00.000Z';
async function sealPlan<T extends { planSha256: string }>(value: T): Promise<T> {
  const { planSha256: _, ...base } = value;
  void _;
  return { ...value, planSha256: await textDigest(canonical(base)) };
}
async function sealResult<T extends { contentSha256: string }>(value: T): Promise<T> {
  const { contentSha256: _, ...base } = value;
  void _;
  return { ...value, contentSha256: await textDigest(canonical(base)) };
}
const source = (n: number): ReviewInputDocument => ({
  documentVersionId: id(n),
  extractionVersionId: id(n + 100),
  documentContentSha256: hash,
  extractionTextSha256: hash,
});
async function passage(
  n: number,
  quote = '\uFEFFNotice in Éire 😀 is 30 days.',
): Promise<SourceSearchHit> {
  return {
    ...source(n),
    filename: `Owned source ${n}.txt`,
    startByte: 0,
    endByte: new TextEncoder().encode(quote).length,
    quote,
    quoteSha256: await textDigest(quote),
  };
}
async function retrieval(
  n: number,
  scope: ReviewInputDocument[],
  passages: SourceSearchHit[],
  outcome: MatterRetrievalPlan['outcome'] = passages.length ? 'ready' : 'no-matches',
) {
  return sealPlan<MatterRetrievalPlan>({
    schemaVersion: 1,
    id: id(1000 + n),
    matterId: matter,
    requestedBy: owner,
    question: n === 1 ? 'What notice applies?' : 'And what does that mean?',
    profile: 'pg-ranked-terms-v1',
    terms: outcome === 'no-searchable-terms' ? [] : ['notice'],
    scope: conversationSourceUnion(scope),
    cappedSentinel: null,
    coverage: { total: scope.length, ready: scope.length, pending: 0, failed: 0, capped: false },
    candidates: passages,
    passages,
    outcome,
    budgets: { candidates: 20, passages: 4, passageBytes: 8192, scopeSources: 500 },
    selectedBytes: passages.reduce((total, p) => total + p.endByte - p.startByte, 0),
    selectionPolicy: 'ranked-whole-passage-prefix-v1',
    createdAt: stamp,
    planSha256: hash,
  });
}
async function preview(
  fresh: MatterRetrievalPlan,
  prior: ConversationTurnSnapshot[],
): Promise<MatterConversationPlan> {
  const history = prior.map((row) => ({
    ...row,
    contextDisposition:
      row.run.status === 'completed'
        ? ('included' as const)
        : row.run.status === 'cancelled'
          ? ('excluded-cancelled' as const)
          : ('excluded-failed' as const),
  }));
  const passages = conversationPassages(history, fresh);
  const transcriptBytes = new TextEncoder().encode(
    canonical(conversationTranscript(history)),
  ).length;
  const passageBytes = passages.reduce(
    (total, p) => total + new TextEncoder().encode(p.quote).length,
    0,
  );
  return sealPlan({
    schemaVersion: 1,
    id: fresh.id,
    matterId: matter,
    conversationId: conversation,
    requestedBy: owner,
    expectedRevision: prior.length,
    expectedHeadTurnId: prior.at(-1)?.turn.id ?? null,
    question: fresh.question,
    retrieval: fresh,
    history,
    dependencies: conversationSourceUnion([
      ...prior.flatMap((row) => row.retrieval.scope),
      ...fresh.scope,
    ]),
    contextSources: conversationSourceUnion(passages),
    passages,
    transcriptBytes,
    passageBytes,
    outcome:
      transcriptBytes > 65536 || passageBytes > 32768
        ? 'context-limit'
        : passages.length
          ? 'ready'
          : fresh.outcome,
    budgets: { ...conversationLimits },
    createdAt: stamp,
    planSha256: hash,
  });
}
async function turn(
  n: number,
  fresh: MatterRetrievalPlan,
  prior: ConversationTurnSnapshot[],
  status: MatterConversationRunStatus['status'] = 'completed',
  answer = 'Inspect the exact source.',
): Promise<ConversationTurnSnapshot> {
  const plan = await preview(fresh, prior);
  const run: MatterConversationRunStatus = {
    id: id(2000 + n),
    matterId: matter,
    requestedBy: owner,
    question: fresh.question,
    profileId: 'owned-conversation',
    configurationSha256: hash,
    sources: plan.contextSources,
    manifestSha256: await textDigest(`manifest-${n}`),
    status,
    phase: status === 'completed' ? 'validated' : 'response-recorded',
    attempt: 1,
    createdAt: stamp,
    updatedAt: stamp,
  };
  const selected = plan.passages[0]!;
  const { filename: _, ...citation } = selected;
  void _;
  const result =
    status === 'completed'
      ? await sealResult<MatterConversationResult>({
          schemaVersion: 1,
          id: id(3000 + n),
          runId: run.id,
          matterId: matter,
          question: run.question,
          sources: run.sources,
          manifestSha256: run.manifestSha256,
          contextSha256: hash,
          invocationId: id(4000 + n),
          responseSha256: hash,
          providerResponseId: 'owned-synthetic',
          providerRequestId: null,
          usage: null,
          processor: {
            profileId: run.profileId,
            configurationSha256: hash,
            requestedModel: 'owned',
            returnedModel: 'owned',
            adapterVersion: 'owned/1',
          },
          outcome: 'answered',
          answer,
          explanation: 'Owned engineering verification, not legal acceptance.',
          limitations: ['Literal matching does not establish legal support.'],
          warnings: ['OWNED_NOT_SENT_IN_TRANSCRIPT'],
          spans: [
            {
              schemaVersion: 1,
              id: id(5000 + n),
              ...citation,
              offsetUnit: 'utf8-byte',
              createdAt: stamp,
            },
          ],
          createdAt: stamp,
          contentSha256: hash,
        })
      : null;
  return {
    turn: {
      id: id(6000 + n),
      conversationId: conversation,
      number: n,
      runId: run.id,
      planId: plan.id,
      planSha256: plan.planSha256,
      createdBy: owner,
      createdAt: stamp,
    },
    run,
    result,
    retrieval: fresh,
  };
}
function detail(turns: ConversationTurnSnapshot[]): ConversationDetail {
  return {
    conversation: {
      schemaVersion: 1,
      id: conversation,
      matterId: matter,
      title: 'New conversation',
      createdBy: owner,
      createdAt: stamp,
      updatedAt: stamp,
      revision: turns.length,
      headTurnId: turns.at(-1)?.turn.id ?? null,
      dependencies: conversationSourceUnion(turns.flatMap((row) => row.retrieval.scope)),
      continuation: conversationContinuation(turns.map((row) => row.run)),
    },
    turns,
  };
}
async function fixture() {
  const hit = await passage(10),
    first = await turn(1, await retrieval(1, [source(10), source(11)], [hit]), []);
  const next = await preview(await retrieval(2, [source(10), source(11)], []), [first]);
  return { hit, first, next };
}
test('a pronoun follow-up uses inherited literal evidence and only the named completed transcript fields', async () => {
  const { hit, first, next } = await fixture();
  await validateConversationDetail(detail([first]), matter, owner, conversation);
  await validateConversationPlan(next, matter, owner, conversation, next.id);
  assert.equal(next.retrieval.outcome, 'no-matches');
  assert.equal(next.outcome, 'ready');
  assert.deepEqual(next.passages, [hit]);
  assert.deepEqual(conversationTranscript(next.history), [
    {
      turnNumber: 1,
      question: first.run.question,
      outcome: 'answered',
      reason: null,
      answer: first.result!.answer,
      explanation: first.result!.explanation,
      limitations: first.result!.limitations,
    },
  ]);
  assert.equal(
    canonical(conversationTranscript(next.history)).includes('OWNED_NOT_SENT_IN_TRANSCRIPT'),
    false,
  );
});
test('failed and cancelled turns remain source dependencies while their fresh passages and messages are excluded', async () => {
  const { first } = await fixture();
  for (const status of ['failed', 'cancelled'] as const) {
    const second = await turn(
      2,
      await retrieval(
        2,
        [source(10), source(11), source(12)],
        [await passage(12, 'Owned failed-only passage.')],
      ),
      [first],
      status,
    );
    const plan = await preview(await retrieval(3, [source(10), source(11)], []), [first, second]);
    await validateConversationDetail(detail([first, second]), matter, owner, conversation);
    await validateConversationPlan(plan, matter, owner, conversation);
    assert.equal(plan.history[1]!.contextDisposition, `excluded-${status}`);
    assert.equal(plan.dependencies.length, 3);
    assert.deepEqual(plan.contextSources, [source(10)]);
    assert.equal(conversationTranscript(plan.history).length, 1);
    await assert.rejects(
      validateConversationPlan(
        await sealPlan({ ...plan, dependencies: plan.dependencies.slice(0, 2) }),
        matter,
        owner,
        conversation,
      ),
    );
    const included = structuredClone(plan);
    included.history[1]!.contextDisposition = 'included';
    await assert.rejects(
      validateConversationPlan(await sealPlan(included), matter, owner, conversation),
    );
  }
});
test('historical answer prose is never citation evidence and literal UTF-8 BOM boundaries are preserved', async () => {
  const { first, next } = await fixture();
  const second = await turn(2, next.retrieval, [first]);
  await validateConversationDetail(detail([first, second]), matter, owner, conversation);
  const result = second.result!;
  assert.equal(result.spans[0]!.quote.charCodeAt(0), 0xfeff);
  for (const spans of [
    result.spans.map((span) => ({ ...span, startByte: 1 })),
    result.spans.map((span) => ({
      ...span,
      quote: 'Invented support from earlier answer prose.',
      quoteSha256: hash,
    })),
    result.spans.map((span) => ({ ...span, ...source(11) })),
  ])
    await assert.rejects(
      validateConversationResult(await sealResult({ ...result, spans }), second.run, next.passages),
    );
});
test('private creator, chronological order, exact run and current continuation bindings cannot be substituted', async () => {
  const { first, next } = await fixture(),
    current = detail([first]);
  await assert.rejects(validateConversationDetail(current, matter, id(999), conversation));
  await assert.rejects(
    validateConversationDetail(
      { ...current, conversation: { ...current.conversation, headTurnId: id(999) } },
      matter,
      owner,
      conversation,
    ),
  );
  await assert.rejects(
    validateConversationDetail(detail([first, first]), matter, owner, conversation),
  );
  const unknown = structuredClone(first);
  unknown.run.status = 'failed';
  unknown.run.phase = 'unknown';
  unknown.result = null;
  await validateConversationDetail(detail([unknown]), matter, owner, conversation);
  await assert.rejects(
    validateConversationDetail(
      {
        ...detail([unknown]),
        conversation: {
          ...detail([unknown]).conversation,
          continuation: { allowed: true, reason: 'ready' },
        },
      },
      matter,
      owner,
      conversation,
    ),
  );
  const altered = structuredClone(next);
  altered.history[0]!.run.requestedBy = id(999);
  await assert.rejects(
    validateConversationPlan(await sealPlan(altered), matter, owner, conversation),
  );
});
test('context size refusals are validated without silently dropping earlier messages', async () => {
  const hit = await passage(10),
    first = await turn(
      1,
      await retrieval(1, [source(10)], [hit]),
      [],
      'completed',
      '😀'.repeat(12000),
    );
  const second = await turn(
    2,
    await retrieval(2, [source(10)], []),
    [first],
    'completed',
    '😀'.repeat(12000),
  );
  const plan = await preview(await retrieval(3, [source(10)], []), [first, second]);
  assert.ok(plan.transcriptBytes > 65536);
  assert.equal(plan.outcome, 'context-limit');
  await validateConversationPlan(plan, matter, owner, conversation);
  await assert.rejects(
    validateConversationPlan(
      await sealPlan({ ...plan, outcome: 'ready' }),
      matter,
      owner,
      conversation,
    ),
  );
  await assert.rejects(
    validateConversationPlan(
      await sealPlan({ ...plan, history: plan.history.slice(0, 1) }),
      matter,
      owner,
      conversation,
    ),
  );
});
test('turn acknowledgements retain the exact preview digest and complete authority dependencies', async () => {
  const { first } = await fixture();
  const plan = await preview(first.retrieval, []),
    response = {
      conversation: detail([first]).conversation,
      turn: first.turn,
      run: first.run,
      plan,
      replay: false,
    };
  await validateConversationTurnResponse(response, matter, owner, conversation, first.turn.id);
  await assert.rejects(
    validateConversationTurnResponse(
      { ...response, turn: { ...first.turn, planSha256: 'b'.repeat(64) } },
      matter,
      owner,
      conversation,
    ),
  );
  await assert.rejects(
    validateConversationTurnResponse(
      { ...response, conversation: { ...response.conversation, dependencies: [source(10)] } },
      matter,
      owner,
      conversation,
    ),
  );
});

test('history labels and frozen ancestry cannot substitute an unbound draft or another inspected prefix', async () => {
  const { first } = await fixture();
  const header = detail([first]).conversation;
  const { dependencies, ...metadata } = header;
  const summary = {
    ...metadata,
    sourceCount: dependencies.length,
    firstQuestion: first.run.question,
  };
  validateConversationIdentity(summary, matter, owner, conversation);
  assert.throws(() =>
    validateConversationIdentity({ ...summary, firstQuestion: null }, matter, owner, conversation),
  );
  const plan = await preview(await retrieval(2, first.retrieval.scope, []), [first]);
  validateConversationPlanHistory(plan, [first]);
  assert.throws(() => validateConversationPlanHistory(plan, []));
  assert.throws(() =>
    validateConversationPlanHistory(plan, [{ ...first, turn: { ...first.turn, id: id(999) } }]),
  );
});
