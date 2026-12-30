import type { Pool } from 'pg';
import {
  assertContract,
  type CreatePublishedReviewTableInput,
  type PublishedReviewTableMutation,
} from '@open-legal-workbench/contracts';
import { ReviewTableConflict } from '../../application/review-tableports.js';
import { FirmCriteriaConflict } from '../../application/firm-criteriaports.js';
import {
  canonicalReviewTableJson,
  normalizeCreatePublishedReviewTableInput,
} from '../../modules/review-tables/index.js';
import { transaction } from './repository.js';
import { databaseNow } from './execution-repository.js';
import { lockFirmItem, readAdoption, readFirmCriteria } from './firm-criteria-records.js';
import {
  validIds,
  matterAuthority,
  coordinates,
  sourceIds,
  lockSources,
  lockIdentity,
  lockOperation,
  requestHash,
  replayOperation,
  readTable,
  tableSourceFormatRefusal,
} from './review-table-records.js';
import { readReviewTableInputBinding } from './review-table-inputs.js';
import { checkLockedLegacyOriginals } from './legacy-source-profile.js';
import { insertAdoption, insertTable } from './review-table-writes.js';

/** The table owner commits one exact publication adoption and unanswered table, or neither. */
export async function createPublishedTable(
  pool: Pool,
  actor: string,
  matter: string,
  raw: CreatePublishedReviewTableInput,
): Promise<PublishedReviewTableMutation | null> {
  if (!validIds(actor, matter)) return null;
  actor = actor.toLowerCase();
  matter = matter.toLowerCase();
  const input = normalizeCreatePublishedReviewTableInput(raw);
  return transaction(pool, async (c) => {
    const firm = await matterAuthority(c, actor, matter);
    if (!firm) return null;
    const resources = [
      { kind: 'criteria' as const, id: input.criteriaSetId },
      { kind: 'table' as const, id: input.tableId },
    ];
    const selectedIds = input.inputDocuments.map((entry) => entry.documentVersionId);
    const existingSources = new Set<string>();
    for (const resource of resources) {
      const found = await coordinates(c, resource.kind, resource.id);
      if (!found) continue;
      if (found.matter_id !== matter || found.firm_id !== firm) return null;
      for (const id of await sourceIds(c, resource.kind, resource.id)) existingSources.add(id);
    }
    const union = new Set([...selectedIds, ...existingSources]);
    if (!(await lockSources(c, actor, matter, firm, [...union]))) return null;
    if (!(await checkLockedLegacyOriginals(c, matter, firm, [...existingSources]))) return null;
    const exactInputs = [];
    for (const selected of input.inputDocuments) {
      const resolved = await readReviewTableInputBinding(
        c,
        matter,
        firm,
        selected.documentVersionId,
      );
      if (!resolved) return null;
      exactInputs.push(resolved.input);
    }
    if (canonicalReviewTableJson(exactInputs) !== canonicalReviewTableJson(input.inputDocuments))
      throw new ReviewTableConflict('TABLE_OPERATION_CONFLICT');
    if (!(await checkLockedLegacyOriginals(c, matter, firm, selectedIds, tableSourceFormatRefusal)))
      return null;
    if (!(await lockFirmItem(c, input.itemId, firm))) return null;
    const published = await readFirmCriteria(c, input.itemId, false);
    const version = published.versions[input.itemVersion - 1];
    if (
      !version ||
      version.sha256 !== input.itemSha256 ||
      published.publications[input.itemVersion - 1]?.status !== 'published'
    )
      throw new FirmCriteriaConflict();
    // Source policy always precedes resources; every entry point uses criteria before table.
    for (const resource of resources) await lockIdentity(c, resource.kind, resource.id);
    for (const resource of resources) {
      const found = await coordinates(c, resource.kind, resource.id);
      if (
        found &&
        (found.matter_id !== matter ||
          found.firm_id !== firm ||
          (await sourceIds(c, resource.kind, resource.id)).some((id) => !union.has(id)))
      )
        return null;
    }
    for (const op of [input.operationId, input.adoptionOperationId].sort())
      await lockOperation(c, actor, op);
    const hash = requestHash({ kind: 'create-published-review-table', matter, ...input });
    const tablePrior = await replayOperation(c, actor, input.operationId, hash);
    const criteriaPrior = await replayOperation(c, actor, input.adoptionOperationId, hash);
    const receipt = {
      kind: 'table' as const,
      operationId: input.operationId,
      resourceId: input.tableId,
      appliedRevision: 0 as const,
    };
    const criteriaReceipt = {
      kind: 'criteria' as const,
      operationId: input.adoptionOperationId,
      resourceId: input.criteriaSetId,
      appliedRevision: 1 as const,
    };
    if (tablePrior || criteriaPrior) {
      if (
        !tablePrior ||
        !criteriaPrior ||
        tablePrior.resource_kind !== 'table' ||
        tablePrior.resource_id !== input.tableId ||
        tablePrior.applied_revision !== 0 ||
        criteriaPrior.resource_kind !== 'criteria' ||
        criteriaPrior.resource_id !== input.criteriaSetId ||
        criteriaPrior.applied_revision !== 1
      )
        throw new ReviewTableConflict('TABLE_OPERATION_CONFLICT');
      const origin = await readAdoption(c, input.criteriaSetId);
      const table = await readTable(c, input.tableId);
      const binding = await c.query<{ matches: boolean }>(
        `SELECT (t.operation_id=$2 AND t.created_by=$3 AND t.created_at=a.adopted_at
           AND a.operation_id=$4) AS matches FROM workbench.review_tables t
         JOIN workbench.criteria_library_adoptions a ON a.criteria_set_id=t.criteria_set_id
         WHERE t.id=$1`,
        [input.tableId, input.operationId, actor, input.adoptionOperationId],
      );
      if (
        !origin ||
        !binding.rows[0]?.matches ||
        origin.matterId !== matter ||
        origin.adoptedBy !== actor ||
        origin.itemId !== input.itemId ||
        origin.itemVersion !== input.itemVersion ||
        origin.itemSha256 !== input.itemSha256 ||
        table.table.matterId !== matter ||
        table.table.criteriaSetId !== input.criteriaSetId ||
        table.table.criteriaVersion !== 1 ||
        table.table.criteriaSha256 !== origin.criteriaSha256 ||
        table.table.title !== input.title ||
        table.table.createdBy !== actor ||
        table.table.createdAt !== origin.adoptedAt ||
        canonicalReviewTableJson(table.table.inputDocuments) !==
          canonicalReviewTableJson(exactInputs)
      )
        throw new ReviewTableConflict('TABLE_OPERATION_CONFLICT');
      return { table, origin, criteriaReceipt, receipt, replay: true };
    }
    for (const resource of resources)
      if (await coordinates(c, resource.kind, resource.id))
        throw new ReviewTableConflict('TABLE_OPERATION_CONFLICT');
    const time = new Date(await databaseNow(c)).toISOString();
    const adopted = await insertAdoption(
      c,
      actor,
      matter,
      firm,
      {
        operationId: input.adoptionOperationId,
        setId: input.criteriaSetId,
        itemId: input.itemId,
        version: input.itemVersion,
        sha256: input.itemSha256,
      },
      version,
      hash,
      time,
    );
    await insertTable(
      c,
      actor,
      matter,
      firm,
      {
        operationId: input.operationId,
        tableId: input.tableId,
        criteriaSetId: input.criteriaSetId,
        criteriaVersion: 1,
        title: input.title,
        documentIds: exactInputs.map((entry) => entry.documentVersionId),
      },
      adopted.criteria.versions[0]!,
      exactInputs,
      hash,
      time,
    );
    const result = {
      table: await readTable(c, input.tableId),
      origin: adopted.origin,
      criteriaReceipt,
      receipt,
      replay: false,
    };
    assertContract('published-review-table-mutation', result);
    return result;
  });
}
