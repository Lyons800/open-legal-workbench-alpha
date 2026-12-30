import type {
  ProcessingAuthorizationDecision,
  ProcessingProfileIdentity,
} from '../modules/processing/index.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';

export interface ProcessingPermissionStore {
  assessReview(
    principalId: string,
    matterId: string,
    reviewId: string,
    profile: ProcessingProfileIdentity,
  ): Promise<ProcessingAuthorizationDecision>;
}

export type ReviewProcessingDecision =
  | ProcessingAuthorizationDecision
  | { readonly allowed: false; readonly reason: 'processor-unavailable' };

/** A point-in-time preflight, never a reusable dispatch or publication capability. */
export class ProcessingPermissions {
  constructor(
    private readonly dependencies: {
      readonly store: ProcessingPermissionStore;
      /** Only the validated operator catalog belongs here, never request-supplied profiles. */
      readonly profiles: readonly ConfiguredProcessor[];
    },
  ) {}

  async checkReview(
    principalId: string,
    matterId: string,
    reviewId: string,
    profileId: string,
  ): Promise<ReviewProcessingDecision> {
    const profile = this.dependencies.profiles.find((item) => item.id === profileId);
    if (!profile) return { allowed: false, reason: 'processor-unavailable' };
    return this.dependencies.store.assessReview(principalId, matterId, reviewId, {
      profileId: profile.id,
      configurationSha256: profile.configurationSha256,
    });
  }
}
