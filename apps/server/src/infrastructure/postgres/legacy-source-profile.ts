import type { PoolClient } from 'pg';
import {
  LEGACY_SOURCE_MEDIA_TYPES,
  requireLegacyMediaType,
  SourceProfileUnavailable,
  SourceProfileUnsupported,
} from '../../application/source-profile.js';
import { RepositoryAccessDenied } from './repository-errors.js';

/** Caller owns a repeatable-read transaction and current matter-policy locks. The whole
 * metadata scope precedes pagination, projection readiness and all count/content disclosure. */
export async function requireLegacyCollectionProfile(
  client: PoolClient,
  actor: string,
  matter: string,
  firm: string,
): Promise<void> {
  const committed = await client.query<{ id: string }>(
    `SELECT d.id
    FROM workbench.document_versions d
    JOIN workbench.document_access a ON a.document_version_id=d.id
      AND a.matter_id=d.matter_id AND a.firm_id=d.firm_id AND a.principal_id=$1 AND a.active
    WHERE d.matter_id=$2 AND d.firm_id=$3
      AND (d.metadata->>'mediaType'=ANY($4::text[])) IS NOT TRUE
    ORDER BY d.id LIMIT 1`,
    [actor, matter, firm, LEGACY_SOURCE_MEDIA_TYPES],
  );
  const document = committed.rows[0];
  if (document) {
    const grant = await client.query<{ firm: string | null }>(
      'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm',
      [actor, matter, document.id],
    );
    if (grant.rows[0]?.firm !== firm) throw new RepositoryAccessDenied();
    throw new SourceProfileUnsupported();
  }

  // Completed jobs are visible only as their committed originals with a current grant.
  // Do not wait behind a worker that owns the run and is waiting for policy locks.
  const retained = await client.query<{ id: string }>(
    `SELECT r.id
    FROM workbench.ingestion_jobs j
    JOIN workbench.execution_runs r
      ON (r.id,r.firm_id,r.matter_id,r.subject_id)=(j.id,j.firm_id,j.matter_id,j.subject_id)
    WHERE j.subject_id=$1 AND j.matter_id=$2 AND j.firm_id=$3
      AND r.snapshot->>'status' IS DISTINCT FROM 'completed'
      AND (j.media_type=ANY($4::text[])) IS NOT TRUE
    ORDER BY r.id LIMIT 1`,
    [actor, matter, firm, LEGACY_SOURCE_MEDIA_TYPES],
  );
  const job = retained.rows[0];
  if (!job) return;
  const locked = await client.query(
    `SELECT 1 FROM workbench.execution_runs r
    WHERE r.subject_id=$1 AND r.matter_id=$2 AND r.firm_id=$3 AND r.id=$4
    FOR SHARE OF r NOWAIT`,
    [actor, matter, firm, job.id],
  );
  if (!locked.rows.length) throw new RepositoryAccessDenied();
  throw new SourceProfileUnsupported();
}

/** Whole-collection guard and projection use the same database snapshot. */
export async function lockLegacyCollection(
  client: PoolClient,
  actor: string,
  matter: string,
): Promise<boolean> {
  await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await client.query("SET LOCAL statement_timeout='5000ms'");
  await client.query("SET LOCAL lock_timeout='500ms'");
  const authority = await client.query<{ firm: string | null }>(
    'SELECT workbench.lock_authorized_matter($1,$2) AS firm',
    [actor, matter],
  );
  const firm = authority.rows[0]?.firm;
  if (!firm) return false;
  await requireLegacyCollectionProfile(client, actor, matter, firm);
  return true;
}

/** Individual legacy requests classify only their authorized original before reading text or bytes. */
export async function lockLegacyDocument(
  client: PoolClient,
  actor: string,
  matter: string,
  id: string,
): Promise<boolean> {
  await client.query("SET LOCAL lock_timeout='500ms'");
  const authority = await client.query<{ firm: string | null }>(
    'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm',
    [actor, matter, id],
  );
  const firm = authority.rows[0]?.firm;
  if (!firm) return false;
  const result = await client.query<{ media_type: string | null }>(
    "SELECT metadata->>'mediaType' AS media_type FROM workbench.document_versions WHERE id=$1 AND matter_id=$2 AND firm_id=$3",
    [id, matter, firm],
  );
  if (!result.rows[0]) return false;
  requireLegacyMediaType(result.rows[0].media_type);
  return true;
}

/** Caller holds grants for every original. This check reads only immutable format metadata. */
export async function checkLockedLegacyOriginals(
  client: PoolClient,
  matter: string,
  firm: string,
  ids: readonly string[],
  refusal?: string,
): Promise<boolean> {
  const distinct = [...new Set(ids)];
  if (!distinct.length) return true;
  const result = await client.query<{ count: number; compatible: boolean }>(
    `SELECT count(*)::integer AS count,
      bool_and((metadata->>'mediaType'=ANY($4::text[])) IS TRUE) AS compatible
    FROM workbench.document_versions WHERE matter_id=$1 AND firm_id=$2 AND id=ANY($3::uuid[])`,
    [matter, firm, distinct, LEGACY_SOURCE_MEDIA_TYPES],
  );
  const row = result.rows[0];
  if (row?.count !== distinct.length) return false;
  if (!row.compatible && refusal) throw new SourceProfileUnsupported(refusal);
  return row.compatible;
}

export function translateLegacyReadFailure(error: unknown): never {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    ['55P03', '40001', '57014'].includes(String(error.code))
  )
    throw new SourceProfileUnavailable();
  throw error;
}
