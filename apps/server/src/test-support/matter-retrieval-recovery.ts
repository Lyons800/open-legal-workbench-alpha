/** Owned synthetic recovery exercise. Never imported by production or shipped as fixture code. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type {
  CreateMatterRetrievalPlanInput,
  CreateMatterRetrievalRunInput,
} from '@open-legal-workbench/contracts';
import type { MatterRetrieval } from '../application/matter-retrieval.js';
import type {
  MatterAssistantStore,
  MatterAssistantWorkerStore,
  MatterAssistantReceiptDecoder,
  PreparedMatterAssistant,
} from '../application/matter-assistantports.js';
import type { ModelReviewReceipt } from '../application/model-reviewports.js';
import type { SourceSearchStore } from '../application/source-searchports.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
export interface MatterRetrievalProof {
  readonly actorId: string;
  readonly matterId: string;
  readonly planCommand: CreateMatterRetrievalPlanInput;
  readonly runCommand: CreateMatterRetrievalRunInput;
  readonly planSha256: string;
  readonly resultId: string;
  readonly resultSha256: string;
  readonly manifestSha256: string;
  readonly contextSha256: string;
  readonly spanIds: readonly string[];
  readonly noMatchesPlanId: string;
  readonly noMatchesPlanSha256: string;
  readonly queuedRunId: string;
  readonly cancelledRunId: string;
  readonly unknownRunId: string;
  readonly cancelCommand: { readonly runId: string; readonly operationId: string };
}
export async function exerciseMatterRetrieval(options: {
  readonly actorId: string;
  readonly matterId: string;
  readonly service: MatterRetrieval;
  readonly store: MatterAssistantStore & MatterAssistantWorkerStore;
  readonly search: Pick<SourceSearchStore, 'rebuildNext'>;
  readonly profile: ConfiguredProcessor;
  readonly decodeReceipt: MatterAssistantReceiptDecoder;
  readonly receipt: (
    prepared: PreparedMatterAssistant,
    profile: ConfiguredProcessor,
  ) => ModelReviewReceipt;
}): Promise<MatterRetrievalProof> {
  const { actorId, matterId, service, store, profile } = options;
  let work = 0;
  while (await options.search.rebuildNext())
    if (++work > 100) throw new Error('Owned retrieval projection budget exceeded.');
  const missing = await service.createPlan(actorId, matterId, {
    planId: randomUUID(),
    operationId: randomUUID(),
    question: 'ownedmissingzephyrneedle',
  });
  assert.equal(missing.plan.outcome, 'no-matches');
  const planCommand = {
    planId: randomUUID(),
    operationId: randomUUID(),
    question: 'What notice is stated?',
  };
  const made = await service.createPlan(actorId, matterId, planCommand),
    plan = made.plan;
  assert.equal(plan.outcome, 'ready');
  assert.equal(made.replay, false);
  assert.deepEqual((await service.createPlan(actorId, matterId, planCommand)).plan, plan);
  assert.equal((await service.createPlan(actorId, matterId, planCommand)).replay, true);
  const preflight = await service.preflight(actorId, matterId, plan.id);
  assert.equal(
    preflight.preflight.profiles.find((p) => p.id === profile.id)?.processingAllowed,
    true,
  );
  const input = (): CreateMatterRetrievalRunInput => ({
    runId: randomUUID(),
    operationId: randomUUID(),
    planId: plan.id,
    planSha256: plan.planSha256,
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
  });
  const runCommand = input(),
    admitted = await service.submit(actorId, matterId, runCommand);
  assert.equal(admitted.run.status, 'queued');
  assert.equal((await service.submit(actorId, matterId, runCommand)).replay, true);
  const lease = await store.claimRetrieved?.('owned-packaged-retrieval-dispatch', 60000, [profile]);
  assert.ok(lease);
  assert.equal(lease.runId, runCommand.runId);
  const prepared = await store.prepareDispatch(lease, profile);
  assert.ok(prepared);
  assert.equal(prepared.manifest.schemaVersion, 2);
  assert.equal(prepared.manifest.retrieval?.planSha256, plan.planSha256);
  assert.equal(await store.prepareDispatch(lease, profile), null);
  assert.equal(await store.storeReceipt(lease, options.receipt(prepared, profile)), true);
  assert.equal(await store.parkResponse(lease), true);
  const validationLease = await store.claimRetrievedValidation?.(
    'owned-packaged-retrieval-validation',
    60000,
    [profile],
  );
  assert.ok(validationLease);
  const validation = await store.loadValidation(validationLease, profile);
  assert.ok(validation);
  const result = await store.publish(validationLease, profile, options.decodeReceipt(validation));
  assert.ok(result);
  assert.equal(result.outcome, 'answered');
  const unknown = input();
  await service.submit(actorId, matterId, unknown);
  const unknownLease = await store.claimRetrieved?.('owned-packaged-retrieval-unknown', 60000, [
    profile,
  ]);
  assert.ok(unknownLease);
  assert.equal(unknownLease.runId, unknown.runId);
  assert.ok(await store.prepareDispatch(unknownLease, profile));
  assert.equal(
    await store.fail(unknownLease, 'DISPATCH_OUTCOME_UNKNOWN', {
      providerRequestId: 'owned-packaged-retrieval-unknown',
    }),
    true,
  );
  const cancelled = input();
  await service.submit(actorId, matterId, cancelled);
  const cancelCommand = { runId: cancelled.runId, operationId: randomUUID() };
  assert.equal(
    (
      await service.cancel(actorId, matterId, cancelled.runId, {
        operationId: cancelCommand.operationId,
      })
    ).run.status,
    'cancelled',
  );
  const queued = input();
  await service.submit(actorId, matterId, queued);
  const proof: MatterRetrievalProof = {
    actorId,
    matterId,
    planCommand,
    runCommand,
    planSha256: plan.planSha256,
    resultId: result.id,
    resultSha256: result.contentSha256,
    manifestSha256: result.manifestSha256,
    contextSha256: result.contextSha256,
    spanIds: result.spans.map((span) => span.id),
    noMatchesPlanId: missing.plan.id,
    noMatchesPlanSha256: missing.plan.planSha256,
    queuedRunId: queued.runId,
    cancelledRunId: cancelled.runId,
    unknownRunId: unknown.runId,
    cancelCommand,
  };
  await verifyMatterRetrieval(service, store, proof);
  return proof;
}
export async function verifyMatterRetrieval(
  service: MatterRetrieval,
  store: MatterAssistantStore,
  proof: MatterRetrievalProof,
): Promise<void> {
  const canonical = (value: unknown): string => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(',')}}`;
  };
  const { actorId, matterId } = proof;
  const planned = await service.plan(actorId, matterId, proof.planCommand.planId),
    { planSha256, ...base } = planned.plan;
  assert.equal(createHash('sha256').update(canonical(base)).digest('hex'), planSha256);
  assert.equal(planSha256, proof.planSha256);
  assert.deepEqual(
    (await service.createPlan(actorId, matterId, proof.planCommand)).plan,
    planned.plan,
  );
  assert.equal((await service.createPlan(actorId, matterId, proof.planCommand)).replay, true);
  assert.equal((await service.submit(actorId, matterId, proof.runCommand)).replay, true);
  const cancelledReplay = await service.cancel(actorId, matterId, proof.cancelCommand.runId, {
    operationId: proof.cancelCommand.operationId,
  });
  assert.equal(cancelledReplay.replay, true);
  assert.equal(cancelledReplay.run.status, 'cancelled');
  const response = await service.result(actorId, matterId, proof.runCommand.runId),
    result = response.result;
  assert.equal(response.run.status, 'completed');
  assert.equal(response.run.phase, 'validated');
  assert.equal(response.plan.planSha256, proof.planSha256);
  assert.equal(result.id, proof.resultId);
  assert.equal(result.contentSha256, proof.resultSha256);
  assert.equal(result.manifestSha256, proof.manifestSha256);
  assert.equal(result.contextSha256, proof.contextSha256);
  const { contentSha256, ...resultBase } = result;
  assert.equal(createHash('sha256').update(canonical(resultBase)).digest('hex'), contentSha256);
  assert.deepEqual(
    result.spans.map((span) => span.id),
    proof.spanIds,
  );
  for (const span of result.spans) {
    const exact = await service.source(
      actorId,
      matterId,
      proof.runCommand.runId,
      span.documentVersionId,
    );
    assert.equal(exact.planSha256, proof.planSha256);
    const bytes = Buffer.from(exact.source.extraction.normalizedText, 'utf8');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), span.extractionTextSha256);
    assert.equal(bytes.subarray(span.startByte, span.endByte).toString('utf8'), span.quote);
    assert.equal(
      createHash('sha256').update(bytes.subarray(span.startByte, span.endByte)).digest('hex'),
      span.quoteSha256,
    );
    assert.ok(
      response.plan.passages.some(
        (p) =>
          p.extractionVersionId === span.extractionVersionId &&
          p.startByte <= span.startByte &&
          p.endByte >= span.endByte,
      ),
    );
  }
  assert.equal(await store.get(actorId, matterId, proof.runCommand.runId), null);
  const missing = await service.plan(actorId, matterId, proof.noMatchesPlanId);
  assert.equal(missing.plan.outcome, 'no-matches');
  assert.equal(missing.plan.planSha256, proof.noMatchesPlanSha256);
  for (const [id, status, phase] of [
    [proof.queuedRunId, 'queued', 'not-dispatched'],
    [proof.cancelledRunId, 'cancelled', 'not-dispatched'],
    [proof.unknownRunId, 'failed', 'unknown'],
  ] as const) {
    const run = await service.get(actorId, matterId, id);
    assert.equal(run.run.status, status);
    assert.equal(run.run.phase, phase);
    assert.equal(run.plan.planSha256, proof.planSha256);
  }
}
