export {
  SOURCE_SEARCH_PROFILE,
  SOURCE_SEARCH_MAX_BYTES,
  SOURCE_SEARCH_PASSAGE_BYTES,
  SOURCE_SEARCH_OVERLAP_BYTES,
  SOURCE_SEARCH_LIMIT,
  SourceSearchValidationError,
  SourceSearchProjectionError,
  validateSourceSearchQuery,
  planSourceSearchPassages,
  resolveSourceSearchPassage,
} from './domain.js';
export type { SearchPassage } from './domain.js';
