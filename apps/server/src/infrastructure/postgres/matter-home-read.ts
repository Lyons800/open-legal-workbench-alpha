import { assertContract, type MatterHome } from '@open-legal-workbench/contracts';
import type { PoolClient } from 'pg';
import { readReviewCase, type ReviewCaseRow } from './review-case-row.js';

/** Bounded projection only: it owns no resources and never widens the individual read scopes. */
export async function readMatterHome(
  client: PoolClient,
  principalId: string,
  matterId: string,
): Promise<MatterHome | null> {
  // A single statement gives totals and all bounded lists the same MVCC snapshot. In particular,
  // an empty authorized source set is zero, not the number of inaccessible matter resources.
  const result = await client.query<{ home: unknown; review_rows: ReviewCaseRow[] }>(
    `WITH authority AS MATERIALIZED (
      SELECT m.id,m.firm_id,m.reference,m.title,m.jurisdiction,m.created_at,p.id AS principal_id
      FROM workbench.matters m
      JOIN workbench.firms f ON f.id=m.firm_id AND f.active
      JOIN workbench.principals p ON p.id=$1 AND p.firm_id=f.id AND p.active
      JOIN workbench.matter_memberships mm ON mm.matter_id=m.id AND mm.principal_id=p.id
        AND mm.firm_id=f.id AND mm.active
      WHERE m.id=$2
    ), files AS MATERIALIZED (
      SELECT d.id,d.stored_at,jsonb_build_object(
        'id',d.id,'matterId',d.matter_id,'filename',d.filename,
        'mediaType',d.metadata->>'mediaType','byteLength',(d.metadata->>'byteLength')::bigint,
        'createdAt',d.metadata->>'createdAt','status','ready','warnings',d.warnings) AS item
      FROM authority a
      JOIN workbench.document_versions d ON d.matter_id=a.id AND d.firm_id=a.firm_id
      JOIN workbench.extraction_versions e ON e.document_version_id=d.id
        AND e.id=d.initial_extraction_version_id
      JOIN workbench.document_access da ON da.document_version_id=d.id AND da.matter_id=a.id
        AND da.principal_id=a.principal_id AND da.firm_id=a.firm_id AND da.active
    ), reviews AS MATERIALIZED (
      SELECT r.id,r.created_at,jsonb_build_object(
        'id',r.id,'matter_id',r.matter_id,'firm_id',r.firm_id,'created_by',r.created_by,
        'input_set_sha256',r.input_set_sha256,'revision',r.revision::text,'metadata',r.metadata) AS record
      FROM authority a
      JOIN workbench.review_cases r ON r.matter_id=a.id AND r.firm_id=a.firm_id
      WHERE EXISTS(SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=r.id)
        AND NOT EXISTS(SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=r.id
          AND NOT EXISTS(SELECT 1 FROM workbench.document_access da
            WHERE da.document_version_id=i.document_version_id AND da.matter_id=a.id
              AND da.firm_id=a.firm_id AND da.principal_id=a.principal_id AND da.active))
    ), ingestions AS MATERIALIZED (
      SELECT j.id,j.updated_at,jsonb_build_object(
        'id',j.id,'matterId',j.matter_id,'filename',j.filename,'mediaType',j.media_type,
        'byteLength',octet_length(j.original_bytes),
        'status',CASE WHEN r.snapshot->>'status'='completed' THEN 'succeeded'
          ELSE r.snapshot->>'status' END,
        'attempt',(r.snapshot->>'attempt')::integer,'maxAttempts',j.max_attempts,
        'createdAt',j.created_at,'updatedAt',j.updated_at
      ) || CASE WHEN r.snapshot->>'status'='completed' AND r.snapshot->'commit' IS NOT NULL
          THEN jsonb_build_object('documentId',r.snapshot->'commit'->>'artifactVersionId')
          ELSE '{}'::jsonb END
        || CASE WHEN j.error_code IS NOT NULL THEN jsonb_build_object('errorCode',j.error_code)
          ELSE '{}'::jsonb END AS item
      FROM authority a
      JOIN workbench.ingestion_jobs j ON j.matter_id=a.id AND j.firm_id=a.firm_id
        AND j.subject_id=a.principal_id
      JOIN workbench.execution_runs r ON r.id=j.id
      WHERE r.snapshot->>'status'<>'completed' OR EXISTS(
        SELECT 1 FROM workbench.document_access da WHERE da.document_version_id=j.document_version_id
          AND da.matter_id=a.id AND da.firm_id=a.firm_id AND da.principal_id=a.principal_id AND da.active)
    ) SELECT jsonb_build_object(
      'matter',jsonb_build_object('id',a.id,'reference',a.reference,'title',a.title,
        'jurisdiction',a.jurisdiction,'createdAt',a.created_at),
      'observedAt',statement_timestamp(),'scope','current-principal-authorized-rows','limit',5,
      'files',jsonb_build_object('total',(SELECT count(*) FROM files),
        'items',COALESCE((SELECT jsonb_agg(item ORDER BY stored_at DESC,id DESC)
          FROM (SELECT * FROM files ORDER BY stored_at DESC,id DESC LIMIT 5) recent),'[]'::jsonb)),
      'reviews',jsonb_build_object('total',(SELECT count(*) FROM reviews),
        'items','[]'::jsonb),
      'ingestions',jsonb_build_object('total',(SELECT count(*) FROM ingestions),
        'items',COALESCE((SELECT jsonb_agg(item ORDER BY updated_at DESC,id DESC)
          FROM (SELECT * FROM ingestions ORDER BY updated_at DESC,id DESC LIMIT 5) recent),'[]'::jsonb))
    ) AS home,
      COALESCE((SELECT jsonb_agg(record ORDER BY created_at DESC,id DESC)
        FROM (SELECT * FROM reviews ORDER BY created_at DESC,id DESC LIMIT 5) recent),'[]'::jsonb)
        AS review_rows
    FROM authority a`,
    [principalId, matterId],
  );
  const row = result.rows[0];
  if (!row) return null;
  // The same mapper as individual review reads verifies row identity and canonical input digest.
  // Only five authorized recent rows are returned to the mapper; hidden metadata is never validated.
  const items = row.review_rows.map(readReviewCase);
  const home = row.home;
  assertContract('matter-home', home);
  const snapshot = { ...home, reviews: { ...home.reviews, items } };
  assertContract('matter-home', snapshot);
  return snapshot;
}
