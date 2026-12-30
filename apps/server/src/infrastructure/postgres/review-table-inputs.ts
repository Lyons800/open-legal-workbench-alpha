import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  assertDocumentVersion,
  type ReviewTableInputList,
} from '@open-legal-workbench/contracts';
import { LibraryReadUnavailable } from '../../application/review-tableports.js';
import { LEGACY_SOURCE_MEDIA_TYPES } from '../../application/source-profile.js';
import { transaction } from './repository.js';
import { databaseNow } from './execution-repository.js';
import { validIds, matterAuthority, lockSources } from './review-table-records.js';

/** Visibility precedes the bounded page; the sentinel's current policy is locked too. */
export async function listReviewTableInputs(
  pool: Pool,
  actor: string,
  matter: string,
): Promise<ReviewTableInputList | null> {
  if (!validIds(actor, matter)) return null;
  actor = actor.toLowerCase();
  matter = matter.toLowerCase();
  try {
    return await transaction(pool, async (c) => {
      await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const firm = await matterAuthority(c, actor, matter);
      if (!firm) return null;
      const selected = await c.query<{ id: string }>(
        `SELECT d.id FROM workbench.document_versions d
         JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
         JOIN workbench.document_access a ON a.document_version_id=d.id AND a.matter_id=d.matter_id
           AND a.firm_id=d.firm_id AND a.principal_id=$1 AND a.active
         WHERE d.matter_id=$2 AND d.firm_id=$3
           AND d.metadata->>'mediaType'=ANY($4::text[])
         ORDER BY d.stored_at DESC,d.id DESC LIMIT 101`,
        [actor, matter, firm, LEGACY_SOURCE_MEDIA_TYPES],
      );
      if (
        !(await lockSources(
          c,
          actor,
          matter,
          firm,
          selected.rows.map((row) => row.id),
        ))
      )
        return null;
      const items: ReviewTableInputList['items'] = [];
      for (const row of selected.rows.slice(0, 100)) {
        const input = await readReviewTableInput(c, matter, firm, row.id);
        if (!input) throw new Error('Missing authorized review table input');
        items.push(input);
      }
      const result = {
        matterId: matter,
        items,
        scope: 'current-principal-authorized' as const,
        limit: 100 as const,
        hasMore: selected.rows.length > 100,
        observedAt: new Date(await databaseNow(c)).toISOString(),
      };
      assertContract('review-table-input-list', result);
      return result;
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '40001')
      throw new LibraryReadUnavailable();
    throw error;
  }
}

/** Caller holds current matter/source policy. Never fetch extraction text or original bytes. */
export async function readReviewTableInputBinding(
  c: PoolClient,
  matter: string,
  firm: string,
  id: string,
) {
  const result = await c.query<{
    document: unknown;
    filename: string;
    warnings: unknown;
    extraction_id: string;
    extraction_document: string;
    extraction_schema: unknown;
    extraction_metadata_id: unknown;
    input: unknown;
  }>(
    `SELECT d.metadata AS document,d.filename,d.warnings,e.id AS extraction_id,
     e.document_version_id AS extraction_document,e.metadata->'schemaVersion' AS extraction_schema,
     e.metadata->>'id' AS extraction_metadata_id,
     jsonb_build_object('documentVersionId',e.metadata->'documentVersionId',
       'documentContentSha256',e.metadata->'documentContentSha256',
       'extractionVersionId',e.id,'extractionTextSha256',e.metadata->'textSha256') AS input
     FROM workbench.document_versions d JOIN workbench.extraction_versions e
       ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
     WHERE d.id=$1 AND d.matter_id=$2 AND d.firm_id=$3`,
    [id, matter, firm],
  );
  const row = result.rows[0];
  if (!row) return null;
  assertDocumentVersion(row.document);
  assertContract('review-input-document', row.input);
  const d = row.document;
  if (
    d.id !== id ||
    d.matterId !== matter ||
    row.extraction_document !== id ||
    row.extraction_schema !== 1 ||
    row.extraction_metadata_id !== row.extraction_id ||
    row.input.documentVersionId !== id ||
    row.input.documentContentSha256 !== d.contentSha256 ||
    row.input.extractionVersionId !== row.extraction_id
  )
    throw new Error('Invalid review table input coordinates');
  return { documentVersion: d, input: row.input, filename: row.filename, warnings: row.warnings };
}

async function readReviewTableInput(
  c: PoolClient,
  matter: string,
  firm: string,
  id: string,
): Promise<ReviewTableInputList['items'][number] | null> {
  const binding = await readReviewTableInputBinding(c, matter, firm, id);
  if (!binding) return null;
  const d = binding.documentVersion;
  const document = {
    id,
    matterId: matter,
    filename: binding.filename,
    mediaType: d.mediaType,
    byteLength: d.byteLength,
    createdAt: d.createdAt,
    status: 'ready' as const,
    warnings: binding.warnings,
  };
  assertContract('document-summary', document);
  return { document, input: binding.input };
}
