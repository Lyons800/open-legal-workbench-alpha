import type {
  ReviewTableDetail,
  ReviewCriteriaDetail,
  ReviewTable,
  ReviewCriteriaSet,
  ReviewTableCell,
  ReviewTableCriterion,
  ReviewTableAnswer,
  ReviewInputDocument,
  DocumentDetail,
  SourceSpan,
  CreateReviewCriteriaInput,
  ReviseReviewCriteriaInput,
  CreateReviewTableInput,
  ChangeReviewTableCellInput,
  ReviewCriteriaMutation,
  ReviewTableMutation,
} from '@open-legal-workbench/contracts';

export type TableCommand =
  | { kind: 'criteria-create'; input: CreateReviewCriteriaInput }
  | { kind: 'criteria-revise'; setId: string; input: ReviseReviewCriteriaInput }
  | { kind: 'table-create'; criteriaSha256: string; input: CreateReviewTableInput }
  | {
      kind: 'cell';
      tableId: string;
      inputSetSha256: string;
      rowId: string;
      criterionId: string;
      input: ChangeReviewTableCellInput;
    };
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}
export const equalJson = (left: unknown, right: unknown) => canonical(left) === canonical(right);
export const sameSources = (a: ReviewInputDocument[], b: ReviewInputDocument[]) => equalJson(a, b);
const invalid = () => {
  throw new Error(
    'The review table response could not be verified. Refresh to check current access.',
  );
};
export function validateCriteria(
  detail: ReviewCriteriaDetail,
  matterId: string,
  setId?: string,
  expected?: ReviewCriteriaSet,
) {
  if (
    detail.set.matterId !== matterId ||
    (setId && detail.set.id !== setId) ||
    detail.versions.length !== detail.set.latestVersion ||
    (expected &&
      (!sameSources(detail.set.sourceDocuments, expected.sourceDocuments) ||
        detail.set.createdAt !== expected.createdAt ||
        detail.set.createdBy !== expected.createdBy ||
        detail.set.latestVersion < expected.latestVersion))
  )
    invalid();
  detail.versions.forEach((version, index) => {
    if (
      version.matterId !== matterId ||
      version.setId !== detail.set.id ||
      version.version !== index + 1 ||
      !sameSources(version.sourceDocuments, detail.set.sourceDocuments) ||
      new Set(version.criteria.map((item) => item.id)).size !== version.criteria.length
    )
      invalid();
  });
}
export function validateCell(cell: ReviewTableCell, criterion: ReviewTableCriterion) {
  if (
    cell.criterionId !== criterion.id ||
    cell.answerVersion > cell.revision ||
    (cell.answer.state !== 'unanswered' && cell.answerVersion === 0) ||
    (cell.answer.state === 'answered' &&
      (cell.answer.value.type !== criterion.answerType ||
        (cell.answer.value.type === 'choice' &&
          (criterion.answerType !== 'choice' ||
            !criterion.choices.includes(cell.answer.value.choice))))) ||
    (cell.decision &&
      (cell.answer.state === 'unanswered' ||
        cell.decision.answerVersion !== cell.answerVersion ||
        cell.updatedAt === null ||
        Date.parse(cell.decision.createdAt) > Date.parse(cell.updatedAt))) ||
    (cell.revision === 0 &&
      (cell.answerVersion !== 0 ||
        cell.answer.state !== 'unanswered' ||
        cell.locked ||
        cell.updatedAt !== null ||
        cell.updatedBy !== null)) ||
    (cell.revision > 0 && (cell.updatedAt === null || cell.updatedBy === null))
  )
    invalid();
}
export function validateTable(
  detail: ReviewTableDetail,
  matterId: string,
  tableId?: string,
  expected?: ReviewTable,
) {
  const { table, criteriaVersion, cells } = detail;
  if (
    new Set(table.inputDocuments.map((row) => row.documentVersionId)).size !==
      table.inputDocuments.length ||
    new Set(criteriaVersion.criteria.map((item) => item.id)).size !==
      criteriaVersion.criteria.length ||
    table.revision !== cells.reduce((sum, cell) => sum + cell.revision, 0) ||
    table.matterId !== matterId ||
    (tableId && table.id !== tableId) ||
    criteriaVersion.matterId !== matterId ||
    criteriaVersion.setId !== table.criteriaSetId ||
    criteriaVersion.version !== table.criteriaVersion ||
    criteriaVersion.sha256 !== table.criteriaSha256 ||
    (expected &&
      (table.inputSetSha256 !== expected.inputSetSha256 ||
        table.criteriaSha256 !== expected.criteriaSha256 ||
        !sameSources(table.inputDocuments, expected.inputDocuments) ||
        table.criteriaSetId !== expected.criteriaSetId ||
        table.criteriaVersion !== expected.criteriaVersion ||
        table.createdAt !== expected.createdAt ||
        table.createdBy !== expected.createdBy ||
        table.title !== expected.title ||
        table.revision < expected.revision))
  )
    invalid();
  const keys = new Set<string>();
  for (const cell of cells) {
    const key = `${cell.rowDocumentVersionId}:${cell.criterionId}`;
    if (
      keys.has(key) ||
      !table.inputDocuments.some((row) => row.documentVersionId === cell.rowDocumentVersionId) ||
      !criteriaVersion.criteria.some((item) => item.id === cell.criterionId) ||
      (cell.decision && cell.decision.answerVersion !== cell.answerVersion)
    )
      invalid();
    validateCell(
      cell,
      criteriaVersion.criteria.find((item) => item.id === cell.criterionId)!,
    );
    keys.add(key);
  }
  if (keys.size !== table.inputDocuments.length * criteriaVersion.criteria.length) invalid();
}
export function validateSource(
  document: DocumentDetail,
  binding: ReviewInputDocument,
  matterId: string,
) {
  if (
    document.matterId !== matterId ||
    document.documentVersion.matterId !== matterId ||
    document.extractionVersion.documentVersionId !== binding.documentVersionId ||
    document.extractionVersion.documentContentSha256 !== binding.documentContentSha256 ||
    document.id !== binding.documentVersionId ||
    document.documentVersion.id !== binding.documentVersionId ||
    document.documentVersion.contentSha256 !== binding.documentContentSha256 ||
    document.extractionVersion.id !== binding.extractionVersionId ||
    document.extractionVersion.textSha256 !== binding.extractionTextSha256
  )
    invalid();
}
export const exactSpans = (spans: SourceSpan[], row: ReviewInputDocument) =>
  spans.filter(
    (span) =>
      span.documentVersionId === row.documentVersionId &&
      span.documentContentSha256 === row.documentContentSha256 &&
      span.extractionVersionId === row.extractionVersionId &&
      span.extractionTextSha256 === row.extractionTextSha256,
  );
export function validateMutation(
  result: ReviewCriteriaMutation | ReviewTableMutation,
  command: TableCommand,
  matterId: string,
) {
  if (result.receipt.operationId !== command.input.operationId) invalid();
  if (command.kind === 'criteria-create' || command.kind === 'criteria-revise') {
    if (!('criteria' in result)) return invalid();
    const id = command.kind === 'criteria-create' ? command.input.setId : command.setId;
    const version = command.kind === 'criteria-create' ? 1 : command.input.expectedVersion + 1;
    validateCriteria(result.criteria, matterId, id);
    if (
      result.receipt.kind !== 'criteria' ||
      result.receipt.resourceId !== id ||
      result.receipt.appliedRevision !== version ||
      result.criteria.set.latestVersion < version
    )
      invalid();
    if (
      command.kind === 'criteria-create' &&
      JSON.stringify(result.criteria.set.sourceDocuments.map((row) => row.documentVersionId)) !==
        JSON.stringify([...command.input.sourceDocumentIds].sort())
    )
      invalid();
    const applied = result.criteria.versions.find((item) => item.version === version);
    if (
      !applied ||
      applied.title !== command.input.title ||
      applied.instructions !== command.input.instructions ||
      applied.provenance !== command.input.provenance ||
      !equalJson(applied.criteria, command.input.criteria)
    )
      invalid();
  } else {
    if (!('table' in result)) return invalid();
    const id = command.kind === 'table-create' ? command.input.tableId : command.tableId;
    validateTable(result.table, matterId, id);
    if (result.receipt.resourceId !== id) invalid();
    if (command.kind === 'table-create') {
      if (
        result.receipt.kind !== 'table' ||
        result.receipt.appliedRevision !== 0 ||
        result.table.table.title !== command.input.title ||
        result.table.table.criteriaSetId !== command.input.criteriaSetId ||
        result.table.table.criteriaVersion !== command.input.criteriaVersion ||
        result.table.table.criteriaSha256 !== command.criteriaSha256 ||
        JSON.stringify(result.table.table.inputDocuments.map((row) => row.documentVersionId)) !==
          JSON.stringify([...command.input.documentIds].sort())
      )
        invalid();
    } else {
      const receipt = result.receipt;
      const cell = result.table.cells.find(
        (item) =>
          item.rowDocumentVersionId === command.rowId && item.criterionId === command.criterionId,
      );
      if (
        receipt.kind !== 'cell' ||
        receipt.rowDocumentVersionId !== command.rowId ||
        receipt.criterionId !== command.criterionId ||
        receipt.appliedRevision !== command.input.expectedRevision + 1 ||
        !cell ||
        cell.revision < receipt.appliedRevision ||
        result.table.table.inputSetSha256 !== command.inputSetSha256
      )
        invalid();
      if (cell && cell.revision === receipt.appliedRevision) {
        const change = command.input;
        if (
          (change.kind === 'answer' && !equalJson(cell.answer, change.answer)) ||
          (change.kind === 'clear' && cell.answer.state !== 'unanswered') ||
          (change.kind === 'lock' && cell.locked !== change.locked) ||
          (change.kind === 'decision' &&
            (!cell.decision ||
              cell.decision.answerVersion !== change.expectedAnswerVersion ||
              cell.decision.disposition !== change.disposition ||
              cell.decision.note !== change.note))
        )
          invalid();
      }
    }
  }
}
export const cellKey = (cell: Pick<ReviewTableCell, 'rowDocumentVersionId' | 'criterionId'>) =>
  `${cell.rowDocumentVersionId}:${cell.criterionId}`;
export function answerLabel(answer: ReviewTableAnswer): string {
  if (answer.state === 'unanswered') return 'Unanswered';
  if (answer.state === 'not-found') return 'Not found';
  if (answer.state === 'interpretation') return 'Interpretation';
  const value = answer.value;
  return value.type === 'text'
    ? value.text
    : value.type === 'boolean'
      ? value.boolean
        ? 'Yes'
        : 'No'
      : value.type === 'date'
        ? value.date
        : value.choice;
}
