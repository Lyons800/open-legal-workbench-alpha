import type { ReviewTableCell } from '@open-legal-workbench/contracts';
export type CellDraft = {
  basis: 'answered' | 'not-found' | 'interpretation';
  value: string;
  rationale: string;
  spanIds: string[];
  disposition: 'accepted' | 'rejected' | 'needs-review';
  note: string;
};
export type CellDraftIdentity = {
  identityKey: string;
  matterId: string;
  tableId: string;
  inputSetSha256: string;
  rowDocumentVersionId: string;
  criterionId: string;
  revision: number;
};
export type BoundCellDraft = { identity: CellDraftIdentity; draft: CellDraft };
export function sameCellDraftIdentity(left: CellDraftIdentity, right: CellDraftIdentity) {
  return (
    left.identityKey === right.identityKey &&
    left.matterId === right.matterId &&
    left.tableId === right.tableId &&
    left.inputSetSha256 === right.inputSetSha256 &&
    left.rowDocumentVersionId === right.rowDocumentVersionId &&
    left.criterionId === right.criterionId &&
    left.revision === right.revision
  );
}
export function cellDraft(cell: ReviewTableCell): CellDraft {
  const value = cell.answer.state === 'answered' ? cell.answer.value : null;
  return {
    basis: cell.answer.state === 'unanswered' ? 'answered' : cell.answer.state,
    value: value
      ? value.type === 'text'
        ? value.text
        : value.type === 'boolean'
          ? String(value.boolean)
          : value.type === 'date'
            ? value.date
            : value.choice
      : '',
    rationale: cell.answer.state === 'unanswered' ? '' : cell.answer.rationale,
    spanIds: cell.answer.state === 'answered' ? [...cell.answer.spanIds] : [],
    disposition: cell.decision?.disposition ?? 'needs-review',
    note: '',
  };
}
export function answerDraftChanged(draft: CellDraft, cell: ReviewTableCell) {
  const saved = cellDraft(cell);
  if (draft.basis !== saved.basis || draft.rationale !== saved.rationale) return true;
  return (
    draft.basis === 'answered' &&
    (draft.value !== saved.value ||
      draft.spanIds.length !== saved.spanIds.length ||
      draft.spanIds.some((id, index) => id !== saved.spanIds[index]))
  );
}
