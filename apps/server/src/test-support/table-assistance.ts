import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type {
  SaveTableAssistanceInput,
  TableAssistanceSave,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import type {
  TableAssistanceStore,
  TableAssistanceWorkerStore,
  PreparedTableAssistance,
  TableAssistanceReceiptDecoder,
} from '../application/table-assistanceports.js';
import type { ModelReviewReceipt } from '../application/model-reviewports.js';

export interface TableAssistanceProofSubject {
  readonly actorId: string;
  readonly matterId: string;
  readonly tableId: string;
  readonly rowDocumentVersionId: string;
  readonly criterionId: string;
  readonly expectedCellRevision: number;
}
export interface TableAssistanceProof {
  readonly subject: TableAssistanceProofSubject;
  readonly cancelledRunId: string;
  readonly completedRunId: string;
  readonly queuedRunId: string;
  readonly unknownRunId: string;
  readonly resultId: string;
  readonly resultSha256: string;
  readonly spanIds: readonly string[];
}
/** Test-only owned-fixture driver. Production constructors/decoders are injected from the artifact
 * being tested; no source runtime module or network transport can substitute for that artifact. */
export async function exerciseTableAssistance(input: {
  readonly store: TableAssistanceStore & TableAssistanceWorkerStore;
  readonly profile: ConfiguredProcessor;
  readonly subject: TableAssistanceProofSubject;
  readonly receipt: (prepared: PreparedTableAssistance) => ModelReviewReceipt;
  readonly decodeReceipt: TableAssistanceReceiptDecoder;
}): Promise<TableAssistanceProof> {
  const { store, subject: s, profile } = input;
  const request = () => ({
    runId: randomUUID(),
    operationId: randomUUID(),
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    expectedCellRevision: s.expectedCellRevision,
  });
  const submit = (command: ReturnType<typeof request>) =>
    store.submit(
      s.actorId,
      s.matterId,
      s.tableId,
      s.rowDocumentVersionId,
      s.criterionId,
      command,
      profile,
    );
  const cancelled = request();
  assert.equal((await submit(cancelled))?.run.status, 'queued');
  assert.equal(
    (await store.cancel(s.actorId, s.matterId, s.tableId, cancelled.runId, randomUUID()))?.run
      .status,
    'cancelled',
  );
  const completed = request();
  assert.equal((await submit(completed))?.run.status, 'queued');
  const lease = await store.claim('owned-artifact-table-dispatch', 60_000, [profile]);
  assert.ok(lease);
  assert.equal(lease.runId, completed.runId);
  const prepared = await store.prepareDispatch(lease, profile);
  assert.ok(prepared);
  assert.equal(await store.storeReceipt(lease, input.receipt(prepared)), true);
  assert.equal(await store.parkResponse(lease), true);
  const validationLease = await store.claimValidation('owned-artifact-table-validation', 60_000, [
    profile,
  ]);
  assert.ok(validationLease);
  const validation = await store.loadValidation(validationLease, profile);
  assert.ok(validation);
  const result = await store.publish(validationLease, profile, input.decodeReceipt(validation));
  assert.ok(result);
  assert.equal(result.outcome, 'suggested');
  assert.ok(result.spans.length > 0);
  assert.equal((await submit(completed))?.replay, true);
  const unknown = request();
  assert.equal((await submit(unknown))?.run.status, 'queued');
  const uncertainLease = await store.claim('owned-artifact-table-unknown', 60000, [profile]);
  assert.ok(uncertainLease);
  assert.equal(uncertainLease.runId, unknown.runId);
  assert.ok(await store.prepareDispatch(uncertainLease, profile));
  // Journal-only crash fixture: no transport or provider is invoked by this driver.
  assert.equal(
    await store.fail(uncertainLease, 'DISPATCH_OUTCOME_UNKNOWN', {
      httpStatus: 502,
      providerRequestId: 'owned-artifact-uncertain-trace',
      usage: { inputTokens: 9, outputTokens: 2 },
    }),
    true,
  );
  const queued = request();
  assert.equal((await submit(queued))?.run.status, 'queued');
  const proof = {
    subject: s,
    cancelledRunId: cancelled.runId,
    completedRunId: completed.runId,
    queuedRunId: queued.runId,
    unknownRunId: unknown.runId,
    resultId: result.id,
    resultSha256: result.contentSha256,
    spanIds: result.spans.map((span) => span.id),
  };
  await verifyTableAssistance(store, proof);
  return proof;
}
/** Reopen through the artifact's public authorization operations after restart/upgrade/restore. */
export async function verifyTableAssistance(
  store: TableAssistanceStore,
  proof: TableAssistanceProof,
): Promise<void> {
  const s = proof.subject;
  const unknown = await store.get(s.actorId, s.matterId, s.tableId, proof.unknownRunId);
  assert.equal(unknown?.phase, 'unknown');
  assert.equal(unknown?.errorCode, 'DISPATCH_OUTCOME_UNKNOWN');
  assert.equal(unknown?.status, 'failed');
  assert.equal(
    (await store.get(s.actorId, s.matterId, s.tableId, proof.cancelledRunId))?.status,
    'cancelled',
  );
  assert.equal(
    (await store.get(s.actorId, s.matterId, s.tableId, proof.queuedRunId))?.status,
    'queued',
  );
  assert.equal(
    (await store.get(s.actorId, s.matterId, s.tableId, proof.completedRunId))?.phase,
    'validated',
  );
  const result = await store.getResult(s.actorId, s.matterId, s.tableId, proof.completedRunId);
  assert.ok(result);
  assert.equal(result.id, proof.resultId);
  assert.equal(result.contentSha256, proof.resultSha256);
  assert.deepEqual(
    result.spans.map((span) => span.id),
    proof.spanIds,
  );
}

export interface TableAssistanceSaveProof {
  readonly assistance: TableAssistanceProof;
  readonly input: SaveTableAssistanceInput;
  readonly provenance: TableAssistanceSave;
}
/** Explicit human action, separate from receipt validation. Simulates a lost acknowledgement. */
export async function exerciseTableAssistanceSave(
  store: TableAssistanceStore,
  assistance: TableAssistanceProof,
): Promise<TableAssistanceSaveProof> {
  const s = assistance.subject;
  const result = await store.getResult(s.actorId, s.matterId, s.tableId, assistance.completedRunId);
  assert.ok(result && result.outcome === 'suggested' && result.value);
  const input = {
    operationId: randomUUID(),
    resultId: result.id,
    resultContentSha256: result.contentSha256,
    expectedCellRevision: s.expectedCellRevision,
    value: result.value,
    rationale: 'Owned explicit human save after independent result inspection.',
  };
  const saved = await store.save(
    s.actorId,
    s.matterId,
    s.tableId,
    assistance.completedRunId,
    input,
  );
  assert.ok(saved);
  assert.equal(saved.replay, false);
  const proof = { assistance, input, provenance: saved.provenance };
  await verifyTableAssistanceSave(store, proof);
  return proof;
}
export async function verifyTableAssistanceSave(
  store: TableAssistanceStore,
  proof: TableAssistanceSaveProof,
): Promise<void> {
  const { assistance: a, input, provenance } = proof,
    s = a.subject;
  await verifyTableAssistance(store, a);
  const replay = await store.save(s.actorId, s.matterId, s.tableId, a.completedRunId, input);
  assert.ok(replay);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.provenance, provenance);
  assert.equal(provenance.resultId, a.resultId);
  assert.equal(provenance.resultContentSha256, a.resultSha256);
  assert.equal(provenance.sourceCellRevision, s.expectedCellRevision);
  assert.equal(provenance.appliedCellRevision, s.expectedCellRevision + 1);
  assert.equal(provenance.answerVersion, 1);
  assert.equal(provenance.savedBy, s.actorId);
  assert.deepEqual(
    provenance.spans.map((span) => span.id),
    a.spanIds,
  );
  const cell = replay.table.cells.find(
    (cell) =>
      cell.rowDocumentVersionId === s.rowDocumentVersionId && cell.criterionId === s.criterionId,
  );
  assert.ok(cell);
  assert.deepEqual(cell.answer, {
    state: 'answered',
    value: input.value,
    spanIds: a.spanIds,
    rationale: input.rationale,
  });
  const history = await store.saveHistory(
    s.actorId,
    s.matterId,
    s.tableId,
    s.rowDocumentVersionId,
    s.criterionId,
  );
  assert.deepEqual(history?.saves, [provenance]);
}
