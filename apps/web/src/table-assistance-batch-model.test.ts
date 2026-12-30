import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AssessmentProfileOption,
  CreateTableAssistanceBatchInput,
  ReviewTableDetail,
  TableAssistanceBatch,
  TableAssistancePreflight,
} from '@open-legal-workbench/contracts';
import {
  batchProfiles,
  batchSelectionCurrent,
  batchStatusLabel,
  freezeBatchSelection,
  validateBatch,
  validateBatchSummary,
  validateBatchIdentity,
  validateBatchSummaryIdentity,
} from './tables/batch-assistance-model.ts';
import { cellKey } from './tables/model.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = 'a'.repeat(64);
const at = '2026-11-02T12:00:00.000Z';
function detail(): ReviewTableDetail {
  const criteria = [0, 1].map((n) => ({
    id: id(20 + n),
    question: `Owned question ${n + 1}`,
    answerType: 'boolean' as const,
  }));
  const inputDocuments = [0, 1].map((n) => ({
    documentVersionId: id(30 + n),
    documentContentSha256: sha,
    extractionVersionId: id(40 + n),
    extractionTextSha256: sha,
  }));
  return {
    table: {
      schemaVersion: 1,
      id: id(1),
      matterId: id(2),
      title: 'Owned synthetic selected-cell table',
      criteriaSetId: id(3),
      criteriaVersion: 1,
      criteriaSha256: sha,
      inputSetSha256: sha,
      inputDocuments,
      revision: 0,
      createdAt: at,
      createdBy: id(4),
    },
    criteriaVersion: {
      schemaVersion: 1,
      setId: id(3),
      matterId: id(2),
      version: 1,
      title: 'Owned synthetic questions',
      instructions: '',
      provenance: 'Owned engineering fixture',
      criteria,
      sourceDocuments: [],
      sha256: sha,
      createdAt: at,
      createdBy: id(4),
    },
    cells: inputDocuments.flatMap((row) =>
      criteria.map((criterion) => ({
        rowDocumentVersionId: row.documentVersionId,
        criterionId: criterion.id,
        revision: 0,
        answerVersion: 0,
        answer: { state: 'unanswered' as const },
        decision: null,
        locked: false,
        updatedAt: null,
        updatedBy: null,
      })),
    ),
  };
}
function input(table = detail()): CreateTableAssistanceBatchInput {
  return {
    batchId: id(60),
    operationId: id(61),
    profileId: 'synthetic-owned',
    configurationSha256: sha,
    cells: freezeBatchSelection(table, table.cells.slice(0, 2).map(cellKey)).cells,
  };
}
function batch(): TableAssistanceBatch {
  const request = input();
  return {
    schemaVersion: 1,
    id: request.batchId,
    matterId: id(2),
    tableId: id(1),
    requestedBy: id(4),
    profileId: request.profileId,
    configurationSha256: sha,
    manifestSha256: sha,
    createdAt: at,
    cancelledAt: null,
    selectedCount: 2,
    status: 'running',
    counts: { queued: 2, running: 0, completed: 0, failed: 0, cancelled: 0, unknown: 0 },
    cells: request.cells.map((cell, index) => ({
      ...cell,
      run: {
        id: id(70 + index),
        matterId: id(2),
        tableId: id(1),
        rowDocumentVersionId: cell.rowDocumentVersionId,
        criterionId: cell.criterionId,
        status: 'queued',
        phase: 'not-dispatched',
        attempt: 0,
        createdAt: at,
        updatedAt: at,
      },
    })),
  };
}
function profile(): AssessmentProfileOption {
  return {
    id: 'synthetic-owned',
    configurationSha256: sha,
    model: 'owned-test-model',
    processingMode: 'customer-controlled-cloud',
    declaredProcessingLocation: 'Owned test location',
    dataPolicyReference: 'Owned declaration',
    storeResponses: false,
    available: true,
    processingAllowed: true,
    processingReason: 'allowed',
  };
}
function preflight(option = profile()): TableAssistancePreflight {
  return {
    tableId: id(1),
    rowDocumentVersionId: id(30),
    criterionId: id(20),
    expectedCellRevision: 0,
    executionEnabled: true,
    profiles: [option],
  };
}

test('freezes only explicit selected cells and orders coordinates without mutating callers', () => {
  const table = detail();
  const keys = [cellKey(table.cells[3]!), cellKey(table.cells[0]!)];
  const before = [...keys];
  const frozen = freezeBatchSelection(table, keys);
  assert.deepEqual(keys, before);
  assert.deepEqual(frozen.cells.map(cellKey), [...keys].sort());
  assert.equal(frozen.cells.length, 2);
  assert.equal(frozen.inputSetSha256, table.table.inputSetSha256);
});
test('selection refuses empty, repeated, unknown, locked and exhausted cells', () => {
  const table = detail();
  const key = cellKey(table.cells[0]!);
  assert.throws(() => freezeBatchSelection(table, []));
  assert.throws(() => freezeBatchSelection(table, [key, key]));
  assert.throws(() => freezeBatchSelection(table, [id(99)]));
  table.cells[0]!.locked = true;
  assert.throws(() => freezeBatchSelection(table, [key]));
  table.cells[0]!.locked = false;
  table.cells[0]!.revision = 100;
  assert.throws(() => freezeBatchSelection(table, [key]));
});
test('selection bounds at eight independently of table size', () => {
  assert.throws(() =>
    freezeBatchSelection(
      detail(),
      Array.from({ length: 9 }, (_, n) => id(n)),
    ),
  );
});
test('frozen selection survives unrelated edits but refuses selected revision, lock and manifest drift', () => {
  const table = detail();
  const frozen = freezeBatchSelection(table, [cellKey(table.cells[0]!)]);
  table.cells[1]!.revision++;
  table.table.revision++;
  assert.equal(batchSelectionCurrent(frozen, table), true);
  const changes = [
    (value: ReviewTableDetail) => {
      value.cells[0]!.revision++;
    },
    (value: ReviewTableDetail) => {
      value.cells[0]!.locked = true;
    },
    (value: ReviewTableDetail) => {
      value.table.inputSetSha256 = 'b'.repeat(64);
    },
    (value: ReviewTableDetail) => {
      value.table.criteriaSha256 = 'b'.repeat(64);
    },
    (value: ReviewTableDetail) => {
      value.table.id = id(99);
    },
    (value: ReviewTableDetail) => {
      value.table.matterId = id(99);
    },
  ];
  for (const change of changes) {
    const modified = structuredClone(table);
    change(modified);
    assert.equal(batchSelectionCurrent(frozen, modified), false);
  }
});
test('validates exact admission without binding unrelated later table revisions', () => {
  const value = batch();
  const table = detail();
  table.cells[3]!.revision = 1;
  assert.doesNotThrow(() => validateBatch(value, table, input()));
  assert.doesNotThrow(() => validateBatch(value, table));
  assert.throws(() => validateBatch(value, table, { ...input(), profileId: 'changed-profile' }));
  assert.throws(() =>
    validateBatch(value, table, { ...input(), configurationSha256: 'b'.repeat(64) }),
  );
  assert.throws(() =>
    validateBatch(value, table, {
      ...input(),
      cells: [{ ...input().cells[0]!, expectedCellRevision: 1 }],
    }),
  );
});
test('refuses foreign coordinates, repeated child IDs, false counts and mismatched child bindings', () => {
  const mutations = [
    (value: TableAssistanceBatch) => {
      value.tableId = id(99);
    },
    (value: TableAssistanceBatch) => {
      value.matterId = id(99);
    },
    (value: TableAssistanceBatch) => {
      value.cells[0]!.rowDocumentVersionId = id(99);
    },
    (value: TableAssistanceBatch) => {
      value.cells[0]!.run.criterionId = id(99);
    },
    (value: TableAssistanceBatch) => {
      value.cells[0]!.expectedCellRevision = 1;
    },
    (value: TableAssistanceBatch) => {
      value.cells[1]!.run.id = value.cells[0]!.run.id;
    },
    (value: TableAssistanceBatch) => {
      value.cells[1] = structuredClone(value.cells[0]!);
    },
    (value: TableAssistanceBatch) => {
      value.counts.queued = 1;
    },
    (value: TableAssistanceBatch) => {
      value.cells[0]!.run.status = 'completed';
    },
  ];
  for (const mutate of mutations) {
    const value = batch();
    mutate(value);
    assert.throws(() => validateBatch(value, detail()));
  }
});
test('counts an unknown submission once as failed and separately labels its uncertainty', () => {
  const value = batch();
  value.cells[0]!.run.status = 'failed';
  value.cells[0]!.run.phase = 'unknown';
  value.counts.queued = 1;
  value.counts.failed = 1;
  value.counts.unknown = 1;
  assert.doesNotThrow(() => validateBatch(value, detail()));
  assert.equal(batchStatusLabel(value), '1 pending of 2');
  value.cells[1]!.run.status = 'cancelled';
  value.counts.queued = 0;
  value.counts.cancelled = 1;
  value.status = 'finished';
  assert.doesNotThrow(() => validateBatch(value, detail()));
  assert.equal(batchStatusLabel(value), 'Finished · 0 results of 2');
  value.counts.unknown = 2;
  assert.throws(() => validateBatchSummary(value, id(2), id(1)));
});
test('summary refuses invented running state and cancellation before creation', () => {
  const value = batch();
  value.status = 'finished';
  assert.throws(() => validateBatchSummary(value, id(2), id(1)));
  value.status = 'running';
  value.cancelledAt = '2026-01-01T00:00:00.000Z';
  assert.throws(() => validateBatchSummary(value, id(2), id(1)));
});
test('processor intersection binds complete declarations while retaining explicit denial', () => {
  assert.deepEqual(batchProfiles([preflight(), preflight()]), [profile()]);
  const denied = {
    ...profile(),
    processingAllowed: false,
    processingReason: 'approval-required' as const,
  };
  assert.equal(batchProfiles([preflight(), preflight(denied)])[0]!.processingAllowed, false);
  const unavailable = {
    ...profile(),
    available: false,
    processingAllowed: false,
    processingReason: 'unavailable' as const,
  };
  assert.equal(batchProfiles([preflight(), preflight(unavailable)])[0]!.available, false);
  assert.deepEqual(
    batchProfiles([preflight(), preflight({ ...profile(), configurationSha256: 'b'.repeat(64) })]),
    [],
  );
  assert.deepEqual(
    batchProfiles([
      preflight(),
      preflight({ ...profile(), dataPolicyReference: 'Different declaration' }),
    ]),
    [],
  );
  assert.deepEqual(batchProfiles([preflight(), { ...preflight(), executionEnabled: false }]), []);
  assert.deepEqual(batchProfiles([]), []);
});

test('admitted batch identity remains fixed through progress and cancellation replay', () => {
  const original = batch();
  const advanced = structuredClone(original);
  advanced.counts.queued = 1;
  advanced.counts.running = 1;
  advanced.cells[0]!.run.status = 'running';
  advanced.cells[0]!.run.attempt = 1;
  assert.doesNotThrow(() => validateBatchIdentity(advanced, original));
  advanced.manifestSha256 = 'b'.repeat(64);
  assert.throws(() => validateBatchIdentity(advanced, original));
  advanced.manifestSha256 = original.manifestSha256;
  advanced.cells[0]!.run.id = id(99);
  assert.throws(() => validateBatchIdentity(advanced, original));
  const cancelled = structuredClone(original);
  cancelled.cancelledAt = at;
  assert.throws(() => validateBatchIdentity(original, cancelled));
});

test('list and detail may observe different progress but retain one immutable batch binding', () => {
  const original = batch();
  const changed = structuredClone(original);
  changed.counts.running = 1;
  changed.counts.queued = 1;
  assert.doesNotThrow(() => validateBatchSummaryIdentity(changed, original));
  changed.manifestSha256 = 'b'.repeat(64);
  assert.throws(() => validateBatchSummaryIdentity(changed, original));
});
