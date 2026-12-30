import type { PoolClient } from 'pg';
import {
  assertContract,
  type MatterRetrievalPlan,
  type ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import { isLegacyMediaType } from '../../application/source-profile.js';
import { authorizeProcessing } from '../../modules/processing/index.js';
import {
  assertRetrievalPlan,
  retrievalDependencies,
} from '../../modules/matter-assistant/index.js';
import { matterAuthority, sha256 } from './review-table-records.js';
/** One round trip; SQL preserves the platform's deterministic document lock order. */
export async function lockRetrievalSources(
  c: PoolClient,
  actor: string,
  matter: string,
  firm: string,
  ids: readonly string[],
) {
  const locked = await c.query<{ firm: string | null }>(
    'SELECT workbench.lock_authorized_document($1,$2,id) AS firm FROM unnest($3::uuid[]) id ORDER BY id',
    [actor, matter, [...new Set(ids)].sort()],
  );
  return locked.rows.every((row) => row.firm === firm);
}

/** Metadata-only complete scope check. Canonical bodies are loaded separately only for actual context. */
export async function authorizeRetrievalScope(
  c: PoolClient,
  actor: string,
  matter: string,
  plan: MatterRetrievalPlan,
  profile?: ConfiguredProcessor,
) {
  assertRetrievalPlan(plan, sha256);
  if (plan.matterId !== matter) return null;
  return authorizeRetrievalDependencies(
    c,
    actor,
    matter,
    retrievalDependencies(plan),
    profile,
    'legacy',
  );
}

/** Complete canonical dependency union, locked once in deterministic document order. */
export async function authorizeRetrievalDependencies(
  c: PoolClient,
  actor: string,
  matter: string,
  raw: readonly ReviewInputDocument[],
  profile?: ConfiguredProcessor,
  sourceProfile?: 'legacy',
) {
  let policyRevision: number | null = null;
  if (profile) {
    const coordinate = await c.query<{ firm_id: string }>(
      'SELECT firm_id FROM workbench.matters WHERE id=$1',
      [matter],
    );
    if (!coordinate.rows[0]) return null;
    const revision = await c.query<{ revision: string | null }>(
      'SELECT workbench.lock_processing_policy($1) AS revision',
      [coordinate.rows[0].firm_id],
    );
    if (revision.rows[0]?.revision != null) policyRevision = Number(revision.rows[0].revision);
  }
  const firmId = await matterAuthority(c, actor, matter);
  const refs = [...raw].sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId));
  const ids = refs.map((ref) => ref.documentVersionId);
  if (!firmId || !(await lockRetrievalSources(c, actor, matter, firmId, ids))) return null;
  const current = await c.query<{
    id: string;
    document_sha256: string;
    extraction_id: string;
    extraction_sha256: string;
    media_type: string | null;
  }>(
    `SELECT d.id,d.metadata->>'contentSha256' AS document_sha256,e.id AS extraction_id,
      e.metadata->>'textSha256' AS extraction_sha256,d.metadata->>'mediaType' AS media_type
    FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
    WHERE d.id=ANY($1::uuid[]) AND d.matter_id=$2 AND d.firm_id=$3 ORDER BY d.id`,
    [ids, matter, firmId],
  );
  if (
    current.rows.length !== refs.length ||
    current.rows.some((row, i) => {
      const ref = refs[i]!;
      return (
        row.id !== ref.documentVersionId ||
        row.document_sha256 !== ref.documentContentSha256 ||
        row.extraction_id !== ref.extractionVersionId ||
        row.extraction_sha256 !== ref.extractionTextSha256
      );
    })
  )
    return null;
  if (sourceProfile === 'legacy' && current.rows.some((row) => !isLegacyMediaType(row.media_type)))
    return null;
  let processingAllowed = false;
  if (profile && refs.length) {
    const approvals = await c.query<{ profile: boolean; matter: boolean }>(
      `SELECT
      EXISTS(SELECT 1 FROM workbench.processing_profile_approvals WHERE firm_id=$1 AND profile_id=$2 AND configuration_sha256=$3 AND active) AS profile,
      EXISTS(SELECT 1 FROM workbench.matter_processing_grants WHERE firm_id=$1 AND matter_id=$4 AND principal_id=$5 AND profile_id=$2 AND configuration_sha256=$3 AND active) AS matter`,
      [firmId, profile.id, profile.configurationSha256, matter, actor],
    );
    const sources = await c.query<{ document_version_id: string }>(
      `SELECT document_version_id FROM workbench.source_processing_grants
      WHERE firm_id=$1 AND matter_id=$2 AND document_version_id=ANY($3::uuid[]) AND profile_id=$4 AND configuration_sha256=$5 AND active`,
      [firmId, matter, ids, profile.id, profile.configurationSha256],
    );
    const approved = new Set(sources.rows.map((row) => row.document_version_id));
    processingAllowed = true;
    // Preserve the processing owner's existing bounded snapshot semantics; every source is required.
    for (let start = 0; start < refs.length; start += 8) {
      const decision = authorizeProcessing({
        policyRevision,
        principalActive: true,
        firmActive: true,
        matterAccess: true,
        profileApproved: approvals.rows[0]?.profile === true,
        matterApproved: approvals.rows[0]?.matter === true,
        inputs: refs.slice(start, start + 8).map((ref) => ({
          documentVersionId: ref.documentVersionId,
          readAllowed: true,
          processingApproved: approved.has(ref.documentVersionId),
        })),
      });
      processingAllowed &&= decision.allowed;
    }
  }
  return { firmId, policyRevision, processingAllowed };
}
export function scopeReference(row: {
  id: string;
  document_sha256: string;
  extraction_id: string;
  extraction_sha256: string;
}): ReviewInputDocument {
  const ref = {
    documentVersionId: row.id,
    documentContentSha256: row.document_sha256,
    extractionVersionId: row.extraction_id,
    extractionTextSha256: row.extraction_sha256,
  };
  assertContract('review-input-document', ref);
  return ref;
}
/** A history page shares one sorted lock set. An inaccessible historical scope hides only its row. */
export async function authorizeRetrievalScopes(
  c: PoolClient,
  actor: string,
  matter: string,
  plans: readonly MatterRetrievalPlan[],
) {
  for (const plan of plans) {
    assertRetrievalPlan(plan, sha256);
    if (plan.matterId !== matter) throw new Error('Invalid immutable retrieval scope.');
  }
  const allowed = await authorizeRetrievalDependencyGroups(
    c,
    actor,
    matter,
    plans.map(retrievalDependencies),
    'legacy',
  );
  return allowed
    ? new Set(plans.filter((_plan, index) => allowed.has(index)).map((plan) => plan.id))
    : null;
}

/** Metadata-only group authorization: one sorted document lock union, exact-version groups.
 * Independent legacy notes can bind different immutable extractions of the same original. */
export async function authorizeRetrievalDependencyGroups(
  c: PoolClient,
  actor: string,
  matter: string,
  groups: readonly (readonly ReviewInputDocument[])[],
  sourceProfile?: 'legacy',
) {
  const firm = await matterAuthority(c, actor, matter);
  if (!firm) return null;
  const key = (ref: Pick<ReviewInputDocument, 'documentVersionId' | 'extractionVersionId'>) =>
    `${ref.documentVersionId}:${ref.extractionVersionId}`;
  const refs = new Map<string, ReviewInputDocument>();
  for (const group of groups)
    for (const ref of group) {
      assertContract('review-input-document', ref);
      const previous = refs.get(key(ref));
      if (
        previous &&
        (previous.documentContentSha256 !== ref.documentContentSha256 ||
          previous.extractionVersionId !== ref.extractionVersionId ||
          previous.extractionTextSha256 !== ref.extractionTextSha256)
      )
        throw new Error('Inconsistent immutable source dependencies.');
      refs.set(key(ref), ref);
    }
  const ids = [...new Set([...refs.values()].map((ref) => ref.documentVersionId))].sort();
  const locked = await c.query<{ id: string; firm: string | null }>(
    'SELECT id,workbench.lock_authorized_document($1,$2,id) AS firm FROM unnest($3::uuid[]) id ORDER BY id',
    [actor, matter, ids],
  );
  const allowed = new Set(locked.rows.filter((row) => row.firm === firm).map((row) => row.id));
  const current = await c.query<{
    id: string;
    document_sha256: string;
    extraction_id: string;
    extraction_sha256: string;
    media_type: string | null;
  }>(
    `SELECT d.id,d.metadata->>'contentSha256' AS document_sha256,e.id AS extraction_id,
      e.metadata->>'textSha256' AS extraction_sha256,d.metadata->>'mediaType' AS media_type
    FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.document_version_id=d.id AND e.id=ANY($4::uuid[]) WHERE d.id=ANY($1::uuid[]) AND d.matter_id=$2 AND d.firm_id=$3`,
    [ids, matter, firm, [...new Set([...refs.values()].map((ref) => ref.extractionVersionId))]],
  );
  const canonical = new Map(
    current.rows.map((row) => [
      key({ documentVersionId: row.id, extractionVersionId: row.extraction_id }),
      row,
    ]),
  );
  return new Set(
    groups
      .map((group, index) => ({ group, index }))
      .filter(({ group }) =>
        group.every((ref) => {
          const row = canonical.get(key(ref));
          return (
            allowed.has(ref.documentVersionId) &&
            row &&
            row.document_sha256 === ref.documentContentSha256 &&
            row.extraction_id === ref.extractionVersionId &&
            row.extraction_sha256 === ref.extractionTextSha256 &&
            (sourceProfile !== 'legacy' || isLegacyMediaType(row.media_type))
          );
        }),
      )
      .map(({ index }) => index),
  );
}
