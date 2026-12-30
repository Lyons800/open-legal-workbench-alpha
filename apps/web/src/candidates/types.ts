import type {
  CandidateStatus,
  EditProposal,
  EditProposalVersion,
  EditProposalWorkspace,
  PrepareCandidateInput,
} from '@open-legal-workbench/contracts';

export interface Props {
  identityKey: string;
  matterId: string;
  reviewId: string;
  workspace: EditProposalWorkspace | null;
  proposal: EditProposal | null;
  version: EditProposalVersion | null;
  current: boolean;
  blocked: boolean;
  onAccessLost: () => void;
  onStale: () => void;
}
export type Pending =
  | { kind: 'prepare'; scopeKey: string; input: PrepareCandidateInput }
  | { kind: 'cancel'; scopeKey: string; run: CandidateStatus };
