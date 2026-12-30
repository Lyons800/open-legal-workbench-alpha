import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  assertSourceSpan,
  type ChangeReviewTableCellInput,
  type CreateReviewCriteriaInput,
  type CreateReviewTableInput,
  type CreatePublishedReviewTableInput,
  type ReviseReviewCriteriaInput,
  type ReviewCriteriaDetail,
  type ReviewCriteriaMutation,
  type ReviewTableMutation,
  type ReviewTableCellEvent,
  type LibraryCriteriaList,
  type LibraryCriteriaResponse,
  type AdoptFirmCriteriaInput,
  type FirmCriteriaAdoptionMutation,
} from '@open-legal-workbench/contracts';
import {
  LibraryReadUnavailable,
  ReviewTableConflict,
  type ReviewTableStore,
} from '../../application/review-tableports.js';
import {
  createCriteriaSet,
  reviseCriteriaSet,
  changeReviewTableCell,
  normalizeCreateReviewCriteriaInput,
  normalizeReviseReviewCriteriaInput,
  normalizeCreateReviewTableInput,
  normalizeChangeReviewTableCellInput,
  ReviewTableError,
  validateReviewTableCell,
  canonicalReviewTableJson,
} from '../../modules/review-tables/index.js';
import { resolveEvidence } from '../../modules/evidence/index.js';
import { databaseNow } from './execution-repository.js';
import { transaction } from './repository.js';
import { createPublishedTable } from './published-review-table-repository.js';
import { listReviewTableInputs } from './review-table-inputs.js';
import { readLibraryCriteriaItem } from './criteria-library-item.js';
import {
  outbox,
  insertSources,
  insertVersion,
  operation,
  writeCellChange,
  criteriaReceipt,
  tableReceipt,
  insertAdoption,
  insertTable,
} from './review-table-writes.js';
import { FirmCriteriaConflict } from '../../application/firm-criteriaports.js';
import { lockFirmItem, readAdoption, readFirmCriteria } from './firm-criteria-records.js';
import {
  validIds,
  sha256,
  requestHash,
  matterAuthority,
  lockSources,
  currentInputs,
  sourceIds,
  reviewTableSourceUnionSql,
  coordinates,
  resourceAuthority,
  tableSourceFormatRefusal,
  lockIdentity,
  lockOperation,
  replayOperation,
  saveOperation,
  readCriteria,
  readTable,
} from './review-table-records.js';
import { LEGACY_SOURCE_MEDIA_TYPES } from '../../application/source-profile.js';
import { checkLockedLegacyOriginals } from './legacy-source-profile.js';

const canonicalDigest = (text: string) => sha256(Buffer.from(text));
const normal = (...ids: string[]) => ids.map((id) => id.toLowerCase());
const now = async (c: PoolClient) => new Date(await databaseNow(c)).toISOString();
interface LibraryCoordinates {
  id: string;
  matter_id: string;
}
/**
 * Filter the entire fixed source union before the visible-page limit. Discover only policy
 * coordinates here; titles and version content are read after all selected authority is locked.
 */
async function libraryCoordinates(c: PoolClient, actor: string, firm: string, id: string | null) {
  const result = await c.query<LibraryCoordinates>(
    `SELECT s.id,s.matter_id FROM workbench.review_criteria_sets s
     JOIN workbench.matters m ON m.id=s.matter_id AND m.firm_id=s.firm_id
     JOIN workbench.matter_memberships mm ON mm.matter_id=m.id AND mm.firm_id=s.firm_id
       AND mm.principal_id=$1 AND mm.active
     JOIN LATERAL (SELECT v.metadata->>'createdAt' AS created_at
       FROM workbench.review_criteria_versions v WHERE v.criteria_set_id=s.id
       ORDER BY v.version DESC LIMIT 1) latest ON true
     WHERE s.firm_id=$2 AND ($3::uuid IS NULL OR s.id=$3)
       AND NOT EXISTS(SELECT 1 FROM workbench.review_criteria_sources i
         WHERE i.criteria_set_id=s.id AND NOT EXISTS(SELECT 1 FROM workbench.document_access a
           JOIN workbench.document_versions d ON d.id=a.document_version_id
             AND d.matter_id=a.matter_id AND d.firm_id=a.firm_id
           WHERE a.document_version_id=i.document_version_id AND a.principal_id=$1
             AND a.matter_id=s.matter_id AND a.firm_id=s.firm_id AND a.active
             AND d.metadata->>'mediaType'=ANY($4::text[])))
     ORDER BY latest.created_at DESC,s.id DESC LIMIT 101`,
    [actor, firm, id, LEGACY_SOURCE_MEDIA_TYPES],
  );
  return result.rows;
}
async function lockLibraryAuthority(
  c: PoolClient,
  actor: string,
  firm: string,
  rows: readonly LibraryCoordinates[],
) {
  const matters = [...new Set(rows.map((row) => row.matter_id))].sort();
  for (const matter of matters)
    if ((await matterAuthority(c, actor, matter)) !== firm) return false;
  const dependencies = new Map(matters.map((matter) => [matter, new Set<string>()]));
  for (const row of rows)
    for (const id of await sourceIds(c, 'criteria', row.id))
      dependencies.get(row.matter_id)!.add(id);
  for (const matter of matters)
    if (!(await lockSources(c, actor, matter, firm, [...dependencies.get(matter)!]))) return false;
  for (const matter of matters)
    if (!(await checkLockedLegacyOriginals(c, matter, firm, [...dependencies.get(matter)!])))
      return false;
  for (const id of rows.map((row) => row.id).sort()) await lockIdentity(c, 'criteria', id);
  return true;
}
async function libraryDetail(
  c: PoolClient,
  row: LibraryCoordinates,
): Promise<LibraryCriteriaResponse> {
  const result = await c.query<{ title: string }>(
    'SELECT title FROM workbench.matters WHERE id=$1',
    [row.matter_id],
  );
  const criteria = await readCriteria(c, row.id);
  if (!result.rows[0] || criteria.set.id !== row.id || criteria.set.matterId !== row.matter_id)
    throw new Error('Invalid persisted Library criteria coordinates');
  const detail = { matterId: row.matter_id, matterTitle: result.rows[0].title, criteria };
  assertContract('library-criteria-response', detail);
  return detail;
}
function libraryReadFailure(error: unknown): never {
  if (error && typeof error === 'object' && 'code' in error && error.code === '40001')
    throw new LibraryReadUnavailable();
  throw error;
}
/** All table content inherits every row and criteria dependency, including uncited inputs. */
export class ReviewTableRepository implements ReviewTableStore {
  constructor(private readonly pool: Pool) {}
  async createPublishedTable(
    actor: string,
    matter: string,
    input: CreatePublishedReviewTableInput,
  ) {
    return createPublishedTable(this.pool, actor, matter, input);
  }
  async listInputs(actor: string, matter: string) {
    return listReviewTableInputs(this.pool, actor, matter);
  }
  /** The criteria owner commits the exact source-free local snapshot, origin and receipt together. */
  async adoptFirmCriteria(
    actor: string,
    matter: string,
    raw: AdoptFirmCriteriaInput,
  ): Promise<FirmCriteriaAdoptionMutation | null> {
    assertContract('adopt-firm-criteria-input', raw);
    if (!validIds(actor, matter)) return null;
    [actor, matter] = normal(actor, matter) as [string, string];
    const input = {
      ...raw,
      setId: raw.setId.toLowerCase(),
      itemId: raw.itemId.toLowerCase(),
      operationId: raw.operationId.toLowerCase(),
    };
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm) return null;
      const existing = await coordinates(c, 'criteria', input.setId);
      if (
        existing &&
        (existing.matter_id !== matter ||
          existing.firm_id !== firm ||
          !(await resourceAuthority(c, actor, matter, firm, 'criteria', input.setId)))
      )
        return null;
      if (!(await lockFirmItem(c, input.itemId, firm))) return null;
      const published = await readFirmCriteria(c, input.itemId, false);
      const version = published.versions[input.version - 1];
      if (
        !version ||
        version.sha256 !== input.sha256 ||
        published.publications[input.version - 1]?.status !== 'published'
      )
        throw new FirmCriteriaConflict();
      await lockIdentity(c, 'criteria', input.setId);
      await lockOperation(c, actor, input.operationId);
      const hash = requestHash({ kind: 'adopt-firm-criteria', matter, ...input });
      const prior = await replayOperation(c, actor, input.operationId, hash);
      if (prior) {
        const origin = await readAdoption(c, input.setId);
        if (
          !origin ||
          prior.resource_kind !== 'criteria' ||
          prior.resource_id !== input.setId ||
          prior.applied_revision !== 1 ||
          origin.itemId !== input.itemId ||
          origin.itemVersion !== input.version ||
          origin.itemSha256 !== input.sha256
        )
          throw new FirmCriteriaConflict();
        return {
          criteria: await readCriteria(c, input.setId),
          origin,
          receipt: {
            kind: 'criteria',
            operationId: input.operationId,
            resourceId: input.setId,
            appliedRevision: 1,
          },
          replay: true,
        };
      }
      if (await coordinates(c, 'criteria', input.setId)) throw new FirmCriteriaConflict();
      return insertAdoption(c, actor, matter, firm, input, version, hash, await now(c));
    });
  }
  async listLibraryCriteria(actor: string): Promise<LibraryCriteriaList | null> {
    if (!validIds(actor)) return null;
    actor = actor.toLowerCase();
    try {
      return await transaction(this.pool, async (c) => {
        // A concurrently revoked selected grant must abort the snapshot rather than underfill
        // the authorized page or let its sentinel disclose an inaccurate hasMore value.
        await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        const principal = await c.query<{ firm_id: string | null }>(
          'SELECT workbench.lock_active_principal($1) AS firm_id',
          [actor],
        );
        const firm = principal.rows[0]?.firm_id;
        if (!firm) return null;
        const rows = await libraryCoordinates(c, actor, firm, null);
        if (!(await lockLibraryAuthority(c, actor, firm, rows))) return null;
        const items: LibraryCriteriaList['items'] = [];
        for (const row of rows.slice(0, 100)) items.push(await readLibraryCriteriaItem(c, row));
        const result = {
          items,
          scope: 'current-principal-authorized' as const,
          limit: 100 as const,
          hasMore: rows.length > 100,
          observedAt: await now(c),
        };
        assertContract('library-criteria-list', result);
        return result;
      });
    } catch (error) {
      return libraryReadFailure(error);
    }
  }
  async getLibraryCriteria(actor: string, id: string): Promise<LibraryCriteriaResponse | null> {
    if (!validIds(actor, id)) return null;
    [actor, id] = normal(actor, id) as [string, string];
    try {
      return await transaction(this.pool, async (c) => {
        await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        const principal = await c.query<{ firm_id: string | null }>(
          'SELECT workbench.lock_active_principal($1) AS firm_id',
          [actor],
        );
        const firm = principal.rows[0]?.firm_id;
        if (!firm) return null;
        const rows = await libraryCoordinates(c, actor, firm, id);
        if (!rows[0] || !(await lockLibraryAuthority(c, actor, firm, rows))) return null;
        return libraryDetail(c, rows[0]);
      });
    } catch (error) {
      return libraryReadFailure(error);
    }
  }
  async listCriteria(actor: string, matter: string) {
    if (!validIds(actor, matter)) return null;
    [actor, matter] = normal(actor, matter) as [string, string];
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm) return null;
      const r = await c.query<{ id: string }>(
        `SELECT s.id FROM workbench.review_criteria_sets s WHERE s.matter_id=$2
        AND NOT EXISTS(SELECT 1 FROM workbench.review_criteria_sources i WHERE i.criteria_set_id=s.id
          AND NOT EXISTS(SELECT 1 FROM workbench.document_access a
            JOIN workbench.document_versions d ON d.id=a.document_version_id
              AND d.matter_id=a.matter_id AND d.firm_id=a.firm_id
            WHERE a.document_version_id=i.document_version_id AND a.principal_id=$1
              AND a.matter_id=s.matter_id AND a.firm_id=s.firm_id AND a.active
              AND d.metadata->>'mediaType'=ANY($3::text[])))
        ORDER BY s.created_at DESC,s.id DESC LIMIT 101`,
        [actor, matter, LEGACY_SOURCE_MEDIA_TYPES],
      );
      const sets = [];
      for (const row of r.rows.slice(0, 100))
        if (await resourceAuthority(c, actor, matter, firm, 'criteria', row.id))
          sets.push((await readCriteria(c, row.id)).set);
      const result = {
        sets,
        scope: 'current-principal-authorized' as const,
        limit: 100 as const,
        hasMore: r.rows.length > 100,
        observedAt: await now(c),
      };
      assertContract('review-criteria-list', result);
      return result;
    });
  }
  async getCriteria(actor: string, matter: string, id: string) {
    if (!validIds(actor, matter, id)) return null;
    [actor, matter, id] = normal(actor, matter, id) as [string, string, string];
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm || !(await resourceAuthority(c, actor, matter, firm, 'criteria', id))) return null;
      return readCriteria(c, id);
    });
  }
  async createCriteria(
    actor: string,
    matter: string,
    raw: CreateReviewCriteriaInput,
  ): Promise<ReviewCriteriaMutation | null> {
    if (!validIds(actor, matter)) return null;
    [actor, matter] = normal(actor, matter) as [string, string];
    const input = normalizeCreateReviewCriteriaInput(raw);
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm) return null;
      const before = await coordinates(c, 'criteria', input.setId);
      if (before && (before.matter_id !== matter || before.firm_id !== firm)) return null;
      const existingSources = before ? await sourceIds(c, 'criteria', input.setId) : [];
      const union = [...input.sourceDocumentIds, ...existingSources];
      if (!(await lockSources(c, actor, matter, firm, union))) return null;
      if (!(await checkLockedLegacyOriginals(c, matter, firm, existingSources))) return null;
      if (
        !(await checkLockedLegacyOriginals(
          c,
          matter,
          firm,
          input.sourceDocumentIds,
          tableSourceFormatRefusal,
        ))
      )
        return null;
      const inputs = await currentInputs(c, matter, firm, input.sourceDocumentIds);
      if (!inputs) return null;
      await lockIdentity(c, 'criteria', input.setId);
      const after = await coordinates(c, 'criteria', input.setId);
      if (
        after &&
        (after.matter_id !== matter ||
          after.firm_id !== firm ||
          (!before &&
            (await sourceIds(c, 'criteria', input.setId)).some((id) => !union.includes(id))))
      )
        return null;
      await lockOperation(c, actor, input.operationId);
      const hash = requestHash({ kind: 'create-criteria', matter, ...input });
      const prior = await replayOperation(c, actor, input.operationId, hash);
      if (prior)
        return {
          criteria: await readCriteria(c, input.setId),
          receipt: criteriaReceipt(input.operationId, prior),
          replay: true,
        };
      if (after) throw new ReviewTableConflict('CRITERIA_EXISTS');
      const detail = createCriteriaSet(input, {
        matterId: matter,
        principalId: actor,
        createdAt: await now(c),
        sourceDocuments: inputs,
        sha256: canonicalDigest,
      });
      await c.query(
        'INSERT INTO workbench.review_criteria_sets(id,matter_id,firm_id,created_by,created_at,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
        [input.setId, matter, firm, actor, detail.set.createdAt, JSON.stringify(detail.set)],
      );
      await insertSources(c, 'criteria', input.setId, matter, firm, inputs);
      await insertVersion(c, detail, actor, input.operationId);
      const applied = operation('criteria', input.setId, 1, hash);
      await saveOperation(c, actor, input.operationId, applied);
      await outbox(c, input.setId, actor, matter, 'criteria-created', input.operationId, 1);
      return {
        criteria: detail,
        receipt: criteriaReceipt(input.operationId, applied),
        replay: false,
      };
    });
  }
  async reviseCriteria(
    actor: string,
    matter: string,
    id: string,
    raw: ReviseReviewCriteriaInput,
  ): Promise<ReviewCriteriaMutation | null> {
    if (!validIds(actor, matter, id)) return null;
    [actor, matter, id] = normal(actor, matter, id) as [string, string, string];
    const input = normalizeReviseReviewCriteriaInput(raw);
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm || !(await resourceAuthority(c, actor, matter, firm, 'criteria', id))) return null;
      await lockIdentity(c, 'criteria', id);
      await lockOperation(c, actor, input.operationId);
      const current = await readCriteria(c, id);
      const hash = requestHash({ kind: 'revise-criteria', matter, id, ...input });
      const prior = await replayOperation(c, actor, input.operationId, hash);
      if (prior)
        return {
          criteria: current,
          receipt: criteriaReceipt(input.operationId, prior),
          replay: true,
        };
      const next = reviseCriteriaSet(current, input, {
        principalId: actor,
        createdAt: await now(c),
        sha256: canonicalDigest,
      });
      await insertVersion(c, next, actor, input.operationId);
      const applied = operation('criteria', id, next.set.latestVersion, hash);
      await saveOperation(c, actor, input.operationId, applied);
      await outbox(
        c,
        id,
        actor,
        matter,
        'criteria-revised',
        input.operationId,
        applied.applied_revision,
      );
      return {
        criteria: next,
        receipt: criteriaReceipt(input.operationId, applied),
        replay: false,
      };
    });
  }
  async listTables(actor: string, matter: string) {
    if (!validIds(actor, matter)) return null;
    [actor, matter] = normal(actor, matter) as [string, string];
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm) return null;
      const r = await c.query<{ id: string }>(
        `SELECT t.id FROM workbench.review_tables t WHERE t.matter_id=$2
        AND NOT EXISTS(SELECT 1 FROM (${reviewTableSourceUnionSql('t.id')}) i
          WHERE NOT EXISTS(SELECT 1 FROM workbench.document_access a
            JOIN workbench.document_versions d ON d.id=a.document_version_id
              AND d.matter_id=a.matter_id AND d.firm_id=a.firm_id
            WHERE a.document_version_id=i.document_version_id AND a.principal_id=$1
              AND a.matter_id=t.matter_id AND a.firm_id=t.firm_id AND a.active
              AND d.metadata->>'mediaType'=ANY($3::text[])))
        ORDER BY t.updated_at DESC,t.id DESC LIMIT 101`,
        [actor, matter, LEGACY_SOURCE_MEDIA_TYPES],
      );
      const tables = [];
      for (const row of r.rows.slice(0, 100))
        if (await resourceAuthority(c, actor, matter, firm, 'table', row.id))
          tables.push((await readTable(c, row.id)).table);
      const result = {
        tables,
        scope: 'current-principal-authorized' as const,
        limit: 100 as const,
        hasMore: r.rows.length > 100,
        observedAt: await now(c),
      };
      assertContract('review-table-list', result);
      return result;
    });
  }
  async getTable(actor: string, matter: string, id: string) {
    if (!validIds(actor, matter, id)) return null;
    [actor, matter, id] = normal(actor, matter, id) as [string, string, string];
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm || !(await resourceAuthority(c, actor, matter, firm, 'table', id))) return null;
      return readTable(c, id);
    });
  }
  async createTable(
    actor: string,
    matter: string,
    raw: CreateReviewTableInput,
  ): Promise<ReviewTableMutation | null> {
    if (!validIds(actor, matter)) return null;
    [actor, matter] = normal(actor, matter) as [string, string];
    const input = normalizeCreateReviewTableInput(raw);
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm) return null;
      const criteriaCoordinates = await coordinates(c, 'criteria', input.criteriaSetId);
      if (
        !criteriaCoordinates ||
        criteriaCoordinates.matter_id !== matter ||
        criteriaCoordinates.firm_id !== firm
      )
        return null;
      const before = await coordinates(c, 'table', input.tableId);
      if (before && (before.matter_id !== matter || before.firm_id !== firm)) return null;
      const existingSources = [
        ...(await sourceIds(c, 'criteria', input.criteriaSetId)),
        ...(before ? await sourceIds(c, 'table', input.tableId) : []),
      ];
      const union = [...input.documentIds, ...existingSources];
      if (!(await lockSources(c, actor, matter, firm, union))) return null;
      if (!(await checkLockedLegacyOriginals(c, matter, firm, existingSources))) return null;
      if (
        !(await checkLockedLegacyOriginals(
          c,
          matter,
          firm,
          input.documentIds,
          tableSourceFormatRefusal,
        ))
      )
        return null;
      const inputs = await currentInputs(c, matter, firm, input.documentIds);
      if (!inputs) return null;
      const criteria = await readCriteria(c, input.criteriaSetId);
      const version = criteria.versions.find((v) => v.version === input.criteriaVersion);
      if (!version) return null;
      await lockIdentity(c, 'table', input.tableId);
      const after = await coordinates(c, 'table', input.tableId);
      if (
        after &&
        (after.matter_id !== matter ||
          after.firm_id !== firm ||
          (!before &&
            (await sourceIds(c, 'table', input.tableId)).some((id) => !union.includes(id))))
      )
        return null;
      await lockOperation(c, actor, input.operationId);
      const hash = requestHash({ kind: 'create-table', matter, ...input });
      const prior = await replayOperation(c, actor, input.operationId, hash);
      if (prior)
        return {
          table: await readTable(c, input.tableId),
          receipt: tableReceipt(input.operationId, prior),
          replay: true,
        };
      if (after) throw new ReviewTableConflict('TABLE_EXISTS');
      return insertTable(c, actor, matter, firm, input, version, inputs, hash, await now(c));
    });
  }
  async changeCell(
    actor: string,
    matter: string,
    id: string,
    row: string,
    criterion: string,
    raw: ChangeReviewTableCellInput,
  ): Promise<ReviewTableMutation | null> {
    if (!validIds(actor, matter, id, row, criterion)) return null;
    [actor, matter, id, row, criterion] = normal(actor, matter, id, row, criterion) as [
      string,
      string,
      string,
      string,
      string,
    ];
    const input = normalizeChangeReviewTableCellInput(raw);
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm || !(await resourceAuthority(c, actor, matter, firm, 'table', id))) return null;
      await lockOperation(c, actor, input.operationId); // Source authority precedes replay and resource mutation locks.
      await c.query('SELECT id FROM workbench.review_tables WHERE id=$1 FOR UPDATE', [id]);
      const detail = await readTable(c, id);
      const current = detail.cells.find(
        (cell) => cell.rowDocumentVersionId === row && cell.criterionId === criterion,
      );
      const question = detail.criteriaVersion.criteria.find((q) => q.id === criterion);
      if (!current || !question) return null;
      const hash = requestHash({ operation: 'change-cell', matter, id, row, criterion, ...input });
      const prior = await replayOperation(c, actor, input.operationId, hash);
      if (prior)
        return { table: detail, receipt: tableReceipt(input.operationId, prior), replay: true };
      if (input.kind === 'answer' && input.answer.state === 'answered')
        await validateTableAnswerSpans(
          c,
          detail.table.inputDocuments.find((i) => i.documentVersionId === row)!,
          input.answer.spanIds,
          id,
        );
      const createdAt = await now(c);
      const next = changeReviewTableCell(current, question, input, {
        principalId: actor,
        createdAt,
      });
      return writeCellChange(
        c,
        actor,
        matter,
        id,
        row,
        criterion,
        input,
        detail,
        current,
        next,
        hash,
        createdAt,
      );
    });
  }
  async cellHistory(actor: string, matter: string, id: string, row: string, criterion: string) {
    if (!validIds(actor, matter, id, row, criterion)) return null;
    [actor, matter, id, row, criterion] = normal(actor, matter, id, row, criterion) as [
      string,
      string,
      string,
      string,
      string,
    ];
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm || !(await resourceAuthority(c, actor, matter, firm, 'table', id))) return null;
      const detail = await readTable(c, id);
      const current = detail.cells.find(
        (cell) => cell.rowDocumentVersionId === row && cell.criterionId === criterion,
      );
      const question = detail.criteriaVersion.criteria.find(
        (question) => question.id === criterion,
      );
      if (!current || !question) return null;
      const r = await c.query<{ metadata: unknown }>(
        'SELECT metadata FROM workbench.review_table_cell_events WHERE table_id=$1 AND document_version_id=$2 AND criterion_id=$3 ORDER BY revision',
        [id, row, criterion],
      );
      const events: ReviewTableCellEvent[] = r.rows.map((r, index) => {
        assertContract('review-table-cell-event', r.metadata);
        const event = r.metadata;
        validateReviewTableCell(event.cell, question);
        if (
          event.tableId !== id ||
          event.cell.rowDocumentVersionId !== row ||
          event.cell.criterionId !== criterion ||
          event.cell.revision !== index + 1 ||
          event.createdBy !== event.cell.updatedBy ||
          event.createdAt !== event.cell.updatedAt
        )
          throw new Error('Invalid persisted cell history identity');
        return event;
      });
      if (
        events.length !== current.revision ||
        (current.revision > 0 &&
          canonicalReviewTableJson(events.at(-1)?.cell) !== canonicalReviewTableJson(current))
      )
        throw new Error('Incomplete persisted cell history');
      const result = { tableId: id, rowDocumentVersionId: row, criterionId: criterion, events };
      assertContract('review-table-cell-history', result);
      return result;
    });
  }
}
export async function validateTableAnswerSpans(
  c: PoolClient,
  input: ReviewCriteriaDetail['set']['sourceDocuments'][number],
  ids: readonly string[],
  tableId: string,
) {
  for (const id of ids) {
    const r = await c.query<{ s: unknown; d: unknown; e: unknown }>(
      `SELECT s.metadata AS s,d.metadata AS d,e.metadata AS e FROM workbench.evidence_spans s JOIN workbench.document_versions d ON d.id=s.document_version_id JOIN workbench.extraction_versions e ON e.id=s.extraction_version_id AND e.document_version_id=d.id WHERE s.id=$1 AND s.document_version_id=$2 AND s.extraction_version_id=$3 AND NOT EXISTS(SELECT 1 FROM workbench.table_assistance_saved_spans linked JOIN workbench.table_assistance_saves saved ON saved.id=linked.save_id WHERE linked.span_id=s.id AND saved.table_id<>$4) AND NOT EXISTS(SELECT 1 FROM workbench.assessment_result_spans assessment WHERE assessment.span_id=s.id)`,
      [id, input.documentVersionId, input.extractionVersionId, tableId],
    );
    const found = r.rows[0];
    if (!found) throw new ReviewTableError('INVALID_CELL_ANSWER');
    assertDocumentVersion(found.d);
    assertExtractionVersion(found.e);
    assertSourceSpan(found.s);
    if (
      found.d.contentSha256 !== input.documentContentSha256 ||
      found.e.textSha256 !== input.extractionTextSha256
    )
      throw new ReviewTableError('INVALID_CELL_ANSWER');
    resolveEvidence(
      { documentVersion: found.d, extractionVersion: found.e, span: found.s },
      sha256,
    );
  }
}
