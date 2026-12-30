import type {
  ChangeReviewTableCellInput,
  CreateReviewCriteriaInput,
  CreateReviewTableInput,
  CreatePublishedReviewTableInput,
  ReviseReviewCriteriaInput,
} from '@open-legal-workbench/contracts';
import { LibraryReadUnavailable, type ReviewTableStore } from './review-tableports.js';
import { ApplicationError } from './workbench.js';
const required = <T>(result: T | null): T => {
  if (result === null)
    throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
  return result;
};
async function libraryRead<T>(read: Promise<T | null>): Promise<T> {
  try {
    return required(await read);
  } catch (error) {
    if (error instanceof LibraryReadUnavailable)
      throw new ApplicationError(
        'UNAVAILABLE',
        503,
        'The Library is temporarily unavailable. Refresh to check current access.',
      );
    throw error;
  }
}
export class ReviewTables {
  constructor(private readonly dependencies: { readonly store: ReviewTableStore }) {}
  async listInputs(actor: string, matter: string) {
    return libraryRead(this.dependencies.store.listInputs(actor, matter));
  }
  async createPublishedTable(
    actor: string,
    matter: string,
    input: CreatePublishedReviewTableInput,
  ) {
    return required(await this.dependencies.store.createPublishedTable(actor, matter, input));
  }
  async listLibraryCriteria(actor: string) {
    return libraryRead(this.dependencies.store.listLibraryCriteria(actor));
  }
  async getLibraryCriteria(actor: string, id: string) {
    return libraryRead(this.dependencies.store.getLibraryCriteria(actor, id));
  }
  async listCriteria(actor: string, matter: string) {
    return required(await this.dependencies.store.listCriteria(actor, matter));
  }
  async getCriteria(actor: string, matter: string, id: string) {
    return { criteria: required(await this.dependencies.store.getCriteria(actor, matter, id)) };
  }
  async createCriteria(actor: string, matter: string, input: CreateReviewCriteriaInput) {
    return required(await this.dependencies.store.createCriteria(actor, matter, input));
  }
  async reviseCriteria(
    actor: string,
    matter: string,
    id: string,
    input: ReviseReviewCriteriaInput,
  ) {
    return required(await this.dependencies.store.reviseCriteria(actor, matter, id, input));
  }
  async listTables(actor: string, matter: string) {
    return required(await this.dependencies.store.listTables(actor, matter));
  }
  async getTable(actor: string, matter: string, id: string) {
    return { table: required(await this.dependencies.store.getTable(actor, matter, id)) };
  }
  async createTable(actor: string, matter: string, input: CreateReviewTableInput) {
    return required(await this.dependencies.store.createTable(actor, matter, input));
  }
  async changeCell(
    actor: string,
    matter: string,
    id: string,
    row: string,
    criterion: string,
    input: ChangeReviewTableCellInput,
  ) {
    return required(
      await this.dependencies.store.changeCell(actor, matter, id, row, criterion, input),
    );
  }
  async cellHistory(actor: string, matter: string, id: string, row: string, criterion: string) {
    return required(await this.dependencies.store.cellHistory(actor, matter, id, row, criterion));
  }
}
