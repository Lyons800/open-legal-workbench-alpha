import type { ProposalBindingSnapshot } from './proposal-bindingports.js';
import type {
  PrepareCandidateInput,
  CandidateStatus,
  CandidateFailureCode,
  CandidateInspection,
} from '@open-legal-workbench/contracts';
export type {
  PrepareCandidateInput,
  CandidateStatus,
  CandidateFailureCode,
  CandidateInspection,
} from '@open-legal-workbench/contracts';

/** Operator-selected, immutable configuration; directories are never client input or manifest data. */
export interface CandidateProfile {
  readonly id: string;
  readonly configurationSha256: string;
  readonly candidateBundleDirectory: string;
  readonly candidateManifestSha256: string;
  readonly readonlyBundleDirectory: string;
  readonly readonlyManifestSha256: string;
  readonly validatorSourceSha256: string;
}
export interface CandidateManifest {
  readonly schemaVersion: 1;
  readonly request: PrepareCandidateInput;
  readonly principalId: string;
  readonly matterId: string;
  readonly reviewId: string;
  readonly profile: {
    readonly id: string;
    readonly configurationSha256: string;
    readonly candidateManifestSha256: string;
    readonly readonlyManifestSha256: string;
    readonly validatorSourceSha256: string;
  };
  readonly proposalVersionId: string;
  readonly spanId: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly selectedTextSha256: string;
}
export interface CandidateLease {
  readonly runId: string;
  readonly workerId: string;
  readonly fence: number;
}
export interface CandidateOutput {
  readonly rawBytes: Uint8Array;
  readonly finalBytes: Uint8Array;
  readonly receipt: Readonly<Record<string, unknown>>;
}
export interface CandidateWork {
  readonly manifest: CandidateManifest;
  readonly manifestSha256: string;
  readonly snapshot: ProposalBindingSnapshot;
  readonly produced?: CandidateOutput;
}
export interface CandidateStore {
  replay(
    actor: string,
    matter: string,
    review: string,
    input: PrepareCandidateInput,
  ): Promise<{ readonly run: CandidateStatus | null } | null>;
  prepare(
    actor: string,
    matter: string,
    review: string,
    input: PrepareCandidateInput,
    profile: CandidateProfile,
  ): Promise<CandidateStatus | null>;
  list(actor: string, matter: string, review: string): Promise<readonly CandidateStatus[] | null>;
  get(actor: string, matter: string, review: string, id: string): Promise<CandidateStatus | null>;
  cancel(
    actor: string,
    matter: string,
    review: string,
    id: string,
  ): Promise<CandidateStatus | null>;
  inspect(
    actor: string,
    matter: string,
    review: string,
    id: string,
  ): Promise<CandidateInspection | null>;
}
export interface CandidateWorkerStore {
  claim(
    workerId: string,
    leaseMs: number,
    profile: CandidateProfile,
  ): Promise<CandidateLease | null>;
  load(lease: CandidateLease, profile: CandidateProfile): Promise<CandidateWork | null>;
  heartbeat(lease: CandidateLease, leaseMs: number, profile: CandidateProfile): Promise<boolean>;
  recordProduced(
    lease: CandidateLease,
    profile: CandidateProfile,
    output: CandidateOutput,
  ): Promise<boolean>;
  publish(lease: CandidateLease, profile: CandidateProfile): Promise<CandidateInspection | null>;
  fail(
    lease: CandidateLease,
    profile: CandidateProfile,
    code: CandidateFailureCode,
    retryable: boolean,
  ): Promise<boolean>;
}
export class CandidateConflict extends Error {
  override readonly name = 'CandidateConflict';
  constructor(
    readonly code:
      'CANDIDATE_CONFLICT' | 'INPUT_CHANGED' | 'CANDIDATE_LIMIT' = 'CANDIDATE_CONFLICT',
  ) {
    super(code);
  }
}
