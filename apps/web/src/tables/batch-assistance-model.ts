import type {
  AssessmentProfileOption,
  CreateTableAssistanceBatchInput,
  ReviewTableDetail,
  TableAssistanceBatch,
  TableAssistanceBatchSummary,
  TableAssistancePreflight,
} from '@open-legal-workbench/contracts';
import { cellKey, equalJson } from './model.ts';
import { validateAssistanceRun } from './assistance-model.ts';

export const maximumBatchCells = 8;
export type BatchCell = CreateTableAssistanceBatchInput['cells'][number];
export type FrozenBatchSelection = {
  matterId: string;
  tableId: string;
  inputSetSha256: string;
  criteriaSha256: string;
  cells: BatchCell[];
};
export function freezeBatchSelection(
  detail: ReviewTableDetail,
  keys: string[],
): FrozenBatchSelection {
  if (!keys.length || keys.length > maximumBatchCells || new Set(keys).size !== keys.length)
    throw new Error('Select between 1 and 8 distinct cells.');
  const cells = keys
    .map((key) => {
      const cell = detail.cells.find((item) => cellKey(item) === key);
      if (!cell || cell.locked || cell.revision >= 100)
        throw new Error('A selected cell is locked or unavailable. Check the selection.');
      return {
        rowDocumentVersionId: cell.rowDocumentVersionId,
        criterionId: cell.criterionId,
        expectedCellRevision: cell.revision,
      };
    })
    .sort((a, b) => cellKey(a).localeCompare(cellKey(b)));
  return {
    matterId: detail.table.matterId,
    tableId: detail.table.id,
    inputSetSha256: detail.table.inputSetSha256,
    criteriaSha256: detail.table.criteriaSha256,
    cells,
  };
}
export function batchSelectionCurrent(frozen: FrozenBatchSelection, detail: ReviewTableDetail) {
  if (
    frozen.matterId !== detail.table.matterId ||
    frozen.tableId !== detail.table.id ||
    frozen.inputSetSha256 !== detail.table.inputSetSha256 ||
    frozen.criteriaSha256 !== detail.table.criteriaSha256
  )
    return false;
  return frozen.cells.every((selected) => {
    const cell = detail.cells.find((item) => cellKey(item) === cellKey(selected));
    return (
      cell && !cell.locked && cell.revision < 100 && cell.revision === selected.expectedCellRevision
    );
  });
}
const invalid = (): never => {
  throw new Error('This batch response could not be verified. Refresh before continuing.');
};
export function validateBatchSummary(
  batch: TableAssistanceBatchSummary,
  matterId: string,
  tableId: string,
  batchId?: string,
) {
  const { queued, running, completed, failed, cancelled, unknown } = batch.counts;
  const pending = queued + running;
  if (
    batch.matterId !== matterId ||
    batch.tableId !== tableId ||
    (batchId && batch.id !== batchId) ||
    pending + completed + failed + cancelled !== batch.selectedCount ||
    unknown > failed ||
    (batch.status === 'running') !== pending > 0 ||
    (batch.cancelledAt && Date.parse(batch.cancelledAt) < Date.parse(batch.createdAt))
  )
    invalid();
}
export function validateBatch(
  batch: TableAssistanceBatch,
  detail: ReviewTableDetail,
  expected?: CreateTableAssistanceBatchInput,
) {
  validateBatchSummary(batch, detail.table.matterId, detail.table.id, expected?.batchId);
  const selectedCells = batch.cells
    .map(({ rowDocumentVersionId, criterionId, expectedCellRevision }) => ({
      rowDocumentVersionId,
      criterionId,
      expectedCellRevision,
    }))
    .sort((a, b) => cellKey(a).localeCompare(cellKey(b)));
  if (
    batch.cells.length !== batch.selectedCount ||
    new Set(batch.cells.map(cellKey)).size !== batch.cells.length ||
    new Set(batch.cells.map(({ run }) => run.id)).size !== batch.cells.length ||
    (expected &&
      (batch.profileId !== expected.profileId ||
        batch.configurationSha256 !== expected.configurationSha256 ||
        !equalJson(
          selectedCells,
          [...expected.cells].sort((a, b) => cellKey(a).localeCompare(cellKey(b))),
        )))
  )
    invalid();
  const counts = { queued: 0, running: 0, completed: 0, failed: 0, cancelled: 0, unknown: 0 };
  for (const item of batch.cells) {
    const currentCell = detail.cells.find((cell) => cellKey(cell) === cellKey(item));
    if (
      !currentCell ||
      item.expectedCellRevision > currentCell.revision ||
      !detail.table.inputDocuments.some(
        (row) => row.documentVersionId === item.rowDocumentVersionId,
      ) ||
      !detail.criteriaVersion.criteria.some((criterion) => criterion.id === item.criterionId)
    )
      invalid();
    validateAssistanceRun(item.run, { matterId: batch.matterId, tableId: batch.tableId, ...item });
    counts[item.run.status]++;
    if (item.run.phase === 'unknown') counts.unknown++;
  }
  if (!equalJson(counts, batch.counts)) invalid();
}
export function validateBatchSummaryIdentity(
  current: TableAssistanceBatchSummary,
  previous: TableAssistanceBatchSummary,
) {
  const identity = (batch: TableAssistanceBatchSummary) => ({
    schemaVersion: batch.schemaVersion,
    id: batch.id,
    matterId: batch.matterId,
    tableId: batch.tableId,
    requestedBy: batch.requestedBy,
    profileId: batch.profileId,
    configurationSha256: batch.configurationSha256,
    manifestSha256: batch.manifestSha256,
    createdAt: batch.createdAt,
    selectedCount: batch.selectedCount,
  });
  if (!equalJson(identity(current), identity(previous))) invalid();
}
/** Progress may advance; the admitted selection, requester and execution identities never change. */
export function validateBatchIdentity(
  current: TableAssistanceBatch,
  previous: TableAssistanceBatch,
) {
  const identity = (batch: TableAssistanceBatch) => ({
    ...batch,
    counts: null,
    status: null,
    cancelledAt: null,
    cells: batch.cells.map(({ run, ...cell }) => ({ ...cell, runId: run.id })),
  });
  if (
    !equalJson(identity(current), identity(previous)) ||
    (previous.cancelledAt !== null && current.cancelledAt !== previous.cancelledAt)
  )
    invalid();
}
/** Only declarations identical for every selected source can authorize the confirmation action. */
export function batchProfiles(preflights: TableAssistancePreflight[]) {
  if (!preflights.length || preflights.some((item) => !item.executionEnabled)) return [];
  return preflights[0]!.profiles.flatMap((profile) => {
    const declarations = preflights.map((item) =>
      item.profiles.find(
        (other) =>
          other.id === profile.id && other.configurationSha256 === profile.configurationSha256,
      ),
    );
    if (
      declarations.some(
        (item) =>
          !item ||
          item.model !== profile.model ||
          item.processingMode !== profile.processingMode ||
          item.declaredProcessingLocation !== profile.declaredProcessingLocation ||
          item.dataPolicyReference !== profile.dataPolicyReference ||
          item.storeResponses !== profile.storeResponses,
      )
    )
      return [];
    const available = declarations.every((item) => item!.available);
    const processingAllowed = declarations.every((item) => item!.processingAllowed);
    return [
      {
        ...profile,
        available,
        processingAllowed,
        processingReason: !available
          ? ('unavailable' as const)
          : processingAllowed
            ? ('allowed' as const)
            : ('approval-required' as const),
      },
    ];
  });
}
export const batchProfileKey = (profile: AssessmentProfileOption) =>
  `${profile.id}:${profile.configurationSha256}`;
export function batchStatusLabel(batch: TableAssistanceBatchSummary) {
  const pending = batch.counts.queued + batch.counts.running;
  return pending
    ? `${pending} pending of ${batch.selectedCount}`
    : `Finished · ${batch.counts.completed} results of ${batch.selectedCount}`;
}
