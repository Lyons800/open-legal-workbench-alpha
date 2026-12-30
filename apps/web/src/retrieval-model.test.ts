import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  MatterRetrievalPlan,
  MatterAssistantRunStatus,
  MatterAssistantResult,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { canonical } from './tables/model.ts';
import { textDigest } from './assistant/model.ts';
import {
  retrievalContextSources,
  validateRetrievalPlan,
  validateRetrievalRun,
  validateRetrievalResult,
  validateRetrievalHistory,
} from './assistant/retrieval-model.ts';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hash = 'a'.repeat(64),
  stamp = '2026-11-04T12:00:00.000Z';
async function planDigest(plan: MatterRetrievalPlan) {
  const { planSha256: _, ...base } = plan;
  void _;
  return { ...base, planSha256: await textDigest(canonical(base)) };
}
async function resultDigest(result: MatterAssistantResult): Promise<MatterAssistantResult> {
  const { contentSha256: _, ...base } = result;
  void _;
  return { ...base, contentSha256: await textDigest(canonical(base)) };
}
async function fixture() {
  const source = {
    documentVersionId: id(1),
    documentContentSha256: hash,
    extractionVersionId: id(11),
    extractionTextSha256: hash,
  };
  const uncited = { ...source, documentVersionId: id(2), extractionVersionId: id(12) };
  const quote = 'Notice in Éire 😀 is 30 days.',
    startByte = 12;
  const hit = {
    ...source,
    filename: 'Owned agreement.txt',
    startByte,
    endByte: startByte + new TextEncoder().encode(quote).byteLength,
    quote,
    quoteSha256: await textDigest(quote),
  };
  const plan = await planDigest({
    schemaVersion: 1,
    id: id(20),
    matterId: id(30),
    requestedBy: id(40),
    question: 'What notice is stated?',
    profile: 'pg-ranked-terms-v1',
    terms: ['notice', 'stated'],
    scope: [source, uncited],
    cappedSentinel: null,
    coverage: { total: 2, ready: 2, pending: 0, failed: 0, capped: false },
    candidates: [hit],
    passages: [hit],
    outcome: 'ready',
    budgets: { candidates: 20, passages: 4, passageBytes: 8192, scopeSources: 500 },
    selectedBytes: hit.endByte - hit.startByte,
    selectionPolicy: 'ranked-whole-passage-prefix-v1',
    createdAt: stamp,
    planSha256: hash,
  });
  const run: MatterAssistantRunStatus = {
    id: id(50),
    matterId: plan.matterId,
    requestedBy: plan.requestedBy,
    profileId: 'owned-retrieval',
    configurationSha256: hash,
    question: plan.question,
    sources: [source],
    manifestSha256: hash,
    status: 'completed',
    phase: 'validated',
    attempt: 1,
    createdAt: stamp,
    updatedAt: stamp,
  };
  const spanQuote = 'Éire 😀',
    offset = new TextEncoder().encode('Notice in ').byteLength;
  const span: SourceSpan = {
    schemaVersion: 1,
    id: id(60),
    ...source,
    startByte: startByte + offset,
    endByte: startByte + offset + new TextEncoder().encode(spanQuote).byteLength,
    quote: spanQuote,
    quoteSha256: await textDigest(spanQuote),
    offsetUnit: 'utf8-byte',
    createdAt: stamp,
  };
  const result = await resultDigest({
    schemaVersion: 1,
    id: id(70),
    runId: run.id,
    matterId: plan.matterId,
    question: plan.question,
    sources: run.sources,
    manifestSha256: run.manifestSha256,
    contextSha256: hash,
    invocationId: id(80),
    responseSha256: hash,
    providerResponseId: 'owned-synthetic',
    providerRequestId: null,
    usage: null,
    processor: {
      profileId: run.profileId,
      configurationSha256: hash,
      requestedModel: 'owned-model',
      returnedModel: 'owned-model',
      adapterVersion: 'owned/1',
    },
    explanation: 'Owned literal excerpt exercise, not model quality.',
    limitations: [],
    warnings: [],
    createdAt: stamp,
    outcome: 'answered',
    answer: 'Inspect the exact passage.',
    spans: [span],
    contentSha256: hash,
  });
  return { plan, run, result, span, hit, source, uncited };
}
test('retrieval preview validates exact source scope and whole-passage byte budget without loading full extractions', async () => {
  const { plan, source } = await fixture();
  await validateRetrievalPlan(plan, plan.matterId, plan.id);
  assert.deepEqual(retrievalContextSources(plan), [source]);
  await assert.rejects(validateRetrievalPlan(plan, id(999)));
  await assert.rejects(validateRetrievalPlan(plan, plan.matterId, id(999)));
  await assert.rejects(
    validateRetrievalPlan({ ...plan, question: 'Substituted question' }, plan.matterId),
  );
  for (const altered of [
    { ...plan, scope: [...plan.scope].reverse() },
    {
      ...plan,
      scope: [...plan.scope, plan.scope[0]!],
      coverage: { ...plan.coverage, total: 3, ready: 3 },
    },
    { ...plan, coverage: { ...plan.coverage, pending: 1, ready: 1 } },
    { ...plan, passages: [], selectedBytes: 0 },
    { ...plan, selectedBytes: plan.selectedBytes - 1 },
    { ...plan, candidates: plan.candidates.map((p) => ({ ...p, extractionVersionId: id(999) })) },
    {
      ...plan,
      candidates: plan.candidates.map((p) => ({ ...p, quote: 'Changed literal passage' })),
    },
  ])
    await assert.rejects(validateRetrievalPlan(await planDigest(altered), plan.matterId));
});
test('result citations must remain inside the exact sent excerpt even with a self-consistent substituted result digest', async () => {
  const { plan, run, result, span, uncited } = await fixture();
  await validateRetrievalResult(result, run, plan);
  const outside = {
    ...span,
    startByte: plan.passages[0]!.endByte + 1,
    endByte: plan.passages[0]!.endByte + 1 + new TextEncoder().encode(span.quote).byteLength,
  };
  for (const spans of [
    [outside],
    [{ ...span, ...uncited }],
    [{ ...span, quote: 'Éire  😀', quoteSha256: await textDigest('Éire  😀') }],
    [{ ...span, startByte: span.startByte + 1, endByte: span.endByte + 1 }],
    [span, span],
  ]) {
    await assert.rejects(
      validateRetrievalResult(await resultDigest({ ...result, spans }), run, plan),
    );
  }
  for (const changed of [
    { ...result, question: 'A different question' },
    { ...result, sources: [...result.sources, uncited] },
    { ...result, processor: { ...result.processor, configurationSha256: 'b'.repeat(64) } },
  ])
    await assert.rejects(validateRetrievalResult(await resultDigest(changed), run, plan));
});
test('saved retrieval requests and summary history cannot substitute a different exact source or owner', async () => {
  const { plan, run, uncited } = await fixture();
  validateRetrievalRun(run, plan, plan.matterId, run.id);
  for (const changed of [
    { ...run, sources: [uncited] },
    { ...run, requestedBy: id(999) },
    { ...run, question: 'Different question' },
  ])
    assert.throws(() => validateRetrievalRun(changed, plan, plan.matterId));
  const item = {
    run,
    plan: { id: plan.id, planSha256: plan.planSha256, scopeCount: 2, passageCount: 1 },
  };
  validateRetrievalHistory({ matterId: plan.matterId, items: [item] }, plan.matterId);
  assert.throws(() =>
    validateRetrievalHistory({ matterId: plan.matterId, items: [item, item] }, plan.matterId),
  );
  assert.throws(() =>
    validateRetrievalHistory(
      { matterId: plan.matterId, items: [{ ...item, plan: { ...item.plan, scopeCount: 0 } }] },
      plan.matterId,
    ),
  );
});
test('non-ready plans remain inspectable but cannot carry a hidden sent context', async () => {
  const { plan, run } = await fixture();
  const empty = await planDigest({
    ...plan,
    outcome: 'no-matches',
    candidates: [],
    passages: [],
    selectedBytes: 0,
  });
  await validateRetrievalPlan(empty, empty.matterId);
  assert.throws(() => validateRetrievalRun(run, empty, empty.matterId));
  await assert.rejects(
    validateRetrievalPlan(await planDigest({ ...plan, outcome: 'no-matches' }), plan.matterId),
  );
});

test('BOM-start citations preserve U+FEFF as literal source content and reject interior byte cuts', async () => {
  const { plan, run, result, span, hit } = await fixture();
  const quote = `\uFEFF${hit.quote}`;
  const passage = { ...hit, quote, endByte: hit.endByte + 3, quoteSha256: await textDigest(quote) };
  const exact = await planDigest({
    ...plan,
    candidates: [passage],
    passages: [passage],
    selectedBytes: plan.selectedBytes + 3,
  });
  await validateRetrievalPlan(exact, exact.matterId);
  for (const selection of [quote, '\uFEFFNotice']) {
    const literal = {
      ...span,
      startByte: passage.startByte,
      endByte: passage.startByte + new TextEncoder().encode(selection).byteLength,
      quote: selection,
      quoteSha256: await textDigest(selection),
    };
    await validateRetrievalResult(await resultDigest({ ...result, spans: [literal] }), run, exact);
    await assert.rejects(
      validateRetrievalResult(
        await resultDigest({
          ...result,
          spans: [{ ...literal, startByte: literal.startByte + 1 }],
        }),
        run,
        exact,
      ),
    );
  }
});
