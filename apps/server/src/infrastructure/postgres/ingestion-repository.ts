import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type {
  ExtractedDocument,
  IngestionErrorCode,
  IngestionJob,
  IngestionLease,
  IngestionPayload,
  IngestionWorkerStore,
} from '../../application/workerports.js';
import { cancelRun } from '../../modules/execution/domain.js';
import {
  requireLegacyMediaType,
  SourceProfileUnsupported,
} from '../../application/source-profile.js';
import {
  LEGACY_INTAKE_PROFILE,
  lockIngestion as locked,
  updateIngestion as updateJob,
  authorizeIngestion as authorized,
  claimIngestion,
  readActiveIngestion,
  heartbeatIngestion,
  completeIngestion,
  failIngestion,
  isLegacyIngestion,
  stageIngestionInputInTransaction,
  type IngestionJobRow as JobRow,
  type IngestionQueueRow as InputRow,
} from './ingestion-queue.js';
import {
  MAX_ORIGINAL_BYTES,
  RepositoryAccessDenied,
  storeDocumentInTransaction,
  transaction,
} from './repository.js';

export type {
  IngestionJob,
  IngestionErrorCode,
  IngestionLease,
} from '../../application/workerports.js';
const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const publicColumns = `j.id, j.matter_id, j.filename, j.media_type,
  octet_length(j.original_bytes) AS byte_length, j.max_attempts, j.created_at, j.updated_at,
  j.error_code, r.snapshot`;
const publicAccess = `FROM workbench.ingestion_jobs j
  JOIN workbench.execution_runs r ON r.id = j.id
  JOIN workbench.matters m ON m.id = j.matter_id AND m.firm_id = j.firm_id
  JOIN workbench.firms f ON f.id = j.firm_id AND f.active
  JOIN workbench.principals p ON p.id = j.subject_id AND p.id = $1 AND p.firm_id = f.id AND p.active
  JOIN workbench.matter_memberships mm ON mm.matter_id = m.id AND mm.principal_id = p.id
    AND mm.firm_id = f.id AND mm.active
  WHERE (r.snapshot->>'status' <> 'completed' OR EXISTS (
    SELECT 1 FROM workbench.document_access da
    WHERE da.document_version_id = j.document_version_id AND da.matter_id = j.matter_id
      AND da.principal_id = p.id AND da.firm_id = f.id AND da.active))`;

function job(row: JobRow, profile?: 'legacy'): IngestionJob {
  if (profile === 'legacy') requireLegacyMediaType(row.media_type);
  return Object.freeze({
    id: row.id,
    matterId: row.matter_id,
    filename: row.filename,
    mediaType: row.media_type,
    byteLength: row.byte_length,
    status: row.snapshot.status === 'completed' ? 'succeeded' : row.snapshot.status,
    attempt: row.snapshot.attempt,
    maxAttempts: row.max_attempts,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(row.snapshot.status === 'completed' && row.snapshot.commit
      ? { documentId: row.snapshot.commit.artifactVersionId }
      : {}),
    ...(row.error_code ? { errorCode: row.error_code } : {}),
  });
}

/** Code-owned legacy field order. V2 operation identity never replaces this queue digest. */
export function legacyIngestionInputSha256(input: {
  readonly principalId: string;
  readonly matterId: string;
  readonly filename: string;
  readonly mediaType: string;
  readonly documentId: string;
  readonly extractionId: string;
  readonly contentSha256: string;
  readonly byteLength: number;
}): string {
  return digest(
    JSON.stringify({
      schemaVersion: 1,
      principalId: input.principalId,
      matterId: input.matterId,
      filename: input.filename,
      mediaType: input.mediaType,
      documentId: input.documentId,
      extractionId: input.extractionId,
      contentSha256: input.contentSha256,
      byteLength: input.byteLength,
    }),
  );
}

/** Code-owned legacy publication; its schema-1 receipt serialization is unchanged. */
export function prepareLegacyIngestionPublication(extracted: ExtractedDocument) {
  const result = { ...extracted, warnings: [...extracted.warnings] };
  return (client: PoolClient, row: InputRow) => (now: number) => {
    const textSha256 = digest(Buffer.from(result.normalizedText));
    const createdAt = new Date(now).toISOString();
    return {
      argumentsSha256: digest(
        JSON.stringify({
          inputSha256: row.input_sha256,
          textSha256,
          extractorId: result.extractorId,
          extractorVersion: result.extractorVersion,
          warnings: result.warnings,
        }),
      ),
      publish: async () => {
        await storeDocumentInTransaction(client, row.subject_id, row.matter_id, {
          documentVersion: {
            schemaVersion: 1,
            id: row.document_version_id,
            matterId: row.matter_id,
            contentSha256: row.content_sha256,
            mediaType: row.media_type,
            byteLength: row.original_bytes.length,
            createdAt,
          },
          extractionVersion: {
            schemaVersion: 1,
            id: row.extraction_version_id,
            documentVersionId: row.document_version_id,
            documentContentSha256: row.content_sha256,
            normalizedText: result.normalizedText,
            textSha256,
            textEncoding: 'utf-8',
            extractorId: result.extractorId,
            extractorVersion: result.extractorVersion,
            configurationSha256: digest(
              JSON.stringify({
                schemaVersion: 1,
                mediaType: row.media_type,
                representation: 'accepted-main-body-text',
                lineEndings: 'lf',
              }),
            ),
            createdAt,
          },
          filename: row.filename,
          warnings: result.warnings,
          originalBytes: row.original_bytes,
        });
      },
    };
  };
}

/** Staged bytes are immutable. Public operations always bind the authenticated creating subject. */
export class IngestionRepository implements IngestionWorkerStore {
  constructor(private readonly pool: Pool) {}

  async submit(
    principalId: string,
    matterId: string,
    input: {
      readonly filename: string;
      readonly mediaType: string;
      readonly bytes: Uint8Array;
    },
  ): Promise<IngestionJob> {
    if (!uuid.test(principalId) || !uuid.test(matterId)) throw new RepositoryAccessDenied();
    const bytes = Buffer.from(input.bytes);
    const filename = input.filename;
    const mediaType = input.mediaType;
    if (
      !filename.trim() ||
      [...filename].length > 255 ||
      /[\x00-\x1f\x7f/\\]/.test(filename) ||
      !['text/plain', docx].includes(mediaType) ||
      bytes.length === 0 ||
      bytes.length > MAX_ORIGINAL_BYTES
    )
      throw new TypeError('Invalid ingestion input');
    const id = randomUUID();
    const documentId = randomUUID();
    const extractionId = randomUUID();
    const contentSha256 = digest(bytes);
    const inputSha256 = legacyIngestionInputSha256({
      principalId,
      matterId,
      filename,
      mediaType,
      documentId,
      extractionId,
      contentSha256,
      byteLength: bytes.length,
    });
    return transaction(this.pool, async (client) => {
      const row = await stageIngestionInputInTransaction(client, {
        id,
        principalId,
        matterId,
        documentId,
        extractionId,
        filename,
        mediaType,
        originalBytes: bytes,
        contentSha256,
        inputSha256,
        intakeProfile: LEGACY_INTAKE_PROFILE,
        pdfPageMapId: null,
        pdfConfigurationSha256: null,
      });
      return job(row);
    });
  }

  async get(
    principalId: string,
    matterId: string,
    id: string,
    profile?: 'legacy',
  ): Promise<IngestionJob | null> {
    if (![principalId, matterId, id].every((value) => uuid.test(value))) return null;
    const rows = await this.pool.query<JobRow>(
      `SELECT ${publicColumns} ${publicAccess}
      AND j.matter_id = $2 AND j.id = $3`,
      [principalId, matterId, id],
    );
    return rows.rows[0] ? job(rows.rows[0], profile) : null;
  }

  async list(principalId: string, matterId: string, profile?: 'legacy'): Promise<IngestionJob[]> {
    if (![principalId, matterId].every((value) => uuid.test(value))) return [];
    const rows = await this.pool.query<JobRow>(
      `SELECT ${publicColumns} ${publicAccess}
      AND j.matter_id = $2 ORDER BY j.created_at, j.id`,
      [principalId, matterId],
    );
    return rows.rows.map((row) => job(row, profile));
  }

  async cancel(
    principalId: string,
    matterId: string,
    id: string,
    profile?: 'legacy',
  ): Promise<IngestionJob | null> {
    if (![principalId, matterId, id].every((value) => uuid.test(value))) return null;
    return transaction(this.pool, async (client) => {
      const row = await locked(client, id);
      if (!row || row.subject_id !== principalId || row.matter_id !== matterId) return null;
      const unsupported = profile === 'legacy' && !isLegacyIngestion(row);
      if (!(await authorized(client, row, { cancelRevoked: !unsupported }))) return null;
      if (unsupported) throw new SourceProfileUnsupported();
      if (row.snapshot.status === 'queued' || row.snapshot.status === 'running') {
        const next = cancelRun(row.snapshot);
        await updateJob(client, row, next, null, 'ingestion.cancelled');
      }
      const current = await locked(client, id);
      return current ? job(current, profile) : null;
    });
  }

  /** Internal only: the shared queue owner keeps one lease/fence transition. */
  claim(workerId: string, leaseMs: number): Promise<IngestionLease | null> {
    return claimIngestion(this.pool, workerId, leaseMs);
  }

  /** Reauthorizes immediately before disclosing staged bytes to the bounded parser. */
  loadPayload(lease: IngestionLease): Promise<IngestionPayload | null> {
    return readActiveIngestion(this.pool, lease, isLegacyIngestion, (_client, row) => {
      if (
        digest(row.original_bytes) !== row.content_sha256 ||
        row.input_sha256 !== row.snapshot.inputSha256
      )
        throw new Error('Staged ingestion identity does not match');
      return Object.freeze({
        bytes: new Uint8Array(row.original_bytes),
        mediaType: row.media_type,
      });
    });
  }

  heartbeat(lease: IngestionLease, leaseMs: number): Promise<boolean> {
    return heartbeatIngestion(this.pool, lease, leaseMs);
  }

  complete(lease: IngestionLease, extracted: ExtractedDocument): Promise<boolean> {
    return completeIngestion(
      this.pool,
      lease,
      isLegacyIngestion,
      prepareLegacyIngestionPublication(extracted),
    );
  }

  fail(lease: IngestionLease, code: IngestionErrorCode, retryable: boolean): Promise<boolean> {
    return failIngestion(this.pool, lease, code, retryable);
  }
}
