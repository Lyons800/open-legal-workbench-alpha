import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  assertContract,
  type ReviewCriteriaDetail,
  type AdoptFirmCriteriaInput,
  type FirmCriteriaVersion,
  type FirmCriteriaAdoptionMutation,
  type CreateReviewTableInput,
  type ReviewCriteriaVersion,
  type ReviewInputDocument,
  type ReviewTableMutation,
  type ReviewTableDetail,
  type ReviewTableCell,
  type ChangeReviewTableCellInput,
} from '@open-legal-workbench/contracts';
import {
  createCriteriaSet,
  createReviewTable,
  emptyReviewTableCells,
  createReviewTableCellEvent,
} from '../../modules/review-tables/index.js';
import { ReviewTableConflict } from '../../application/review-tableports.js';
import { sha256, saveOperation, type OperationRow } from './review-table-records.js';
const canonicalDigest = (text: string) => sha256(Buffer.from(text));

export async function outbox(
  c: PoolClient,
  id: string,
  actor: string,
  matter: string,
  kind: string,
  op: string,
  revision: number,
) {
  await c.query(
    'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
    [
      randomUUID(),
      `review-table.${kind}`,
      id,
      JSON.stringify({
        resourceId: id,
        principalId: actor,
        matterId: matter,
        operationId: op,
        revision,
      }),
    ],
  );
}
export async function insertSources(
  c: PoolClient,
  kind: 'criteria' | 'table',
  id: string,
  matter: string,
  firm: string,
  inputs: ReviewCriteriaDetail['set']['sourceDocuments'],
) {
  for (const input of inputs)
    await c.query(
      `INSERT INTO workbench.${kind === 'criteria' ? 'review_criteria_sources' : 'review_table_rows'}(${kind === 'criteria' ? 'criteria_set_id' : 'table_id'},matter_id,firm_id,document_version_id,extraction_version_id,document_content_sha256,extraction_text_sha256) VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [
        id,
        matter,
        firm,
        input.documentVersionId,
        input.extractionVersionId,
        input.documentContentSha256,
        input.extractionTextSha256,
      ],
    );
}
export async function insertVersion(
  c: PoolClient,
  detail: ReviewCriteriaDetail,
  actor: string,
  operationId: string,
) {
  const v = detail.versions.at(-1)!;
  await c.query(
    'INSERT INTO workbench.review_criteria_versions(criteria_set_id,version,digest,created_by,operation_id,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
    [v.setId, v.version, v.sha256, actor, operationId, JSON.stringify(v)],
  );
}
export function operation(
  kind: OperationRow['resource_kind'],
  id: string,
  revision: number,
  hash: string,
  row: string | null = null,
  criterion: string | null = null,
): OperationRow {
  return {
    resource_kind: kind,
    resource_id: id,
    row_document_version_id: row,
    criterion_id: criterion,
    applied_revision: revision,
    request_sha256: hash,
  };
}
export const criteriaReceipt = (op: string, row: OperationRow) => ({
  kind: 'criteria' as const,
  operationId: op,
  resourceId: row.resource_id,
  appliedRevision: row.applied_revision,
});
export const tableReceipt = (op: string, row: OperationRow) =>
  row.resource_kind === 'cell'
    ? {
        kind: 'cell' as const,
        operationId: op,
        resourceId: row.resource_id,
        rowDocumentVersionId: row.row_document_version_id!,
        criterionId: row.criterion_id!,
        appliedRevision: row.applied_revision,
      }
    : {
        kind: 'table' as const,
        operationId: op,
        resourceId: row.resource_id,
        appliedRevision: 0 as const,
      };

/** Existing owner-only writes share one caller-owned transaction after authority and replay checks. */
export async function insertAdoption(
  c: PoolClient,
  actor: string,
  matter: string,
  firm: string,
  input: AdoptFirmCriteriaInput,
  version: FirmCriteriaVersion,
  hash: string,
  time: string,
): Promise<FirmCriteriaAdoptionMutation> {
  const detail = createCriteriaSet(
    {
      setId: input.setId,
      operationId: input.operationId,
      title: version.title,
      instructions: version.instructions,
      provenance: version.provenance,
      criteria: version.criteria,
      sourceDocumentIds: [],
    },
    {
      matterId: matter,
      principalId: actor,
      createdAt: time,
      sourceDocuments: [],
      sha256: canonicalDigest,
    },
  );
  await c.query(
    'INSERT INTO workbench.review_criteria_sets(id,matter_id,firm_id,created_by,created_at,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
    [input.setId, matter, firm, actor, time, JSON.stringify(detail.set)],
  );
  await insertVersion(c, detail, actor, input.operationId);
  const applied = operation('criteria', input.setId, 1, hash);
  await saveOperation(c, actor, input.operationId, applied);
  await outbox(c, input.setId, actor, matter, 'criteria-adopted', input.operationId, 1);
  const origin = {
    schemaVersion: 1 as const,
    firmId: firm,
    matterId: matter,
    criteriaSetId: input.setId,
    criteriaVersion: 1 as const,
    criteriaSha256: detail.versions[0]!.sha256,
    itemId: input.itemId,
    itemVersion: version.version,
    itemSha256: version.sha256,
    adoptedBy: actor,
    adoptedAt: time,
  };
  assertContract('firm-criteria-adoption', origin);
  await c.query(
    'INSERT INTO workbench.criteria_library_adoptions(criteria_set_id,matter_id,firm_id,criteria_version,criteria_digest,item_id,item_version,item_digest,adopted_by,operation_id,adopted_at,metadata) VALUES($1,$2,$3,1,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)',
    [
      input.setId,
      matter,
      firm,
      origin.criteriaSha256,
      input.itemId,
      input.version,
      input.sha256,
      actor,
      input.operationId,
      time,
      JSON.stringify(origin),
    ],
  );
  return {
    criteria: detail,
    origin,
    receipt: {
      kind: 'criteria',
      operationId: input.operationId,
      resourceId: input.setId,
      appliedRevision: 1,
    },
    replay: false,
  };
}

export async function insertTable(
  c: PoolClient,
  actor: string,
  matter: string,
  firm: string,
  input: CreateReviewTableInput,
  version: ReviewCriteriaVersion,
  inputs: ReviewInputDocument[],
  hash: string,
  createdAt: string,
): Promise<ReviewTableMutation> {
  const table = createReviewTable(input, {
    matterId: matter,
    principalId: actor,
    createdAt,
    inputDocuments: inputs,
    criteriaVersion: version,
    sha256: canonicalDigest,
  });
  await c.query(
    `INSERT INTO workbench.review_tables(id,matter_id,firm_id,criteria_set_id,criteria_version,criteria_digest,context_sha256,revision,created_by,operation_id,created_at,updated_at,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,0,$8,$9,$10,$10,$11::jsonb)`,
    [
      table.id,
      matter,
      firm,
      table.criteriaSetId,
      table.criteriaVersion,
      table.criteriaSha256,
      table.inputSetSha256,
      actor,
      input.operationId,
      createdAt,
      JSON.stringify(table),
    ],
  );
  await insertSources(c, 'table', table.id, matter, firm, inputs);
  for (const criterion of version.criteria)
    await c.query(
      'INSERT INTO workbench.review_table_criteria(table_id,criterion_id) VALUES($1,$2)',
      [table.id, criterion.id],
    );
  const cells = emptyReviewTableCells(table, version);
  for (const cell of cells)
    await c.query(
      'INSERT INTO workbench.review_table_cells(table_id,document_version_id,criterion_id,revision,metadata) VALUES($1,$2,$3,0,$4::jsonb)',
      [table.id, cell.rowDocumentVersionId, cell.criterionId, JSON.stringify(cell)],
    );
  const applied = operation('table', table.id, 0, hash);
  await saveOperation(c, actor, input.operationId, applied);
  await outbox(c, table.id, actor, matter, 'created', input.operationId, 0);
  return {
    table: { table, criteriaVersion: version, cells },
    receipt: tableReceipt(input.operationId, applied),
    replay: false,
  };
}

/** The table owner persists a domain-validated human change with its history, receipt and outbox. */
export async function writeCellChange(
  c: PoolClient,
  actor: string,
  matter: string,
  id: string,
  row: string,
  criterion: string,
  input: ChangeReviewTableCellInput,
  detail: ReviewTableDetail,
  current: ReviewTableCell,
  next: ReviewTableCell,
  hash: string,
  createdAt: string,
): Promise<ReviewTableMutation> {
  const event = createReviewTableCellEvent(id, randomUUID(), input.kind, next, {
    principalId: actor,
    createdAt,
  });
  const changed = await c.query(
    'UPDATE workbench.review_table_cells SET revision=$4,metadata=$5::jsonb WHERE table_id=$1 AND document_version_id=$2 AND criterion_id=$3 AND revision=$6',
    [id, row, criterion, next.revision, JSON.stringify(next), current.revision],
  );
  if (changed.rowCount !== 1) throw new ReviewTableConflict('TABLE_OPERATION_CONFLICT');
  const table = { ...detail.table, revision: detail.table.revision + 1 };
  await c.query(
    'UPDATE workbench.review_tables SET revision=$2,updated_at=$3,metadata=$4::jsonb WHERE id=$1',
    [id, table.revision, createdAt, JSON.stringify(table)],
  );
  await c.query(
    'INSERT INTO workbench.review_table_cell_events(table_id,document_version_id,criterion_id,revision,actor_id,operation_id,kind,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',
    [
      id,
      row,
      criterion,
      next.revision,
      actor,
      input.operationId,
      input.kind,
      JSON.stringify(event),
    ],
  );
  const applied = operation('cell', id, next.revision, hash, row, criterion);
  await saveOperation(c, actor, input.operationId, applied);
  await outbox(c, id, actor, matter, `cell-${input.kind}`, input.operationId, next.revision);
  return {
    table: {
      ...detail,
      table,
      cells: detail.cells.map((cell) => (cell === current ? next : cell)),
    },
    receipt: tableReceipt(input.operationId, applied),
    replay: false,
  };
}
