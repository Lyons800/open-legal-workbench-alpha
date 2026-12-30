import {
  assertContract,
  type ChangeReviewTableCellInput,
  type ReviewTableCell,
  type SaveTableAssistanceInput,
  type TableAssistanceResult,
  type TableAssistanceSave,
} from '@open-legal-workbench/contracts';
import type { ModelReviewSha256 } from '../model-review/index.js';
import { canonicalReviewTableJson } from '../review-tables/index.js';
import { tableAssistanceResultDigest } from './domain.js';

export class TableAssistanceSaveError extends Error {
  override readonly name = 'TableAssistanceSaveError';
  constructor(readonly code: 'RESULT_CHANGED' | 'RESULT_NOT_SUGGESTED' | 'RESULT_CELL_CHANGED') {
    super(code);
  }
}
export function normalizeSaveTableAssistanceInput(
  input: SaveTableAssistanceInput,
): SaveTableAssistanceInput {
  assertContract('save-table-assistance-input', input);
  return {
    ...structuredClone(input),
    operationId: input.operationId.toLowerCase(),
    resultId: input.resultId.toLowerCase(),
  };
}
/** Never accept client-authored evidence identities or silently rebase to another answer version. */
export function tableAssistanceAnswerChange(
  result: TableAssistanceResult,
  raw: SaveTableAssistanceInput,
  sha256: ModelReviewSha256,
): ChangeReviewTableCellInput & { kind: 'answer' } {
  const input = normalizeSaveTableAssistanceInput(raw);
  assertContract('table-assistance-result', result);
  if (
    result.id !== input.resultId ||
    result.contentSha256 !== input.resultContentSha256 ||
    tableAssistanceResultDigest(result, sha256) !== result.contentSha256
  )
    throw new TableAssistanceSaveError('RESULT_CHANGED');
  if (result.outcome !== 'suggested') throw new TableAssistanceSaveError('RESULT_NOT_SUGGESTED');
  if (input.expectedCellRevision !== result.expectedCellRevision)
    throw new TableAssistanceSaveError('RESULT_CELL_CHANGED');
  return {
    kind: 'answer',
    operationId: input.operationId,
    expectedRevision: input.expectedCellRevision,
    answer: {
      state: 'answered',
      value: structuredClone(input.value),
      rationale: input.rationale,
      spanIds: result.spans.map((span) => span.id),
    },
  };
}
export function createTableAssistanceSave(
  result: TableAssistanceResult,
  input: SaveTableAssistanceInput,
  cell: ReviewTableCell,
  author: { readonly id: string; readonly principalId: string; readonly createdAt: string },
  sha256: ModelReviewSha256,
): TableAssistanceSave {
  const command = tableAssistanceAnswerChange(result, input, sha256);
  if (
    cell.rowDocumentVersionId !== result.rowDocumentVersionId ||
    cell.criterionId !== result.criterionId ||
    cell.revision !== result.expectedCellRevision + 1 ||
    cell.answerVersion < 1 ||
    cell.updatedBy !== author.principalId ||
    cell.updatedAt !== author.createdAt ||
    cell.decision !== null ||
    cell.locked ||
    canonicalReviewTableJson(cell.answer) !== canonicalReviewTableJson(command.answer)
  )
    throw new TableAssistanceSaveError('RESULT_CELL_CHANGED');
  const value: TableAssistanceSave = {
    schemaVersion: 1,
    id: author.id,
    runId: result.runId,
    resultId: result.id,
    resultContentSha256: result.contentSha256,
    matterId: result.matterId,
    tableId: result.tableId,
    rowDocumentVersionId: result.rowDocumentVersionId,
    criterionId: result.criterionId,
    sourceCellRevision: result.expectedCellRevision,
    appliedCellRevision: cell.revision,
    answerVersion: cell.answerVersion,
    operationId: input.operationId,
    savedBy: author.principalId,
    savedAt: author.createdAt,
    value: structuredClone(input.value),
    rationale: input.rationale,
    spans: structuredClone(result.spans),
  };
  assertContract('table-assistance-save', value);
  return value;
}
