import {
  DocumentUploadUnavailable,
  type DocumentUploadOperationInput,
  type DocumentUploadOperationReceipt,
  type DocumentUploadOperationStore,
} from '../../application/mixed-document-uploads.js';
export { DocumentUploadUnavailable } from '../../application/mixed-document-uploads.js';
export type {
  DocumentUploadOperationInput,
  DocumentUploadOperationReceipt,
} from '../../application/mixed-document-uploads.js';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  documentUploadArgumentsIdentity,
  type DocumentUploadArguments,
} from '../../application/document-upload-identity.js';
import { snapshotPdfOriginalBytes } from '../../application/pdf-ingestion-bytes.js';
import type { OwnedPdfIntakeRuntime } from '../../application/pdf-ingestion-policy.js';
import { stageIngestionInputInTransaction } from './ingestion-queue.js';
import { legacyIngestionInputSha256 } from './ingestion-repository.js';
import { stagePdfIngestionInTransaction } from './pdf-ingestion-repository.js';
import { RepositoryAccessDenied, RepositoryConflict, transaction } from './repository.js';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
/** Supplied only by an explicitly probed local runtime composition. Never from request JSON. */
export interface PdfUploadCapability {
  readonly runtime: OwnedPdfIntakeRuntime;
  readonly configurationCanonicalJson: string;
}
interface CapturedPdfCapability {
  readonly runtime: OwnedPdfIntakeRuntime;
  readonly configurationCanonicalJson: string;
  readonly configurationSha256: string;
}
function invalid(): never {
  throw new TypeError('Invalid document upload operation');
}
function ownRecord(raw: unknown, keys: readonly string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
  const proto: unknown = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) return invalid();
  if (Reflect.ownKeys(raw).length !== keys.length) return invalid();
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const d = Object.getOwnPropertyDescriptor(raw, key);
    if (!d || !Object.hasOwn(d, 'value') || !d.enumerable) return invalid();
    out[key] = d.value as unknown;
  }
  return out;
}
function ownInput(raw: DocumentUploadOperationInput) {
  const input = ownRecord(raw, ['operationId', 'arguments', 'originalBytes']);
  if (typeof input.operationId !== 'string' || !uuid.test(input.operationId)) return invalid();
  const identity = documentUploadArgumentsIdentity(input.arguments);
  const bytes = snapshotPdfOriginalBytes(input.originalBytes);
  if (
    bytes.length !== identity.arguments.byteLength ||
    digest(bytes) !== identity.arguments.contentSha256
  )
    return invalid();
  return { operationId: input.operationId, identity, bytes };
}
function validScope(actor: string, matter: string, operationId: string) {
  return [actor, matter, operationId].every(
    (value) => typeof value === 'string' && uuid.test(value),
  );
}
// An authoritative statement-level read, without taking policy locks before a worker's run lock.
// A new stage locks/rechecks matter policy in its caller transaction. A replay uses the current
// source predicate in readBinding below and performs no queue transition or source disclosure.
async function namespace(c: PoolClient, actor: string, matter: string): Promise<string> {
  const result = await c.query<{ firm_id: string }>(
    `
    SELECT m.firm_id FROM workbench.matters m
    JOIN workbench.firms f ON f.id=m.firm_id AND f.active
    JOIN workbench.principals p ON p.id=$1 AND p.firm_id=f.id AND p.active
    JOIN workbench.matter_memberships mm ON mm.matter_id=m.id AND mm.firm_id=f.id
      AND mm.principal_id=p.id AND mm.active WHERE m.id=$2`,
    [actor, matter],
  );
  if (!result.rows[0]) throw new RepositoryAccessDenied();
  return result.rows[0].firm_id;
}
async function lockOperation(
  c: PoolClient,
  firm: string,
  actor: string,
  matter: string,
  operationId: string,
) {
  // Hash collisions only serialize unrelated operations; every lookup still uses all four keys.
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended('document-upload-v2:'||$1,0))", [
    JSON.stringify([firm, actor, matter, operationId]),
  ]);
}
interface Binding {
  id: string;
  filename: string;
  media_type: string;
  byte_length: number;
  content_sha256: string;
  intake_profile: string;
  pdf_configuration_sha256: string | null;
}
async function readBinding(
  c: PoolClient,
  firm: string,
  actor: string,
  matter: string,
  jobId: string,
) {
  const result = await c.query<Binding>(
    `
    SELECT j.id,j.filename,j.media_type,octet_length(j.original_bytes) AS byte_length,
      j.content_sha256,j.intake_profile,j.pdf_configuration_sha256
    FROM workbench.ingestion_jobs j
    JOIN workbench.execution_runs r ON (r.id,r.firm_id,r.matter_id,r.subject_id)=
      (j.id,j.firm_id,j.matter_id,j.subject_id)
    JOIN workbench.matters m ON m.id=j.matter_id AND m.firm_id=j.firm_id
    JOIN workbench.firms f ON f.id=m.firm_id AND f.active
    JOIN workbench.principals p ON p.id=j.subject_id AND p.firm_id=f.id AND p.active
    JOIN workbench.matter_memberships mm ON mm.matter_id=m.id AND mm.firm_id=f.id
      AND mm.principal_id=p.id AND mm.active
    WHERE j.firm_id=$1 AND j.subject_id=$2 AND j.matter_id=$3 AND j.id=$4
      AND r.snapshot->>'status' IN ('queued','running','completed','failed','cancelled')
      AND (r.snapshot->>'status'<>'completed' OR EXISTS (
        SELECT 1 FROM workbench.document_access da WHERE da.firm_id=f.id AND da.matter_id=m.id
          AND da.document_version_id=j.document_version_id AND da.principal_id=p.id AND da.active))`,
    [firm, actor, matter, jobId],
  );
  if (!result.rows[0]) throw new RepositoryAccessDenied();
  return result.rows[0];
}
function assertBinding(row: Binding, args: Readonly<DocumentUploadArguments>) {
  if (
    row.filename !== args.filename ||
    row.media_type !== args.mediaType ||
    row.byte_length !== args.byteLength ||
    row.content_sha256 !== args.contentSha256 ||
    row.intake_profile !== args.intakeProfile ||
    row.pdf_configuration_sha256 !== args.configurationSha256
  ) {
    throw new RepositoryConflict('Upload operation does not match its retained input');
  }
}

/** Internal v2 operation owner. No HTTP route, capability negotiation or admission is enabled.
 * One transaction retains mapping+configuration+job+run+outbox; legacy submission is unchanged.
 * This returns only an internal job receipt. Any v2 job/source view must reauthorize its read. */
export class DocumentUploadOperationRepository implements DocumentUploadOperationStore {
  constructor(
    private readonly pool: Pool,
    private readonly currentPdf: () => PdfUploadCapability | null = () => null,
  ) {}

  async reconcile(
    actor: string,
    matter: string,
    operationId: string,
  ): Promise<DocumentUploadOperationReceipt | null> {
    if (!validScope(actor, matter, operationId)) throw new RepositoryAccessDenied();
    return transaction(this.pool, async (c) => {
      const firm = await namespace(c, actor, matter);
      await lockOperation(c, firm, actor, matter, operationId);
      if ((await namespace(c, actor, matter)) !== firm) throw new RepositoryAccessDenied();
      const prior = await c.query<{ ingestion_job_id: string }>(
        `
        SELECT ingestion_job_id FROM workbench.document_upload_operations
        WHERE firm_id=$1 AND subject_id=$2 AND matter_id=$3 AND operation_id=$4`,
        [firm, actor, matter, operationId],
      );
      if (!prior.rows[0]) return null;
      await readBinding(c, firm, actor, matter, prior.rows[0].ingestion_job_id);
      return Object.freeze({ operationId, jobId: prior.rows[0].ingestion_job_id, replay: true });
    });
  }

  async submit(
    actor: string,
    matter: string,
    raw: DocumentUploadOperationInput,
  ): Promise<DocumentUploadOperationReceipt> {
    // Own every caller scalar and original byte before pool acquisition or any other await.
    const input = ownInput(raw);
    if (!validScope(actor, matter, input.operationId)) throw new RepositoryAccessDenied();
    return transaction(this.pool, async (c) => {
      const firm = await namespace(c, actor, matter);
      await lockOperation(c, firm, actor, matter, input.operationId);
      if ((await namespace(c, actor, matter)) !== firm) throw new RepositoryAccessDenied();
      const prior = await c.query<{ ingestion_job_id: string; arguments_sha256: string }>(
        `
        SELECT ingestion_job_id,arguments_sha256 FROM workbench.document_upload_operations
        WHERE firm_id=$1 AND subject_id=$2 AND matter_id=$3 AND operation_id=$4`,
        [firm, actor, matter, input.operationId],
      );
      if (prior.rows[0]) {
        const row = await readBinding(c, firm, actor, matter, prior.rows[0].ingestion_job_id);
        if (prior.rows[0].arguments_sha256 !== input.identity.sha256)
          throw new RepositoryConflict('Upload operation already retains different arguments');
        assertBinding(row, input.identity.arguments);
        return Object.freeze({ operationId: input.operationId, jobId: row.id, replay: true });
      }
      const access = await c.query<{ firm_id: string | null }>(
        'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
        [actor, matter],
      );
      if (access.rows[0]?.firm_id !== firm) throw new RepositoryAccessDenied();
      // Capability is intentionally inspected only after authorized operation replay misses.
      const args = input.identity.arguments;
      let capability: Readonly<CapturedPdfCapability> | null = null;
      if (args.intakeProfile === 'native-pdf-intake-v1') {
        try {
          const supplied = this.currentPdf();
          if (!supplied) throw new DocumentUploadUnavailable();
          const own = ownRecord(supplied, ['runtime', 'configurationCanonicalJson']);
          if (
            typeof own.configurationCanonicalJson !== 'string' ||
            typeof args.configurationSha256 !== 'string'
          )
            throw new DocumentUploadUnavailable();
          const runtime = own.runtime as OwnedPdfIntakeRuntime;
          if (
            !runtime ||
            !Object.isFrozen(runtime) ||
            runtime.configurationSha256 !== args.configurationSha256 ||
            !runtime.isAvailable()
          )
            throw new DocumentUploadUnavailable();
          capability = Object.freeze({
            runtime,
            configurationCanonicalJson: own.configurationCanonicalJson,
            configurationSha256: args.configurationSha256,
          });
        } catch {
          throw new DocumentUploadUnavailable();
        }
      }
      const jobId = randomUUID();
      const documentId = randomUUID();
      const extractionId = randomUUID();
      if (capability) {
        await stagePdfIngestionInTransaction(c, actor, matter, {
          id: jobId,
          documentVersionId: documentId,
          extractionVersionId: extractionId,
          pageMapId: randomUUID(),
          filename: args.filename,
          originalBytes: input.bytes,
          originalSha256: args.contentSha256,
          configurationSha256: capability.configurationSha256,
          configurationCanonicalJson: capability.configurationCanonicalJson,
        });
        if (!capability.runtime.isAvailable()) throw new DocumentUploadUnavailable();
      } else {
        const inputSha256 = legacyIngestionInputSha256({
          principalId: actor,
          matterId: matter,
          filename: args.filename,
          mediaType: args.mediaType,
          documentId,
          extractionId,
          contentSha256: args.contentSha256,
          byteLength: args.byteLength,
        });
        await stageIngestionInputInTransaction(c, {
          id: jobId,
          principalId: actor,
          matterId: matter,
          documentId,
          extractionId,
          filename: args.filename,
          mediaType: args.mediaType,
          originalBytes: input.bytes,
          contentSha256: args.contentSha256,
          inputSha256,
          intakeProfile: 'docx-txt-intake-v1',
          pdfPageMapId: null,
          pdfConfigurationSha256: null,
        });
      }
      const staged = await readBinding(c, firm, actor, matter, jobId);
      assertBinding(staged, args);
      await c.query(
        `INSERT INTO workbench.document_upload_operations
        (firm_id,subject_id,matter_id,operation_id,ingestion_job_id,profile,arguments_sha256)
        VALUES ($1,$2,$3,$4,$5,'mixed-document-upload-v2',$6)`,
        [firm, actor, matter, input.operationId, jobId, input.identity.sha256],
      );
      return Object.freeze({ operationId: input.operationId, jobId, replay: false });
    });
  }
}
