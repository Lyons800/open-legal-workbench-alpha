import type { PoolClient } from 'pg';
import {
  assertDocumentVersion,
  assertExtractionVersion,
  type EditProposalWorkspace,
} from '@open-legal-workbench/contracts';
import type { ProposalBindingSnapshot } from '../../application/proposal-bindingports.js';
import { EditProposalError, ReviewError } from '../../modules/reviews/index.js';

/** The caller holds freshly authorized case/input locks in this read transaction. */
export async function proposalBindingSource(
  client: PoolClient,
  workspace: EditProposalWorkspace,
  proposalId: string,
  contentVersion: number,
): Promise<ProposalBindingSnapshot | null> {
  const proposal = workspace.proposals.find((entry) => entry.id === proposalId);
  if (!proposal) return null;
  const versions = workspace.versions.filter((entry) => entry.proposalId === proposal.id);
  const version = versions.reduce<(typeof versions)[number] | undefined>(
    (latest, entry) => (!latest || entry.contentVersion > latest.contentVersion ? entry : latest),
    undefined,
  );
  if (!version) throw new ReviewError('INVALID_INPUT_SET');
  if (version.contentVersion !== contentVersion)
    throw new EditProposalError('PROPOSAL_VERSION_CONFLICT');
  const target = proposal.target;
  if (
    proposal.reviewId !== workspace.review.id ||
    proposal.inputSetSha256 !== workspace.review.inputSetSha256 ||
    version.reviewId !== workspace.review.id ||
    version.inputSetSha256 !== workspace.review.inputSetSha256 ||
    !workspace.review.inputDocuments.some(
      (input) =>
        input.documentVersionId === target.documentVersionId &&
        input.documentContentSha256 === target.documentContentSha256 &&
        input.extractionVersionId === target.extractionVersionId &&
        input.extractionTextSha256 === target.extractionTextSha256,
    )
  )
    throw new ReviewError('INVALID_INPUT_SET');
  const result = await client.query<{
    document_id: string;
    matter_id: string;
    document_metadata: unknown;
    extraction_id: string;
    extraction_document_id: string;
    extraction_metadata: unknown;
    warnings: unknown;
    original_bytes: Buffer;
  }>(
    `SELECT d.id AS document_id,d.matter_id,d.metadata AS document_metadata,
    e.id AS extraction_id,e.document_version_id AS extraction_document_id,
    e.metadata AS extraction_metadata,d.warnings,d.original_bytes
    FROM workbench.document_versions d JOIN workbench.extraction_versions e
    ON e.id=$2 AND e.document_version_id=d.id WHERE d.id=$1 AND d.matter_id=$3`,
    [target.documentVersionId, target.extractionVersionId, workspace.review.matterId],
  );
  const row = result.rows[0];
  if (!row) throw new ReviewError('INVALID_INPUT_SET');
  assertDocumentVersion(row.document_metadata);
  assertExtractionVersion(row.extraction_metadata);
  const documentVersion = row.document_metadata;
  const extractionVersion = row.extraction_metadata;
  const rawWarnings: readonly unknown[] | null = Array.isArray(row.warnings) ? row.warnings : null;
  const warnings = rawWarnings?.filter(
    (value): value is string => typeof value === 'string' && /^[A-Z_]{1,128}$/.test(value),
  );
  if (
    documentVersion.id !== row.document_id ||
    documentVersion.matterId !== row.matter_id ||
    extractionVersion.id !== row.extraction_id ||
    extractionVersion.documentVersionId !== row.extraction_document_id ||
    extractionVersion.documentVersionId !== documentVersion.id ||
    documentVersion.contentSha256 !== target.documentContentSha256 ||
    extractionVersion.documentContentSha256 !== documentVersion.contentSha256 ||
    extractionVersion.textSha256 !== target.extractionTextSha256 ||
    !rawWarnings ||
    !warnings ||
    rawWarnings.length > 32 ||
    warnings.length !== rawWarnings.length ||
    !(row.original_bytes instanceof Uint8Array)
  )
    throw new ReviewError('INVALID_INPUT_SET');
  return {
    workspace,
    proposal,
    version,
    documentVersion,
    extractionVersion,
    warnings: Object.freeze(warnings),
    originalBytes: new Uint8Array(row.original_bytes),
  };
}
