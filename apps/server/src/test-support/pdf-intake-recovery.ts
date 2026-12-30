/** Owned queue/metadata recovery only; no product PDF admission or parser-truth claim. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type {
  ExtractedDocument,
  IngestionJob,
  IngestionLease,
} from '../application/workerports.js';
import type { pdfIngestionInputIdentity } from '../application/pdf-ingestion-input.js';
import type { createRun } from '../modules/execution/domain.js';
import type { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';

export interface LegacyIntakeRecoveryRuntime {
  readonly queue: Pick<
    IngestionRepository,
    'submit' | 'claim' | 'loadPayload' | 'complete' | 'fail' | 'get'
  >;
  readonly extract: (bytes: Uint8Array, mediaType: string) => Promise<ExtractedDocument>;
  readonly isConflict: (error: unknown) => boolean;
}
export interface LegacyIntakeRecoveryProof {
  readonly actorId: string;
  readonly matterId: string;
  readonly completed: IngestionJob;
  readonly failed: IngestionJob;
  readonly lease: IngestionLease;
  readonly result: ExtractedDocument;
}
export interface PdfIntakeRecoveryRuntime extends LegacyIntakeRecoveryRuntime {
  readonly inputIdentity: typeof pdfIngestionInputIdentity;
  readonly createRun: typeof createRun;
}
export interface RetainedPdfIntakeRecoveryProof {
  readonly jobId: string;
  readonly actorId: string;
  readonly matterId: string;
  readonly inputSha256: string;
  readonly configurationSha256: string;
  readonly stateSha256: string;
}

export async function exerciseLegacyIntakeRecovery(
  runtime: LegacyIntakeRecoveryRuntime,
  owner: Pool,
  subject: { readonly actorId: string; readonly matterId: string },
): Promise<LegacyIntakeRecoveryProof> {
  // Test-only scheduling isolation: the historical queue has no per-matter claim operation.
  // Restore every preexisting scheduler value exactly, including PostgreSQL submilliseconds.
  const existing = await owner.query<{ id: string; available: string }>(
    'SELECT id,available_at::text AS available FROM workbench.ingestion_jobs ORDER BY id',
  );
  await owner.query(
    "UPDATE workbench.ingestion_jobs SET available_at='infinity' WHERE id=ANY($1::uuid[])",
    [existing.rows.map((row) => row.id)],
  );
  try {
    const queued = await runtime.queue.submit(subject.actorId, subject.matterId, {
      filename: 'owned-schema24-completed.txt',
      mediaType: 'text/plain',
      bytes: Buffer.from('Owned completed legacy source Éire 😀.\r\n'),
    });
    const lease = await runtime.queue.claim('owned-completed-' + randomUUID(), 300000);
    assert.ok(lease);
    assert.equal(lease.jobId, queued.id);
    const payload = await runtime.queue.loadPayload(lease);
    assert.ok(payload);
    const extracted = await runtime.extract(payload.bytes, payload.mediaType);
    const result = Object.freeze({
      normalizedText: extracted.normalizedText,
      extractorId: extracted.extractorId,
      extractorVersion: extracted.extractorVersion,
      warnings: Object.freeze([...extracted.warnings]),
    });
    assert.equal(await runtime.queue.complete(lease, result), true);
    const completed = await runtime.queue.get(subject.actorId, subject.matterId, queued.id);
    assert.ok(completed?.documentId);
    assert.equal(completed.status, 'succeeded');
    const pendingFailure = await runtime.queue.submit(subject.actorId, subject.matterId, {
      filename: 'owned-schema24-failed.txt',
      mediaType: 'text/plain',
      bytes: Buffer.from('Owned deterministic legacy refusal fixture.'),
    });
    const failedLease = await runtime.queue.claim('owned-failed-' + randomUUID(), 300000);
    assert.ok(failedLease);
    assert.equal(failedLease.jobId, pendingFailure.id);
    assert.equal(await runtime.queue.fail(failedLease, 'INVALID_DOCUMENT', false), true);
    const failed = await runtime.queue.get(subject.actorId, subject.matterId, pendingFailure.id);
    assert.ok(failed);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.errorCode, 'INVALID_DOCUMENT');
    assert.equal(failed.documentId, undefined);
    return Object.freeze({ ...subject, completed, failed, lease, result });
  } finally {
    for (const row of existing.rows) {
      const restored = await owner.query(
        'UPDATE workbench.ingestion_jobs SET available_at=$2::timestamptz WHERE id=$1',
        [row.id, row.available],
      );
      assert.equal(restored.rowCount, 1);
    }
  }
}

export async function verifyLegacyIntakeRecovery(
  runtime: LegacyIntakeRecoveryRuntime,
  proof: LegacyIntakeRecoveryProof,
  expectedAccess = true,
): Promise<void> {
  const completed = await runtime.queue.get(proof.actorId, proof.matterId, proof.completed.id);
  if (!expectedAccess) {
    assert.equal(completed, null);
    assert.equal(await runtime.queue.complete(proof.lease, proof.result), false);
    return;
  }
  assert.deepEqual(completed, proof.completed);
  assert.deepEqual(
    await runtime.queue.get(proof.actorId, proof.matterId, proof.failed.id),
    proof.failed,
  );
  assert.equal(await runtime.queue.complete(proof.lease, proof.result), true);
  await assert.rejects(
    runtime.queue.complete(proof.lease, {
      ...proof.result,
      normalizedText: proof.result.normalizedText + ' changed retry',
    }),
    runtime.isConflict,
  );
}

/** Exported only so the owned container proof can retain its exact serialized dependency. */
export async function retainedState(pool: Pool, jobId: string): Promise<string> {
  const result = await pool.query<{ sha256: string }>(
    `SELECT encode(sha256(convert_to(jsonb_build_object('job',to_jsonb(j),'run',r.snapshot)::text,'UTF8')),'hex') AS sha256 FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r ON r.id=j.id WHERE j.id=$1`,
    [jobId],
  );
  assert.equal(result.rowCount, 1);
  return result.rows[0]!.sha256;
}

/** A directly authored retained input fixture; this is deliberately not a PDF submit endpoint. */
export async function stageRetainedPdfIntakeRecovery(
  runtime: PdfIntakeRecoveryRuntime,
  application: Pool,
  subject: { readonly actorId: string; readonly matterId: string },
  configurationSha256: string,
): Promise<RetainedPdfIntakeRecoveryProof> {
  const jobId = randomUUID();
  const original = Buffer.from(
    'Owned retained PDF identity; not parser truth or an admitted upload.',
  );
  const identity = runtime.inputIdentity({
    principalId: subject.actorId,
    matterId: subject.matterId,
    filename: 'owned-retained-profile.pdf',
    documentId: randomUUID(),
    extractionId: randomUUID(),
    pageMapId: randomUUID(),
    contentSha256: createHash('sha256').update(original).digest('hex'),
    byteLength: original.length,
    configurationSha256,
  });
  const client = await application.connect();
  try {
    await client.query('BEGIN');
    const access = await client.query<{ firm_id: string | null }>(
      'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
      [subject.actorId, subject.matterId],
    );
    const firmId = access.rows[0]?.firm_id;
    assert.ok(firmId);
    const run = runtime.createRun({
      id: jobId,
      firmId,
      matterId: subject.matterId,
      subjectId: subject.actorId,
      inputSha256: identity.sha256,
    });
    await client.query(
      'INSERT INTO workbench.execution_runs(id,firm_id,matter_id,subject_id,revision,snapshot) VALUES($1,$2,$3,$4,0,$5::jsonb)',
      [jobId, firmId, subject.matterId, subject.actorId, JSON.stringify(run)],
    );
    await client.query(
      `INSERT INTO workbench.ingestion_jobs(id,firm_id,matter_id,subject_id,document_version_id,extraction_version_id,filename,media_type,original_bytes,content_sha256,input_sha256,intake_profile,pdf_page_map_id,pdf_configuration_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,'application/pdf',$8,$9,$10,'native-pdf-intake-v1',$11,$12)`,
      [
        jobId,
        firmId,
        subject.matterId,
        subject.actorId,
        identity.input.documentId,
        identity.input.extractionId,
        identity.input.filename,
        original,
        identity.input.contentSha256,
        identity.sha256,
        identity.input.pageMapId,
        configurationSha256,
      ],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return Object.freeze({
    jobId,
    actorId: subject.actorId,
    matterId: subject.matterId,
    inputSha256: identity.sha256,
    configurationSha256,
    stateSha256: await retainedState(application, jobId),
  });
}

export async function verifyRetainedPdfIntakeRecovery(
  application: Pool,
  proof: RetainedPdfIntakeRecoveryProof,
): Promise<void> {
  assert.equal(await retainedState(application, proof.jobId), proof.stateSha256);
  const row = await application.query<{
    input_sha256: string;
    profile: string;
    configuration: string;
    status: string;
    attempt: number;
    map: string | null;
    extraction: string | null;
  }>(
    `SELECT j.input_sha256,j.intake_profile AS profile,j.pdf_configuration_sha256 AS configuration,r.snapshot->>'status' AS status,(r.snapshot->>'attempt')::int AS attempt,m.id::text AS map,e.id::text AS extraction FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r ON r.id=j.id LEFT JOIN workbench.pdf_page_maps m ON m.id=j.pdf_page_map_id LEFT JOIN workbench.extraction_versions e ON e.id=j.extraction_version_id WHERE j.id=$1`,
    [proof.jobId],
  );
  assert.deepEqual(row.rows[0], {
    input_sha256: proof.inputSha256,
    profile: 'native-pdf-intake-v1',
    configuration: proof.configurationSha256,
    status: 'queued',
    attempt: 0,
    map: null,
    extraction: null,
  });
}
