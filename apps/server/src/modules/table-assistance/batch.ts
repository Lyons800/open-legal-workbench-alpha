import {
  assertContract,
  type CreateTableAssistanceBatchInput,
  type TableAssistanceBatchSummary,
  type TableAssistanceRunStatus,
} from '@open-legal-workbench/contracts';

export class TableAssistanceBatchDomainError extends Error {
  override readonly name = 'TableAssistanceBatchDomainError';
  constructor(readonly code: 'INVALID_BATCH_SELECTION') {
    super(code);
  }
}

/** Selection order is semantic intent. Coordinates are case-insensitive UUIDs, never duplicates. */
export function normalizeCreateTableAssistanceBatchInput(
  input: CreateTableAssistanceBatchInput,
): CreateTableAssistanceBatchInput {
  assertContract('create-table-assistance-batch-input', input);
  const cells = input.cells.map((cell) => ({
    rowDocumentVersionId: cell.rowDocumentVersionId.toLowerCase(),
    criterionId: cell.criterionId.toLowerCase(),
    expectedCellRevision: cell.expectedCellRevision,
  }));
  const seen = new Set<string>();
  for (const cell of cells) {
    const coordinate = `${cell.rowDocumentVersionId}:${cell.criterionId}`;
    if (seen.has(coordinate)) throw new TableAssistanceBatchDomainError('INVALID_BATCH_SELECTION');
    seen.add(coordinate);
  }
  return {
    ...input,
    batchId: input.batchId.toLowerCase(),
    operationId: input.operationId.toLowerCase(),
    cells,
  };
}

/** A batch finishing means every child is terminal, not that every suggestion succeeded. */
export function summarizeTableAssistanceBatchRuns(
  runs: readonly TableAssistanceRunStatus[],
): Pick<TableAssistanceBatchSummary, 'status' | 'counts'> {
  if (runs.length < 1 || runs.length > 8)
    throw new TableAssistanceBatchDomainError('INVALID_BATCH_SELECTION');
  const counts = { queued: 0, running: 0, completed: 0, failed: 0, cancelled: 0, unknown: 0 };
  for (const run of runs) {
    assertContract('table-assistance-run-status', run);
    counts[run.status] += 1;
    if (run.phase === 'unknown') counts.unknown += 1;
  }
  return {
    status: counts.queued + counts.running > 0 ? 'running' : 'finished',
    counts,
  };
}
