import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  type ReviewInputDocument,
  type ReviewCriteriaDetail,
  type ReviewCriteriaSet,
  type ReviewCriteriaVersion,
  type ReviewTable,
  type ReviewTableDetail,
  type ReviewTableCell,
} from '@open-legal-workbench/contracts';
import {
  canonicalReviewTableJson,
  validateReviewCriteriaDetail,
  validateReviewTableDetail,
} from '../../modules/review-tables/index.js';
import { ReviewTableConflict } from '../../application/review-tableports.js';
import { checkLockedLegacyOriginals } from './legacy-source-profile.js';

export const tableSourceFormatRefusal =
  'Review tables and criteria support DOCX and TXT sources. Review your source selection.';

export const validIds = (...ids: string[]) =>
  ids.every((id) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id));
export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export const requestHash = (value: unknown) => sha256(Buffer.from(canonicalReviewTableJson(value)));
export async function matterAuthority(c: PoolClient, actor: string, matter: string) {
  const r = await c.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
    [actor, matter],
  );
  return r.rows[0]?.firm_id ?? null;
}
export async function lockSources(
  c: PoolClient,
  actor: string,
  matter: string,
  firm: string,
  ids: readonly string[],
) {
  for (const id of [...new Set(ids)].sort()) {
    const r = await c.query<{ firm_id: string | null }>(
      'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm_id',
      [actor, matter, id],
    );
    if (r.rows[0]?.firm_id !== firm) return false;
  }
  return true;
}
export async function currentInputs(
  c: PoolClient,
  matter: string,
  firm: string,
  ids: readonly string[],
): Promise<ReviewInputDocument[] | null> {
  const inputs: ReviewInputDocument[] = [];
  for (const id of [...ids].sort()) {
    const r = await c.query<{ d: unknown; e: unknown }>(
      `SELECT d.metadata AS d,e.metadata AS e FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id WHERE d.id=$1 AND d.matter_id=$2 AND d.firm_id=$3`,
      [id, matter, firm],
    );
    const row = r.rows[0];
    if (!row) return null;
    assertDocumentVersion(row.d);
    assertExtractionVersion(row.e);
    if (
      row.d.id !== id ||
      row.d.matterId !== matter ||
      row.e.documentVersionId !== id ||
      row.e.documentContentSha256 !== row.d.contentSha256
    )
      throw new Error('Invalid persisted review table source identity');
    inputs.push({
      documentVersionId: id,
      documentContentSha256: row.d.contentSha256,
      extractionVersionId: row.e.id,
      extractionTextSha256: row.e.textSha256,
    });
  }
  return inputs;
}
/** Current and historical answers retain the restrictions of legacy assessment-selected evidence.
 * Only these internal, fixed aliases may be composed into the policy queries below. */
export function reviewTableSourceUnionSql(table: '$1' | 't.id' | 'owner.id'): string {
  const historicalAssessmentSources = (
    relation: 'review_table_cells' | 'review_table_cell_events',
  ) => {
    const answer =
      relation === 'review_table_cells' ? "c.metadata->'answer'" : "c.metadata->'cell'->'answer'";
    return `SELECT inputs.document_version_id FROM workbench.${relation} c
      CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(${answer}->'spanIds')='array'
        THEN ${answer}->'spanIds' ELSE '[]'::jsonb END) cited(id)
      JOIN workbench.assessment_result_spans linked ON linked.span_id::text=lower(cited.id)
      JOIN workbench.assessment_results result ON result.id=linked.result_id
      JOIN workbench.review_inputs inputs ON inputs.review_id=result.review_id
      WHERE c.table_id=${table}`;
  };
  return `SELECT document_version_id FROM workbench.review_table_rows WHERE table_id=${table}
    UNION SELECT sources.document_version_id FROM workbench.review_tables context
      JOIN workbench.review_criteria_sources sources ON sources.criteria_set_id=context.criteria_set_id WHERE context.id=${table}
    UNION ${historicalAssessmentSources('review_table_cells')}
    UNION ${historicalAssessmentSources('review_table_cell_events')}`;
}
export async function sourceIds(c: PoolClient, kind: 'criteria' | 'table', id: string) {
  const r = await c.query<{ document_version_id: string }>(
    kind === 'criteria'
      ? 'SELECT document_version_id FROM workbench.review_criteria_sources WHERE criteria_set_id=$1 ORDER BY document_version_id'
      : `${reviewTableSourceUnionSql('$1')} ORDER BY document_version_id`,
    [id],
  );
  return r.rows.map((row) => row.document_version_id);
}

export async function coordinates(c: PoolClient, kind: 'criteria' | 'table', id: string) {
  const r = await c.query<{ matter_id: string; firm_id: string }>(
    `SELECT matter_id,firm_id FROM workbench.${kind === 'criteria' ? 'review_criteria_sets' : 'review_tables'} WHERE id=$1`,
    [id],
  );
  return r.rows[0];
}
export async function resourceAuthority(
  c: PoolClient,
  actor: string,
  matter: string,
  firm: string,
  kind: 'criteria' | 'table',
  id: string,
) {
  const found = await coordinates(c, kind, id);
  if (!found || found.matter_id !== matter || found.firm_id !== firm) return false;
  const sources = await sourceIds(c, kind, id);
  if (!(await lockSources(c, actor, matter, firm, sources))) return false;
  return checkLockedLegacyOriginals(c, matter, firm, sources);
}
export async function lockIdentity(c: PoolClient, kind: 'criteria' | 'table', id: string) {
  await c.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('review-table-identity:'||$1::text||':'||$2::text,0))",
    [kind, id],
  );
}
export async function lockOperation(c: PoolClient, actor: string, op: string) {
  await c.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('review-table-operation:'||$1::text||':'||$2::text,0))",
    [actor, op],
  );
}
export interface OperationRow {
  resource_kind: 'criteria' | 'table' | 'cell';
  resource_id: string;
  row_document_version_id: string | null;
  criterion_id: string | null;
  applied_revision: number;
  request_sha256: string;
}
export async function replayOperation(c: PoolClient, actor: string, op: string, request: string) {
  const r = await c.query<OperationRow>(
    'SELECT resource_kind,resource_id,row_document_version_id,criterion_id,applied_revision,request_sha256 FROM workbench.review_table_operations WHERE actor_id=$1 AND operation_id=$2',
    [actor, op],
  );
  const row = r.rows[0];
  if (row && row.request_sha256 !== request)
    throw new ReviewTableConflict('TABLE_OPERATION_CONFLICT');
  return row;
}
export async function readCriteria(c: PoolClient, id: string): Promise<ReviewCriteriaDetail> {
  const r = await c.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.review_criteria_sets WHERE id=$1',
    [id],
  );
  const v = await c.query<{
    metadata: unknown;
    version: number;
    digest: string;
    created_by: string;
  }>(
    'SELECT metadata,version,digest,created_by FROM workbench.review_criteria_versions WHERE criteria_set_id=$1 ORDER BY version',
    [id],
  );
  const versions: ReviewCriteriaVersion[] = v.rows.map((row) => {
    assertContract('review-criteria-version', row.metadata);
    if (
      row.metadata.setId !== id ||
      row.metadata.version !== row.version ||
      row.metadata.sha256 !== row.digest ||
      row.metadata.createdBy !== row.created_by
    )
      throw new Error('Invalid persisted criteria version');
    return row.metadata;
  });
  const raw = r.rows[0]?.metadata;
  assertContract('review-criteria-set', raw);
  const set: ReviewCriteriaSet = {
    ...raw,
    title: versions.at(-1)?.title ?? raw.title,
    latestVersion: versions.length,
  };
  const result = { set, versions };
  assertContract('review-criteria-detail', result);
  return validateReviewCriteriaDetail(result, (text) => sha256(Buffer.from(text)));
}
export async function readTable(c: PoolClient, id: string): Promise<ReviewTableDetail> {
  const r = await c.query<{
    metadata: unknown;
    revision: string;
    criteria_set_id: string;
    criteria_version: number;
    criteria_digest: string;
    context_sha256: string;
  }>(
    'SELECT metadata,revision,criteria_set_id,criteria_version,criteria_digest,context_sha256 FROM workbench.review_tables WHERE id=$1 FOR SHARE',
    [id],
  );
  const row = r.rows[0];
  if (!row) throw new Error('Missing authorized table');
  assertContract('review-table', row.metadata);
  const table: ReviewTable = row.metadata;
  if (
    table.id !== id ||
    table.revision !== Number(row.revision) ||
    table.criteriaSetId !== row.criteria_set_id ||
    table.criteriaVersion !== row.criteria_version ||
    table.criteriaSha256 !== row.criteria_digest ||
    table.inputSetSha256 !== row.context_sha256
  )
    throw new Error('Invalid persisted table identity');
  const criteria = await readCriteria(c, table.criteriaSetId);
  const version = criteria.versions.find(
    (v) => v.version === table.criteriaVersion && v.sha256 === table.criteriaSha256,
  );
  if (!version) throw new Error('Missing exact criteria version');
  const cellsRows = await c.query<{
    metadata: unknown;
    document_version_id: string;
    criterion_id: string;
    revision: number;
  }>(
    'SELECT metadata,document_version_id,criterion_id,revision FROM workbench.review_table_cells WHERE table_id=$1 ORDER BY document_version_id,criterion_id',
    [id],
  );
  const cells: ReviewTableCell[] = cellsRows.rows.map((row) => {
    assertContract('review-table-cell', row.metadata);
    if (
      row.metadata.rowDocumentVersionId !== row.document_version_id ||
      row.metadata.criterionId !== row.criterion_id ||
      row.metadata.revision !== row.revision
    )
      throw new Error('Invalid persisted cell identity');
    return row.metadata;
  });
  const result = { table, criteriaVersion: version, cells };
  assertContract('review-table-detail', result);
  return validateReviewTableDetail(result, (text) => sha256(Buffer.from(text)));
}
export async function saveOperation(c: PoolClient, actor: string, op: string, row: OperationRow) {
  await c.query(
    `INSERT INTO workbench.review_table_operations(actor_id,operation_id,resource_kind,resource_id,criteria_set_id,table_id,row_document_version_id,criterion_id,applied_revision,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      actor,
      op,
      row.resource_kind,
      row.resource_id,
      row.resource_kind === 'criteria' ? row.resource_id : null,
      row.resource_kind !== 'criteria' ? row.resource_id : null,
      row.row_document_version_id,
      row.criterion_id,
      row.applied_revision,
      row.request_sha256,
    ],
  );
}
