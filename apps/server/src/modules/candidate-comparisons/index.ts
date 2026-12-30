export {
  buildCandidateComparison,
  validateCandidateComparison,
  createCandidateObservation,
  validateCandidateObservation,
  candidateObservationSubmissionSha256,
  candidateComparisonConfigurationSha256,
  CandidateComparisonError,
  CANDIDATE_COMPARISON_MAX_TEXT_BYTES,
  CANDIDATE_COMPARISON_EXTRACTOR_ID,
  CANDIDATE_COMPARISON_EXTRACTOR_VERSION,
} from './domain.js';
export type { CandidateComparisonSource, CandidateComparisonExtraction } from './domain.js';
