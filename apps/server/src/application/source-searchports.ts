import type { SourceSearchInput, SourceSearchResponse } from '@open-legal-workbench/contracts';
export class SourceSearchUnavailable extends Error {}
export interface SourceSearchStore {
  search(
    principalId: string,
    matterId: string,
    input: SourceSearchInput,
  ): Promise<SourceSearchResponse | null>;
  /** One bounded, idempotent publication; pending sources include existing extraction backfill. */
  rebuildNext(): Promise<boolean>;
}
