/** Owned synthetic journal exercise. Never imported by production or given provider credentials. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type {
  CreateMatterConversationInput,
  CreateMatterConversationPlanInput,
  CreateMatterConversationTurnInput,
} from '@open-legal-workbench/contracts';
import type { MatterConversations } from '../application/matter-conversations.js';
import type {
  MatterAssistantStore,
  MatterAssistantWorkerStore,
  MatterAssistantReceiptDecoder,
  PreparedMatterAssistant,
} from '../application/matter-assistantports.js';
import type { ModelReviewReceipt } from '../application/model-reviewports.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';

export interface MatterConversationProof {
  readonly actorId: string;
  readonly matterId: string;
  readonly conversationId: string;
  readonly createCommand: CreateMatterConversationInput;
  readonly planCommands: readonly CreateMatterConversationPlanInput[];
  readonly turnCommands: readonly CreateMatterConversationTurnInput[];
  readonly resultIds: readonly string[];
  readonly resultSha256s: readonly string[];
  readonly planSha256s: readonly string[];
  readonly contextSha256s: readonly string[];
  readonly spanIds: readonly (readonly string[])[];
  readonly cancelledRunId: string;
  readonly unknownRunId: string;
  readonly cancelOperationId: string;
}
type Store = MatterAssistantStore & MatterAssistantWorkerStore;
export async function exerciseMatterConversation(options: {
  readonly actorId: string;
  readonly matterId: string;
  readonly service: MatterConversations;
  readonly store: Store;
  readonly profile: ConfiguredProcessor;
  readonly decodeReceipt: MatterAssistantReceiptDecoder;
  readonly receipt: (
    request: PreparedMatterAssistant,
    profile: ConfiguredProcessor,
  ) => ModelReviewReceipt;
}): Promise<MatterConversationProof> {
  const { actorId, matterId, service, store, profile } = options;
  const createCommand = {
    conversationId: randomUUID(),
    operationId: randomUUID(),
    title: 'Owned synthetic recovery conversation',
  };
  const conversationId = createCommand.conversationId;
  assert.equal((await service.create(actorId, matterId, createCommand)).replay, false);
  assert.equal((await service.create(actorId, matterId, createCommand)).replay, true);
  const planCommands: CreateMatterConversationPlanInput[] = [],
    turnCommands: CreateMatterConversationTurnInput[] = [];
  const results: {
    id: string;
    contentSha256: string;
    contextSha256: string;
    spans: { id: string }[];
  }[] = [];
  let head: string | null = null;
  const append = async (question: string) => {
    const command = {
      planId: randomUUID(),
      operationId: randomUUID(),
      expectedRevision: turnCommands.length,
      expectedHeadTurnId: head,
      question,
    };
    const made = await service.createPlan(actorId, matterId, conversationId, command);
    assert.equal(made.plan.outcome, 'ready');
    assert.equal(
      (await service.createPlan(actorId, matterId, conversationId, command)).replay,
      true,
    );
    const turn = {
      turnId: randomUUID(),
      runId: randomUUID(),
      operationId: randomUUID(),
      expectedRevision: command.expectedRevision,
      expectedHeadTurnId: head,
      planId: made.plan.id,
      planSha256: made.plan.planSha256,
      profileId: profile.id,
      configurationSha256: profile.configurationSha256,
    };
    const admitted = await service.submit(actorId, matterId, conversationId, turn);
    assert.equal(admitted.run.status, 'queued');
    assert.equal((await service.submit(actorId, matterId, conversationId, turn)).replay, true);
    planCommands.push(command);
    turnCommands.push(turn);
    head = turn.turnId;
    return { made, turn };
  };
  const complete = async (runId: string) => {
    const lease = await store.claimConversation?.('owned-conversation-dispatch', 60000, [profile]);
    assert.ok(lease);
    assert.equal(lease.runId, runId);
    const prepared = await store.prepareDispatch(lease, profile);
    assert.ok(prepared);
    assert.equal(prepared.manifest.schemaVersion, 3);
    assert.equal(prepared.sources.length, 0);
    assert.ok(prepared.conversationMaterials?.length);
    assert.equal(await store.storeReceipt(lease, options.receipt(prepared, profile)), true);
    assert.equal(await store.parkResponse(lease), true);
    const validation = await store.claimConversationValidation?.(
      'owned-conversation-validation',
      60000,
      [profile],
    );
    assert.ok(validation);
    assert.equal(validation.runId, runId);
    const input = await store.loadValidation(validation, profile);
    assert.ok(input);
    const result = await store.publish(validation, profile, options.decodeReceipt(input));
    assert.ok(result);
    assert.equal(result.outcome, 'answered');
    results.push({ ...result, spans: [...result.spans] });
    return result;
  };
  const first = await append('What notice is stated?');
  await complete(first.turn.runId);
  const second = await append('How does that affect it?');
  assert.equal(second.made.plan.history[0]?.result?.id, results[0]?.id);
  assert.ok(second.made.plan.transcriptBytes > 0);
  assert.ok(second.made.plan.passages.length > 0);
  await complete(second.turn.runId);
  const cancelled = await append('What notice is stated?');
  const cancelOperationId = randomUUID();
  assert.equal(
    (
      await service.cancel(actorId, matterId, conversationId, cancelled.turn.turnId, {
        operationId: cancelOperationId,
      })
    ).run.status,
    'cancelled',
  );
  assert.equal(
    (
      await service.cancel(actorId, matterId, conversationId, cancelled.turn.turnId, {
        operationId: cancelOperationId,
      })
    ).replay,
    true,
  );
  const unknown = await append('What notice is stated?');
  assert.equal(unknown.made.plan.history[2]?.contextDisposition, 'excluded-cancelled');
  const lease = await store.claimConversation?.('owned-conversation-unknown', 60000, [profile]);
  assert.ok(lease);
  assert.equal(lease.runId, unknown.turn.runId);
  assert.ok(await store.prepareDispatch(lease, profile));
  assert.equal(
    await store.fail(lease, 'DISPATCH_OUTCOME_UNKNOWN', {
      providerRequestId: 'owned-conversation-unknown',
    }),
    true,
  );
  const proof: MatterConversationProof = {
    actorId,
    matterId,
    conversationId,
    createCommand,
    planCommands,
    turnCommands,
    resultIds: results.map((r) => r.id),
    resultSha256s: results.map((r) => r.contentSha256),
    contextSha256s: results.map((r) => r.contextSha256),
    spanIds: results.map((r) => r.spans.map((s) => s.id)),
    planSha256s: turnCommands.map((t) => t.planSha256),
    cancelledRunId: cancelled.turn.runId,
    unknownRunId: unknown.turn.runId,
    cancelOperationId,
  };
  await verifyMatterConversation(service, store, proof);
  return proof;
}
export async function verifyMatterConversation(
  service: MatterConversations,
  store: Store,
  proof: MatterConversationProof,
) {
  const { actorId, matterId, conversationId } = proof;
  const detail = await service.detail(actorId, matterId, conversationId);
  assert.equal(detail.conversation.revision, 4);
  assert.deepEqual(detail.conversation.continuation, { allowed: false, reason: 'unknown' });
  assert.deepEqual(
    detail.turns.map((t) => t.turn.runId),
    proof.turnCommands.map((t) => t.runId),
  );
  for (const [index, command] of proof.turnCommands.entries()) {
    const original = await service.getTurn(actorId, matterId, conversationId, command.turnId);
    assert.equal(original.plan.planSha256, proof.planSha256s[index]);
    const replay = await service.submit(actorId, matterId, conversationId, command);
    assert.equal(replay.replay, true);
    assert.equal(replay.turn.id, command.turnId);
    assert.equal(await store.get(actorId, matterId, command.runId), null);
    assert.equal(await store.get(actorId, matterId, command.runId, true), null);
    if (index < 2) {
      const result = (await service.result(actorId, matterId, conversationId, command.turnId))
        .result;
      assert.equal(result.id, proof.resultIds[index]);
      assert.equal(result.contentSha256, proof.resultSha256s[index]);
      assert.equal(result.contextSha256, proof.contextSha256s[index]);
      assert.deepEqual(
        result.spans.map((s) => s.id),
        proof.spanIds[index],
      );
    }
  }
  assert.equal(detail.turns[2]?.run.status, 'cancelled');
  assert.equal(detail.turns[3]?.run.phase, 'unknown');
  await assert.rejects(
    service.createPlan(actorId, matterId, conversationId, {
      planId: randomUUID(),
      operationId: randomUUID(),
      expectedRevision: 4,
      expectedHeadTurnId: detail.conversation.headTurnId,
      question: 'What notice is stated?',
    }),
  );
}
