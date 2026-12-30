import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TableAssistanceRunStatus } from '@open-legal-workbench/contracts';
import {
  normalizeCreateTableAssistanceBatchInput,
  summarizeTableAssistanceBatchRuns,
  TableAssistanceBatchDomainError,
} from './batch.js';

const id = 'abcdef00-0000-4000-8000-000000000001';
const other = 'abcdef00-0000-4000-8000-000000000002';
const cell = { rowDocumentVersionId: id, criterionId: other, expectedCellRevision: 0 };
const input = {
  batchId: id,
  operationId: other,
  profileId: 'owned',
  configurationSha256: 'a'.repeat(64),
  cells: [cell],
};
test('batch intent normalizes UUIDs without merging duplicate coordinates or rebasing revisions', () => {
  const source = {
    ...input,
    batchId: id.toUpperCase(),
    cells: [{ ...cell, criterionId: other.toUpperCase() }],
  };
  const normalized = normalizeCreateTableAssistanceBatchInput(source);
  assert.deepEqual(normalized, input);
  normalized.cells[0]!.expectedCellRevision = 2;
  assert.equal(source.cells[0]!.expectedCellRevision, 0);
  assert.throws(
    () =>
      normalizeCreateTableAssistanceBatchInput({
        ...input,
        cells: [cell, { ...cell, criterionId: other.toUpperCase(), expectedCellRevision: 1 }],
      }),
    (error: unknown) =>
      error instanceof TableAssistanceBatchDomainError && error.code === 'INVALID_BATCH_SELECTION',
  );
  const second = { ...cell, rowDocumentVersionId: other, expectedCellRevision: 4 };
  assert.deepEqual(
    normalizeCreateTableAssistanceBatchInput({ ...input, cells: [second, cell] }).cells,
    [second, cell],
  );
});
const run = (
  status: TableAssistanceRunStatus['status'],
  phase: TableAssistanceRunStatus['phase'],
): TableAssistanceRunStatus => ({
  id,
  matterId: id,
  tableId: id,
  rowDocumentVersionId: id,
  criterionId: other,
  status,
  phase,
  attempt: 0,
  createdAt: '2026-11-02T00:00:00.000Z',
  updatedAt: '2026-11-02T00:00:00.000Z',
});
test('finished batch preserves partial outcomes and unknown remains an overlapping uncertainty count', () => {
  assert.deepEqual(
    summarizeTableAssistanceBatchRuns([
      run('completed', 'validated'),
      run('failed', 'unknown'),
      run('cancelled', 'not-dispatched'),
    ]),
    {
      status: 'finished',
      counts: { queued: 0, running: 0, completed: 1, failed: 1, cancelled: 1, unknown: 1 },
    },
  );
  assert.equal(
    summarizeTableAssistanceBatchRuns([
      run('queued', 'not-dispatched'),
      run('completed', 'validated'),
    ]).status,
    'running',
  );
  assert.equal(
    summarizeTableAssistanceBatchRuns([run('running', 'response-recorded')]).status,
    'running',
  );
  assert.throws(() => summarizeTableAssistanceBatchRuns([]));
});
