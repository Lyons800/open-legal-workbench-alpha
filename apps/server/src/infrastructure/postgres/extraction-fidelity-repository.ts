import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type CreateFidelityReviewInput,
  type DocumentDetail,
  type FidelityReview,
  type FidelityWorkspace,
  type FidelityExport,
} from '@open-legal-workbench/contracts';
import type { ExtractionFidelityStore } from '../../application/extraction-fidelityports.js';
import {
  createFidelityReview,
  createFidelityExport,
  FidelityError,
  fidelityBinding,
  fidelitySubmissionSha256,
  validateFidelityReview,
} from '../../modules/extraction-fidelity/index.js';
import { databaseNow } from './execution-repository.js';
import { transaction } from './repository.js';

const docxMediaType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validIds = (...values: string[]) => values.every((value) => uuid.test(value));
interface ReviewRow {
  id: string;
  matter_id: string;
  document_version_id: string;
  extraction_version_id: string;
  created_by: string;
  created_at: Date;
  request_id: string;
  submission_sha256: string;
  metadata: unknown;
}

async function authorizedDocument(
  client: PoolClient,
  principalId: string,
  matterId: string,
  documentId: string,
): Promise<{ firmId: string; document: DocumentDetail } | null> {
  const authority = await client.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm_id',
    [principalId, matterId, documentId],
  );
  const firmId = authority.rows[0]?.firm_id;
  if (!firmId) return null;
  const result = await client.query<{
    document_metadata: unknown;
    extraction_metadata: unknown;
    filename: string;
    warnings: unknown;
  }>(
    `SELECT d.metadata AS document_metadata,e.metadata AS extraction_metadata,d.filename,d.warnings
    FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.document_version_id=d.id AND e.id=d.initial_extraction_version_id
    WHERE d.id=$1 AND d.matter_id=$2 AND d.firm_id=$3 AND d.metadata->>'mediaType'=$4`,
    [documentId, matterId, firmId, docxMediaType],
  );
  const row = result.rows[0];
  if (!row) return null;
  const d = row.document_metadata as DocumentDetail['documentVersion'];
  if (d?.mediaType !== docxMediaType) return null;
  const document = {
    id: documentId,
    matterId,
    filename: row.filename,
    mediaType: d.mediaType,
    byteLength: d.byteLength,
    createdAt: d.createdAt,
    status: 'ready' as const,
    warnings: row.warnings,
    documentVersion: d,
    extractionVersion: row.extraction_metadata,
  };
  assertContract('document-detail', document);
  fidelityBinding(document, sha256);
  return { firmId, document };
}
function readRecord(row: ReviewRow, document: DocumentDetail): FidelityReview {
  const record = row.metadata;
  assertContract('fidelity-review', record);
  if (
    record.id !== row.id ||
    record.matterId !== row.matter_id ||
    record.createdBy !== row.created_by ||
    record.createdAt !== row.created_at.toISOString() ||
    record.requestId !== row.request_id ||
    record.submissionSha256 !== row.submission_sha256 ||
    record.binding.documentVersionId !== row.document_version_id ||
    record.binding.extractionVersionId !== row.extraction_version_id
  )
    throw new FidelityError('INVALID_FIDELITY_REVIEW');
  return validateFidelityReview(record, document, sha256);
}

async function readWorkspace(
  client: PoolClient,
  principalId: string,
  matterId: string,
  documentId: string,
  lockHistory = false,
): Promise<FidelityWorkspace | null> {
  const target = await authorizedDocument(client, principalId, matterId, documentId);
  if (!target) return null;
  if (lockHistory)
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('fidelity-history:' || $1::text,0))",
      [documentId],
    );
  const rows = await client.query<ReviewRow>(
    'SELECT * FROM workbench.extraction_fidelity_reviews WHERE document_version_id=$1 AND matter_id=$2 AND firm_id=$3 ORDER BY created_at,id',
    [documentId, matterId, target.firmId],
  );
  const result = {
    document: target.document,
    binding: fidelityBinding(target.document, sha256),
    records: rows.rows.map((row) => readRecord(row, target.document)),
  };
  assertContract('fidelity-workspace', result);
  return result;
}

export class ExtractionFidelityRepository implements ExtractionFidelityStore {
  constructor(private readonly pool: Pool) {}
  async workspace(
    principalId: string,
    matterId: string,
    documentId: string,
  ): Promise<FidelityWorkspace | null> {
    if (!validIds(principalId, matterId, documentId)) return null;
    [principalId, matterId, documentId] = [principalId, matterId, documentId].map((value) =>
      value.toLowerCase(),
    ) as [string, string, string];
    return transaction(this.pool, (client) =>
      readWorkspace(client, principalId, matterId, documentId),
    );
  }
  async export(
    principalId: string,
    matterId: string,
    documentId: string,
  ): Promise<FidelityExport | null> {
    if (!validIds(principalId, matterId, documentId)) return null;
    [principalId, matterId, documentId] = [principalId, matterId, documentId].map((value) =>
      value.toLowerCase(),
    ) as [string, string, string];
    return transaction(this.pool, async (client) => {
      // Serialize a complete snapshot with append, while holding live source authority.
      const workspace = await readWorkspace(client, principalId, matterId, documentId, true);
      if (!workspace) return null;
      return createFidelityExport(
        workspace,
        { principalId, exportedAt: new Date(await databaseNow(client)).toISOString() },
        sha256,
      );
    });
  }
  async submit(
    principalId: string,
    matterId: string,
    documentId: string,
    input: CreateFidelityReviewInput,
  ): Promise<FidelityReview | null> {
    if (!validIds(principalId, matterId, documentId)) return null;
    assertContract('create-fidelity-review-input', input);
    const request = structuredClone(input);
    request.requestId = request.requestId.toLowerCase();
    [principalId, matterId, documentId] = [principalId, matterId, documentId].map((value) =>
      value.toLowerCase(),
    ) as [string, string, string];
    return transaction(this.pool, async (client) => {
      const target = await authorizedDocument(client, principalId, matterId, documentId);
      if (!target) return null;
      // Bound the append-only history and serialize same-token concurrent retries under live authority.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('fidelity-history:' || $1::text,0))",
        [documentId],
      );
      const old = await client.query<ReviewRow>(
        'SELECT * FROM workbench.extraction_fidelity_reviews WHERE document_version_id=$1 AND created_by=$2 AND request_id=$3',
        [documentId, principalId, request.requestId],
      );
      const previous = old.rows[0];
      if (previous) {
        const record = readRecord(previous, target.document);
        if (record.submissionSha256 !== fidelitySubmissionSha256(request, sha256))
          throw new FidelityError('FIDELITY_REQUEST_CONFLICT');
        return record;
      }
      const count = await client.query<{ count: number }>(
        'SELECT count(*)::integer AS count FROM workbench.extraction_fidelity_reviews WHERE document_version_id=$1',
        [documentId],
      );
      if ((count.rows[0]?.count ?? 0) >= 100) throw new FidelityError('FIDELITY_REVIEW_LIMIT');
      const record = createFidelityReview(
        target.document,
        request,
        {
          id: randomUUID(),
          principalId,
          createdAt: new Date(await databaseNow(client)).toISOString(),
        },
        sha256,
      );
      await client.query(
        `INSERT INTO workbench.extraction_fidelity_reviews(id,matter_id,firm_id,document_version_id,extraction_version_id,created_by,created_at,request_id,submission_sha256,metadata)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
        [
          record.id,
          matterId,
          target.firmId,
          documentId,
          record.binding.extractionVersionId,
          principalId,
          record.createdAt,
          record.requestId,
          record.submissionSha256,
          JSON.stringify(record),
        ],
      );
      await client.query(
        `INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,'extraction-fidelity.review-recorded',$2,$3::jsonb)`,
        [
          randomUUID(),
          documentId,
          JSON.stringify({
            matterId,
            documentVersionId: documentId,
            extractionVersionId: record.binding.extractionVersionId,
            recordId: record.id,
            createdBy: principalId,
          }),
        ],
      );
      return record;
    });
  }
}
