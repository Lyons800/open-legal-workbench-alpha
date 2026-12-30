import type {
  ChangeReviewTableCellInput,
  CreateReviewCriteriaInput,
  CreateReviewTableInput,
  CreatePublishedReviewTableInput,
  PublishedReviewTableMutation,
  ReviewTableInputList,
  ReviseReviewCriteriaInput,
  ReviewCriteriaDetail,
  ReviewCriteriaList,
  ReviewCriteriaMutation,
  ReviewTableCellHistory,
  ReviewTableDetail,
  ReviewTableList,
  ReviewTableMutation,
  LibraryCriteriaList,
  LibraryCriteriaResponse,
} from '@open-legal-workbench/contracts';

export class ReviewTableConflict extends Error {
  constructor(readonly code: 'TABLE_OPERATION_CONFLICT' | 'CRITERIA_EXISTS' | 'TABLE_EXISTS') {
    super(code);
    this.name = 'ReviewTableConflict';
  }
}
/** A policy change invalidated the bounded read snapshot; no partial content may escape. */
export class LibraryReadUnavailable extends Error {
  constructor() {
    super('Library read unavailable');
    this.name = 'LibraryReadUnavailable';
  }
}
/** Adapters own current complete source authority and atomic state/history/receipt/outbox changes. */
export interface ReviewTableStore {
  listInputs(actor: string, matter: string): Promise<ReviewTableInputList | null>;
  createPublishedTable(
    actor: string,
    matter: string,
    input: CreatePublishedReviewTableInput,
  ): Promise<PublishedReviewTableMutation | null>;
  listLibraryCriteria(actor: string): Promise<LibraryCriteriaList | null>;
  getLibraryCriteria(actor: string, id: string): Promise<LibraryCriteriaResponse | null>;
  listCriteria(actor: string, matter: string): Promise<ReviewCriteriaList | null>;
  getCriteria(actor: string, matter: string, id: string): Promise<ReviewCriteriaDetail | null>;
  createCriteria(
    actor: string,
    matter: string,
    input: CreateReviewCriteriaInput,
  ): Promise<ReviewCriteriaMutation | null>;
  reviseCriteria(
    actor: string,
    matter: string,
    id: string,
    input: ReviseReviewCriteriaInput,
  ): Promise<ReviewCriteriaMutation | null>;
  listTables(actor: string, matter: string): Promise<ReviewTableList | null>;
  getTable(actor: string, matter: string, id: string): Promise<ReviewTableDetail | null>;
  createTable(
    actor: string,
    matter: string,
    input: CreateReviewTableInput,
  ): Promise<ReviewTableMutation | null>;
  changeCell(
    actor: string,
    matter: string,
    id: string,
    row: string,
    criterion: string,
    input: ChangeReviewTableCellInput,
  ): Promise<ReviewTableMutation | null>;
  cellHistory(
    actor: string,
    matter: string,
    id: string,
    row: string,
    criterion: string,
  ): Promise<ReviewTableCellHistory | null>;
}
