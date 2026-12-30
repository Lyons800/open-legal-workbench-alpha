import {
  assertContract,
  type CreateCandidateObservationInput,
} from '@open-legal-workbench/contracts';
import type { CandidateComparisonStore } from './candidate-comparisonports.js';
import {
  buildCandidateComparison,
  type CandidateComparisonExtraction,
} from '../modules/candidate-comparisons/index.js';
import { ApplicationError } from './workbench.js';
const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
const extractionUnavailable = () =>
  new ApplicationError(
    'CANDIDATE_COMPARISON_UNAVAILABLE',
    503,
    'Candidate comparison is unavailable.',
  );

/** Independent document extraction occurs outside transactions, followed by fresh authorization. */
export class CandidateComparisons {
  constructor(
    private readonly dependencies: {
      readonly store: CandidateComparisonStore;
      readonly extract: (
        bytes: Uint8Array,
        sha256: string,
        byteLength: number,
      ) => Promise<CandidateComparisonExtraction>;
      readonly sha256: (bytes: Uint8Array) => string;
    },
  ) {}
  private async compare(actor: string, matter: string, review: string, run: string) {
    const args = [actor, matter, review, run] as const;
    const before = await this.dependencies.store.source(...args);
    if (!before) throw unavailable();
    let extracted: CandidateComparisonExtraction | undefined;
    try {
      if (!before.savedComparison)
        extracted = await this.dependencies.extract(
          new Uint8Array(before.finalBytes),
          before.inspection.finalSha256,
          before.inspection.finalByteLength,
        );
    } catch {
      /* Reauthorize even a parser failure before disclosing its safe status. */
    }
    const after = await this.dependencies.store.source(...args);
    if (!after) throw unavailable();
    if (before.sourceFingerprint !== after.sourceFingerprint) throw extractionUnavailable();
    if (after.savedComparison) return { source: after, comparison: after.savedComparison };
    if (!extracted) throw extractionUnavailable();
    try {
      return {
        source: after,
        comparison: buildCandidateComparison(after, extracted, this.dependencies.sha256),
      };
    } catch {
      throw extractionUnavailable();
    }
  }
  async workspace(actor: string, matter: string, review: string, run: string) {
    const { source, comparison } = await this.compare(actor, matter, review, run);
    const history = await this.dependencies.store.history(
      actor,
      matter,
      review,
      run,
      source.sourceFingerprint,
    );
    if (!history) throw unavailable();
    return {
      workspace: {
        comparison: history.savedComparison ?? comparison,
        observations: history.observations,
      },
    };
  }
  async submit(
    actor: string,
    matter: string,
    review: string,
    run: string,
    input: CreateCandidateObservationInput,
  ) {
    assertContract('create-candidate-observation-input', input);
    const request = structuredClone(input);
    const replay = await this.dependencies.store.replay(actor, matter, review, run, request);
    if (!replay) throw unavailable();
    if (replay.record) return { record: replay.record };
    const { source, comparison } = await this.compare(actor, matter, review, run);
    const record = await this.dependencies.store.record(
      actor,
      matter,
      review,
      run,
      source.sourceFingerprint,
      comparison,
      request,
    );
    if (!record) throw unavailable();
    return { record };
  }
}
