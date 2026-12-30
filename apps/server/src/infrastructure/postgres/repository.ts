import { reviewTableSourceUnionSql } from './review-table-records.js';
import { createHash, randomUUID } from 'node:crypto';
import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  assertSourceSpan,
  type DocumentSummary,
  type DocumentVersion,
  type ExtractionVersion,
  type SourceSpan,
  type MatterHome,
} from '@open-legal-workbench/contracts';
import type { Pool, PoolClient } from 'pg';
import { LEGACY_SOURCE_MEDIA_TYPES } from '../../application/source-profile.js';
import {
  EvidenceError,
  resolveEvidence,
  type EvidenceBinding,
} from '../../modules/evidence/index.js';
import { readMatterHome } from './matter-home-read.js';
import {
  lockLegacyCollection,
  lockLegacyDocument,
  translateLegacyReadFailure,
} from './legacy-source-profile.js';
import { RepositoryAccessDenied, RepositoryConflict } from './repository-errors.js';

export { RepositoryAccessDenied, RepositoryConflict } from './repository-errors.js';

export interface Matter {
  readonly id: string;
  readonly reference: string;
  readonly title: string;
  readonly jurisdiction: 'england-wales' | 'scotland' | 'northern-ireland' | 'ireland';
  readonly createdAt: string;
}

export interface Principal {
  readonly id: string;
  readonly firmId: string;
  readonly displayName: string;
}

export interface StoredDocument {
  readonly documentVersion: DocumentVersion;
  readonly extractionVersion: ExtractionVersion;
  readonly filename: string;
  readonly status: 'ready';
  readonly warnings: readonly string[];
  readonly createdBy: string;
}

export type CreateMatterInput = Omit<Matter, 'createdAt'>;
export interface StoreDocumentInput {
  readonly documentVersion: DocumentVersion;
  readonly extractionVersion: ExtractionVersion;
  readonly filename: string;
  readonly warnings: readonly string[];
  readonly originalBytes: Uint8Array;
}

export const MAX_ORIGINAL_BYTES = 5 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jurisdictions = new Set(['england-wales', 'scotland', 'northern-ireland', 'ireland']);

function validId(id: string): boolean {
  return typeof id === 'string' && UUID.test(id);
}

function nonempty(value: string): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function translateConflict(error: unknown): never {
  if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
    throw new RepositoryConflict('Immutable identity or matter reference already exists');
  }
  throw error;
}

export async function transaction<T>(
  pool: Pool,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    return translateConflict(error);
  } finally {
    client.release();
  }
}

const matterAccess = `
  FROM workbench.matters m
  JOIN workbench.firms f ON f.id = m.firm_id AND f.active
  JOIN workbench.principals p ON p.firm_id = f.id AND p.id = $1 AND p.active
  JOIN workbench.matter_memberships mm ON mm.matter_id = m.id
    AND mm.principal_id = p.id AND mm.firm_id = f.id AND mm.active
`;

const documentAccess = `
  FROM workbench.document_versions d
  JOIN workbench.extraction_versions e ON e.document_version_id = d.id AND e.id = d.initial_extraction_version_id
  JOIN workbench.matters m ON m.id = d.matter_id AND m.firm_id = d.firm_id
  JOIN workbench.firms f ON f.id = m.firm_id AND f.active
  JOIN workbench.principals p ON p.firm_id = f.id AND p.id = $1 AND p.active
  JOIN workbench.matter_memberships mm ON mm.matter_id = m.id
    AND mm.principal_id = p.id AND mm.firm_id = f.id AND mm.active
  JOIN workbench.document_access da ON da.document_version_id = d.id
    AND da.matter_id = m.id AND da.principal_id = p.id AND da.firm_id = f.id AND da.active
`;

// Both kinds of work product must honor the same explicit legacy projection profile.
const legacyEvidenceSource = (parameter?: '$4' | '$5') =>
  parameter
    ? `AND EXISTS (
      SELECT 1 FROM workbench.document_versions source
      WHERE source.id=source_access.document_version_id
        AND source.matter_id=source_access.matter_id AND source.firm_id=source_access.firm_id
        AND source.metadata->>'mediaType'=ANY(${parameter}::text[])
    )`
    : '';

// An assessment's quote selection is work product, even when its raw source is readable alone.
// Unlinked human evidence retains its ordinary source-level access.
const assessmentSpanAccess = (legacyTypes?: '$4' | '$5') => `NOT EXISTS (
  SELECT 1 FROM workbench.assessment_result_spans rs
  JOIN workbench.assessment_results a ON a.id=rs.result_id
  WHERE rs.span_id=s.id AND (a.firm_id<>f.id OR a.matter_id<>m.id
    OR NOT EXISTS (SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=a.review_id)
    OR EXISTS (SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=a.review_id AND NOT EXISTS (
      SELECT 1 FROM workbench.document_access source_access
      WHERE source_access.document_version_id=i.document_version_id
        AND source_access.matter_id=a.matter_id AND source_access.firm_id=a.firm_id
        AND source_access.principal_id=p.id AND source_access.active
        ${legacyEvidenceSource(legacyTypes)}))))`;

// Saved table citations remain table work product after later answers, clears or locks.
// Source-level readability alone cannot reveal a quote selected using a broader table context.
const tableAssistanceSpanAccess = (legacyTypes?: '$4' | '$5') => `NOT EXISTS (
  SELECT 1 FROM workbench.table_assistance_saved_spans linked
  JOIN workbench.table_assistance_saves saved ON saved.id=linked.save_id
  JOIN workbench.review_tables owner ON owner.id=saved.table_id
  WHERE linked.span_id=s.id AND (saved.firm_id<>f.id OR saved.matter_id<>m.id
    OR EXISTS (SELECT 1 FROM (
      ${reviewTableSourceUnionSql('owner.id')}
    ) dependency WHERE NOT EXISTS (
      SELECT 1 FROM workbench.document_access source_access
      WHERE source_access.document_version_id=dependency.document_version_id
        AND source_access.matter_id=saved.matter_id AND source_access.firm_id=saved.firm_id
        AND source_access.principal_id=p.id AND source_access.active
        ${legacyEvidenceSource(legacyTypes)}))))`;

interface MatterRow {
  id: string;
  reference: string;
  title: string;
  jurisdiction: Matter['jurisdiction'];
  created_at: Date;
}
interface DocumentRow {
  document_metadata: unknown;
  extraction_metadata: unknown;
  filename: string;
  warnings: readonly string[];
  created_by: string;
}

function matter(row: MatterRow): Matter {
  return Object.freeze({
    id: row.id,
    reference: row.reference,
    title: row.title,
    jurisdiction: row.jurisdiction,
    createdAt: row.created_at.toISOString(),
  });
}

function document(row: DocumentRow): StoredDocument {
  assertDocumentVersion(row.document_metadata);
  assertExtractionVersion(row.extraction_metadata);
  return Object.freeze({
    documentVersion: Object.freeze(row.document_metadata),
    extractionVersion: Object.freeze(row.extraction_metadata),
    filename: row.filename,
    status: 'ready',
    warnings: Object.freeze([...row.warnings]),
    createdBy: row.created_by,
  });
}

function prepareStoreDocument(
  principalId: string,
  matterId: string,
  input: StoreDocumentInput,
): StoreDocumentInput {
  if (!validId(principalId) || !validId(matterId)) throw new RepositoryAccessDenied();
  assertDocumentVersion(input.documentVersion);
  assertExtractionVersion(input.extractionVersion);
  const dv = { ...input.documentVersion };
  const ev = { ...input.extractionVersion };
  // Snapshot buffers before the first await, so caller mutation cannot change verified bytes.
  const bytes = Buffer.from(input.originalBytes);
  const warnings = [...input.warnings];
  if (
    !nonempty(input.filename) ||
    !warnings.every((warning) => typeof warning === 'string') ||
    dv.matterId !== matterId ||
    dv.id !== ev.documentVersionId ||
    dv.contentSha256 !== ev.documentContentSha256 ||
    bytes.byteLength > MAX_ORIGINAL_BYTES ||
    dv.byteLength !== bytes.byteLength ||
    createHash('sha256').update(bytes).digest('hex') !== dv.contentSha256 ||
    !ev.normalizedText.isWellFormed() ||
    ev.normalizedText.includes('\0') ||
    createHash('sha256').update(ev.normalizedText, 'utf8').digest('hex') !== ev.textSha256
  ) {
    throw new TypeError('Document bytes, extraction or metadata do not match');
  }
  const filename = input.filename;
  return { documentVersion: dv, extractionVersion: ev, filename, warnings, originalBytes: bytes };
}

/** Reuses the caller's transaction so artifact, run, job and receipts can commit together. */
export async function storeDocumentInTransaction(
  client: PoolClient,
  principalId: string,
  matterId: string,
  input: StoreDocumentInput,
): Promise<StoredDocument> {
  const prepared = prepareStoreDocument(principalId, matterId, input);
  const {
    documentVersion: dv,
    extractionVersion: ev,
    filename,
    warnings,
    originalBytes: bytes,
  } = prepared;
  const access = await client.query<{ firm_id: string }>(
    'SELECT workbench.lock_authorized_matter($1, $2) AS firm_id',
    [principalId, matterId],
  );
  const firmId = access.rows[0]?.firm_id;
  if (!firmId) throw new RepositoryAccessDenied();
  await client.query(
    `INSERT INTO workbench.document_versions(id, matter_id, firm_id, created_by, filename, metadata, warnings, original_bytes, initial_extraction_version_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`,
    [
      dv.id,
      matterId,
      firmId,
      principalId,
      filename,
      JSON.stringify(dv),
      JSON.stringify(warnings),
      bytes,
      ev.id,
    ],
  );
  await client.query(
    'INSERT INTO workbench.extraction_versions(id, document_version_id, metadata) VALUES ($1, $2, $3::jsonb)',
    [ev.id, dv.id, JSON.stringify(ev)],
  );
  await client.query(
    'INSERT INTO workbench.document_access(document_version_id, matter_id, principal_id, firm_id) VALUES ($1, $2, $3, $4)',
    [dv.id, matterId, principalId, firmId],
  );
  await client.query(
    `INSERT INTO workbench.outbox(id, event_type, aggregate_id, payload) VALUES ($1, 'document.stored', $2, $3::jsonb)`,
    [
      randomUUID(),
      dv.id,
      JSON.stringify({
        matterId,
        documentVersionId: dv.id,
        extractionVersionId: ev.id,
        createdBy: principalId,
      }),
    ],
  );
  return document({
    document_metadata: dv,
    extraction_metadata: ev,
    filename,
    warnings,
    created_by: principalId,
  });
}

/** Local-authority adapter. Callers must establish the principal through real authentication. */
export class WorkbenchRepository {
  constructor(private readonly pool: Pool) {}

  async getPrincipal(principalId: string): Promise<Principal | null> {
    if (!validId(principalId)) return null;
    const result = await this.pool.query<Principal>(
      `SELECT p.id, p.firm_id AS "firmId", p.display_name AS "displayName"
       FROM workbench.principals p JOIN workbench.firms f ON f.id = p.firm_id
       WHERE p.id = $1 AND p.active AND f.active`,
      [principalId],
    );
    return result.rows[0] ? Object.freeze(result.rows[0]) : null;
  }

  /** Explicit development command only; refuses a workspace containing any firm. */
  async bootstrapDevelopmentIdentity(input: Principal): Promise<Principal> {
    if (!validId(input.id) || !validId(input.firmId) || !nonempty(input.displayName)) {
      throw new TypeError('Invalid development identity');
    }
    return transaction(this.pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(472031, 2)');
      const existing = await client.query('SELECT 1 FROM workbench.firms LIMIT 1');
      if (existing.rowCount)
        throw new RepositoryConflict('Development bootstrap requires an empty workspace');
      await client.query('INSERT INTO workbench.firms(id) VALUES ($1)', [input.firmId]);
      await client.query(
        'INSERT INTO workbench.principals(id, firm_id, display_name) VALUES ($1, $2, $3)',
        [input.id, input.firmId, input.displayName],
      );
      return Object.freeze({ ...input });
    });
  }

  async createMatter(principalId: string, input: CreateMatterInput): Promise<Matter> {
    if (!validId(principalId)) throw new RepositoryAccessDenied();
    if (
      !validId(input.id) ||
      !nonempty(input.reference) ||
      !nonempty(input.title) ||
      !jurisdictions.has(input.jurisdiction)
    ) {
      throw new TypeError('Invalid matter');
    }
    return transaction(this.pool, async (client) => {
      const identity = await client.query<{ firm_id: string }>(
        'SELECT workbench.lock_active_principal($1) AS firm_id',
        [principalId],
      );
      const firmId = identity.rows[0]?.firm_id;
      if (!firmId) throw new RepositoryAccessDenied();
      const result = await client.query<MatterRow>(
        `INSERT INTO workbench.matters(id, firm_id, reference, title, jurisdiction)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, reference, title, jurisdiction, created_at`,
        [input.id, firmId, input.reference, input.title, input.jurisdiction],
      );
      await client.query(
        'INSERT INTO workbench.matter_memberships(matter_id, principal_id, firm_id) VALUES ($1, $2, $3)',
        [input.id, principalId, firmId],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Matter insert returned no row');
      return matter(row);
    });
  }

  async listMatters(principalId: string): Promise<Matter[]> {
    if (!validId(principalId)) return [];
    const result = await this.pool.query<MatterRow>(
      `SELECT m.id, m.reference, m.title, m.jurisdiction, m.created_at ${matterAccess}
       ORDER BY m.created_at, m.id`,
      [principalId],
    );
    return result.rows.map(matter);
  }

  async getMatter(principalId: string, matterId: string): Promise<Matter | null> {
    if (!validId(principalId) || !validId(matterId)) return null;
    const result = await this.pool.query<MatterRow>(
      `SELECT m.id, m.reference, m.title, m.jurisdiction, m.created_at ${matterAccess} WHERE m.id = $2`,
      [principalId, matterId],
    );
    return result.rows[0] ? matter(result.rows[0]) : null;
  }

  async matterHome(principalId: string, matterId: string): Promise<MatterHome | null> {
    if (!validId(principalId) || !validId(matterId)) return null;
    return transaction(this.pool, async (client) => {
      if (!(await lockLegacyCollection(client, principalId, matterId))) return null;
      return readMatterHome(client, principalId, matterId);
    }).catch(translateLegacyReadFailure);
  }

  async storeDocument(
    principalId: string,
    matterId: string,
    input: StoreDocumentInput,
  ): Promise<StoredDocument> {
    // Snapshot before awaiting a connection, preserving the synchronous caller-mutation guard.
    const prepared = prepareStoreDocument(principalId, matterId, input);
    return transaction(this.pool, (client) =>
      storeDocumentInTransaction(client, principalId, matterId, prepared),
    );
  }

  async listDocuments(principalId: string, matterId: string): Promise<StoredDocument[]> {
    if (!validId(principalId) || !validId(matterId)) return [];
    return transaction(this.pool, async (client) => {
      if (!(await lockLegacyCollection(client, principalId, matterId))) return [];
      const result = await client.query<DocumentRow>(
        `SELECT d.metadata AS document_metadata, e.metadata AS extraction_metadata, d.filename, d.warnings, d.created_by
         ${documentAccess} WHERE m.id = $2 ORDER BY d.stored_at, d.id`,
        [principalId, matterId],
      );
      return result.rows.map(document);
    }).catch(translateLegacyReadFailure);
  }

  /** Metadata-only options for deliberate legacy selection. The Files collection has its own scope. */
  async listReviewSourceOptions(
    principalId: string,
    matterId: string,
  ): Promise<DocumentSummary[] | null> {
    if (!validId(principalId) || !validId(matterId)) return null;
    return transaction(this.pool, async (client) => {
      await client.query("SET LOCAL statement_timeout='5000ms'");
      await client.query("SET LOCAL lock_timeout='500ms'");
      const authority = await client.query<{ firm_id: string | null }>(
        'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
        [principalId, matterId],
      );
      const firm = authority.rows[0]?.firm_id;
      if (!firm) return null;
      const result = await client.query<{ document: unknown; filename: string; warnings: unknown }>(
        `SELECT d.metadata AS document,d.filename,d.warnings ${documentAccess}
         WHERE m.id=$2 AND m.firm_id=$3 AND d.metadata->>'mediaType'=ANY($4::text[])
         ORDER BY d.stored_at,d.id`,
        [principalId, matterId, firm, LEGACY_SOURCE_MEDIA_TYPES],
      );
      return result.rows.map(({ document, filename, warnings }) => {
        assertDocumentVersion(document);
        const option = {
          id: document.id,
          matterId: document.matterId,
          mediaType: document.mediaType,
          byteLength: document.byteLength,
          createdAt: document.createdAt,
          filename,
          warnings,
          status: 'ready' as const,
        };
        assertContract('document-summary', option);
        return option;
      });
    }).catch(translateLegacyReadFailure);
  }

  private readDocument<T>(
    principalId: string,
    matterId: string,
    documentId: string,
    profile: 'legacy' | undefined,
    read: (client: Pool | PoolClient) => Promise<T | null>,
  ): Promise<T | null> {
    if (!profile) return read(this.pool);
    return transaction(this.pool, async (client) =>
      (await lockLegacyDocument(client, principalId, matterId, documentId)) ? read(client) : null,
    ).catch(translateLegacyReadFailure);
  }

  async getDocument(
    principalId: string,
    matterId: string,
    documentVersionId: string,
    profile?: 'legacy',
  ): Promise<StoredDocument | null> {
    if (!validId(principalId) || !validId(matterId) || !validId(documentVersionId)) return null;
    return this.readDocument(principalId, matterId, documentVersionId, profile, async (client) => {
      const result = await client.query<DocumentRow>(
        `SELECT d.metadata AS document_metadata, e.metadata AS extraction_metadata, d.filename, d.warnings, d.created_by
         ${documentAccess} WHERE m.id = $2 AND d.id = $3`,
        [principalId, matterId, documentVersionId],
      );
      return result.rows[0] ? document(result.rows[0]) : null;
    });
  }

  async getOriginalBytes(
    principalId: string,
    matterId: string,
    documentVersionId: string,
  ): Promise<Uint8Array | null> {
    if (!validId(principalId) || !validId(matterId) || !validId(documentVersionId)) return null;
    const result = await this.pool.query<{ original_bytes: Buffer }>(
      `SELECT d.original_bytes ${documentAccess} WHERE m.id = $2 AND d.id = $3`,
      [principalId, matterId, documentVersionId],
    );
    return result.rows[0] ? new Uint8Array(result.rows[0].original_bytes) : null;
  }

  async storeEvidence(
    principalId: string,
    matterId: string,
    documentVersionId: string,
    span: SourceSpan,
  ): Promise<SourceSpan> {
    if (!validId(principalId) || !validId(matterId) || !validId(documentVersionId))
      throw new RepositoryAccessDenied();
    assertSourceSpan(span);
    const snapshot = { ...span };
    return transaction(this.pool, (client) =>
      this.storeEvidenceInTransaction(client, principalId, matterId, documentVersionId, snapshot),
    );
  }

  async storeEvidenceInTransaction(
    client: PoolClient,
    principalId: string,
    matterId: string,
    documentVersionId: string,
    snapshot: Readonly<SourceSpan>,
  ): Promise<SourceSpan> {
    const locked = await client.query<{ firm_id: string | null }>(
      'SELECT workbench.lock_authorized_document($1, $2, $3) AS firm_id',
      [principalId, matterId, documentVersionId],
    );
    if (!locked.rows[0]?.firm_id) throw new RepositoryAccessDenied();
    const access = await client.query<DocumentRow>(
      `SELECT d.metadata AS document_metadata, e.metadata AS extraction_metadata, d.filename, d.warnings, d.created_by
       ${documentAccess} WHERE m.id = $2 AND d.id = $3`,
      [principalId, matterId, documentVersionId],
    );
    const row = access.rows[0];
    if (!row) throw new RepositoryAccessDenied();
    const stored = document(row);
    const exactExtraction = await client.query<{ metadata: unknown }>(
      'SELECT metadata FROM workbench.extraction_versions WHERE id = $1 AND document_version_id = $2',
      [snapshot.extractionVersionId, documentVersionId],
    );
    const extraction = exactExtraction.rows[0]?.metadata;
    if (!extraction) throw new EvidenceError('EXTRACTION_VERSION_MISMATCH');
    assertExtractionVersion(extraction);
    const resolved = resolveEvidence(
      { documentVersion: stored.documentVersion, extractionVersion: extraction, span: snapshot },
      (bytes) => createHash('sha256').update(bytes).digest('hex'),
    );
    await client.query(
      `INSERT INTO workbench.evidence_spans(id, document_version_id, extraction_version_id, metadata)
       VALUES ($1, $2, $3, $4::jsonb)`,
      [
        resolved.span.id,
        documentVersionId,
        resolved.extractionVersion.id,
        JSON.stringify(resolved.span),
      ],
    );
    return resolved.span;
  }

  async listEvidence(
    principalId: string,
    matterId: string,
    documentVersionId: string,
    profile?: 'legacy',
  ): Promise<SourceSpan[]> {
    if (!validId(principalId) || !validId(matterId) || !validId(documentVersionId)) return [];
    return this.listEvidenceFrom(this.pool, principalId, matterId, documentVersionId, profile);
  }

  async listEvidenceFrom(
    client: Pool | PoolClient,
    principalId: string,
    matterId: string,
    documentVersionId: string,
    profile?: 'legacy',
    page?: { extractionVersionId: string; startByte: number; endByte: number; after?: string },
  ): Promise<SourceSpan[]> {
    if (profile && page) throw new TypeError('Page ranges require mixed evidence reads');
    const result = await client.query<{ id: string; metadata: unknown }>(
      `SELECT s.id, s.metadata ${documentAccess}
       JOIN workbench.evidence_spans s ON s.document_version_id = d.id
       WHERE m.id = $2 AND d.id = $3 AND ${assessmentSpanAccess(profile ? '$4' : undefined)}
         AND ${tableAssistanceSpanAccess(profile ? '$4' : undefined)} ${
           page
             ? `AND s.extraction_version_id = $4::uuid
                AND (s.metadata->>'startByte')::bigint >= $5
                AND (s.metadata->>'endByte')::bigint <= $6
                AND ($7::uuid IS NULL OR s.id > $7::uuid)`
             : ''
         }
       ORDER BY s.id ${page ? 'LIMIT 21' : ''}`,
      [
        principalId,
        matterId,
        documentVersionId,
        ...(page
          ? [page.extractionVersionId, page.startByte, page.endByte, page.after ?? null]
          : profile
            ? [LEGACY_SOURCE_MEDIA_TYPES]
            : []),
      ],
    );
    return result.rows.map((row) => {
      assertSourceSpan(row.metadata);
      if (page && row.metadata.id !== row.id)
        throw new Error('Stored evidence identity does not match its row');
      return Object.freeze(row.metadata);
    });
  }

  async getEvidence(
    principalId: string,
    matterId: string,
    documentVersionId: string,
    spanId: string,
  ): Promise<SourceSpan | null> {
    if (
      !validId(principalId) ||
      !validId(matterId) ||
      !validId(documentVersionId) ||
      !validId(spanId)
    )
      return null;
    const result = await this.pool.query<{ metadata: unknown }>(
      `SELECT s.metadata ${documentAccess}
       JOIN workbench.evidence_spans s ON s.document_version_id = d.id
       WHERE m.id = $2 AND d.id = $3 AND s.id = $4 AND ${assessmentSpanAccess()} AND ${tableAssistanceSpanAccess()}`,
      [principalId, matterId, documentVersionId, spanId],
    );
    const row = result.rows[0];
    if (!row) return null;
    assertSourceSpan(row.metadata);
    return Object.freeze(row.metadata);
  }

  async getEvidenceBinding(
    principalId: string,
    matterId: string,
    documentVersionId: string,
    spanId: string,
    profile?: 'legacy',
  ): Promise<EvidenceBinding | null> {
    if (
      !validId(principalId) ||
      !validId(matterId) ||
      !validId(documentVersionId) ||
      !validId(spanId)
    )
      return null;
    return this.readDocument(principalId, matterId, documentVersionId, profile, (client) =>
      this.getEvidenceBindingFrom(
        client,
        principalId,
        matterId,
        documentVersionId,
        spanId,
        profile,
      ),
    );
  }

  async getEvidenceBindingFrom(
    client: Pool | PoolClient,
    principalId: string,
    matterId: string,
    documentVersionId: string,
    spanId: string,
    profile?: 'legacy',
  ): Promise<EvidenceBinding | null> {
    const result = await client.query<{
      document_metadata: unknown;
      extraction_metadata: unknown;
      span_metadata: unknown;
    }>(
      `SELECT d.metadata AS document_metadata, exact.metadata AS extraction_metadata, s.metadata AS span_metadata
       ${documentAccess}
       JOIN workbench.evidence_spans s ON s.document_version_id = d.id
       JOIN workbench.extraction_versions exact ON exact.id = s.extraction_version_id AND exact.document_version_id = d.id
       WHERE m.id = $2 AND d.id = $3 AND s.id = $4 AND ${assessmentSpanAccess(profile ? '$5' : undefined)}
         AND ${tableAssistanceSpanAccess(profile ? '$5' : undefined)}`,
      [
        principalId,
        matterId,
        documentVersionId,
        spanId,
        ...(profile ? [LEGACY_SOURCE_MEDIA_TYPES] : []),
      ],
    );
    const row = result.rows[0];
    if (!row) return null;
    assertDocumentVersion(row.document_metadata);
    assertExtractionVersion(row.extraction_metadata);
    assertSourceSpan(row.span_metadata);
    const binding = resolveEvidence(
      {
        documentVersion: row.document_metadata,
        extractionVersion: row.extraction_metadata,
        span: row.span_metadata,
      },
      (bytes) => createHash('sha256').update(bytes).digest('hex'),
    );
    return Object.freeze({
      documentVersion: binding.documentVersion,
      extractionVersion: binding.extractionVersion,
      span: binding.span,
    });
  }
}
