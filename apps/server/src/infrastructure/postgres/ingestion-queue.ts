import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { IngestionErrorCode, IngestionLease } from '../../application/workerports.js';
import {
  assertLease,
  cancelRun,
  claimRun,
  completeRun,
  createRun,
  exhaustRun,
  failRun,
  heartbeatRun,
  RunConflict,
  type Run,
} from '../../modules/execution/domain.js';
import { assertSubjectAccess, databaseNow, persistRunTransition } from './execution-repository.js';
import { RepositoryAccessDenied, transaction } from './repository.js';

export const LEGACY_INTAKE_PROFILE = 'docx-txt-intake-v1';
export const PDF_INTAKE_PROFILE = 'native-pdf-intake-v1';
const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const codes = new Set<IngestionErrorCode>([
  'INVALID_DOCUMENT',
  'EXTRACTION_UNAVAILABLE',
  'EXTRACTION_TIMEOUT',
  'ATTEMPTS_EXHAUSTED',
  'ACCESS_REVOKED',
  'INTERNAL_ERROR',
]);
export interface IngestionJobRow {
  id: string;
  matter_id: string;
  filename: string;
  media_type: string;
  byte_length: number;
  max_attempts: number;
  created_at: Date;
  updated_at: Date;
  error_code: IngestionErrorCode | null;
  snapshot: Run;
}
export interface IngestionQueueRow extends IngestionJobRow {
  subject_id: string;
  firm_id: string;
  document_version_id: string;
  extraction_version_id: string;
  original_bytes: Buffer;
  content_sha256: string;
  input_sha256: string;
  intake_profile: typeof LEGACY_INTAKE_PROFILE | typeof PDF_INTAKE_PROFILE;
  pdf_page_map_id: string | null;
  pdf_configuration_sha256: string | null;
  pdf_error_code: string | null;
}
export type IngestionProfileGuard = (row: IngestionQueueRow) => boolean;
export const isLegacyIngestion: IngestionProfileGuard = (row) =>
  row.intake_profile === LEGACY_INTAKE_PROFILE && ['text/plain', docx].includes(row.media_type);
export const isSupportedIngestion: IngestionProfileGuard = (row) =>
  isLegacyIngestion(row) ||
  (row.intake_profile === PDF_INTAKE_PROFILE && row.media_type === 'application/pdf');
export interface IngestionClaimScope {
  readonly includeLegacy: boolean;
  /** Only an actually probed, available, non-quarantined exact runtime may supply this digest. */
  readonly pdfConfigurationSha256: () => string | null;
}
export const legacyIngestionScope: IngestionClaimScope = Object.freeze({
  includeLegacy: true,
  pdfConfigurationSha256: () => null,
});
export async function lockIngestion(c: PoolClient, id: string): Promise<IngestionQueueRow | null> {
  const r = await c.query<IngestionQueueRow>(
    `SELECT j.*,octet_length(j.original_bytes) AS byte_length,r.snapshot
    FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r ON r.id=j.id WHERE j.id=$1 FOR UPDATE OF r`,
    [id],
  );
  return r.rows[0] ?? null;
}
export async function ingestionEvent(c: PoolClient, id: string, matter: string, type: string) {
  await c.query(
    `INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)`,
    [randomUUID(), type, id, JSON.stringify({ jobId: id, matterId: matter })],
  );
}
export async function updateIngestion(
  c: PoolClient,
  row: IngestionQueueRow,
  next: Run,
  code: IngestionErrorCode | null,
  type: string,
  delayMs = 0,
  pdfCode: string | null = null,
) {
  await persistRunTransition(c, row.snapshot, next);
  if (row.intake_profile === LEGACY_INTAKE_PROFILE) {
    // Preserve the old role's exact legacy update surface; PDF outcome is constrained NULL here.
    await c.query(
      `UPDATE workbench.ingestion_jobs SET updated_at=clock_timestamp(),
      available_at=clock_timestamp()+$3*interval '1 millisecond',error_code=$2 WHERE id=$1`,
      [row.id, code, delayMs],
    );
  } else {
    await c.query(
      `UPDATE workbench.ingestion_jobs SET updated_at=clock_timestamp(),
      available_at=clock_timestamp()+$3*interval '1 millisecond',error_code=$2,pdf_error_code=$4 WHERE id=$1`,
      [row.id, code, delayMs, pdfCode],
    );
  }
  await ingestionEvent(c, row.id, row.matter_id, type);
}
export async function authorizeIngestion(
  c: PoolClient,
  row: IngestionQueueRow,
  options: { readonly cancelRevoked?: boolean } = {},
) {
  try {
    if (row.snapshot.status === 'completed') {
      const r = await c.query<{ firm_id: string | null }>(
        'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm_id',
        [row.subject_id, row.matter_id, row.document_version_id],
      );
      if (r.rows[0]?.firm_id !== row.firm_id) return false;
    } else await assertSubjectAccess(c, row.snapshot);
    return true;
  } catch (error) {
    if (!(error instanceof RepositoryAccessDenied)) throw error;
    if (
      options.cancelRevoked !== false &&
      (row.snapshot.status === 'queued' || row.snapshot.status === 'running')
    )
      await updateIngestion(
        c,
        row,
        cancelRun(row.snapshot),
        'ACCESS_REVOKED',
        'ingestion.cancelled',
      );
    return false;
  }
}
export function activeIngestion(row: IngestionQueueRow, lease: IngestionLease, now: number) {
  try {
    assertLease(row.snapshot, lease.workerId, lease.fence, now);
    return true;
  } catch (error) {
    if (error instanceof RunConflict) return false;
    throw error;
  }
}
function capability(scope: IngestionClaimScope) {
  const sha = scope.pdfConfigurationSha256();
  if (sha !== null && (typeof sha !== 'string' || !/^[a-f0-9]{64}$/u.test(sha)))
    throw new TypeError('Invalid PDF claim capability');
  return sha;
}
/** One selector and one kernel transition shared by both facades. */
export async function claimIngestion(
  pool: Pool,
  workerId: string,
  leaseMs: number,
  scope = legacyIngestionScope,
) {
  if (
    !workerId ||
    workerId.length > 128 ||
    !Number.isSafeInteger(leaseMs) ||
    leaseMs < 100 ||
    leaseMs > 300000
  )
    throw new RunConflict('Invalid worker lease');
  for (let skipped = 0; skipped < 32; skipped++) {
    const sha = capability(scope);
    const result = await transaction(pool, async (c) => {
      const r = await c.query<IngestionQueueRow>(
        `SELECT j.*,octet_length(j.original_bytes) AS byte_length,r.snapshot
        FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r ON r.id=j.id
        WHERE (($1 AND j.intake_profile='docx-txt-intake-v1'
          AND j.media_type IN ('text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document'))
          OR ($2::text IS NOT NULL AND j.intake_profile='native-pdf-intake-v1' AND j.media_type='application/pdf' AND j.pdf_configuration_sha256=$2))
          AND ((r.snapshot->>'status'='queued' AND j.available_at<=clock_timestamp())
            OR (r.snapshot->>'status'='running' AND (r.snapshot->'lease'->>'expiresAtMs')::numeric<=extract(epoch FROM clock_timestamp())*1000))
        ORDER BY j.available_at,j.created_at,j.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED`,
        [scope.includeLegacy, sha],
      );
      const row = r.rows[0];
      if (!row) return { done: true, lease: null };
      if (!(await authorizeIngestion(c, row))) return { done: false, lease: null };
      const now = await databaseNow(c);
      // Recheck after connection and authority awaits. Unavailability consumes no attempt.
      if (
        row.intake_profile === PDF_INTAKE_PROFILE &&
        capability(scope) !== row.pdf_configuration_sha256
      )
        return { done: true, lease: null };
      if (row.snapshot.attempt >= row.max_attempts) {
        await updateIngestion(
          c,
          row,
          exhaustRun(row.snapshot, now, row.max_attempts),
          'ATTEMPTS_EXHAUSTED',
          'ingestion.failed',
        );
        return { done: false, lease: null };
      }
      const next = claimRun(row.snapshot, workerId, now, leaseMs, row.max_attempts);
      await updateIngestion(c, row, next, null, 'ingestion.started');
      return { done: true, lease: Object.freeze({ jobId: row.id, workerId, fence: next.fence }) };
    });
    if (result.done) return result.lease;
  }
  return null;
}
export async function readActiveIngestion<T>(
  pool: Pool,
  lease: IngestionLease,
  accepts: IngestionProfileGuard,
  read: (c: PoolClient, row: IngestionQueueRow) => Promise<T | null> | T | null,
): Promise<T | null> {
  return transaction(pool, async (c) => {
    const row = await lockIngestion(c, lease.jobId);
    if (
      !row ||
      !accepts(row) ||
      !(await authorizeIngestion(c, row)) ||
      !activeIngestion(row, lease, await databaseNow(c))
    )
      return null;
    const result = await read(c, row);
    // A profile-specific metadata read may await after the first fence check.
    if (result === null) return null;
    return activeIngestion(row, lease, await databaseNow(c)) ? result : null;
  });
}
export async function heartbeatIngestion(
  pool: Pool,
  lease: IngestionLease,
  leaseMs: number,
  accepts = isLegacyIngestion,
) {
  return transaction(pool, async (c) => {
    const row = await lockIngestion(c, lease.jobId);
    if (!row || !accepts(row) || !(await authorizeIngestion(c, row))) return false;
    const now = await databaseNow(c);
    if (!activeIngestion(row, lease, now)) return false;
    await persistRunTransition(
      c,
      row.snapshot,
      heartbeatRun(row.snapshot, lease.workerId, lease.fence, now, leaseMs),
    );
    await c.query('UPDATE workbench.ingestion_jobs SET updated_at=clock_timestamp() WHERE id=$1', [
      row.id,
    ]);
    return true;
  });
}
export interface IngestionPublication {
  readonly argumentsSha256: string;
  readonly publish: () => Promise<void>;
}
/** One completion transition. Final lease time is evaluated after immutable metadata awaits. */
export async function completeIngestion(
  pool: Pool,
  lease: IngestionLease,
  accepts: IngestionProfileGuard,
  prepare: (
    c: PoolClient,
    row: IngestionQueueRow,
  ) => Promise<(now: number) => IngestionPublication> | ((now: number) => IngestionPublication),
) {
  return transaction(pool, async (c) => {
    const row = await lockIngestion(c, lease.jobId);
    if (!row || !accepts(row) || !(await authorizeIngestion(c, row))) return false;
    if (row.snapshot.status !== 'completed' && !activeIngestion(row, lease, await databaseNow(c)))
      return false;
    const seal = await prepare(c, row),
      now = await databaseNow(c);
    if (row.snapshot.status !== 'completed' && !activeIngestion(row, lease, now)) return false;
    const prepared = seal(now);
    const next = completeRun(row.snapshot, lease.workerId, lease.fence, now, {
      idempotencyKey: row.id,
      artifactVersionId: row.document_version_id,
      argumentsSha256: prepared.argumentsSha256,
    });
    if (next === row.snapshot) return true;
    await prepared.publish();
    await updateIngestion(c, row, next, null, 'ingestion.succeeded');
    return true;
  });
}
export async function failIngestionInTransaction(
  c: PoolClient,
  row: IngestionQueueRow,
  lease: IngestionLease,
  now: number,
  code: IngestionErrorCode,
  retryable: boolean,
  pdfCode: string | null = null,
) {
  if (!codes.has(code)) throw new TypeError('Invalid ingestion error code');
  if (!activeIngestion(row, lease, now)) return false;
  const next = failRun(row.snapshot, lease.workerId, lease.fence, now, retryable, row.max_attempts);
  await updateIngestion(
    c,
    row,
    next,
    retryable && next.status === 'failed' ? 'ATTEMPTS_EXHAUSTED' : code,
    next.status === 'queued' ? 'ingestion.retrying' : 'ingestion.failed',
    next.status === 'queued' ? Math.min(30000, 1000 * 2 ** (next.attempt - 1)) : 0,
    next.status === 'queued' ? null : pdfCode,
  );
  return true;
}
export async function failIngestion(
  pool: Pool,
  lease: IngestionLease,
  code: IngestionErrorCode,
  retryable: boolean,
  accepts = isLegacyIngestion,
  pdfCode: string | null = null,
) {
  if (!codes.has(code)) throw new TypeError('Invalid ingestion error code');
  return transaction(pool, async (c) => {
    const row = await lockIngestion(c, lease.jobId);
    if (!row || !accepts(row) || !(await authorizeIngestion(c, row))) return false;
    return failIngestionInTransaction(
      c,
      row,
      lease,
      await databaseNow(c),
      code,
      retryable,
      pdfCode,
    );
  });
}

export interface StagedIngestionInput {
  readonly id: string;
  readonly principalId: string;
  readonly matterId: string;
  readonly documentId: string;
  readonly extractionId: string;
  readonly filename: string;
  readonly mediaType: string;
  readonly originalBytes: Uint8Array;
  readonly contentSha256: string;
  readonly inputSha256: string;
  readonly intakeProfile: typeof LEGACY_INTAKE_PROFILE | typeof PDF_INTAKE_PROFILE;
  readonly pdfPageMapId: string | null;
  readonly pdfConfigurationSha256: string | null;
}
/** Caller already owns its input snapshot and transaction. No upload operation/idempotency is implied. */
export async function stageIngestionInputInTransaction(c: PoolClient, input: StagedIngestionInput) {
  const access = await c.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
    [input.principalId, input.matterId],
  );
  const firm = access.rows[0]?.firm_id;
  if (!firm) throw new RepositoryAccessDenied();
  const run = createRun({
    id: input.id,
    firmId: firm,
    matterId: input.matterId,
    subjectId: input.principalId,
    inputSha256: input.inputSha256,
  });
  await c.query(
    `INSERT INTO workbench.execution_runs(id,firm_id,matter_id,subject_id,revision,snapshot) VALUES($1,$2,$3,$4,0,$5::jsonb)`,
    [input.id, firm, input.matterId, input.principalId, JSON.stringify(run)],
  );
  if (input.intakeProfile === LEGACY_INTAKE_PROFILE) {
    // Preserve the legacy insert/defaults as well as its schema-1 input digest.
    await c.query(
      `INSERT INTO workbench.ingestion_jobs(id,firm_id,matter_id,subject_id,
      document_version_id,extraction_version_id,filename,media_type,original_bytes,content_sha256,input_sha256)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        input.id,
        firm,
        input.matterId,
        input.principalId,
        input.documentId,
        input.extractionId,
        input.filename,
        input.mediaType,
        input.originalBytes,
        input.contentSha256,
        input.inputSha256,
      ],
    );
  } else {
    await c.query(
      `INSERT INTO workbench.ingestion_jobs(id,firm_id,matter_id,subject_id,
    document_version_id,extraction_version_id,filename,media_type,original_bytes,content_sha256,input_sha256,
    intake_profile,pdf_page_map_id,pdf_configuration_sha256)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        input.id,
        firm,
        input.matterId,
        input.principalId,
        input.documentId,
        input.extractionId,
        input.filename,
        input.mediaType,
        input.originalBytes,
        input.contentSha256,
        input.inputSha256,
        input.intakeProfile,
        input.pdfPageMapId,
        input.pdfConfigurationSha256,
      ],
    );
  }
  await ingestionEvent(c, input.id, input.matterId, 'ingestion.queued');
  const row = await lockIngestion(c, input.id);
  if (!row) throw new Error('Queued ingestion is unavailable');
  return row;
}
