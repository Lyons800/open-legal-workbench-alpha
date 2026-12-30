import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type {
  DocumentVersion,
  ExtractionVersion,
  PdfPageMap,
} from '@open-legal-workbench/contracts';
import {
  parsePdfParserConfigurationBytes,
  pdfPageMapBodyBytes,
  validatePdfPageMap,
  type ImmutablePdfPageMap,
} from '../../modules/evidence/index.js';
import {
  MAX_ORIGINAL_BYTES,
  RepositoryAccessDenied,
  storeDocumentInTransaction,
  transaction,
  type StoreDocumentInput,
  type StoredDocument,
} from './repository.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const limits = Object.freeze({ maxPages: 128, maxTextBytes: 2 * 1024 * 1024 });
const typedArrayByteLengthDescriptor = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype) as object,
  'byteLength',
)!;
/** Match the PDF result warning count while retaining existing string contents and order. */
function warningSnapshot(value: readonly string[]): readonly string[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)
    throw new TypeError('Invalid PDF warnings');
  const count: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > 32)
    throw new TypeError('Invalid PDF warnings');
  if (Reflect.ownKeys(value).length !== count + 1) throw new TypeError('Invalid PDF warnings');
  const snapshot: string[] = [];
  for (let index = 0; index < count; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (
      !descriptor ||
      !Object.hasOwn(descriptor, 'value') ||
      !descriptor.enumerable ||
      typeof descriptor.value !== 'string'
    )
      throw new TypeError('Invalid PDF warnings');
    snapshot.push(descriptor.value);
  }
  return Object.freeze(snapshot);
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Configuration = ReturnType<typeof parsePdfParserConfigurationBytes>;

/** Internal future ingestion boundary, never an upload/read wire envelope or parser-truth proof. */
export interface StorePdfDocumentInput extends StoreDocumentInput {
  readonly pageMap: PdfPageMap;
  readonly configurationCanonicalJson: string;
}
export interface StoredPdfPageEvidence {
  readonly pageMap: ImmutablePdfPageMap;
  readonly configuration: Configuration['configuration'];
  readonly configurationCanonicalJson: string;
  readonly configurationSha256: string;
}
export interface StoredPdfDocument {
  readonly document: StoredDocument;
  readonly pageEvidence: StoredPdfPageEvidence;
}
interface Prepared {
  readonly document: StoreDocumentInput;
  readonly evidence: StoredPdfPageEvidence;
  readonly configurationBytes: Buffer;
  readonly mapBytes: Buffer;
}
function prepare(input: StorePdfDocumentInput): Prepared {
  const rawOriginal = input.originalBytes;
  if (!(rawOriginal instanceof Uint8Array))
    throw new TypeError('PDF original is outside the supported bound');
  let byteLength: unknown;
  try {
    byteLength = typedArrayByteLengthDescriptor.get!.call(rawOriginal);
  } catch {
    throw new TypeError('PDF original is outside the supported bound');
  }
  if (
    typeof byteLength !== 'number' ||
    !Number.isSafeInteger(byteLength) ||
    byteLength < 1 ||
    byteLength > MAX_ORIGINAL_BYTES
  )
    throw new TypeError('PDF original is outside the supported bound');
  // Copy the intrinsic view immediately after the bound, before reading further caller fields.
  const originalBytes = Buffer.from(new Uint8Array(rawOriginal));
  const configurationCanonicalJson = input.configurationCanonicalJson;
  if (typeof configurationCanonicalJson !== 'string' || configurationCanonicalJson.length > 2097152)
    throw new TypeError('PDF configuration exceeds the supported bound');
  // Every nested caller-owned value is copied/validated before connection acquisition or any await.
  const documentVersion = Object.freeze({ ...input.documentVersion });
  const extractionVersion = Object.freeze({ ...input.extractionVersion });
  const warnings = warningSnapshot(input.warnings);
  const filename = input.filename;
  const configurationBytes = Buffer.from(configurationCanonicalJson, 'utf8');
  const configuration = parsePdfParserConfigurationBytes(
    configurationBytes,
    extractionVersion.configurationSha256,
    sha256,
  );
  const pageMap = validatePdfPageMap(
    { documentVersion, extractionVersion, pageMap: input.pageMap, limits },
    sha256,
  );
  if (
    pageMap.extractorId !== configuration.configuration.extractorId ||
    pageMap.extractorVersion !== configuration.configuration.extractorVersion ||
    pageMap.representationProfile !== configuration.configuration.representationProfile
  )
    throw new TypeError('PDF configuration does not match the extraction profile');
  const mapBytes = Buffer.from(pdfPageMapBodyBytes(pageMap));
  const evidence = Object.freeze({
    pageMap,
    configuration: configuration.configuration,
    configurationCanonicalJson: configuration.canonicalJson,
    configurationSha256: configuration.sha256,
  });
  return {
    document: { documentVersion, extractionVersion, originalBytes, warnings, filename },
    evidence,
    configurationBytes,
    mapBytes,
  };
}
async function storePrepared(
  client: PoolClient,
  principalId: string,
  matterId: string,
  prepared: Prepared,
): Promise<StoredPdfDocument> {
  // The existing owner validates original bytes and holds authoritative matter/actor locks through commit.
  const document = await storeDocumentInTransaction(
    client,
    principalId,
    matterId,
    prepared.document,
  );
  const { evidence, mapBytes } = prepared;
  const map = evidence.pageMap;
  const authority = await client.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm_id',
    [principalId, matterId, document.documentVersion.id],
  );
  const firmId = authority.rows[0]?.firm_id;
  if (!firmId) throw new RepositoryAccessDenied();
  await storePdfConfigurationInTransaction(
    client,
    evidence.configurationCanonicalJson,
    evidence.configurationSha256,
  );
  await client.query(
    `INSERT INTO workbench.pdf_page_maps
    (id,document_version_id,extraction_version_id,matter_id,firm_id,configuration_sha256,map_sha256,canonical_bytes,metadata)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [
      map.id,
      map.documentVersionId,
      map.extractionVersionId,
      matterId,
      firmId,
      map.configurationSha256,
      map.sha256,
      mapBytes,
      JSON.stringify(map),
    ],
  );
  return Object.freeze({ document, pageEvidence: evidence });
}

/** Caller owns BEGIN/COMMIT: source, map/config, job, fence, outbox and receipt must share one transaction. */
export async function storePdfDocumentInTransaction(
  client: PoolClient,
  principalId: string,
  matterId: string,
  input: StorePdfDocumentInput,
): Promise<StoredPdfDocument> {
  const prepared = prepare(input);
  return storePrepared(client, principalId, matterId, prepared);
}
export class PdfPageEvidenceRepository {
  constructor(private readonly pool: Pool) {}
  async storeDocument(
    principalId: string,
    matterId: string,
    input: StorePdfDocumentInput,
  ): Promise<StoredPdfDocument> {
    const prepared = prepare(input);
    return transaction(this.pool, (client) =>
      storePrepared(client, principalId, matterId, prepared),
    );
  }
  async get(
    principalId: string,
    matterId: string,
    documentVersionId: string,
    extractionVersionId: string,
  ): Promise<StoredPdfPageEvidence | null> {
    if (
      ![principalId, matterId, documentVersionId, extractionVersionId].every(
        (id) => typeof id === 'string' && uuid.test(id),
      )
    )
      return null;
    return transaction(this.pool, async (client) => {
      const publication = await readStoredPdfInTransaction(
        client,
        principalId,
        matterId,
        documentVersionId,
        extractionVersionId,
      );
      return publication?.pageEvidence ?? null;
    });
  }
}

/** Configuration is non-source runtime metadata. Caller must authorize staging before this insert. */
export async function storePdfConfigurationInTransaction(
  client: PoolClient,
  canonicalJson: string,
  expectedSha256: string,
) {
  if (
    typeof canonicalJson !== 'string' ||
    canonicalJson.length > 2097152 ||
    Buffer.byteLength(canonicalJson, 'utf8') > 2097152
  )
    throw new TypeError('PDF configuration exceeds the supported bound');
  const bytes = Buffer.from(canonicalJson, 'utf8');
  const configuration = parsePdfParserConfigurationBytes(bytes, expectedSha256, sha256);
  await client.query(
    'INSERT INTO workbench.pdf_parser_configurations(sha256,canonical_bytes,metadata) VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING',
    [configuration.sha256, bytes, configuration.canonicalJson],
  );
  const existing = await client.query<{ canonical_bytes: Buffer }>(
    'SELECT canonical_bytes FROM workbench.pdf_parser_configurations WHERE sha256=$1',
    [configuration.sha256],
  );
  if (!existing.rows[0]?.canonical_bytes.equals(bytes))
    throw new TypeError('Stored PDF configuration does not match its immutable identity');
  return configuration;
}
export interface StoredPdfPublication {
  readonly documentVersion: Readonly<DocumentVersion>;
  readonly extractionVersion: Readonly<ExtractionVersion>;
  readonly filename: string;
  readonly createdBy: string;
  readonly warnings: readonly string[];
  readonly pageEvidence: StoredPdfPageEvidence;
}
/** Current source authority and all immutable checks remain inside the caller's transaction.
 * Metadata only is returned: the mutable original buffer never escapes. */
export async function readStoredPdfInTransaction(
  client: PoolClient,
  principalId: string,
  matterId: string,
  documentVersionId: string,
  extractionVersionId: string,
): Promise<StoredPdfPublication | null> {
  if (
    ![principalId, matterId, documentVersionId, extractionVersionId].every(
      (id) => typeof id === 'string' && uuid.test(id),
    )
  )
    return null;
  const access = await client.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm_id',
    [principalId, matterId, documentVersionId],
  );
  const firm = access.rows[0]?.firm_id;
  if (!firm) return null;
  const result = await client.query<{
    document_metadata: DocumentVersion;
    extraction_metadata: ExtractionVersion;
    map_metadata: PdfPageMap;
    map_bytes: Buffer;
    configuration_bytes: Buffer;
    original_bytes: Buffer;
    filename: string;
    created_by: string;
    warnings: readonly string[];
  }>(
    `SELECT d.metadata AS document_metadata,e.metadata AS extraction_metadata,
    m.metadata AS map_metadata,m.canonical_bytes AS map_bytes,c.canonical_bytes AS configuration_bytes,
    d.original_bytes,d.filename,d.created_by,d.warnings
    FROM workbench.document_versions d
    JOIN workbench.extraction_versions e ON e.document_version_id=d.id AND e.id=$4
    JOIN workbench.pdf_page_maps m ON m.document_version_id=d.id AND m.extraction_version_id=e.id
      AND m.matter_id=d.matter_id AND m.firm_id=d.firm_id
    JOIN workbench.pdf_parser_configurations c ON c.sha256=m.configuration_sha256
    WHERE d.id=$1 AND d.matter_id=$2 AND d.firm_id=$3`,
    [documentVersionId, matterId, firm, extractionVersionId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const configuration = parsePdfParserConfigurationBytes(
    row.configuration_bytes,
    row.extraction_metadata.configurationSha256,
    sha256,
  );
  const map = validatePdfPageMap(
    {
      documentVersion: row.document_metadata,
      extractionVersion: row.extraction_metadata,
      pageMap: row.map_metadata,
      limits,
    },
    sha256,
  );
  const originalLength: unknown = typedArrayByteLengthDescriptor.get!.call(row.original_bytes);
  if (
    typeof originalLength !== 'number' ||
    originalLength < 1 ||
    originalLength > MAX_ORIGINAL_BYTES ||
    originalLength !== row.document_metadata.byteLength ||
    sha256(row.original_bytes) !== row.document_metadata.contentSha256 ||
    !Buffer.from(pdfPageMapBodyBytes(map)).equals(row.map_bytes) ||
    map.extractorId !== configuration.configuration.extractorId ||
    map.extractorVersion !== configuration.configuration.extractorVersion ||
    map.representationProfile !== configuration.configuration.representationProfile
  )
    throw new TypeError('Stored PDF evidence does not match its immutable configuration');
  return Object.freeze({
    documentVersion: Object.freeze({ ...row.document_metadata }),
    extractionVersion: Object.freeze({ ...row.extraction_metadata }),
    filename: row.filename,
    createdBy: row.created_by,
    warnings: warningSnapshot(row.warnings),
    pageEvidence: Object.freeze({
      pageMap: map,
      configuration: configuration.configuration,
      configurationCanonicalJson: configuration.canonicalJson,
      configurationSha256: configuration.sha256,
    }),
  });
}
