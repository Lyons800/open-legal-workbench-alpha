import {
  assertContract,
  type ChangeReviewTableCellInput,
  type CreateReviewCriteriaInput,
  type CreateReviewTableInput,
  type CreatePublishedReviewTableInput,
  type ReviewCriteriaDetail,
  type ReviewCriteriaSet,
  type ReviewCriteriaVersion,
  type ReviewInputDocument,
  type ReviewTable,
  type ReviewTableAnswer,
  type ReviewTableCell,
  type ReviewTableCellEvent,
  type ReviewTableCriterion,
  type ReviewTableDetail,
  type ReviseReviewCriteriaInput,
} from '@open-legal-workbench/contracts';

export type ReviewTableErrorCode =
  | 'INVALID_REVIEW_TABLE'
  | 'INVALID_CRITERIA'
  | 'CRITERIA_VERSION_CONFLICT'
  | 'CRITERIA_HISTORY_LIMIT'
  | 'REVISION_CONFLICT'
  | 'CELL_LOCKED'
  | 'CELL_HISTORY_LIMIT'
  | 'ANSWER_VERSION_CONFLICT'
  | 'INVALID_CELL_ANSWER';
export class ReviewTableError extends Error {
  constructor(readonly code: ReviewTableErrorCode) {
    super(code);
    this.name = 'ReviewTableError';
  }
}
export type CanonicalDigest = (canonicalJson: string) => string;
export interface CriteriaCreationContext {
  readonly matterId: string;
  readonly principalId: string;
  readonly createdAt: string;
  /** Exact currently authorized dependencies, derived by the application from sourceDocumentIds. */
  readonly sourceDocuments: readonly ReviewInputDocument[];
  readonly sha256: CanonicalDigest;
}
export interface CriteriaRevisionContext {
  readonly principalId: string;
  readonly createdAt: string;
  readonly sha256: CanonicalDigest;
}
export interface TableCreationContext {
  readonly matterId: string;
  readonly principalId: string;
  readonly createdAt: string;
  readonly inputDocuments: readonly ReviewInputDocument[];
  readonly criteriaVersion: ReviewCriteriaVersion;
  readonly sha256: CanonicalDigest;
}
export interface CellChangeContext {
  readonly principalId: string;
  readonly createdAt: string;
}

/** Stable recursive key ordering; array order is meaningful and exact Unicode is preserved. */
export function canonicalReviewTableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalReviewTableJson).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map(
      (key) =>
        `${JSON.stringify(key)}:${canonicalReviewTableJson((value as Record<string, unknown>)[key])}`,
    )
    .join(',')}}`;
}
function normalizedCriteria(criteria: readonly ReviewTableCriterion[]): ReviewTableCriterion[] {
  const seen = new Set<string>();
  return criteria.map((criterion) => {
    const id = criterion.id.toLowerCase();
    if (seen.has(id)) throw new ReviewTableError('INVALID_CRITERIA');
    seen.add(id);
    if (criterion.answerType === 'choice') {
      const choices = criterion.choices.map((choice) => choice.trim());
      if (new Set(choices).size !== choices.length) throw new ReviewTableError('INVALID_CRITERIA');
      return { ...criterion, id, question: criterion.question.trim(), choices };
    }
    return { ...criterion, id, question: criterion.question.trim() };
  });
}
function normalizedIds(ids: readonly string[]): string[] {
  const result = ids.map((id) => id.toLowerCase());
  if (new Set(result).size !== result.length) throw new ReviewTableError('INVALID_REVIEW_TABLE');
  return result;
}
function validSources(sources: readonly ReviewInputDocument[]): ReviewInputDocument[] {
  const ids = new Set<string>();
  return sources
    .map((source) => {
      assertContract('review-input-document', source);
      if (ids.has(source.documentVersionId.toLowerCase()))
        throw new ReviewTableError('INVALID_REVIEW_TABLE');
      ids.add(source.documentVersionId.toLowerCase());
      return {
        ...source,
        documentVersionId: source.documentVersionId.toLowerCase(),
        extractionVersionId: source.extractionVersionId.toLowerCase(),
      };
    })
    .sort((left, right) => left.documentVersionId.localeCompare(right.documentVersionId));
}
function digest(value: unknown, sha256: CanonicalDigest): string {
  const result = sha256(canonicalReviewTableJson(value));
  if (!/^[a-f0-9]{64}$/.test(result)) throw new ReviewTableError('INVALID_REVIEW_TABLE');
  return result;
}
export function normalizeCreateReviewCriteriaInput(
  input: CreateReviewCriteriaInput,
): CreateReviewCriteriaInput {
  assertContract('create-review-criteria-input', input);
  return {
    ...input,
    setId: input.setId.toLowerCase(),
    operationId: input.operationId.toLowerCase(),
    title: input.title.trim(),
    criteria: normalizedCriteria(input.criteria),
    sourceDocumentIds: normalizedIds(input.sourceDocumentIds).sort(),
  };
}
export function normalizeReviseReviewCriteriaInput(
  input: ReviseReviewCriteriaInput,
): ReviseReviewCriteriaInput {
  assertContract('revise-review-criteria-input', input);
  return {
    ...input,
    operationId: input.operationId.toLowerCase(),
    title: input.title.trim(),
    criteria: normalizedCriteria(input.criteria),
  };
}
export function normalizeCreateReviewTableInput(
  input: CreateReviewTableInput,
): CreateReviewTableInput {
  assertContract('create-review-table-input', input);
  return {
    ...input,
    tableId: input.tableId.toLowerCase(),
    operationId: input.operationId.toLowerCase(),
    criteriaSetId: input.criteriaSetId.toLowerCase(),
    title: input.title.trim(),
    documentIds: normalizedIds(input.documentIds).sort(),
  };
}
/** A saved command freezes both local operation identities and every exact source coordinate. */
export function normalizeCreatePublishedReviewTableInput(
  input: CreatePublishedReviewTableInput,
): CreatePublishedReviewTableInput {
  assertContract('create-published-review-table-input', input);
  const operationId = input.operationId.toLowerCase();
  const adoptionOperationId = input.adoptionOperationId.toLowerCase();
  if (operationId === adoptionOperationId) throw new ReviewTableError('INVALID_REVIEW_TABLE');
  return {
    ...input,
    operationId,
    adoptionOperationId,
    tableId: input.tableId.toLowerCase(),
    criteriaSetId: input.criteriaSetId.toLowerCase(),
    itemId: input.itemId.toLowerCase(),
    title: input.title.trim(),
    inputDocuments: validSources(input.inputDocuments),
  };
}
export function normalizeChangeReviewTableCellInput(
  input: ChangeReviewTableCellInput,
): ChangeReviewTableCellInput {
  assertContract('change-review-table-cell-input', input);
  if (input.kind === 'answer' && input.answer.state === 'answered')
    return {
      ...input,
      operationId: input.operationId.toLowerCase(),
      answer: { ...input.answer, spanIds: normalizedIds(input.answer.spanIds) },
    };
  return { ...input, operationId: input.operationId.toLowerCase() };
}
/** The content digest intentionally excludes authorship/time and binds the full fixed source lineage. */
export function reviewCriteriaVersionDigest(
  version: Omit<ReviewCriteriaVersion, 'sha256'> | ReviewCriteriaVersion,
  sha256: CanonicalDigest,
): string {
  return digest(
    {
      schemaVersion: version.schemaVersion,
      setId: version.setId,
      matterId: version.matterId,
      version: version.version,
      title: version.title,
      instructions: version.instructions,
      provenance: version.provenance,
      criteria: version.criteria,
      sourceDocuments: version.sourceDocuments,
    },
    sha256,
  );
}
/** Validate stored criteria identities and lineage as well as the closed wire shape. */
export function validateReviewCriteriaVersion(
  version: ReviewCriteriaVersion,
  sha256: CanonicalDigest,
): ReviewCriteriaVersion {
  assertContract('review-criteria-version', version);
  if (
    version.title !== version.title.trim() ||
    canonicalReviewTableJson(version.criteria) !==
      canonicalReviewTableJson(normalizedCriteria(version.criteria)) ||
    canonicalReviewTableJson(version.sourceDocuments) !==
      canonicalReviewTableJson(validSources(version.sourceDocuments)) ||
    version.sha256 !== reviewCriteriaVersionDigest(version, sha256)
  )
    throw new ReviewTableError('INVALID_CRITERIA');
  return version;
}
export function validateReviewCriteriaDetail(
  detail: ReviewCriteriaDetail,
  sha256: CanonicalDigest,
): ReviewCriteriaDetail {
  assertContract('review-criteria-detail', detail);
  if (
    detail.versions.length !== detail.set.latestVersion ||
    detail.set.title !== detail.versions.at(-1)?.title
  )
    throw new ReviewTableError('INVALID_CRITERIA');
  let priorTime = Date.parse(detail.set.createdAt);
  detail.versions.forEach((version, index) => {
    validateReviewCriteriaVersion(version, sha256);
    if (
      version.setId !== detail.set.id ||
      version.matterId !== detail.set.matterId ||
      version.version !== index + 1 ||
      canonicalReviewTableJson(version.sourceDocuments) !==
        canonicalReviewTableJson(detail.set.sourceDocuments) ||
      Date.parse(version.createdAt) < priorTime ||
      (index === 0 &&
        (version.createdAt !== detail.set.createdAt || version.createdBy !== detail.set.createdBy))
    )
      throw new ReviewTableError('INVALID_CRITERIA');
    priorTime = Date.parse(version.createdAt);
  });
  return detail;
}
export function createCriteriaSet(
  input: CreateReviewCriteriaInput,
  context: CriteriaCreationContext,
): ReviewCriteriaDetail {
  const request = normalizeCreateReviewCriteriaInput(input);
  const sources = validSources(context.sourceDocuments);
  if (
    canonicalReviewTableJson(sources.map((source) => source.documentVersionId)) !==
    canonicalReviewTableJson(request.sourceDocumentIds)
  )
    throw new ReviewTableError('INVALID_CRITERIA');
  const base = {
    schemaVersion: 1 as const,
    setId: request.setId,
    matterId: context.matterId,
    version: 1,
    title: request.title,
    instructions: request.instructions,
    provenance: request.provenance,
    criteria: request.criteria,
    sourceDocuments: sources,
    createdBy: context.principalId,
    createdAt: context.createdAt,
  };
  const version: ReviewCriteriaVersion = {
    ...base,
    sha256: reviewCriteriaVersionDigest(base, context.sha256),
  };
  const set: ReviewCriteriaSet = {
    schemaVersion: 1,
    id: request.setId,
    matterId: context.matterId,
    title: request.title,
    sourceDocuments: sources,
    latestVersion: 1,
    createdBy: context.principalId,
    createdAt: context.createdAt,
  };
  const result = { set, versions: [version] };
  assertContract('review-criteria-detail', result);
  return result;
}
export function reviseCriteriaSet(
  current: ReviewCriteriaDetail,
  input: ReviseReviewCriteriaInput,
  context: CriteriaRevisionContext,
): ReviewCriteriaDetail {
  validateReviewCriteriaDetail(current, context.sha256);
  const request = normalizeReviseReviewCriteriaInput(input);
  if (current.set.latestVersion !== request.expectedVersion)
    throw new ReviewTableError('CRITERIA_VERSION_CONFLICT');
  if (current.set.latestVersion >= 30) throw new ReviewTableError('CRITERIA_HISTORY_LIMIT');
  const prior = current.versions.at(-1);
  if (
    !prior ||
    prior.version !== current.set.latestVersion ||
    prior.setId !== current.set.id ||
    prior.matterId !== current.set.matterId ||
    canonicalReviewTableJson(prior.sourceDocuments) !==
      canonicalReviewTableJson(current.set.sourceDocuments) ||
    Date.parse(context.createdAt) < Date.parse(prior.createdAt)
  )
    throw new ReviewTableError('INVALID_CRITERIA');
  const base = {
    schemaVersion: 1 as const,
    setId: current.set.id,
    matterId: current.set.matterId,
    version: prior.version + 1,
    title: request.title,
    instructions: request.instructions,
    provenance: request.provenance,
    criteria: request.criteria,
    sourceDocuments: validSources(current.set.sourceDocuments),
    createdBy: context.principalId,
    createdAt: context.createdAt,
  };
  const version: ReviewCriteriaVersion = {
    ...base,
    sha256: reviewCriteriaVersionDigest(base, context.sha256),
  };
  const result = {
    set: { ...current.set, title: request.title, latestVersion: version.version },
    versions: [...current.versions, version],
  };
  assertContract('review-criteria-detail', result);
  return result;
}
export function createReviewTable(
  input: CreateReviewTableInput,
  context: TableCreationContext,
): ReviewTable {
  const request = normalizeCreateReviewTableInput(input);
  const version = context.criteriaVersion;
  validateReviewCriteriaVersion(version, context.sha256);
  const documents = validSources(context.inputDocuments);
  if (
    canonicalReviewTableJson(documents.map((source) => source.documentVersionId)) !==
      canonicalReviewTableJson(request.documentIds) ||
    version.setId !== request.criteriaSetId ||
    version.version !== request.criteriaVersion ||
    version.matterId !== context.matterId ||
    version.sha256 !== reviewCriteriaVersionDigest(version, context.sha256)
  )
    throw new ReviewTableError('INVALID_REVIEW_TABLE');
  const manifest = {
    schemaVersion: 1 as const,
    matterId: context.matterId,
    inputDocuments: documents,
    criteriaSetId: version.setId,
    criteriaVersion: version.version,
    criteriaSha256: version.sha256,
  };
  const table: ReviewTable = {
    id: request.tableId,
    title: request.title,
    ...manifest,
    inputSetSha256: digest(manifest, context.sha256),
    revision: 0,
    createdBy: context.principalId,
    createdAt: context.createdAt,
  };
  assertContract('review-table', table);
  return table;
}
export function emptyReviewTableCells(
  table: ReviewTable,
  criteriaVersion: ReviewCriteriaVersion,
): ReviewTableCell[] {
  assertContract('review-table', table);
  assertContract('review-criteria-version', criteriaVersion);
  if (
    table.criteriaSetId !== criteriaVersion.setId ||
    table.criteriaVersion !== criteriaVersion.version ||
    table.criteriaSha256 !== criteriaVersion.sha256 ||
    table.matterId !== criteriaVersion.matterId
  )
    throw new ReviewTableError('INVALID_REVIEW_TABLE');
  return table.inputDocuments.flatMap((source) =>
    criteriaVersion.criteria.map((criterion) => ({
      rowDocumentVersionId: source.documentVersionId,
      criterionId: criterion.id,
      revision: 0,
      answerVersion: 0,
      answer: { state: 'unanswered' as const },
      decision: null,
      locked: false,
      updatedBy: null,
      updatedAt: null,
    })),
  );
}
function validateAnswer(answer: ReviewTableAnswer, criterion: ReviewTableCriterion): void {
  if (answer.state !== 'answered') return;
  if (
    answer.value.type !== criterion.answerType ||
    (answer.value.type === 'choice' &&
      (criterion.answerType !== 'choice' || !criterion.choices.includes(answer.value.choice)))
  )
    throw new ReviewTableError('INVALID_CELL_ANSWER');
}
/** Semantic validation for both saved snapshots and commands; no policy decision is implied. */
export function validateReviewTableCell(
  current: ReviewTableCell,
  criterion: ReviewTableCriterion,
): ReviewTableCell {
  assertContract('review-table-cell', current);
  assertContract('review-table-criterion', criterion);
  if (
    current.criterionId !== criterion.id ||
    current.answerVersion > current.revision ||
    (current.answer.state !== 'unanswered' && current.answerVersion === 0) ||
    (current.decision !== null &&
      (current.answer.state === 'unanswered' ||
        current.decision.answerVersion !== current.answerVersion ||
        current.updatedAt === null ||
        Date.parse(current.decision.createdAt) > Date.parse(current.updatedAt))) ||
    (current.revision === 0 &&
      (current.answerVersion !== 0 ||
        current.answer.state !== 'unanswered' ||
        current.locked ||
        current.updatedAt !== null ||
        current.updatedBy !== null)) ||
    (current.revision > 0 && (current.updatedAt === null || current.updatedBy === null))
  )
    throw new ReviewTableError('INVALID_REVIEW_TABLE');
  validateAnswer(current.answer, criterion);
  return current;
}
export function validateReviewTableDetail(
  detail: ReviewTableDetail,
  sha256: CanonicalDigest,
): ReviewTableDetail {
  assertContract('review-table-detail', detail);
  const { table, criteriaVersion, cells } = detail;
  validateReviewCriteriaVersion(criteriaVersion, sha256);
  const manifest = {
    schemaVersion: table.schemaVersion,
    matterId: table.matterId,
    inputDocuments: table.inputDocuments,
    criteriaSetId: table.criteriaSetId,
    criteriaVersion: table.criteriaVersion,
    criteriaSha256: table.criteriaSha256,
  };
  if (
    table.title !== table.title.trim() ||
    table.criteriaSetId !== criteriaVersion.setId ||
    table.criteriaVersion !== criteriaVersion.version ||
    table.criteriaSha256 !== criteriaVersion.sha256 ||
    table.matterId !== criteriaVersion.matterId ||
    canonicalReviewTableJson(table.inputDocuments) !==
      canonicalReviewTableJson(validSources(table.inputDocuments)) ||
    table.inputSetSha256 !== digest(manifest, sha256) ||
    Date.parse(table.createdAt) < Date.parse(criteriaVersion.createdAt) ||
    cells.length !== table.inputDocuments.length * criteriaVersion.criteria.length
  )
    throw new ReviewTableError('INVALID_REVIEW_TABLE');
  const rows = new Set(table.inputDocuments.map((row) => row.documentVersionId));
  const keys = new Set<string>();
  let revisions = 0;
  for (const cell of cells) {
    const criterion = criteriaVersion.criteria.find((question) => question.id === cell.criterionId);
    const key = `${cell.rowDocumentVersionId}:${cell.criterionId}`;
    if (
      !criterion ||
      !rows.has(cell.rowDocumentVersionId) ||
      keys.has(key) ||
      (cell.updatedAt !== null && Date.parse(cell.updatedAt) < Date.parse(table.createdAt))
    )
      throw new ReviewTableError('INVALID_REVIEW_TABLE');
    keys.add(key);
    revisions += cell.revision;
    validateReviewTableCell(cell, criterion);
  }
  if (revisions !== table.revision) throw new ReviewTableError('INVALID_REVIEW_TABLE');
  return detail;
}
/** SourceSpan resolution and all source policy checks are application obligations before this call. */
export function changeReviewTableCell(
  current: ReviewTableCell,
  criterion: ReviewTableCriterion,
  input: ChangeReviewTableCellInput,
  context: CellChangeContext,
): ReviewTableCell {
  validateReviewTableCell(current, criterion);
  const request = normalizeChangeReviewTableCellInput(input);
  if (current.updatedAt !== null && Date.parse(context.createdAt) < Date.parse(current.updatedAt))
    throw new ReviewTableError('INVALID_REVIEW_TABLE');
  if (current.revision !== request.expectedRevision)
    throw new ReviewTableError('REVISION_CONFLICT');
  if (current.revision >= 100) throw new ReviewTableError('CELL_HISTORY_LIMIT');
  if (current.locked && request.kind !== 'lock') throw new ReviewTableError('CELL_LOCKED');
  let next: ReviewTableCell = {
    ...current,
    revision: current.revision + 1,
    updatedBy: context.principalId,
    updatedAt: context.createdAt,
  };
  if (request.kind === 'answer') {
    validateAnswer(request.answer, criterion);
    next = {
      ...next,
      answerVersion: current.answerVersion + 1,
      answer: structuredClone(request.answer),
      decision: null,
    };
  } else if (request.kind === 'clear') {
    next = {
      ...next,
      answerVersion: current.answerVersion + 1,
      answer: { state: 'unanswered' },
      decision: null,
    };
  } else if (request.kind === 'decision') {
    if (
      current.answer.state === 'unanswered' ||
      current.answerVersion !== request.expectedAnswerVersion
    )
      throw new ReviewTableError('ANSWER_VERSION_CONFLICT');
    next = {
      ...next,
      decision: {
        answerVersion: current.answerVersion,
        disposition: request.disposition,
        note: request.note,
        createdBy: context.principalId,
        createdAt: context.createdAt,
      },
    };
  } else {
    next = { ...next, locked: request.locked };
  }
  assertContract('review-table-cell', next);
  return next;
}
export function createReviewTableCellEvent(
  tableId: string,
  eventId: string,
  kind: ChangeReviewTableCellInput['kind'],
  cell: ReviewTableCell,
  context: CellChangeContext,
): ReviewTableCellEvent {
  const event: ReviewTableCellEvent = {
    schemaVersion: 1,
    id: eventId,
    tableId,
    kind,
    cell: structuredClone(cell),
    createdBy: context.principalId,
    createdAt: context.createdAt,
  };
  assertContract('review-table-cell-event', event);
  if (
    cell.updatedBy !== context.principalId ||
    cell.updatedAt !== context.createdAt ||
    cell.revision === 0
  )
    throw new ReviewTableError('INVALID_REVIEW_TABLE');
  return event;
}
