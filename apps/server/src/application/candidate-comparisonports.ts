import type {
  CandidateComparison,
  CandidateObservation,
  CreateCandidateObservationInput,
} from '@open-legal-workbench/contracts';
import type { CandidateComparisonSource as CandidateComparisonMaterial } from '../modules/candidate-comparisons/index.js';
export interface CandidateComparisonSource extends CandidateComparisonMaterial {
  readonly sourceFingerprint: string;
  readonly savedComparison?: CandidateComparison;
}

/** Every material read, saved history disclosure and replay requires current full-source authority. */
export interface CandidateComparisonStore {
  source(
    actor: string,
    matter: string,
    review: string,
    run: string,
  ): Promise<CandidateComparisonSource | null>;
  history(
    actor: string,
    matter: string,
    review: string,
    run: string,
    fingerprint: string,
  ): Promise<{
    readonly observations: readonly CandidateObservation[];
    readonly savedComparison?: CandidateComparison;
  } | null>;
  replay(
    actor: string,
    matter: string,
    review: string,
    run: string,
    input: CreateCandidateObservationInput,
  ): Promise<{ readonly record: CandidateObservation | null } | null>;
  record(
    actor: string,
    matter: string,
    review: string,
    run: string,
    fingerprint: string,
    comparison: CandidateComparison,
    input: CreateCandidateObservationInput,
  ): Promise<CandidateObservation | null>;
}
