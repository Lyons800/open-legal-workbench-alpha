import type { PoolClient } from 'pg';
import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  type ReviewInputDocument,
  type MatterAssistantRunStatus,
  type MatterRetrievalPlan,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor, ProcessorLimits } from '../../processing-configuration.js';
import { assertLease, type Run } from '../../modules/execution/domain.js';
import type { ModelReviewLease } from '../../application/model-reviewports.js';
import { isLegacyMediaType, SourceProfileUnsupported } from '../../application/source-profile.js';
import {
  MatterAssistantDomainError,
  normalizeMatterAssistantSources,
  validateMatterAssistantSources,
  validateMatterNoteSources,
  type MatterAssistantManifest,
  type MatterAssistantSource,
  type MatterConversationPassageMaterial,
} from '../../modules/matter-assistant/index.js';
import { matterAuthority, lockSources, sha256 } from './review-table-records.js';
import { assessAuthorizedReviewProcessingInTransaction } from './processing-repository.js';
import { authorizeRetrievalScope } from './matter-retrieval-records.js';
export interface MatterAssistantRow {
  id: string;
  firm_id: string;
  matter_id: string;
  subject_id: string;
  profile_id: string;
  configuration_sha256: string;
  manifest_sha256: string;
  manifest: MatterAssistantManifest;
  prepared_body: string;
  prepared_sha256: string;
  context_sha256: string;
  limits: ProcessorLimits;
  active: boolean;
  phase: MatterAssistantRunStatus['phase'];
  error_code: MatterAssistantRunStatus['errorCode'] | null;
  created_at: Date;
  updated_at: Date;
  run: Run;
}
export const rowColumns = 'j.*,e.snapshot AS run';
export const joined =
  'FROM workbench.matter_assistant_runs j JOIN workbench.execution_runs e ON e.id=j.id';
export function status(row: MatterAssistantRow): MatterAssistantRunStatus {
  return {
    id: row.id,
    matterId: row.matter_id,
    requestedBy: row.subject_id,
    profileId: row.profile_id,
    configurationSha256: row.configuration_sha256,
    question: row.manifest.question,
    sources: [...row.manifest.sources],
    manifestSha256: row.manifest_sha256,
    status: row.run.status,
    phase: row.phase,
    attempt: row.run.attempt,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(row.error_code ? { errorCode: row.error_code } : {}),
  };
}
export function validLease(row: MatterAssistantRow, lease: ModelReviewLease, now: number) {
  try {
    assertLease(row.run, lease.workerId, lease.fence, now);
    return (
      row.id === lease.runId &&
      row.profile_id === lease.profileId &&
      row.configuration_sha256 === lease.configurationSha256
    );
  } catch {
    return false;
  }
}
export interface AuthorizedMatterAssistant {
  readonly firmId: string;
  readonly sources: readonly MatterAssistantSource[];
  readonly policyRevision: number | null;
  readonly processingAllowed: boolean;
  readonly conversationMaterials?: readonly MatterConversationPassageMaterial[];
}
export type LegacySourceDisposition = 'refuse' | 'conceal';
export const noteProfileRefusal =
  'Saved notes in this view support DOCX and TXT sources. Review your selection.';

/** The caller already holds current grants for the complete sorted, exact dependency set. */
export async function authorizeLegacySourceBindings(
  c: PoolClient,
  matter: string,
  firmId: string,
  refs: readonly ReviewInputDocument[],
  legacyRefusal?: string,
): Promise<boolean> {
  // Establish every immutable binding before classifying the selection or loading its bodies.
  if (refs.length) {
    const bindings = await c.query<{
      id: string;
      media_type: string | null;
      document_sha256: string;
      extraction_sha256: string;
      extraction_input_sha256: string;
    }>(
      `SELECT d.id,d.metadata->>'mediaType' AS media_type,
        d.metadata->>'contentSha256' AS document_sha256,
        e.metadata->>'textSha256' AS extraction_sha256,
        e.metadata->>'documentContentSha256' AS extraction_input_sha256
      FROM unnest($1::uuid[],$2::uuid[]) AS ref(document_id,extraction_id)
      JOIN workbench.document_versions d ON d.id=ref.document_id
      JOIN workbench.extraction_versions e ON e.id=ref.extraction_id AND e.document_version_id=d.id
      WHERE d.matter_id=$3 AND d.firm_id=$4 ORDER BY d.id`,
      [
        refs.map((ref) => ref.documentVersionId),
        refs.map((ref) => ref.extractionVersionId),
        matter,
        firmId,
      ],
    );
    if (bindings.rows.length !== refs.length) return false;
    if (
      bindings.rows.some((row, index) => {
        const ref = refs[index]!;
        return (
          row.id !== ref.documentVersionId ||
          row.document_sha256 !== ref.documentContentSha256 ||
          row.extraction_input_sha256 !== ref.documentContentSha256 ||
          row.extraction_sha256 !== ref.extractionTextSha256
        );
      })
    )
      throw new MatterAssistantDomainError('INVALID_CONTEXT');
    if (bindings.rows.some((row) => !isLegacyMediaType(row.media_type))) {
      if (legacyRefusal) throw new SourceProfileUnsupported(legacyRefusal);
      return false;
    }
  }
  return true;
}

/** Sorted current source locks precede execution/notes mutation locks. Reads never downgrade the union. */
async function authorizedSources(
  c: PoolClient,
  actor: string,
  matter: string,
  raw: readonly ReviewInputDocument[],
  profile: ConfiguredProcessor | undefined,
  humanNote: boolean,
  legacyRefusal?: string,
): Promise<AuthorizedMatterAssistant | null> {
  const refs = normalizeMatterAssistantSources(raw);
  let policyRevision: number | null = null;
  if (profile) {
    const coordinate = await c.query<{ firm_id: string }>(
      'SELECT firm_id FROM workbench.matters WHERE id=$1',
      [matter],
    );
    if (!coordinate.rows[0]) return null;
    const r = await c.query<{ revision: string | null }>(
      'SELECT workbench.lock_processing_policy($1) AS revision',
      [coordinate.rows[0].firm_id],
    );
    if (r.rows[0]?.revision != null) policyRevision = Number(r.rows[0].revision);
  }
  const firmId = await matterAuthority(c, actor, matter);
  if (
    !firmId ||
    !(await lockSources(
      c,
      actor,
      matter,
      firmId,
      refs.map((s) => s.documentVersionId),
    ))
  )
    return null;
  if (!(await authorizeLegacySourceBindings(c, matter, firmId, refs, legacyRefusal))) return null;
  const sources: MatterAssistantSource[] = [];
  for (const ref of refs) {
    assertContract('review-input-document', ref);
    const r = await c.query<{ d: unknown; e: unknown; warnings: unknown }>(
      'SELECT d.metadata AS d,e.metadata AS e,d.warnings FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.document_version_id=d.id AND e.id=$2 WHERE d.id=$1 AND d.matter_id=$3 AND d.firm_id=$4',
      [ref.documentVersionId, ref.extractionVersionId, matter, firmId],
    );
    const v = r.rows[0];
    if (!v) return null;
    assertDocumentVersion(v.d);
    assertExtractionVersion(v.e);
    if (
      !Array.isArray(v.warnings) ||
      !v.warnings.every((w: unknown) => typeof w === 'string' && w.isWellFormed())
    )
      return null;
    sources.push({ document: v.d, extraction: v.e, warnings: v.warnings as string[] });
  }
  if (humanNote) validateMatterNoteSources(matter, refs, sources, sha256);
  else validateMatterAssistantSources(matter, refs, sources, sha256);
  let processingAllowed = false;
  if (profile) {
    const decision = await assessAuthorizedReviewProcessingInTransaction(
      c,
      { firmId, policyRevision, inputs: sources },
      actor,
      matter,
      { profileId: profile.id, configurationSha256: profile.configurationSha256 },
    );
    processingAllowed = decision.allowed;
  }
  return { firmId, sources, policyRevision, processingAllowed };
}

export function authorizedLegacyNoteSources(
  c: PoolClient,
  actor: string,
  matter: string,
  raw: readonly ReviewInputDocument[],
  disposition: LegacySourceDisposition = 'conceal',
) {
  return authorizedSources(
    c,
    actor,
    matter,
    raw,
    undefined,
    false,
    disposition === 'refuse' ? noteProfileRefusal : undefined,
  );
}
export function authorizedSelectedAssistantSources(
  c: PoolClient,
  actor: string,
  matter: string,
  raw: readonly ReviewInputDocument[],
  profile?: ConfiguredProcessor,
  disposition: LegacySourceDisposition = 'conceal',
) {
  return authorizedSources(
    c,
    actor,
    matter,
    raw,
    profile,
    false,
    disposition === 'refuse'
      ? 'Selected-source questions support DOCX and TXT documents. Review your selection.'
      : undefined,
  );
}
export function authorizedHumanNoteSources(
  c: PoolClient,
  actor: string,
  matter: string,
  raw: readonly ReviewInputDocument[],
  disposition: LegacySourceDisposition = 'conceal',
) {
  return authorizedSources(
    c,
    actor,
    matter,
    raw,
    undefined,
    true,
    disposition === 'refuse' ? noteProfileRefusal : undefined,
  );
}
/** No selected/cited subset may downgrade a retrieved run's immutable scope restrictions. */
export async function authorizedRetrievedMatterSources(
  c: PoolClient,
  actor: string,
  matter: string,
  raw: readonly ReviewInputDocument[],
  plan: MatterRetrievalPlan,
  profile?: ConfiguredProcessor,
): Promise<AuthorizedMatterAssistant | null> {
  const scope = await authorizeRetrievalScope(c, actor, matter, plan, profile);
  if (!scope) return null;
  const selected = await authorizedHumanNoteSources(c, actor, matter, raw);
  if (!selected || selected.firmId !== scope.firmId) return null;
  return {
    ...selected,
    policyRevision: scope.policyRevision,
    processingAllowed: scope.processingAllowed,
  };
}
export function authorizedAssistantManifest(
  c: PoolClient,
  actor: string,
  matter: string,
  manifest: MatterAssistantManifest,
  profile?: ConfiguredProcessor,
) {
  if (manifest.conversation) return Promise.resolve(null);
  return manifest.retrieval
    ? authorizedRetrievedMatterSources(
        c,
        actor,
        matter,
        manifest.sources,
        manifest.retrieval,
        profile,
      )
    : authorizedSelectedAssistantSources(c, actor, matter, manifest.sources, profile);
}
