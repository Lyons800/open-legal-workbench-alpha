import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
} from '@open-legal-workbench/contracts';
import type { CandidateComparisonSource } from '../../application/candidate-comparisonports.js';
import { CandidateConflict } from '../../application/candidateports.js';
import { candidateCanonical } from '../../modules/document-candidates/index.js';
import { resolveEvidence } from '../../modules/evidence/index.js';
import { authorizedCase } from './review-repository.js';
import { lookup, intact, produced, publicInspection, validateOutput } from './candidate-records.js';

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export const comparisonSourceFingerprint = (
  source: Omit<CandidateComparisonSource, 'sourceFingerprint' | 'savedComparison'>,
) => hash(Buffer.from(candidateCanonical({ ...source, finalBytes: hash(source.finalBytes) })));

/** Current review inputs are immutable. Their exact input hash covers the frozen candidate full set. */
export async function candidateComparisonSource(
  client: PoolClient,
  actor: string,
  matter: string,
  reviewId: string,
  runId: string,
): Promise<CandidateComparisonSource | null> {
  const review = await authorizedCase(client, actor, matter, reviewId, false);
  if (!review) return null;
  const row = await lookup(client, runId);
  if (
    !row ||
    row.review_id !== reviewId ||
    row.matter_id !== matter ||
    row.run.status !== 'completed' ||
    !row.candidate_id
  )
    return null;
  if (!intact(row) || row.manifest.request.inputSetSha256 !== review.inputSetSha256)
    throw new CandidateConflict();
  const saved = await produced(client, row);
  if (!saved || saved.metadata.candidateId !== row.candidate_id) throw new CandidateConflict();
  validateOutput(row, {
    rawBytes: saved.raw_bytes,
    finalBytes: saved.final_bytes,
    receipt: saved.metadata.receipt,
  });
  const artifact = await client.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.candidate_artifacts WHERE id=$1 AND run_id=$2',
    [row.candidate_id, row.id],
  );
  const inspection = publicInspection(saved.metadata);
  assertContract('candidate-inspection', inspection);
  if (candidateCanonical(artifact.rows[0]?.metadata) !== candidateCanonical(saved.metadata))
    throw new CandidateConflict();
  const result = await client.query<{
    proposal: unknown;
    version: unknown;
    document: unknown;
    extraction: unknown;
    warnings: unknown;
  }>(
    `SELECT p.metadata AS proposal,v.metadata AS version,d.metadata AS document,e.metadata AS extraction,d.warnings
    FROM workbench.edit_proposals p
    JOIN workbench.edit_proposal_versions v ON v.id=$2 AND v.proposal_id=p.id AND v.review_id=p.review_id
    JOIN workbench.document_versions d ON d.id=$3 AND d.matter_id=$5
    JOIN workbench.extraction_versions e ON e.id=$4 AND e.document_version_id=d.id
    WHERE p.id=$1 AND p.review_id=$6`,
    [
      row.proposal_id,
      row.manifest.proposalVersionId,
      row.manifest.request.documentVersionId,
      row.manifest.request.extractionVersionId,
      matter,
      reviewId,
    ],
  );
  const target = result.rows[0];
  if (!target) throw new CandidateConflict();
  assertContract('edit-proposal', target.proposal);
  assertContract('edit-proposal-version', target.version);
  assertDocumentVersion(target.document);
  assertExtractionVersion(target.extraction);
  const { proposal, version, document, extraction } = target;
  const input = row.manifest.request;
  if (
    proposal.reviewId !== reviewId ||
    proposal.inputSetSha256 !== review.inputSetSha256 ||
    version.reviewId !== reviewId ||
    version.proposalId !== proposal.id ||
    version.inputSetSha256 !== review.inputSetSha256 ||
    version.contentVersion !== input.proposalContentVersion ||
    version.replacementSha256 !== input.replacementSha256 ||
    hash(Buffer.from(version.replacementText)) !== input.replacementSha256 ||
    document.id !== input.documentVersionId ||
    document.contentSha256 !== input.documentContentSha256 ||
    document.matterId !== matter ||
    extraction.id !== input.extractionVersionId ||
    extraction.textSha256 !== input.extractionTextSha256 ||
    proposal.target.id !== row.manifest.spanId ||
    proposal.target.startByte !== row.manifest.startByte ||
    proposal.target.endByte !== row.manifest.endByte ||
    hash(Buffer.from(proposal.target.quote)) !== row.manifest.selectedTextSha256 ||
    !Array.isArray(target.warnings) ||
    target.warnings.length > 32 ||
    !target.warnings.every(
      (warning: unknown) => typeof warning === 'string' && /^[A-Z_]{1,128}$/.test(warning),
    )
  )
    throw new CandidateConflict();
  resolveEvidence(
    { span: proposal.target, documentVersion: document, extractionVersion: extraction },
    hash,
  );
  const source: Omit<CandidateComparisonSource, 'sourceFingerprint' | 'savedComparison'> = {
    inspection,
    run: {
      id: row.id,
      matterId: matter,
      reviewId,
      inputSetSha256: review.inputSetSha256,
      proposalVersionId: version.id,
      proposalContentVersion: version.contentVersion,
      selectedTextSha256: row.manifest.selectedTextSha256,
      startByte: row.manifest.startByte,
      endByte: row.manifest.endByte,
      manifestSha256: row.manifest_sha256,
    },
    proposal,
    version,
    documentVersion: document,
    extractionVersion: extraction,
    originalWarnings: target.warnings as string[],
    finalBytes: new Uint8Array(saved.final_bytes),
  };
  return { ...source, sourceFingerprint: comparisonSourceFingerprint(source) };
}
