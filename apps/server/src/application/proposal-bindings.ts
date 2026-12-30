import type { ProposalSourceBindingResponse } from '@open-legal-workbench/contracts';
import {
  inspectProposalBinding,
  proposalBindingRequiresProjection,
  EditProposalError,
  type ProposalBindingProjectionResult,
} from '../modules/reviews/index.js';
import { ApplicationError } from './workbench.js';
import type { ProposalBindingSnapshot, ProposalBindingStore } from './proposal-bindingports.js';

const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
const inspectionUnavailable = () =>
  new ApplicationError(
    'SOURCE_BINDING_UNAVAILABLE',
    503,
    'Source binding inspection is unavailable.',
  );

/** Read-only inspection releases database locks before parsing and rechecks before disclosure. */
export class ProposalSourceBindings {
  constructor(
    private readonly dependencies: {
      readonly store: ProposalBindingStore;
      readonly inspect: (
        bytes: Uint8Array,
        startByte: number,
        endByte: number,
      ) => Promise<ProposalBindingProjectionResult>;
      readonly sha256: (bytes: Uint8Array) => string;
    },
  ) {}

  private fingerprint(snapshot: ProposalBindingSnapshot): string {
    return JSON.stringify([
      snapshot.workspace.review,
      snapshot.proposal,
      snapshot.version,
      snapshot.documentVersion,
      snapshot.extractionVersion,
      snapshot.warnings,
      this.dependencies.sha256(snapshot.originalBytes),
    ]);
  }

  async inspect(
    principalId: string,
    matterId: string,
    reviewId: string,
    proposalId: string,
    contentVersion: number,
  ): Promise<ProposalSourceBindingResponse> {
    const args = [principalId, matterId, reviewId, proposalId, contentVersion] as const;
    const before = await this.dependencies.store.bindingSource(...args);
    if (!before) throw unavailable();
    const fingerprint = this.fingerprint(before);
    let projection: ProposalBindingProjectionResult | undefined;
    let failed = false;
    try {
      if (proposalBindingRequiresProjection(before, this.dependencies.sha256))
        projection = await this.dependencies.inspect(
          new Uint8Array(before.originalBytes),
          before.proposal.target.startByte,
          before.proposal.target.endByte,
        );
    } catch {
      failed = true;
    }
    // Even parser failure must not disclose a former source's status after revocation.
    const current = await this.dependencies.store.bindingSource(...args);
    if (!current) throw unavailable();
    if (fingerprint !== this.fingerprint(current))
      throw new EditProposalError('PROPOSAL_VERSION_CONFLICT');
    if (failed) throw inspectionUnavailable();
    try {
      return inspectProposalBinding(current, projection, this.dependencies.sha256);
    } catch {
      // Malformed parser output or stored provenance is never exposed as raw diagnostics.
      throw inspectionUnavailable();
    }
  }
}
