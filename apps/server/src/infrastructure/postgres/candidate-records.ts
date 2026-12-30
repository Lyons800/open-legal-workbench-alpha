/** Shared immutable candidate journal records; callers own current source authorization. */
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type {
  CandidateManifest,
  CandidateInspection,
  CandidateOutput,
  CandidateFailureCode,
} from '../../application/candidateports.js';
import { CandidateConflict } from '../../application/candidateports.js';
import type { Run } from '../../modules/execution/domain.js';
import {
  candidateCanonical,
  CANDIDATE_MAX_BYTES,
  CANDIDATE_MAX_RECEIPT_BYTES,
} from '../../modules/document-candidates/index.js';
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = (value: unknown) => hash(new TextEncoder().encode(candidateCanonical(value)));
export interface Row {
  id: string;
  firm_id: string;
  matter_id: string;
  review_id: string;
  principal_id: string;
  proposal_id: string;
  operation_id: string;
  request_sha256: string;
  manifest_sha256: string;
  manifest: CandidateManifest;
  run: Run;
  error_code: CandidateFailureCode | null;
  created_at: Date;
  updated_at: Date;
  candidate_id: string | null;
  produced_id: string | null;
}
export const columns = 'p.*,r.snapshot AS run,a.id AS candidate_id,d.candidate_id AS produced_id';
export const joined =
  'FROM workbench.candidate_preparations p JOIN workbench.execution_runs r ON r.id=p.id LEFT JOIN workbench.candidate_artifacts a ON a.run_id=p.id LEFT JOIN workbench.candidate_produced d ON d.run_id=p.id';
export async function lookup(client: PoolClient, id: string, lock = false): Promise<Row | null> {
  const result = await client.query<Row>(
    `SELECT ${columns} ${joined} WHERE p.id=$1 ${lock ? 'FOR UPDATE OF r' : ''}`,
    [id],
  );
  return result.rows[0] ?? null;
}
export function intact(row: Row): boolean {
  return (
    digest(row.manifest.request) === row.request_sha256 &&
    digest(row.manifest) === row.manifest_sha256 &&
    row.run.inputSha256 === row.manifest_sha256 &&
    row.manifest.principalId === row.principal_id &&
    row.manifest.reviewId === row.review_id &&
    row.manifest.matterId === row.matter_id &&
    row.manifest.request.proposalId === row.proposal_id &&
    row.manifest.request.operationId === row.operation_id
  );
}
export interface ProducedRow {
  raw_bytes: Buffer;
  final_bytes: Buffer;
  metadata: CandidateInspection & { readonly receipt: Readonly<Record<string, unknown>> };
}
export async function produced(client: PoolClient, row: Row): Promise<ProducedRow | null> {
  if (!intact(row)) throw new CandidateConflict();
  const result = await client.query<ProducedRow>(
    'SELECT raw_bytes,final_bytes,metadata FROM workbench.candidate_produced WHERE run_id=$1',
    [row.id],
  );
  const value = result.rows[0];
  if (!value) return null;
  const { metadata: m } = value;
  if (
    m.runId !== row.id ||
    m.manifestSha256 !== row.manifest_sha256 ||
    m.originalSha256 !== row.manifest.request.documentContentSha256 ||
    m.approval !== 'unapproved' ||
    m.rawSha256 !== hash(value.raw_bytes) ||
    m.finalSha256 !== hash(value.final_bytes) ||
    m.rawByteLength !== value.raw_bytes.length ||
    m.finalByteLength !== value.final_bytes.length ||
    m.receiptSha256 !== digest(m.receipt)
  )
    throw new CandidateConflict();
  return value;
}
export function publicInspection(metadata: ProducedRow['metadata']): CandidateInspection {
  const { receipt: privateReceipt, ...inspection } = metadata;
  void privateReceipt;
  return inspection;
}
export function validateOutput(row: Row, output: CandidateOutput): CandidateOutput {
  const rawBytes = new Uint8Array(output.rawBytes),
    finalBytes = new Uint8Array(output.finalBytes);
  const encoded = candidateCanonical(output.receipt);
  if (
    !rawBytes.length ||
    rawBytes.length > CANDIDATE_MAX_BYTES ||
    !finalBytes.length ||
    finalBytes.length > CANDIDATE_MAX_BYTES ||
    Buffer.byteLength(encoded) > CANDIDATE_MAX_RECEIPT_BYTES
  )
    throw new CandidateConflict();
  const receipt: Record<string, unknown> = JSON.parse(encoded) as Record<string, unknown>;
  const keys = [
    'schemaVersion',
    'adapter',
    'requestSha256',
    'profileConfigurationSha256',
    'originalSha256',
    'rawSha256',
    'rawByteLength',
    'finalSha256',
    'finalByteLength',
    'sourceProjectionSha256',
    'extractionTextSha256',
    'proposalVersionId',
    'validatorSourceSha256',
    'proof',
  ].sort();
  const proof = receipt.proof as Record<string, unknown> | undefined;
  if (
    candidateCanonical(Object.keys(receipt).sort()) !== candidateCanonical(keys) ||
    receipt.schemaVersion !== 1 ||
    receipt.adapter !== 'confined-literal-candidate-v1' ||
    receipt.requestSha256 !== row.manifest_sha256 ||
    receipt.profileConfigurationSha256 !== row.manifest.profile.configurationSha256 ||
    receipt.originalSha256 !== row.manifest.request.documentContentSha256 ||
    receipt.rawSha256 !== hash(rawBytes) ||
    receipt.rawByteLength !== rawBytes.length ||
    receipt.finalSha256 !== hash(finalBytes) ||
    receipt.finalByteLength !== finalBytes.length ||
    typeof receipt.sourceProjectionSha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(receipt.sourceProjectionSha256) ||
    receipt.extractionTextSha256 !== row.manifest.request.extractionTextSha256 ||
    receipt.proposalVersionId !== row.manifest.proposalVersionId ||
    receipt.validatorSourceSha256 !== row.manifest.profile.validatorSourceSha256 ||
    !proof ||
    proof.status !== 'validated' ||
    (proof.finalValidation as Record<string, unknown> | undefined)?.status !== 'passed' ||
    proof.rawCandidateSha256 !== receipt.rawSha256 ||
    proof.finalCandidateSha256 !== receipt.finalSha256 ||
    proof.privateHandlesRetained !== false ||
    proof.productCandidateCommitted !== false ||
    proof.artifactApproved !== false ||
    proof.wordCompatibilityVerified !== false ||
    proof.originalUnchanged !== true
  )
    throw new CandidateConflict();
  return { rawBytes, finalBytes, receipt };
}
