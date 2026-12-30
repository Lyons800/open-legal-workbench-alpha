import type {
  ReviewTableDetail,
  ReviewTableCell,
  ReviewTableCriterion,
  ReviewTableValue,
  ReviewInputDocument,
  DocumentDetail,
  SourceSpan,
  TableAssistanceRunStatus,
  TableAssistancePreflight,
  TableAssistanceResult,
  TableAssistanceSave,
  TableAssistanceSaveHistory,
  TableAssistanceSaveMutation,
  CreateTableAssistanceInput,
  CancelTableAssistanceInput,
  SaveTableAssistanceInput,
} from '@open-legal-workbench/contracts';
import { characterOffsets } from '../selection.ts';
import { canonical, equalJson, validateTable } from './model.ts';

export type AssistanceCoordinates = {
  matterId: string;
  tableId: string;
  rowDocumentVersionId: string;
  criterionId: string;
};
export type AssistanceTarget = AssistanceCoordinates & {
  detail: ReviewTableDetail;
  cell: ReviewTableCell;
  criterion: ReviewTableCriterion;
  document: DocumentDetail;
};
export type AssistanceCommand = AssistanceCoordinates & {
  identityKey: string;
  principalId: string;
} & (
    | { kind: 'start'; input: CreateTableAssistanceInput }
    | { kind: 'cancel'; runId: string; input: CancelTableAssistanceInput }
    | {
        kind: 'save';
        runId: string;
        input: SaveTableAssistanceInput;
        result: TableAssistanceResult;
        detail: ReviewTableDetail;
        previousAnswerVersion: number;
      }
  );
export type AssistanceDraft = {
  resultId: string;
  resultContentSha256: string;
  expectedCellRevision: number;
  value: string;
  rationale: string;
};

const invalid = (): never => {
  throw new Error('This assistance response could not be verified. Refresh before continuing.');
};
export function sameAssistanceCell(left: AssistanceCoordinates, right: AssistanceCoordinates) {
  return (
    left.matterId === right.matterId &&
    left.tableId === right.tableId &&
    left.rowDocumentVersionId === right.rowDocumentVersionId &&
    left.criterionId === right.criterionId
  );
}
export function validateAssistanceRun(
  run: TableAssistanceRunStatus,
  target: AssistanceCoordinates,
  runId?: string,
) {
  if (
    !sameAssistanceCell(run, target) ||
    (runId !== undefined && run.id !== runId) ||
    (run.status === 'completed') !== (run.phase === 'validated')
  )
    invalid();
}
export function validateAssistancePreflight(
  preflight: TableAssistancePreflight,
  target: AssistanceTarget,
) {
  if (
    preflight.tableId !== target.tableId ||
    preflight.rowDocumentVersionId !== target.rowDocumentVersionId ||
    preflight.criterionId !== target.criterionId ||
    preflight.expectedCellRevision !== target.cell.revision ||
    new Set(preflight.profiles.map(({ id }) => id)).size !== preflight.profiles.length
  )
    invalid();
}
const bytes = new TextEncoder();
async function textDigest(text: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.encode(text))),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');
}
function boundRow(target: AssistanceTarget): ReviewInputDocument {
  return (
    target.detail.table.inputDocuments.find(
      ({ documentVersionId }) => documentVersionId === target.rowDocumentVersionId,
    ) ?? invalid()
  );
}
export function validateAssistanceValue(value: ReviewTableValue, criterion: ReviewTableCriterion) {
  if (
    value.type !== criterion.answerType ||
    (value.type === 'choice' &&
      (criterion.answerType !== 'choice' || !criterion.choices.includes(value.choice)))
  )
    invalid();
}
export async function validateAssistanceSpans(spans: SourceSpan[], target: AssistanceTarget) {
  const row = boundRow(target);
  if (
    (await textDigest(target.document.extractionVersion.normalizedText)) !==
    row.extractionTextSha256
  )
    invalid();
  if (
    new Set(spans.map(({ id }) => id)).size !== spans.length ||
    new Set(spans.map(({ startByte, endByte }) => `${startByte}:${endByte}`)).size !== spans.length
  )
    invalid();
  await Promise.all(
    spans.map(async (span) => {
      if (
        span.documentVersionId !== row.documentVersionId ||
        span.documentContentSha256 !== row.documentContentSha256 ||
        span.extractionVersionId !== row.extractionVersionId ||
        span.extractionTextSha256 !== row.extractionTextSha256 ||
        span.offsetUnit !== 'utf8-byte' ||
        (await textDigest(span.quote)) !== span.quoteSha256
      )
        invalid();
      characterOffsets(target.document.extractionVersion.normalizedText, span);
    }),
  );
}
export async function validateAssistanceResult(
  result: TableAssistanceResult,
  run: TableAssistanceRunStatus,
  target: AssistanceTarget,
) {
  validateAssistanceRun(run, target, result.runId);
  if (
    run.status !== 'completed' ||
    !sameAssistanceCell(result, target) ||
    result.expectedCellRevision > target.cell.revision
  )
    invalid();
  const { contentSha256, ...content } = result;
  if ((await textDigest(canonical(content))) !== contentSha256) invalid();
  if (result.outcome === 'suggested') validateAssistanceValue(result.value, target.criterion);
  await validateAssistanceSpans(result.spans, target);
}
export async function validateAssistanceSaves(
  history: TableAssistanceSaveHistory,
  target: AssistanceTarget,
) {
  if (
    history.tableId !== target.tableId ||
    history.rowDocumentVersionId !== target.rowDocumentVersionId ||
    history.criterionId !== target.criterionId ||
    new Set(history.saves.map(({ id }) => id)).size !== history.saves.length ||
    new Set(history.saves.map(({ appliedCellRevision }) => appliedCellRevision)).size !==
      history.saves.length
  )
    invalid();
  await Promise.all(
    history.saves.map(async (save) => {
      if (
        !sameAssistanceCell(save, target) ||
        save.appliedCellRevision !== save.sourceCellRevision + 1 ||
        save.answerVersion > save.appliedCellRevision ||
        save.appliedCellRevision > target.cell.revision
      )
        invalid();
      if (
        save.answerVersion === target.cell.answerVersion &&
        (target.cell.answer.state !== 'answered' ||
          !equalJson(target.cell.answer.value, save.value) ||
          target.cell.answer.rationale !== save.rationale ||
          !equalJson(
            target.cell.answer.spanIds,
            save.spans.map(({ id }) => id),
          ))
      )
        invalid();
      validateAssistanceValue(save.value, target.criterion);
      await validateAssistanceSpans(save.spans, target);
    }),
  );
}
export async function validateAssistanceSaveMutation(
  response: TableAssistanceSaveMutation,
  command: Extract<AssistanceCommand, { kind: 'save' }>,
  target: AssistanceTarget,
) {
  const { receipt, provenance: save, table } = response;
  if (
    command.result.outcome !== 'suggested' ||
    command.result.runId !== command.runId ||
    command.result.id !== command.input.resultId ||
    command.result.contentSha256 !== command.input.resultContentSha256 ||
    command.result.expectedCellRevision !== command.input.expectedCellRevision
  )
    invalid();
  validateTable(table, target.matterId, target.tableId, command.detail.table);
  if (
    !sameAssistanceCell(save, command) ||
    receipt.resourceId !== command.tableId ||
    receipt.rowDocumentVersionId !== command.rowDocumentVersionId ||
    receipt.criterionId !== command.criterionId ||
    receipt.operationId !== command.input.operationId ||
    receipt.appliedRevision !== command.input.expectedCellRevision + 1 ||
    save.appliedCellRevision !== receipt.appliedRevision ||
    save.sourceCellRevision !== command.input.expectedCellRevision ||
    save.operationId !== command.input.operationId ||
    save.runId !== command.runId ||
    save.resultId !== command.input.resultId ||
    save.resultContentSha256 !== command.input.resultContentSha256 ||
    save.savedBy !== command.principalId ||
    save.answerVersion !== command.previousAnswerVersion + 1 ||
    !equalJson(save.value, command.input.value) ||
    save.rationale !== command.input.rationale ||
    !equalJson(save.spans, command.result.spans)
  )
    invalid();
  const applied = table.cells.find(
    (cell) =>
      cell.rowDocumentVersionId === command.rowDocumentVersionId &&
      cell.criterionId === command.criterionId,
  );
  if (!applied || applied.revision < save.appliedCellRevision) return invalid();
  if (
    applied.revision === save.appliedCellRevision &&
    (applied.answer.state !== 'answered' ||
      !equalJson(applied.answer.value, save.value) ||
      applied.answer.rationale !== save.rationale ||
      !equalJson(
        applied.answer.spanIds,
        save.spans.map(({ id }) => id),
      ) ||
      applied.answerVersion !== save.answerVersion ||
      applied.decision !== null ||
      applied.locked ||
      applied.updatedBy !== save.savedBy ||
      applied.updatedAt !== save.savedAt)
  )
    invalid();
  await validateAssistanceSpans(save.spans, target);
}
export const assistanceValueText = (value: ReviewTableValue) =>
  value.type === 'text'
    ? value.text
    : value.type === 'boolean'
      ? String(value.boolean)
      : value.type === 'date'
        ? value.date
        : value.choice;
export const assistanceValueLabel = (value: ReviewTableValue) =>
  value.type === 'boolean' ? (value.boolean ? 'Yes' : 'No') : assistanceValueText(value);
export function assistanceDraftValue(
  value: string,
  criterion: ReviewTableCriterion,
): ReviewTableValue {
  if (!value || (criterion.answerType === 'boolean' && !['true', 'false'].includes(value)))
    invalid();
  const typed: ReviewTableValue =
    criterion.answerType === 'text'
      ? { type: 'text', text: value }
      : criterion.answerType === 'boolean'
        ? { type: 'boolean', boolean: value === 'true' }
        : criterion.answerType === 'date'
          ? { type: 'date', date: value }
          : { type: 'choice', choice: value };
  validateAssistanceValue(typed, criterion);
  return typed;
}
export const pendingAssistance = (run: TableAssistanceRunStatus) =>
  run.status === 'queued' || run.status === 'running';
export function assistanceStateName(run: TableAssistanceRunStatus): string {
  if (run.phase === 'unknown') return 'Submission outcome unknown';
  if (run.status === 'completed') return 'Suggestion ready';
  if (run.status === 'cancelled') return 'Cancelled';
  if (run.status === 'failed') return 'Failed';
  if (run.phase === 'response-recorded') return 'Response saved · validating evidence';
  if (run.phase === 'dispatching') return 'Processing request';
  return 'Queued';
}
export function savedAssistanceForAnswer(saves: TableAssistanceSave[], cell: ReviewTableCell) {
  return cell.answer.state === 'answered'
    ? saves.find(({ answerVersion }) => answerVersion === cell.answerVersion)
    : undefined;
}
