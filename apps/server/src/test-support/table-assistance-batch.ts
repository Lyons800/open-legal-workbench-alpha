/** Owned persistence/recovery proof only. Never imported by a shipped service or command. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type {
  CreateTableAssistanceBatchInput,
  TableAssistanceBatch,
  ReviewTableDetail,
} from '@open-legal-workbench/contracts';
import type {
  TableAssistanceStore,
  TableAssistanceWorkerStore,
  PreparedTableAssistance,
  TableAssistanceReceiptDecoder,
} from '../application/table-assistanceports.js';
import type { ReviewTableStore } from '../application/review-tableports.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import type { ModelReviewReceipt } from '../application/model-reviewports.js';

export interface TableAssistanceBatchProof {
  readonly actorId: string;
  readonly matterId: string;
  readonly tableId: string;
  readonly input: CreateTableAssistanceBatchInput;
  readonly cancelOperationId: string;
  readonly batch: TableAssistanceBatch;
  readonly completedRunId: string;
  readonly unknownRunId: string;
  readonly cancelledRunId: string;
  readonly resultId: string;
  readonly resultSha256: string;
}

/** The table owner creates an independent three-question synthetic workspace. No manual answer,
 * previous run or locked cell is cleared to make room for the proof. */
export async function createTableAssistanceBatchProofTable(
  tables: ReviewTableStore,
  actorId: string,
  original: ReviewTableDetail,
) {
  const criteria = await tables.createCriteria(actorId, original.table.matterId, {
    setId: randomUUID(),
    operationId: randomUUID(),
    title: 'Owned selected-cell recovery questions',
    instructions: 'Inspect the exact source and keep suggestions separate from human answers.',
    provenance: 'Original synthetic recovery questions; no professional quality acceptance.',
    sourceDocumentIds: [],
    criteria: Array.from({ length: 3 }, (_, index) => ({
      id: randomUUID(),
      question: `Does owned source observation ${index + 1} appear?`,
      answerType: 'boolean' as const,
    })),
  });
  assert.ok(criteria);
  const table = await tables.createTable(actorId, original.table.matterId, {
    tableId: randomUUID(),
    operationId: randomUUID(),
    title: 'Owned bounded selected-cell recovery table',
    criteriaSetId: criteria.criteria.set.id,
    criteriaVersion: 1,
    documentIds: [original.table.inputDocuments[0]!.documentVersionId],
  });
  assert.ok(table);
  return table.table;
}

/** Exact child execution uses the artifact's planner, receipt decoder and ordinary worker store.
 * No network transport is called. First observe partial progress, then cancel remaining queued work. */
export async function exerciseTableAssistanceBatch(input: {
  readonly store: TableAssistanceStore & TableAssistanceWorkerStore;
  readonly profile: ConfiguredProcessor;
  readonly otherProfiles: readonly ConfiguredProcessor[];
  readonly actorId: string;
  readonly table: ReviewTableDetail;
  readonly receipt: (prepared: PreparedTableAssistance) => ModelReviewReceipt;
  readonly decodeReceipt: TableAssistanceReceiptDecoder;
}): Promise<TableAssistanceBatchProof> {
  const { store, profile, actorId, table } = input;
  const profiles = [profile, ...input.otherProfiles];
  assert.equal(new Set(profiles.map((item) => item.id)).size, profiles.length);
  const matterId = table.table.matterId,
    tableId = table.table.id;
  const command: CreateTableAssistanceBatchInput = {
    batchId: randomUUID(),
    operationId: randomUUID(),
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    cells: table.cells.map(({ rowDocumentVersionId, criterionId, revision }) => ({
      rowDocumentVersionId,
      criterionId,
      expectedCellRevision: revision,
    })),
  };
  assert.equal(command.cells.length, 3);
  const submitted = await store.submitBatch(actorId, matterId, tableId, command, profile);
  assert.ok(submitted);
  assert.equal(submitted.replay, false);
  assert.equal(submitted.batch.counts.queued, 3);
  const replay = await store.replaySubmitBatch(actorId, matterId, tableId, command);
  assert.ok(replay?.batch);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.batch, submitted.batch);
  const lease = await store.claim('owned-batch-artifact-dispatch', 60000, profiles);
  assert.ok(lease);
  assert.ok(submitted.batch.cells.some(({ run }) => run.id === lease.runId));
  const prepared = await store.prepareDispatch(lease, profile);
  assert.ok(prepared);
  assert.equal(await store.storeReceipt(lease, input.receipt(prepared)), true);
  assert.equal(await store.parkResponse(lease), true);
  const validationLease = await store.claimValidation(
    'owned-batch-artifact-validation',
    60000,
    profiles,
  );
  assert.ok(validationLease);
  assert.equal(validationLease.runId, lease.runId);
  const validation = await store.loadValidation(validationLease, profile);
  assert.ok(validation);
  const result = await store.publish(validationLease, profile, input.decodeReceipt(validation));
  assert.ok(result);
  const uncertain = await store.claim('owned-batch-artifact-unknown', 60000, profiles);
  assert.ok(uncertain);
  assert.ok(submitted.batch.cells.some(({ run }) => run.id === uncertain.runId));
  assert.ok(await store.prepareDispatch(uncertain, profile));
  assert.equal(
    await store.fail(uncertain, 'DISPATCH_OUTCOME_UNKNOWN', {
      httpStatus: 502,
      providerRequestId: 'owned-batch-uncertain-trace',
      usage: { inputTokens: 9, outputTokens: 2 },
    }),
    true,
  );
  const partial = await store.getBatch(actorId, matterId, tableId, command.batchId);
  assert.ok(partial);
  assert.deepEqual(partial.counts, {
    queued: 1,
    running: 0,
    completed: 1,
    failed: 1,
    cancelled: 0,
    unknown: 1,
  });
  assert.equal(partial.status, 'running');
  const cancelOperationId = randomUUID();
  const cancelled = await store.cancelBatch(
    actorId,
    matterId,
    tableId,
    command.batchId,
    cancelOperationId,
  );
  assert.ok(cancelled);
  assert.equal(cancelled.replay, false);
  const cancelledRunId = cancelled.batch.cells.find(({ run }) => run.status === 'cancelled')?.run
    .id;
  assert.ok(cancelledRunId);
  const proof = {
    actorId,
    matterId,
    tableId,
    input: command,
    cancelOperationId,
    batch: cancelled.batch,
    completedRunId: lease.runId,
    unknownRunId: uncertain.runId,
    cancelledRunId,
    resultId: result.id,
    resultSha256: result.contentSha256,
  };
  await verifyTableAssistanceBatch(store, proof);
  return proof;
}

/** Both local command receipts and all child identities survive restart, upgrade and fresh restore. */
export async function verifyTableAssistanceBatch(
  store: TableAssistanceStore,
  proof: TableAssistanceBatchProof,
): Promise<void> {
  const { actorId, matterId, tableId, input } = proof;
  const replay = await store.replaySubmitBatch(actorId, matterId, tableId, input);
  assert.ok(replay?.batch);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.batch, proof.batch);
  const cancelled = await store.cancelBatch(
    actorId,
    matterId,
    tableId,
    input.batchId,
    proof.cancelOperationId,
  );
  assert.ok(cancelled);
  assert.equal(cancelled.replay, true);
  assert.deepEqual(cancelled.batch, proof.batch);
  assert.deepEqual(await store.getBatch(actorId, matterId, tableId, input.batchId), proof.batch);
  assert.deepEqual(
    (await store.listBatches(actorId, matterId, tableId))?.map(({ id }) => id),
    [input.batchId],
  );
  assert.deepEqual(proof.batch.counts, {
    queued: 0,
    running: 0,
    completed: 1,
    failed: 1,
    cancelled: 1,
    unknown: 1,
  });
  const result = await store.getResult(actorId, matterId, tableId, proof.completedRunId);
  assert.equal(result?.id, proof.resultId);
  assert.equal(result?.contentSha256, proof.resultSha256);
  assert.equal((await store.get(actorId, matterId, tableId, proof.unknownRunId))?.phase, 'unknown');
  assert.equal(
    (await store.get(actorId, matterId, tableId, proof.cancelledRunId))?.status,
    'cancelled',
  );
}

/** Bounded journal metadata only, checked after public authorization; no source/response bytes. */
export async function verifyTableAssistanceBatchRecords(
  pool: Pool,
  proof: TableAssistanceBatchProof,
): Promise<void> {
  const runs = proof.batch.cells.map(({ run }) => run.id);
  const counts = await pool.query<{
    dispatches: number;
    holds: number;
    receipts: number;
    results: number;
    unknowns: number;
  }>(
    `SELECT
    (SELECT count(*)::integer FROM workbench.table_assistance_dispatches WHERE run_id=ANY($1::uuid[])) AS dispatches,
    (SELECT count(*)::integer FROM workbench.table_assistance_budget_holds h JOIN workbench.table_assistance_dispatches d ON d.invocation_id=h.invocation_id WHERE d.run_id=ANY($1::uuid[])) AS holds,
    (SELECT count(*)::integer FROM workbench.table_assistance_receipts WHERE run_id=ANY($1::uuid[])) AS receipts,
    (SELECT count(*)::integer FROM workbench.table_assistance_results WHERE run_id=ANY($1::uuid[])) AS results,
    (SELECT count(*)::integer FROM workbench.table_assistance_uncertainties WHERE run_id=ANY($1::uuid[])) AS unknowns`,
    [runs],
  );
  assert.deepEqual(counts.rows, [
    { dispatches: 2, holds: 2, receipts: 1, results: 1, unknowns: 1 },
  ]);
  const unknown = await pool.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.table_assistance_uncertainties WHERE run_id=$1',
    [proof.unknownRunId],
  );
  assert.deepEqual(unknown.rows, [
    {
      metadata: {
        httpStatus: 502,
        providerRequestId: 'owned-batch-uncertain-trace',
        usage: { inputTokens: 9, outputTokens: 2 },
      },
    },
  ]);
}

/** Preserve unrelated historical queued work while this owned fixture exercises normal SKIP LOCKED
 * claims. The profile array is a complete catalog, not a queue filter. A distinct owned connection
 * represents another worker holding those rows; no status, lease, budget or production query changes. */
export async function withProtectedTableAssistanceRuns<T>(
  pool: Pool,
  ids: readonly string[],
  execute: () => Promise<T>,
): Promise<T> {
  assert.ok(ids.length > 0 && ids.length <= 8 && new Set(ids).size === ids.length);
  const client = await pool.connect();
  const statement =
    'SELECT j.id,j.phase,j.active,e.snapshot AS run FROM workbench.table_assistance_runs j JOIN workbench.execution_runs e ON e.id=j.id WHERE j.id=ANY($1::uuid[]) ORDER BY j.id';
  let before: unknown;
  let result: T;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '10000ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '60000ms'");
    const held = await client.query(statement + ' FOR UPDATE OF j,e', [ids]);
    assert.equal(held.rowCount, ids.length);
    assert.ok(
      held.rows.every(
        (row: { phase: string; active: boolean; run: { status: string } }) =>
          row.phase === 'not-dispatched' && row.active && row.run.status === 'queued',
      ),
    );
    before = held.rows;
    result = await execute();
    assert.deepEqual((await client.query(statement, [ids])).rows, before);
  } finally {
    try {
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  }
  assert.deepEqual((await pool.query(statement, [ids])).rows, before);
  return result;
}
