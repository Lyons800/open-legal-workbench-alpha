import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  assertContract,
  type FirmCriteriaDetail,
  type FirmCriteriaMutation,
  type FirmCriteriaVersion,
  type FirmCriteriaAdoption,
} from '@open-legal-workbench/contracts';
import { FirmCriteriaConflict } from '../../application/firm-criteriaports.js';
import {
  canonicalReviewTableJson,
  validateFirmCriteriaDetail,
  validateFirmCriteriaVersion,
  validateReviewCriteriaVersion,
} from '../../modules/review-tables/index.js';
import { sha256 } from './review-table-records.js';
export async function firmActor(c: PoolClient, actor: string, publisher = false) {
  const a = await c.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_active_principal($1) AS firm_id',
    [actor],
  );
  const firm = a.rows[0]?.firm_id;
  if (!firm) return null;
  const p = await c.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_criteria_library_publisher($1) AS firm_id',
    [actor],
  );
  const canPublish = p.rows[0]?.firm_id === firm;
  return publisher && !canPublish ? null : { firm, canPublish };
}
export async function lockFirmItem(c: PoolClient, id: string, firm: string, write = false) {
  await c.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('firm-criteria-item:'||$1::text,0))",
    [id],
  );
  const r = await c.query(
    `SELECT id FROM workbench.firm_criteria_items WHERE id=$1 AND firm_id=$2 ${write ? 'FOR UPDATE' : 'FOR SHARE'}`,
    [id, firm],
  );
  return r.rows.length === 1;
}
export async function readFirmCriteria(
  c: PoolClient,
  id: string,
  canPublish: boolean,
): Promise<FirmCriteriaDetail> {
  const rows = await c.query<{
    id: string;
    firm_id: string;
    revision: number;
    created_by: string;
    created_at: Date;
  }>(
    'SELECT id,firm_id,revision,created_by,created_at FROM workbench.firm_criteria_items WHERE id=$1',
    [id],
  );
  const item = rows.rows[0];
  if (!item) throw new Error('Missing authorized firm criteria');
  const versions = await c.query<{
    metadata: unknown;
    version: number;
    digest: string;
    created_by: string;
  }>(
    'SELECT metadata,version,digest,created_by FROM workbench.firm_criteria_versions WHERE item_id=$1 ORDER BY version',
    [id],
  );
  const content: FirmCriteriaVersion[] = versions.rows.map((row) => {
    assertContract('firm-criteria-version', row.metadata);
    if (
      row.metadata.itemId !== id ||
      row.metadata.firmId !== item.firm_id ||
      row.metadata.version !== row.version ||
      row.metadata.sha256 !== row.digest ||
      row.metadata.createdBy !== row.created_by
    )
      throw new Error('Invalid firm criteria version coordinates');
    return row.metadata;
  });
  const events = await c.query<{
    version: number;
    digest: string;
    status: 'published' | 'withdrawn';
    revision: number;
    note: string;
    actor_id: string;
    created_at: Date;
  }>(
    'SELECT version,digest,status,revision,note,actor_id,created_at FROM workbench.firm_criteria_publication_events WHERE item_id=$1 ORDER BY revision',
    [id],
  );
  const history = events.rows.map((e) => ({
    version: e.version,
    sha256: e.digest,
    status: e.status,
    revision: e.revision,
    note: e.note,
    createdBy: e.actor_id,
    createdAt: e.created_at.toISOString(),
  }));
  const latest = new Map(history.map((e) => [e.version, e]));
  return validateFirmCriteriaDetail(
    {
      item: {
        schemaVersion: 1,
        id: item.id,
        firmId: item.firm_id,
        revision: item.revision,
        createdBy: item.created_by,
        createdAt: item.created_at.toISOString(),
      },
      versions: content,
      publications: [...latest.values()].sort((a, b) => a.version - b.version),
      history,
      canPublish,
    },
    (text) => sha256(Buffer.from(text)),
  );
}
export interface FirmOperation {
  item_id: string;
  applied_revision: number;
  version: number;
  digest: string;
  request_sha256: string;
}
export async function firmOperation(c: PoolClient, actor: string, op: string, hash: string) {
  await c.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('firm-criteria-operation:'||$1::text||':'||$2::text,0))",
    [actor, op],
  );
  const r = await c.query<FirmOperation>(
    'SELECT item_id,applied_revision,version,digest,request_sha256 FROM workbench.firm_criteria_operations WHERE actor_id=$1 AND operation_id=$2',
    [actor, op],
  );
  const prior = r.rows[0];
  if (prior && prior.request_sha256 !== hash) throw new FirmCriteriaConflict();
  return prior;
}
export const firmReceipt = (operationId: string, r: FirmOperation) => ({
  operationId,
  itemId: r.item_id,
  version: r.version,
  sha256: r.digest,
  appliedRevision: r.applied_revision,
});
export async function appendFirmEvent(
  c: PoolClient,
  actor: string,
  id: string,
  op: string,
  revision: number,
  version: FirmCriteriaVersion,
  status: 'published' | 'withdrawn',
  note: string,
  time: string,
  request: string,
): Promise<FirmCriteriaMutation> {
  await c.query(
    'INSERT INTO workbench.firm_criteria_publication_events(item_id,revision,version,digest,status,note,actor_id,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [id, revision, version.version, version.sha256, status, note, actor, op, time],
  );
  const operation = {
    item_id: id,
    applied_revision: revision,
    version: version.version,
    digest: version.sha256,
    request_sha256: request,
  };
  await c.query(
    'INSERT INTO workbench.firm_criteria_operations(actor_id,operation_id,item_id,applied_revision,version,digest,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [actor, op, id, revision, version.version, version.sha256, request],
  );
  await c.query(
    'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
    [
      randomUUID(),
      `firm-criteria.${status}`,
      id,
      JSON.stringify({ resourceId: id, principalId: actor, operationId: op, revision }),
    ],
  );
  return {
    firmCriteria: await readFirmCriteria(c, id, true),
    receipt: firmReceipt(op, operation),
    replay: false,
  };
}
export async function readAdoption(
  c: PoolClient,
  set: string,
): Promise<FirmCriteriaAdoption | null> {
  const r = await c.query<{
    metadata: unknown;
    criteria_set_id: string;
    matter_id: string;
    firm_id: string;
    criteria_version: number;
    criteria_digest: string;
    item_id: string;
    item_version: number;
    item_digest: string;
    adopted_by: string;
    adopted_at: Date;
    operation_id: string;
  }>('SELECT * FROM workbench.criteria_library_adoptions WHERE criteria_set_id=$1', [set]);
  if (!r.rows[0]) return null;
  const row = r.rows[0];
  assertContract('firm-criteria-adoption', row.metadata);
  const expected = {
    schemaVersion: 1,
    firmId: row.firm_id,
    matterId: row.matter_id,
    criteriaSetId: row.criteria_set_id,
    criteriaVersion: row.criteria_version,
    criteriaSha256: row.criteria_digest,
    itemId: row.item_id,
    itemVersion: row.item_version,
    itemSha256: row.item_digest,
    adoptedBy: row.adopted_by,
    adoptedAt: row.adopted_at.toISOString(),
  };
  const bound = await c.query<{
    local_metadata: unknown;
    local_set: unknown;
    local_digest: string;
    local_actor: string;
    local_operation: string;
    firm_metadata: unknown;
    firm_digest: string;
    firm_actor: string;
  }>(
    `SELECT l.metadata AS local_metadata,s.metadata AS local_set,l.digest AS local_digest,
       l.created_by AS local_actor,l.operation_id AS local_operation,
       v.metadata AS firm_metadata,v.digest AS firm_digest,v.created_by AS firm_actor
     FROM workbench.review_criteria_versions l
     JOIN workbench.review_criteria_sets s ON s.id=l.criteria_set_id
     JOIN workbench.firm_criteria_versions v ON v.item_id=$2 AND v.version=$3 AND v.firm_id=$4
     WHERE l.criteria_set_id=$1 AND l.version=1`,
    [set, row.item_id, row.item_version, row.firm_id],
  );
  const versions = bound.rows[0];
  if (!versions) throw new Error('Missing immutable Library adoption versions');
  assertContract('review-criteria-set', versions.local_set);
  assertContract('review-criteria-version', versions.local_metadata);
  assertContract('firm-criteria-version', versions.firm_metadata);
  const digest = (text: string) => sha256(Buffer.from(text));
  const local = validateReviewCriteriaVersion(versions.local_metadata, digest);
  const published = validateFirmCriteriaVersion(versions.firm_metadata, digest);
  if (
    canonicalReviewTableJson(expected) !== canonicalReviewTableJson(row.metadata) ||
    row.criteria_set_id !== set ||
    row.criteria_version !== 1 ||
    local.setId !== set ||
    local.matterId !== row.matter_id ||
    local.version !== 1 ||
    local.sha256 !== row.criteria_digest ||
    versions.local_digest !== row.criteria_digest ||
    local.createdBy !== row.adopted_by ||
    versions.local_actor !== row.adopted_by ||
    versions.local_operation !== row.operation_id ||
    local.createdAt !== expected.adoptedAt ||
    versions.local_set.id !== set ||
    versions.local_set.matterId !== row.matter_id ||
    versions.local_set.createdBy !== row.adopted_by ||
    versions.local_set.createdAt !== expected.adoptedAt ||
    versions.local_set.sourceDocuments.length !== 0 ||
    local.sourceDocuments.length !== 0 ||
    published.sourceDocuments.length !== 0 ||
    published.itemId !== row.item_id ||
    published.firmId !== row.firm_id ||
    published.version !== row.item_version ||
    published.sha256 !== row.item_digest ||
    versions.firm_digest !== row.item_digest ||
    published.createdBy !== versions.firm_actor ||
    local.title !== published.title ||
    local.instructions !== published.instructions ||
    local.provenance !== published.provenance ||
    canonicalReviewTableJson(local.criteria) !== canonicalReviewTableJson(published.criteria)
  )
    throw new Error('Invalid immutable Library adoption binding');
  return row.metadata;
}
