import type {
  DocumentVersion,
  EditProposal,
  EditProposalVersion,
  EditProposalWorkspace,
  ExtractionVersion,
} from '@open-legal-workbench/contracts';

/** An authorized observation, not a prepared artifact or a reusable permission grant. */
export interface ProposalBindingSnapshot {
  readonly workspace: EditProposalWorkspace;
  readonly proposal: EditProposal;
  readonly version: EditProposalVersion;
  readonly documentVersion: DocumentVersion;
  readonly extractionVersion: ExtractionVersion;
  readonly warnings: readonly string[];
  readonly originalBytes: Uint8Array;
}

export interface ProposalBindingStore {
  /** Reauthorize every case input before looking up the exact current proposal version. */
  bindingSource(
    principalId: string,
    matterId: string,
    reviewId: string,
    proposalId: string,
    contentVersion: number,
  ): Promise<ProposalBindingSnapshot | null>;
}
