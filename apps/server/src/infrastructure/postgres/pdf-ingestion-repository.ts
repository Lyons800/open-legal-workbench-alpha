import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';
import {
  buildPdfIngestionArtifacts,
  type PdfIngestionArtifacts,
} from '../../application/pdf-ingestion-artifacts.js';
import { snapshotPdfOriginalBytes } from '../../application/pdf-ingestion-bytes.js';
import { pdfIngestionInputIdentity } from '../../application/pdf-ingestion-input.js';
import {
  LEGACY_INTAKE_PROFILE,
  PDF_INTAKE_PROFILE,
  pdfFailureForCode,
  snapshotIntakeFailure,
  snapshotProfiledIngestionResult,
  type IntakeFailureIntent,
  type OwnedPdfIntakeRuntime,
  type ProfiledIngestionResult,
} from '../../application/pdf-ingestion-policy.js';
import type { PdfExtractionResult } from '../../application/pdf-extractionports.js';
import type {
  IngestionLease,
  IngestionPayload,
  IngestionWorkerStore,
} from '../../application/workerports.js';
import {
  PDF_PARSER_PROFILE_ID,
  parsePdfParserConfigurationBytes,
  PDF_CONFIGURATION_MAX_BYTES,
} from '../../modules/evidence/index.js';
import { databaseNow } from './execution-repository.js';
import {
  claimIngestion,
  completeIngestion,
  failIngestion,
  failIngestionInTransaction,
  heartbeatIngestion,
  isSupportedIngestion,
  readActiveIngestion,
  stageIngestionInputInTransaction,
  type IngestionQueueRow,
  type IngestionClaimScope,
} from './ingestion-queue.js';
import { prepareLegacyIngestionPublication } from './ingestion-repository.js';
import {
  readStoredPdfInTransaction,
  storePdfConfigurationInTransaction,
  storePdfDocumentInTransaction,
} from './pdf-page-evidence-repository.js';
import { RepositoryAccessDenied, RepositoryConflict } from './repository.js';

const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
function invalid(): never {
  throw new TypeError('Invalid staged PDF identity');
}
function conflict(): never {
  throw new RepositoryConflict('PDF ingestion publication does not match its immutable identity');
}
export interface StagePdfIngestionInput {
  readonly id: string;
  readonly documentVersionId: string;
  readonly extractionVersionId: string;
  readonly pageMapId: string;
  readonly filename: string;
  readonly originalBytes: Uint8Array;
  readonly originalSha256: string;
  readonly configurationCanonicalJson: string;
  readonly configurationSha256: string;
}
const stagingKeys = [
  'id',
  'documentVersionId',
  'extractionVersionId',
  'pageMapId',
  'filename',
  'originalBytes',
  'originalSha256',
  'configurationCanonicalJson',
  'configurationSha256',
] as const;
function ownStaging(raw: StagePdfIngestionInput) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
  const prototype: unknown = Object.getPrototypeOf(raw);
  if (prototype !== Object.prototype && prototype !== null) return invalid();
  if (Reflect.ownKeys(raw).length !== stagingKeys.length) return invalid();
  const v: Record<string, unknown> = {};
  for (const k of stagingKeys) {
    const d = Object.getOwnPropertyDescriptor(raw, k);
    if (!d || !Object.hasOwn(d, 'value') || !d.enumerable) return invalid();
    v[k] = d.value as unknown;
  }
  if (
    typeof v.id !== 'string' ||
    !uuid.test(v.id) ||
    typeof v.documentVersionId !== 'string' ||
    typeof v.extractionVersionId !== 'string' ||
    typeof v.pageMapId !== 'string' ||
    typeof v.filename !== 'string' ||
    typeof v.originalSha256 !== 'string' ||
    typeof v.configurationSha256 !== 'string' ||
    typeof v.configurationCanonicalJson !== 'string' ||
    v.configurationCanonicalJson.length > PDF_CONFIGURATION_MAX_BYTES ||
    Buffer.byteLength(v.configurationCanonicalJson, 'utf8') > PDF_CONFIGURATION_MAX_BYTES
  )
    return invalid();
  const original = snapshotPdfOriginalBytes(v.originalBytes);
  if (hash(original) !== v.originalSha256) return invalid();
  const configuration = parsePdfParserConfigurationBytes(
    Buffer.from(v.configurationCanonicalJson, 'utf8'),
    v.configurationSha256,
    hash,
  );
  if (configuration.configuration.profileId !== PDF_PARSER_PROFILE_ID) return invalid();
  return Object.freeze({
    id: v.id,
    documentVersionId: v.documentVersionId,
    extractionVersionId: v.extractionVersionId,
    pageMapId: v.pageMapId,
    filename: v.filename,
    originalBytes: original,
    originalSha256: v.originalSha256,
    configuration,
  });
}
/** Internal caller-transaction staging only. Reserved IDs are supplied; this is NOT a retryable
 * submission API. Future schema26 operation mapping must commit atomically with this seam. */
export async function stagePdfIngestionInTransaction(
  client: PoolClient,
  principalId: string,
  matterId: string,
  raw: StagePdfIngestionInput,
) {
  // All caller-owned scalars, native bytes and nested configuration are captured before any await.
  const input = ownStaging(raw);
  const identity = pdfIngestionInputIdentity({
    principalId,
    matterId,
    filename: input.filename,
    documentId: input.documentVersionId,
    extractionId: input.extractionVersionId,
    pageMapId: input.pageMapId,
    contentSha256: input.originalSha256,
    byteLength: input.originalBytes.length,
    configurationSha256: input.configuration.sha256,
  });
  const access = await client.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
    [principalId, matterId],
  );
  if (!access.rows[0]?.firm_id) throw new RepositoryAccessDenied();
  await storePdfConfigurationInTransaction(
    client,
    input.configuration.canonicalJson,
    input.configuration.sha256,
  );
  await stageIngestionInputInTransaction(client, {
    id: input.id,
    principalId,
    matterId,
    documentId: input.documentVersionId,
    extractionId: input.extractionVersionId,
    filename: input.filename,
    mediaType: 'application/pdf',
    originalBytes: input.originalBytes,
    contentSha256: input.originalSha256,
    inputSha256: identity.sha256,
    intakeProfile: PDF_INTAKE_PROFILE,
    pdfPageMapId: input.pageMapId,
    pdfConfigurationSha256: input.configuration.sha256,
  });
  return Object.freeze({
    id: input.id,
    documentVersionId: input.documentVersionId,
    extractionVersionId: input.extractionVersionId,
    pageMapId: input.pageMapId,
    inputSha256: identity.sha256,
  });
}
function verifyInput(row: IngestionQueueRow) {
  if (!row.pdf_page_map_id || !row.pdf_configuration_sha256) return conflict();
  const original = snapshotPdfOriginalBytes(row.original_bytes);
  const identity = pdfIngestionInputIdentity({
    principalId: row.subject_id,
    matterId: row.matter_id,
    filename: row.filename,
    documentId: row.document_version_id,
    extractionId: row.extraction_version_id,
    pageMapId: row.pdf_page_map_id,
    contentSha256: hash(original),
    byteLength: original.length,
    configurationSha256: row.pdf_configuration_sha256,
  });
  if (
    identity.input.contentSha256 !== row.content_sha256 ||
    identity.sha256 !== row.input_sha256 ||
    identity.sha256 !== row.snapshot.inputSha256
  )
    return conflict();
  return original;
}
function argumentsDigest(row: IngestionQueueRow, result: PdfExtractionResult) {
  return hash(
    JSON.stringify({
      schemaVersion: 2,
      inputSha256: row.input_sha256,
      profileId: result.profileId,
      representationProfile: result.representationProfile,
      textSha256: result.textSha256,
      extractorId: result.extractorId,
      extractorVersion: result.extractorVersion,
      configurationSha256: result.configurationSha256,
      warnings: result.warnings,
      pages: result.pages,
    }),
  );
}
function artifact(
  row: IngestionQueueRow,
  result: PdfExtractionResult,
  original: Uint8Array,
  times: { documentCreatedAt: string; extractionCreatedAt: string; pageMapCreatedAt: string },
): PdfIngestionArtifacts {
  if (!row.pdf_page_map_id) return conflict();
  return buildPdfIngestionArtifacts({
    documentVersionId: row.document_version_id,
    extractionVersionId: row.extraction_version_id,
    pageMapId: row.pdf_page_map_id,
    matterId: row.matter_id,
    originalBytes: original,
    originalSha256: row.content_sha256,
    ...times,
    result,
  });
}
/** Optional exact runtime claims matching PDFs plus legacy work. No capability means legacy-only.
 * The runtime owner must be the same one used by createProfiledIngestionPolicy, so quarantine also
 * stops new claims even when a lost lease prevents recording an individual job failure. */
export class PdfIngestionRepository implements IngestionWorkerStore<
  ProfiledIngestionResult,
  Readonly<IntakeFailureIntent>
> {
  private readonly scope: IngestionClaimScope;
  constructor(
    private readonly pool: Pool,
    runtime?: OwnedPdfIntakeRuntime,
    private readonly claimProfile: 'combined' | 'pdf-only' = 'combined',
  ) {
    const sha = runtime?.configurationSha256,
      available = runtime?.isAvailable;
    this.scope = Object.freeze({
      includeLegacy: this.claimProfile === 'combined',
      pdfConfigurationSha256: () => (available?.() === true && sha ? sha : null),
    });
  }
  claim(workerId: string, leaseMs: number) {
    return claimIngestion(this.pool, workerId, leaseMs, this.scope);
  }
  loadPayload(lease: IngestionLease): Promise<IngestionPayload | null> {
    return readActiveIngestion(this.pool, lease, isSupportedIngestion, async (client, row) => {
      if (row.intake_profile === PDF_INTAKE_PROFILE) {
        if (this.scope.pdfConfigurationSha256() !== row.pdf_configuration_sha256) {
          const failure = pdfFailureForCode('PDF_RUNTIME_UNAVAILABLE');
          await failIngestionInTransaction(
            client,
            row,
            lease,
            await databaseNow(client),
            failure.code.errorCode,
            failure.retryable,
            failure.code.pdfErrorCode,
          );
          return null;
        }
        const original = verifyInput(row);
        const configuration = await client.query<{ canonical_bytes: Buffer }>(
          'SELECT canonical_bytes FROM workbench.pdf_parser_configurations WHERE sha256=$1',
          [row.pdf_configuration_sha256],
        );
        const bytes = configuration.rows[0]?.canonical_bytes;
        if (!bytes || !row.pdf_configuration_sha256) return conflict();
        parsePdfParserConfigurationBytes(bytes, row.pdf_configuration_sha256, hash);
        // A capability withdrawn while immutable metadata was checked must disclose no payload.
        if (this.scope.pdfConfigurationSha256() !== row.pdf_configuration_sha256) {
          const failure = pdfFailureForCode('PDF_RUNTIME_UNAVAILABLE');
          await failIngestionInTransaction(
            client,
            row,
            lease,
            await databaseNow(client),
            failure.code.errorCode,
            failure.retryable,
            failure.code.pdfErrorCode,
          );
          return null;
        }
        return Object.freeze({ bytes: original, mediaType: row.media_type });
      }
      if (
        hash(row.original_bytes) !== row.content_sha256 ||
        row.input_sha256 !== row.snapshot.inputSha256
      )
        return conflict();
      return Object.freeze({
        bytes: new Uint8Array(row.original_bytes),
        mediaType: row.media_type,
      });
    });
  }
  heartbeat(lease: IngestionLease, leaseMs: number) {
    return heartbeatIngestion(this.pool, lease, leaseMs, isSupportedIngestion);
  }
  complete(lease: IngestionLease, raw: ProfiledIngestionResult) {
    const result = snapshotProfiledIngestionResult(raw);
    return completeIngestion(this.pool, lease, isSupportedIngestion, async (client, row) => {
      // Locked immutable row chooses publication. A caller cannot switch a queued input's profile.
      if (row.intake_profile !== result.intakeProfile) return conflict();
      if (result.intakeProfile === LEGACY_INTAKE_PROFILE)
        return prepareLegacyIngestionPublication(result.extraction)(client, row);
      const original = verifyInput(row),
        extracted = result.extraction;
      if (
        extracted.inputSha256 !== row.content_sha256 ||
        extracted.configurationSha256 !== row.pdf_configuration_sha256
      )
        return conflict();
      const configuration = await client.query<{ canonical_bytes: Buffer }>(
        'SELECT canonical_bytes FROM workbench.pdf_parser_configurations WHERE sha256=$1',
        [row.pdf_configuration_sha256],
      );
      if (
        !configuration.rows[0]?.canonical_bytes.equals(
          Buffer.from(extracted.configuration.canonicalJson, 'utf8'),
        )
      )
        return conflict();
      let retained: PdfIngestionArtifacts | undefined;
      if (row.snapshot.status === 'completed') {
        const stored = await readStoredPdfInTransaction(
          client,
          row.subject_id,
          row.matter_id,
          row.document_version_id,
          row.extraction_version_id,
        );
        if (!stored) return conflict();
        retained = artifact(row, extracted, original, {
          documentCreatedAt: stored.documentVersion.createdAt,
          extractionCreatedAt: stored.extractionVersion.createdAt,
          pageMapCreatedAt: stored.pageEvidence.pageMap.createdAt,
        });
        if (
          stored.createdBy !== row.subject_id ||
          stored.filename !== row.filename ||
          !isDeepStrictEqual(stored.documentVersion, retained.documentVersion) ||
          !isDeepStrictEqual(stored.extractionVersion, retained.extractionVersion) ||
          !isDeepStrictEqual(stored.pageEvidence.pageMap, retained.pageMap) ||
          !isDeepStrictEqual(stored.warnings, retained.warnings) ||
          stored.pageEvidence.configurationCanonicalJson !== retained.configurationCanonicalJson
        )
          return conflict();
      }
      return (now: number) => {
        const time = new Date(now).toISOString();
        const built =
          retained ??
          artifact(row, extracted, original, {
            documentCreatedAt: time,
            extractionCreatedAt: time,
            pageMapCreatedAt: time,
          });
        return {
          argumentsSha256: argumentsDigest(row, extracted),
          publish: async () => {
            await storePdfDocumentInTransaction(client, row.subject_id, row.matter_id, {
              documentVersion: built.documentVersion,
              extractionVersion: built.extractionVersion,
              pageMap: {
                ...built.pageMap,
                pages: built.pageMap.pages.map((p) => ({ ...p, warnings: [...p.warnings] })),
              },
              filename: row.filename,
              warnings: built.warnings,
              originalBytes: original,
              configurationCanonicalJson: built.configurationCanonicalJson,
            });
          },
        };
      };
    });
  }
  fail(lease: IngestionLease, raw: Readonly<IntakeFailureIntent>, retryable: boolean) {
    const failure = snapshotIntakeFailure(raw, retryable);
    return failIngestion(
      this.pool,
      lease,
      failure.errorCode,
      retryable,
      (row) => isSupportedIngestion(row) && row.intake_profile === failure.intakeProfile,
      failure.pdfErrorCode,
    );
  }
}
