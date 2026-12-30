import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  type SaveTableAssistanceInput,
  type TableAssistanceResult,
  type TableAssistanceSave,
  type TableAssistanceSaveHistory,
  type TableAssistanceSaveMutation,
} from '@open-legal-workbench/contracts';
import {
  createTableAssistanceSave,
  normalizeSaveTableAssistanceInput,
  tableAssistanceAnswerChange,
  TableAssistanceSaveError,
} from '../../modules/table-assistance/index.js';
import { changeReviewTableCell } from '../../modules/review-tables/index.js';
import { resolveEvidence } from '../../modules/evidence/index.js';
import { ReviewTableConflict } from '../../application/review-tableports.js';
import { transaction } from './repository.js';
import { databaseNow } from './execution-repository.js';
import {
  validIds,
  matterAuthority,
  resourceAuthority,
  lockOperation,
  replayOperation,
  requestHash,
  readTable,
  sha256,
} from './review-table-records.js';
import { tableReceipt, writeCellChange } from './review-table-writes.js';
import { validateTableAnswerSpans } from './review-table-repository.js';

async function readSave(c: PoolClient, actor: string, operationId: string) {
  const rows = await c.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.table_assistance_saves WHERE actor_id=$1 AND operation_id=$2',
    [actor, operationId],
  );
  const saved = rows.rows[0]?.metadata;
  if (!saved) return null;
  assertContract('table-assistance-save', saved);
  return saved;
}
/** The existing table owner remains the only writer of human answer projections and events. */
export async function saveTableAssistance(
  pool: Pool,
  actor: string,
  matter: string,
  table: string,
  run: string,
  raw: SaveTableAssistanceInput,
): Promise<TableAssistanceSaveMutation | null> {
  const input = normalizeSaveTableAssistanceInput(raw);
  if (!validIds(actor, matter, table, run)) return null;
  [actor, matter, table, run] = [actor, matter, table, run].map((id) => id.toLowerCase()) as [
    string,
    string,
    string,
    string,
  ];
  return transaction(pool, async (c) => {
    const firm = await matterAuthority(c, actor, matter);
    if (!firm || !(await resourceAuthority(c, actor, matter, firm, 'table', table))) return null;
    // Match the normal table-owner lock order: authority, operation, exclusive table, content.
    // Never readTable's SHARE lock and then upgrade it while another writer holds its operation.
    await lockOperation(c, actor, input.operationId);
    await c.query('SELECT id FROM workbench.review_tables WHERE id=$1 FOR UPDATE', [table]);
    const detail = await readTable(c, table);
    const rows = await c.query<{ metadata: unknown }>(
      `SELECT r.metadata FROM workbench.table_assistance_results r
       JOIN workbench.table_assistance_runs j ON j.id=r.run_id
       JOIN workbench.execution_runs e ON e.id=j.id
       WHERE j.id=$1 AND j.table_id=$2 AND j.matter_id=$3 AND j.firm_id=$4
        AND e.snapshot->>'status'='completed'`,
      [run, table, matter, firm],
    );
    const rawResult = rows.rows[0]?.metadata;
    if (!rawResult) return null;
    assertContract('table-assistance-result', rawResult);
    const result: TableAssistanceResult = rawResult;
    if (result.runId !== run || result.tableId !== table || result.matterId !== matter)
      throw new Error('Invalid persisted table assistance result identity');
    const row = result.rowDocumentVersionId,
      criterion = result.criterionId;
    const hash = requestHash({ kind: 'save-table-assistance', matter, table, run, ...input });
    const prior = await replayOperation(c, actor, input.operationId, hash);
    if (prior) {
      const provenance = await readSave(c, actor, input.operationId);
      if (
        !provenance ||
        prior.resource_kind !== 'cell' ||
        prior.resource_id !== table ||
        prior.row_document_version_id !== row ||
        prior.criterion_id !== criterion ||
        prior.applied_revision !== provenance.appliedCellRevision ||
        provenance.resultId !== result.id ||
        provenance.resultContentSha256 !== result.contentSha256
      )
        throw new ReviewTableConflict('TABLE_OPERATION_CONFLICT');
      const receipt = tableReceipt(input.operationId, prior);
      if (receipt.kind !== 'cell') throw new ReviewTableConflict('TABLE_OPERATION_CONFLICT');
      const response = { table: detail, receipt, provenance, replay: true };
      assertContract('table-assistance-save-mutation', response);
      return response;
    }
    const command = tableAssistanceAnswerChange(result, input, sha256);
    const current = detail.cells.find(
      (cell) => cell.rowDocumentVersionId === row && cell.criterionId === criterion,
    );
    const question = detail.criteriaVersion.criteria.find((value) => value.id === criterion);
    const source = detail.table.inputDocuments.find((value) => value.documentVersionId === row);
    if (!current || !question || !source) return null;
    const createdAt = new Date(await databaseNow(c)).toISOString();
    const next = changeReviewTableCell(current, question, command, {
      principalId: actor,
      createdAt,
    });
    const provenance = createTableAssistanceSave(
      result,
      input,
      next,
      { id: randomUUID(), principalId: actor, createdAt },
      sha256,
    );
    const sourceRows = await c.query<{ document: unknown; extraction: unknown }>(
      `SELECT d.metadata AS document,e.metadata AS extraction FROM workbench.document_versions d
       JOIN workbench.extraction_versions e ON e.document_version_id=d.id AND e.id=$2 WHERE d.id=$1`,
      [source.documentVersionId, source.extractionVersionId],
    );
    const exactSource = sourceRows.rows[0];
    if (!exactSource) throw new TableAssistanceSaveError('RESULT_CHANGED');
    assertDocumentVersion(exactSource.document);
    assertExtractionVersion(exactSource.extraction);
    if (
      exactSource.document.contentSha256 !== source.documentContentSha256 ||
      exactSource.extraction.textSha256 !== source.extractionTextSha256
    )
      throw new TableAssistanceSaveError('RESULT_CHANGED');
    for (const span of provenance.spans) {
      // IDs are code-authored. Never relabel an existing generic span, even on equal-looking data.
      const collision = await c.query('SELECT 1 FROM workbench.evidence_spans WHERE id=$1', [
        span.id,
      ]);
      if (collision.rowCount) throw new TableAssistanceSaveError('RESULT_CHANGED');
      resolveEvidence(
        { documentVersion: exactSource.document, extractionVersion: exactSource.extraction, span },
        sha256,
      );
      await c.query(
        'INSERT INTO workbench.evidence_spans(id,document_version_id,extraction_version_id,metadata) VALUES($1,$2,$3,$4::jsonb)',
        [span.id, span.documentVersionId, span.extractionVersionId, JSON.stringify(span)],
      );
    }
    await c.query(
      `INSERT INTO workbench.table_assistance_saves(id,result_id,run_id,table_id,matter_id,firm_id,
       document_version_id,criterion_id,source_cell_revision,applied_cell_revision,answer_version,
       actor_id,operation_id,created_at,result_sha256,metadata)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb)`,
      [
        provenance.id,
        result.id,
        run,
        table,
        matter,
        firm,
        row,
        criterion,
        provenance.sourceCellRevision,
        provenance.appliedCellRevision,
        provenance.answerVersion,
        actor,
        input.operationId,
        createdAt,
        result.contentSha256,
        JSON.stringify(provenance),
      ],
    );
    for (const span of provenance.spans)
      await c.query(
        'INSERT INTO workbench.table_assistance_saved_spans(span_id,save_id) VALUES($1,$2)',
        [span.id, provenance.id],
      );
    await validateTableAnswerSpans(
      c,
      source,
      provenance.spans.map((span) => span.id),
      table,
    );
    const mutation = await writeCellChange(
      c,
      actor,
      matter,
      table,
      row,
      criterion,
      command,
      detail,
      current,
      next,
      hash,
      createdAt,
    );
    if (mutation.receipt.kind !== 'cell') throw new Error('Invalid human save receipt');
    const response = { ...mutation, receipt: mutation.receipt, provenance };
    assertContract('table-assistance-save-mutation', response);
    return response;
  });
}
export async function tableAssistanceSaveHistory(
  pool: Pool,
  actor: string,
  matter: string,
  table: string,
  row: string,
  criterion: string,
): Promise<TableAssistanceSaveHistory | null> {
  if (!validIds(actor, matter, table, row, criterion)) return null;
  [actor, matter, table, row, criterion] = [actor, matter, table, row, criterion].map((id) =>
    id.toLowerCase(),
  ) as [string, string, string, string, string];
  return transaction(pool, async (c) => {
    const firm = await matterAuthority(c, actor, matter);
    if (!firm || !(await resourceAuthority(c, actor, matter, firm, 'table', table))) return null;
    const detail = await readTable(c, table);
    if (
      !detail.cells.some(
        (cell) => cell.rowDocumentVersionId === row && cell.criterionId === criterion,
      )
    )
      return null;
    const rows = await c.query<{ metadata: unknown }>(
      `SELECT metadata FROM workbench.table_assistance_saves WHERE table_id=$1 AND document_version_id=$2
       AND criterion_id=$3 ORDER BY applied_cell_revision`,
      [table, row, criterion],
    );
    const saves: TableAssistanceSave[] = rows.rows.map(({ metadata }) => {
      assertContract('table-assistance-save', metadata);
      if (
        metadata.tableId !== table ||
        metadata.matterId !== matter ||
        metadata.rowDocumentVersionId !== row ||
        metadata.criterionId !== criterion
      )
        throw new Error('Invalid persisted human save history coordinates');
      return metadata;
    });
    const response = { tableId: table, rowDocumentVersionId: row, criterionId: criterion, saves };
    assertContract('table-assistance-save-history', response);
    return response;
  });
}
