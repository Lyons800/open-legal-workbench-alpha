import type { PoolClient } from 'pg';
import {
  assertDocumentVersion,
  assertExtractionVersion,
  type ReviewTableDetail,
  type FirmCriteriaAdoption,
  type DocumentVersion,
  type ExtractionVersion,
  type TableAssistanceRunStatus,
} from '@open-legal-workbench/contracts';
import type { TableAssistanceManifest } from '../../modules/table-assistance/index.js';
import type { ConfiguredProcessor, ProcessorLimits } from '../../processing-configuration.js';
import { assertLease, type Run } from '../../modules/execution/domain.js';
import type { ModelReviewLease } from '../../application/model-reviewports.js';
import {
  matterAuthority,
  resourceAuthority,
  readTable,
  coordinates,
  sha256,
} from './review-table-records.js';
import { readAdoption } from './firm-criteria-records.js';
import { assessAuthorizedReviewProcessingInTransaction } from './processing-repository.js';

export interface TableAssistanceRow {
  id: string;
  firm_id: string;
  matter_id: string;
  subject_id: string;
  table_id: string;
  document_version_id: string;
  criterion_id: string;
  profile_id: string;
  configuration_sha256: string;
  manifest_sha256: string;
  manifest: TableAssistanceManifest;
  prepared_body: string;
  prepared_sha256: string;
  context_sha256: string;
  limits: ProcessorLimits;
  active: boolean;
  phase: TableAssistanceRunStatus['phase'];
  error_code: TableAssistanceRunStatus['errorCode'] | null;
  created_at: Date;
  updated_at: Date;
  run: Run;
}
export const rowColumns = 'j.*,e.snapshot AS run';
export const joined =
  'FROM workbench.table_assistance_runs j JOIN workbench.execution_runs e ON e.id=j.id';
export function status(row: TableAssistanceRow): TableAssistanceRunStatus {
  return {
    id: row.id,
    matterId: row.matter_id,
    tableId: row.table_id,
    rowDocumentVersionId: row.document_version_id,
    criterionId: row.criterion_id,
    status: row.run.status,
    phase: row.phase,
    attempt: row.run.attempt,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(row.error_code ? { errorCode: row.error_code } : {}),
  };
}
export function validLease(row: TableAssistanceRow, lease: ModelReviewLease, now: number) {
  try {
    assertLease(row.run, lease.workerId, lease.fence, now);
    return (
      row.id === lease.runId &&
      row.profile_id === lease.profileId &&
      row.configuration_sha256 === lease.configurationSha256
    );
  } catch {
    return false;
  }
}
export interface AuthorizedTableAssistance {
  readonly firmId: string;
  readonly table: ReviewTableDetail;
  readonly origin: FirmCriteriaAdoption | null;
  readonly source?: {
    readonly document: DocumentVersion;
    readonly extraction: ExtractionVersion;
    readonly warnings: readonly string[];
  };
  readonly policyRevision: number | null;
  readonly processingAllowed: boolean;
}
/** Lock current processing epoch before authority, matching the existing model execution lock order. */
export async function authorizedTable(
  c: PoolClient,
  actor: string,
  matter: string,
  tableId: string,
  rowId?: string,
  profile?: ConfiguredProcessor,
  lockTable = false,
): Promise<AuthorizedTableAssistance | null> {
  const found = await coordinates(c, 'table', tableId);
  if (!found || found.matter_id !== matter) return null;
  let policyRevision: number | null = null;
  if (profile) {
    const r = await c.query<{ revision: string | null }>(
      'SELECT workbench.lock_processing_policy($1) AS revision',
      [found.firm_id],
    );
    const value = r.rows[0]?.revision;
    if (value !== null && value !== undefined) policyRevision = Number(value);
  }
  const firmId = await matterAuthority(c, actor, matter);
  if (
    firmId !== found.firm_id ||
    !(await resourceAuthority(c, actor, matter, firmId, 'table', tableId))
  )
    return null;
  if (lockTable)
    await c.query('SELECT id FROM workbench.review_tables WHERE id=$1 FOR UPDATE', [tableId]);
  const table = await readTable(c, tableId);
  const origin = (await readAdoption(c, table.table.criteriaSetId)) ?? null;
  const row = rowId
    ? table.table.inputDocuments.find((v) => v.documentVersionId === rowId)
    : undefined;
  if (rowId && !row) return null;
  if (!profile || !row) return { firmId, table, origin, policyRevision, processingAllowed: false };
  // Processing consent covers only the transmitted row plus every source-derived criteria input.
  const ids = [
    ...new Set([rowId!, ...table.criteriaVersion.sourceDocuments.map((v) => v.documentVersionId)]),
  ].sort();
  const inputs: {
    document: DocumentVersion;
    extraction: ExtractionVersion;
    warnings: readonly string[];
  }[] = [];
  for (const id of ids) {
    const exact =
      id === rowId
        ? row
        : table.criteriaVersion.sourceDocuments.find((v) => v.documentVersionId === id)!;
    const r = await c.query<{ d: unknown; e: unknown; warnings: unknown }>(
      `SELECT d.metadata AS d,e.metadata AS e,d.warnings FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.document_version_id=d.id AND e.id=$2 WHERE d.id=$1 AND d.matter_id=$3 AND d.firm_id=$4`,
      [id, exact.extractionVersionId, matter, firmId],
    );
    const value = r.rows[0];
    if (!value) return null;
    assertDocumentVersion(value.d);
    assertExtractionVersion(value.e);
    if (
      value.d.id !== exact.documentVersionId ||
      value.d.contentSha256 !== exact.documentContentSha256 ||
      value.e.id !== exact.extractionVersionId ||
      value.e.documentVersionId !== id ||
      value.e.documentContentSha256 !== exact.documentContentSha256 ||
      value.e.textSha256 !== exact.extractionTextSha256 ||
      !value.e.normalizedText.isWellFormed() ||
      sha256(Buffer.from(value.e.normalizedText)) !== exact.extractionTextSha256 ||
      !Array.isArray(value.warnings) ||
      !value.warnings.every((v: unknown) => typeof v === 'string' && v.isWellFormed())
    )
      return null;
    inputs.push({ document: value.d, extraction: value.e, warnings: value.warnings as string[] });
  }
  let processingAllowed = true;
  // The shared review authorizer bounds each snapshot to eight inputs; the selected row and
  // eight criteria dependencies can contain nine. Every chunk shares the held policy epoch.
  for (let offset = 0; offset < inputs.length; offset += 8) {
    const decision = await assessAuthorizedReviewProcessingInTransaction(
      c,
      { firmId, policyRevision, inputs: inputs.slice(offset, offset + 8) },
      actor,
      matter,
      { profileId: profile.id, configurationSha256: profile.configurationSha256 },
    );
    processingAllowed &&= decision.allowed;
  }
  return {
    firmId,
    table,
    origin,
    source: inputs.find((v) => v.document.id === rowId)!,
    policyRevision,
    processingAllowed,
  };
}
