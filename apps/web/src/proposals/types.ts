import type {
  CreateEditProposalInput,
  RecordEditProposalDecisionInput,
  ReviseEditProposalInput,
  ReviewCase,
  ReviewFinding,
  SourceSpan,
} from '@open-legal-workbench/contracts';

export type Entry = { findingId: string; serial: number } | null;
export type Selection = { kind: 'new' } | { kind: 'proposal'; id: string };
export type Draft = {
  findingId: string;
  spanId: string;
  replacementText: string;
  rationale: string;
};
export type Pending =
  | { kind: 'create'; input: CreateEditProposalInput }
  | { kind: 'revise'; proposalId: string; input: ReviseEditProposalInput }
  | { kind: 'decide'; proposalId: string; input: RecordEditProposalDecisionInput };
export interface Props {
  identityKey: string;
  principalId: string;
  matterId: string;
  review: ReviewCase;
  findings: ReviewFinding[];
  passages: { span: SourceSpan; filename: string }[];
  entry: Entry;
  blocked: boolean;
  onAccessLost: () => void;
  onReviewChanged: (review: ReviewCase) => void;
}
export const blankDraft = (findingId = '', spanId = ''): Draft => ({
  findingId,
  spanId,
  replacementText: '',
  rationale: '',
});
