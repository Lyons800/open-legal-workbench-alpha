import type { SourceSearchInput } from '@open-legal-workbench/contracts';
import {
  SourceSearchValidationError,
  validateSourceSearchQuery,
} from '../modules/source-search/index.js';
import { SourceSearchUnavailable, type SourceSearchStore } from './source-searchports.js';
import { ApplicationError } from './workbench.js';
export class SourceSearch {
  constructor(private readonly dependencies: { readonly store: SourceSearchStore }) {}
  async search(actor: string, matter: string, input: SourceSearchInput) {
    try {
      validateSourceSearchQuery(input.query);
      const result = await this.dependencies.store.search(actor, matter, input);
      if (!result)
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return result;
    } catch (error) {
      if (error instanceof SourceSearchValidationError)
        throw new ApplicationError('SOURCE_SEARCH_INVALID_QUERY', 400, error.message);
      if (error instanceof SourceSearchUnavailable)
        throw new ApplicationError(
          'SOURCE_SEARCH_UNAVAILABLE',
          503,
          'Source search is temporarily unavailable. Refresh to check current access.',
        );
      throw error;
    }
  }
  async rebuildNext() {
    return this.dependencies.store.rebuildNext();
  }
}
