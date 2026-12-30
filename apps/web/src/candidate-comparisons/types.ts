import type {
  CandidateStatus,
  CreateCandidateObservationInput,
  EditProposal,
  EditProposalVersion,
  EditProposalWorkspace,
} from '@open-legal-workbench/contracts';

export interface Props {
  identityKey: string;
  principalId: string;
  matterId: string;
  reviewId: string;
  workspace: EditProposalWorkspace | null;
  proposal: EditProposal | null;
  version: EditProposalVersion | null;
  run: CandidateStatus | null;
  upstreamReady: boolean;
  blocked: boolean;
  onAccessLost: () => void;
  onStale: () => void;
}

export interface Pending {
  scopeKey: string;
  input: CreateCandidateObservationInput;
}
