import type { PoolClient } from 'pg';
import {
  assertContract,
  type LibraryCriteriaItem,
  type ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import {
  canonicalReviewTableJson,
  validateReviewCriteriaVersion,
} from '../../modules/review-tables/index.js';
import { sha256 } from './review-table-records.js';

/** A bounded list projection validates current content without loading every historical version. */
export async function readLibraryCriteriaItem(
  c: PoolClient,
  coordinates: { id: string; matter_id: string },
): Promise<LibraryCriteriaItem> {
  const result = await c.query<{
    set_metadata: unknown;
    set_created_by: string;
    set_created_at: Date;
    version_metadata: unknown;
    version: number;
    digest: string;
    version_created_by: string;
    version_count: number;
    matter_title: string;
  }>(
    `SELECT s.metadata AS set_metadata,s.created_by AS set_created_by,
       s.created_at AS set_created_at,v.metadata AS version_metadata,v.version,v.digest,
       v.created_by AS version_created_by,m.title AS matter_title,
       (SELECT count(*)::integer FROM workbench.review_criteria_versions h
         WHERE h.criteria_set_id=s.id) AS version_count
     FROM workbench.review_criteria_sets s
     JOIN workbench.matters m ON m.id=s.matter_id AND m.firm_id=s.firm_id
     JOIN LATERAL (SELECT metadata,version,digest,created_by
       FROM workbench.review_criteria_versions WHERE criteria_set_id=s.id
       ORDER BY version DESC LIMIT 1) v ON true
     WHERE s.id=$1 AND s.matter_id=$2`,
    [coordinates.id, coordinates.matter_id],
  );
  const row = result.rows[0];
  if (!row) throw new Error('Missing authorized Library criteria');
  assertContract('review-criteria-set', row.set_metadata);
  assertContract('review-criteria-version', row.version_metadata);
  const set = row.set_metadata;
  const version = validateReviewCriteriaVersion(row.version_metadata, (text) =>
    sha256(Buffer.from(text)),
  );
  const sources = await c.query<ReviewInputDocument & { valid: boolean }>(
    `SELECT i.document_version_id AS "documentVersionId",
       i.extraction_version_id AS "extractionVersionId",
       i.document_content_sha256 AS "documentContentSha256",
       i.extraction_text_sha256 AS "extractionTextSha256",
       ((d.metadata->>'id')::uuid=i.document_version_id
         AND (d.metadata->>'matterId')::uuid=i.matter_id
         AND d.metadata->>'contentSha256'=i.document_content_sha256
         AND (e.metadata->>'id')::uuid=i.extraction_version_id
         AND (e.metadata->>'documentVersionId')::uuid=i.document_version_id
         AND e.metadata->>'documentContentSha256'=i.document_content_sha256
         AND e.metadata->>'textSha256'=i.extraction_text_sha256) AS valid
     FROM workbench.review_criteria_sources i
     JOIN workbench.document_versions d ON d.id=i.document_version_id
       AND d.matter_id=i.matter_id AND d.firm_id=i.firm_id
     JOIN workbench.extraction_versions e ON e.id=i.extraction_version_id
       AND e.document_version_id=i.document_version_id
     WHERE i.criteria_set_id=$1 ORDER BY i.document_version_id`,
    [coordinates.id],
  );
  const manifest = sources.rows.map((source) => ({
    documentVersionId: source.documentVersionId,
    extractionVersionId: source.extractionVersionId,
    documentContentSha256: source.documentContentSha256,
    extractionTextSha256: source.extractionTextSha256,
  }));
  if (
    set.id !== coordinates.id ||
    set.matterId !== coordinates.matter_id ||
    set.createdBy !== row.set_created_by ||
    set.createdAt !== row.set_created_at.toISOString() ||
    // Set metadata is the immutable creation record. Current version/title are projections;
    // readCriteria overlays them for detail reads rather than updating this seed version 1.
    set.latestVersion !== 1 ||
    version.setId !== set.id ||
    version.matterId !== set.matterId ||
    version.version !== row.version ||
    version.version !== row.version_count ||
    version.sha256 !== row.digest ||
    version.createdBy !== row.version_created_by ||
    Date.parse(version.createdAt) < Date.parse(set.createdAt) ||
    (version.version === 1 &&
      (version.createdAt !== set.createdAt || version.createdBy !== set.createdBy)) ||
    sources.rows.some((source) => source.valid !== true) ||
    canonicalReviewTableJson(set.sourceDocuments) !== canonicalReviewTableJson(manifest) ||
    canonicalReviewTableJson(version.sourceDocuments) !== canonicalReviewTableJson(manifest)
  )
    throw new Error('Invalid persisted Library criteria identity or source manifest');
  const item = {
    matterId: set.matterId,
    matterTitle: row.matter_title,
    criteriaSetId: set.id,
    title: version.title,
    version: version.version,
    sha256: version.sha256,
    questionCount: version.criteria.length,
    sourceCount: manifest.length,
    updatedAt: version.createdAt,
  };
  assertContract('library-criteria-item', item);
  return item;
}
