import type {
  AssessmentPromotion,
  AssessmentPublishedResultSummary,
  AssessmentRunRequestSummary,
} from '@open-legal-workbench/contracts';
import type {
  ProcessingAuthorizationDecision,
  ProcessingProfileIdentity,
} from '../modules/processing/index.js';

export interface AssessmentWorkspaceSnapshot {
  readonly reviewId: string;
  readonly inputSetSha256: string;
  readonly supportedInputSet: boolean;
  readonly processing: readonly {
    readonly profileId: string;
    readonly configurationSha256: string;
    readonly decision: ProcessingAuthorizationDecision;
  }[];
  readonly results: readonly AssessmentPublishedResultSummary[];
  readonly resultsTruncated: boolean;
  readonly promotions: readonly AssessmentPromotion[];
}

/** Every read reauthorizes the complete case. These snapshots confer no reusable authority. */
export interface AssessmentWorkspaceStore {
  workspace(
    principalId: string,
    matterId: string,
    reviewId: string,
    profiles: readonly ProcessingProfileIdentity[],
  ): Promise<AssessmentWorkspaceSnapshot | null>;
  requestSummary(
    principalId: string,
    matterId: string,
    reviewId: string,
    runId: string,
  ): Promise<AssessmentRunRequestSummary | null>;
}
