import { createHash, randomUUID } from 'node:crypto';
import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  type ReviewInputDocument,
  type ReviewCase,
  type DocumentVersion,
  type ExtractionVersion,
} from '@open-legal-workbench/contracts';
import type { Pool, PoolClient } from 'pg';
import {
  authorizeProcessing,
  type ProcessingAuthorizationDecision,
  type ProcessingAuthorizationSnapshot,
  type ProcessingProfileIdentity,
} from '../../modules/processing/index.js';
import { transaction } from './repository.js';
import { checkLockedLegacyOriginals } from './legacy-source-profile.js';
import { reviewInputSetSha256 } from '../../modules/reviews/index.js';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const profile = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const digest = /^[a-f0-9]{64}$/;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export class ProcessingPolicyConflict extends Error {
  override readonly name = 'ProcessingPolicyConflict';
  constructor() {
    super('The processing policy revision changed.');
  }
}
export class ProcessingPolicyError extends Error {
  override readonly name = 'ProcessingPolicyError';
  constructor(readonly code: 'INVALID_INPUT' | 'SCOPE_UNAVAILABLE' | 'PROFILE_NOT_APPROVED') {
    super(code);
  }
}

export interface ProcessingProfileChange extends ProcessingProfileIdentity {
  readonly firmId: string;
  readonly active: boolean;
  readonly expectedRevision: number;
}
export interface ProcessingMatterChange extends ProcessingProfileChange {
  readonly matterId: string;
  readonly principalId: string;
}
export interface ProcessingSourceChange extends ProcessingProfileChange {
  readonly matterId: string;
  readonly documentVersionId: string;
}

function validIdentity(value: ProcessingProfileIdentity): boolean {
  return (
    typeof value?.profileId === 'string' &&
    value.profileId.length <= 64 &&
    profile.test(value.profileId) &&
    typeof value.configurationSha256 === 'string' &&
    digest.test(value.configurationSha256)
  );
}
function change<T extends ProcessingProfileChange>(
  input: T,
  extra: readonly string[],
  operator: string,
): T {
  const keys = [
    'firmId',
    'profileId',
    'configurationSha256',
    'active',
    'expectedRevision',
    ...extra,
  ];
  if (
    !input ||
    typeof input !== 'object' ||
    Object.keys(input).length !== keys.length ||
    Object.keys(input).some((key) => !keys.includes(key)) ||
    !validIdentity(input) ||
    typeof input.firmId !== 'string' ||
    !uuid.test(input.firmId) ||
    typeof input.active !== 'boolean' ||
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 0 ||
    input.expectedRevision >= Number.MAX_SAFE_INTEGER ||
    typeof operator !== 'string' ||
    !operator.trim() ||
    !operator.isWellFormed() ||
    /[\u0000-\u001f\u007f]/u.test(operator) ||
    [...operator].length > 180
  )
    throw new ProcessingPolicyError('INVALID_INPUT');
  for (const key of extra) {
    const value: unknown = Reflect.get(input, key);
    if (typeof value !== 'string' || !uuid.test(value))
      throw new ProcessingPolicyError('INVALID_INPUT');
  }
  const accepted = { ...input, firmId: input.firmId.toLowerCase() };
  for (const key of extra)
    Reflect.set(accepted, key, (Reflect.get(input, key) as string).toLowerCase());
  return accepted;
}
function revision(value: string | number): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new ProcessingPolicyError('INVALID_INPUT');
  return result;
}
async function requireProfile(client: PoolClient, input: ProcessingProfileChange): Promise<void> {
  const result = await client.query<{ active: boolean }>(
    `SELECT active FROM workbench.processing_profile_approvals
    WHERE firm_id=$1 AND profile_id=$2 AND configuration_sha256=$3 FOR SHARE`,
    [input.firmId, input.profileId, input.configurationSha256],
  );
  if (!result.rows[0] || (input.active && !result.rows[0].active))
    throw new ProcessingPolicyError('PROFILE_NOT_APPROVED');
}
async function mutate(
  pool: Pool,
  input: ProcessingProfileChange,
  operator: string,
  operation: string,
  apply: (client: PoolClient) => Promise<Readonly<Record<string, string | boolean>>>,
): Promise<{ revision: number }> {
  return transaction(pool, async (client) => {
    // This real firm row exists before an epoch. Concurrent first writers cannot both observe zero.
    const firm = await client.query<{ active: boolean }>(
      'SELECT active FROM workbench.firms WHERE id=$1 FOR UPDATE',
      [input.firmId],
    );
    if (!firm.rows[0] || (input.active && !firm.rows[0].active))
      throw new ProcessingPolicyError('SCOPE_UNAVAILABLE');
    await client.query(
      'INSERT INTO workbench.processing_policy_revisions(firm_id,revision) VALUES($1,0) ON CONFLICT DO NOTHING',
      [input.firmId],
    );
    const current = await client.query<{ revision: string }>(
      'SELECT revision FROM workbench.processing_policy_revisions WHERE firm_id=$1 FOR UPDATE',
      [input.firmId],
    );
    if (!current.rows[0] || revision(current.rows[0].revision) !== input.expectedRevision)
      throw new ProcessingPolicyConflict();
    const identifiers = await apply(client);
    const next = input.expectedRevision + 1;
    const updated = await client.query(
      'UPDATE workbench.processing_policy_revisions SET revision=$3,updated_at=clock_timestamp() WHERE firm_id=$1 AND revision=$2',
      [input.firmId, input.expectedRevision, next],
    );
    if (updated.rowCount !== 1) throw new ProcessingPolicyConflict();
    await client.query(
      `INSERT INTO workbench.processing_admin_audit(id,firm_id,policy_revision,operator_label,operation,identifiers)
      VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
      [
        randomUUID(),
        input.firmId,
        next,
        operator,
        operation,
        JSON.stringify({
          profileId: input.profileId,
          configurationSha256: input.configurationSha256,
          active: input.active,
          ...identifiers,
        }),
      ],
    );
    return Object.freeze({ revision: next });
  });
}

const denied = (): ProcessingAuthorizationDecision =>
  authorizeProcessing({
    policyRevision: null,
    principalActive: false,
    firmActive: false,
    matterAccess: false,
    profileApproved: false,
    matterApproved: false,
    inputs: [],
  });

export class ProcessingRepository {
  constructor(private readonly pool: Pool) {}

  async getRevision(firmId: string): Promise<number> {
    if (!uuid.test(firmId)) throw new ProcessingPolicyError('INVALID_INPUT');
    const result = await this.pool.query<{ revision: string }>(
      'SELECT revision FROM workbench.processing_policy_revisions WHERE firm_id=$1',
      [firmId],
    );
    return result.rows[0] ? revision(result.rows[0].revision) : 0;
  }

  async setProfile(
    input: ProcessingProfileChange,
    operator: string,
  ): Promise<{ revision: number }> {
    const accepted = change(input, [], operator);
    return mutate(this.pool, accepted, operator, 'profile.active-set', async (client) => {
      await client.query(
        `INSERT INTO workbench.processing_profile_approvals(firm_id,profile_id,configuration_sha256,active)
        VALUES($1,$2,$3,$4) ON CONFLICT(firm_id,profile_id,configuration_sha256) DO UPDATE SET active=EXCLUDED.active`,
        [accepted.firmId, accepted.profileId, accepted.configurationSha256, accepted.active],
      );
      return {};
    });
  }

  async setMatter(input: ProcessingMatterChange, operator: string): Promise<{ revision: number }> {
    const accepted = change(input, ['matterId', 'principalId'], operator);
    return mutate(this.pool, accepted, operator, 'matter.active-set', async (client) => {
      await requireProfile(client, accepted);
      if (accepted.active) {
        const authorized = await client.query<{ firm_id: string | null }>(
          'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
          [accepted.principalId, accepted.matterId],
        );
        if (authorized.rows[0]?.firm_id !== accepted.firmId)
          throw new ProcessingPolicyError('SCOPE_UNAVAILABLE');
      } else {
        const scoped = await client.query(
          `SELECT 1 FROM workbench.matters m JOIN workbench.principals p ON p.firm_id=m.firm_id
          WHERE m.id=$1 AND p.id=$2 AND m.firm_id=$3 FOR SHARE OF m,p`,
          [accepted.matterId, accepted.principalId, accepted.firmId],
        );
        if (scoped.rowCount !== 1) throw new ProcessingPolicyError('SCOPE_UNAVAILABLE');
      }
      await client.query(
        `INSERT INTO workbench.matter_processing_grants(firm_id,matter_id,principal_id,profile_id,configuration_sha256,active)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(firm_id,matter_id,principal_id,profile_id,configuration_sha256) DO UPDATE SET active=EXCLUDED.active`,
        [
          accepted.firmId,
          accepted.matterId,
          accepted.principalId,
          accepted.profileId,
          accepted.configurationSha256,
          accepted.active,
        ],
      );
      return { matterId: accepted.matterId, principalId: accepted.principalId };
    });
  }

  async setSource(input: ProcessingSourceChange, operator: string): Promise<{ revision: number }> {
    const accepted = change(input, ['matterId', 'documentVersionId'], operator);
    return mutate(this.pool, accepted, operator, 'source.active-set', async (client) => {
      await requireProfile(client, accepted);
      const scoped = await client.query(
        'SELECT 1 FROM workbench.document_versions WHERE id=$1 AND matter_id=$2 AND firm_id=$3 FOR SHARE',
        [accepted.documentVersionId, accepted.matterId, accepted.firmId],
      );
      if (scoped.rowCount !== 1) throw new ProcessingPolicyError('SCOPE_UNAVAILABLE');
      await client.query(
        `INSERT INTO workbench.source_processing_grants(firm_id,matter_id,document_version_id,profile_id,configuration_sha256,active)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(firm_id,matter_id,document_version_id,profile_id,configuration_sha256) DO UPDATE SET active=EXCLUDED.active`,
        [
          accepted.firmId,
          accepted.matterId,
          accepted.documentVersionId,
          accepted.profileId,
          accepted.configurationSha256,
          accepted.active,
        ],
      );
      return { matterId: accepted.matterId, documentVersionId: accepted.documentVersionId };
    });
  }

  /** A current check, never a durable permission token; future dispatch/publication must recheck. */
  async assessReview(
    principalId: string,
    matterId: string,
    reviewId: string,
    identity: ProcessingProfileIdentity,
  ): Promise<ProcessingAuthorizationDecision> {
    if (
      ![principalId, matterId, reviewId].every((id) => typeof id === 'string' && uuid.test(id)) ||
      !validIdentity(identity)
    )
      return denied();
    const actor = principalId.toLowerCase();
    const matter = matterId.toLowerCase();
    const review = reviewId.toLowerCase();
    const selected = {
      profileId: identity.profileId,
      configurationSha256: identity.configurationSha256,
    };
    return transaction(
      this.pool,
      async (client) =>
        (await loadAuthorizedReviewInTransaction(client, actor, matter, review, selected))
          ?.decision ?? denied(),
    );
  }
}

/** Internal transaction-scoped loader. The caller must keep this transaction open through its write.
 * The returned records never replace current authorization after that transaction ends.
 */
export interface AuthorizedProcessingReview {
  readonly firmId: string;
  readonly policyRevision: number | null;
  readonly review: ReviewCase;
  readonly inputs: readonly {
    readonly document: DocumentVersion;
    readonly extraction: ExtractionVersion;
    readonly warnings: readonly string[];
  }[];
  readonly decision: ProcessingAuthorizationDecision;
}
export async function loadAuthorizedReviewInTransaction(
  client: PoolClient,
  actor: string,
  matter: string,
  review: string,
  selected?: ProcessingProfileIdentity,
): Promise<AuthorizedProcessingReview | null> {
  const target = await client.query<{ firm_id: string }>(
    'SELECT firm_id FROM workbench.review_cases WHERE id=$1 AND matter_id=$2',
    [review, matter],
  );
  const firmId = target.rows[0]?.firm_id;
  if (!firmId) return null;
  const epoch = await client.query<{ revision: string | null }>(
    'SELECT workbench.lock_processing_policy($1) AS revision',
    [firmId],
  );
  const authority = await client.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
    [actor, matter],
  );
  const flags = await client.query<{ firm_active: boolean; principal_active: boolean }>(
    `SELECT f.active AS firm_active,
    COALESCE((SELECT p.active FROM workbench.principals p WHERE p.id=$1 AND p.firm_id=f.id),false) AS principal_active
    FROM workbench.firms f WHERE f.id=$2`,
    [actor, firmId],
  );
  if (
    authority.rows[0]?.firm_id !== firmId ||
    flags.rows[0]?.firm_active !== true ||
    flags.rows[0]?.principal_active !== true
  )
    return null;
  // Load only identifiers until every source grant is held. No confidential case, original
  // bytes or extraction text is read for a subject who cannot currently read the whole case.
  const sources = await client.query<{ document_version_id: string }>(
    'SELECT document_version_id FROM workbench.review_inputs WHERE review_id=$1 ORDER BY document_version_id',
    [review],
  );
  if (sources.rows.length < 1 || sources.rows.length > 8) return null;
  for (const source of sources.rows) {
    const reading = await client.query<{ firm_id: string | null }>(
      'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm_id',
      [actor, matter, source.document_version_id],
    );
    if (reading.rows[0]?.firm_id !== firmId) return null;
  }
  if (
    !(await checkLockedLegacyOriginals(
      client,
      matter,
      firmId,
      sources.rows.map((source) => source.document_version_id),
    ))
  )
    return null;
  const caseRecord = await client.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.review_cases WHERE id=$1 AND matter_id=$2 AND firm_id=$3',
    [review, matter, firmId],
  );
  const bindings = await client.query<{
    document_version_id: string;
    extraction_version_id: string;
    document_content_sha256: string;
    extraction_text_sha256: string;
    document_metadata: unknown;
    extraction_metadata: unknown;
    original_bytes: Buffer;
    warnings: unknown;
  }>(
    `SELECT i.document_version_id,i.extraction_version_id,i.document_content_sha256,i.extraction_text_sha256,
      d.metadata AS document_metadata,e.metadata AS extraction_metadata,d.original_bytes,d.warnings
    FROM workbench.review_inputs i
    JOIN workbench.document_versions d ON d.id=i.document_version_id AND d.matter_id=i.matter_id AND d.firm_id=i.firm_id
    JOIN workbench.extraction_versions e ON e.id=i.extraction_version_id AND e.document_version_id=d.id
    WHERE i.review_id=$1 ORDER BY i.document_version_id`,
    [review],
  );
  let metadata: ReviewCase;
  const authoritativeInputs: {
    document: DocumentVersion;
    extraction: ExtractionVersion;
    warnings: readonly string[];
  }[] = [];
  try {
    const candidate = caseRecord.rows[0]?.metadata;
    assertContract('review-case', candidate);
    metadata = candidate;
    const normalized: ReviewInputDocument[] = bindings.rows.map((row) => ({
      documentVersionId: row.document_version_id,
      extractionVersionId: row.extraction_version_id,
      documentContentSha256: row.document_content_sha256,
      extractionTextSha256: row.extraction_text_sha256,
    }));
    if (
      metadata.id !== review ||
      metadata.matterId !== matter ||
      bindings.rows.length !== sources.rows.length ||
      bindings.rows.some(
        (binding, index) =>
          binding.document_version_id !== sources.rows[index]?.document_version_id,
      ) ||
      reviewInputSetSha256(metadata.inputDocuments, metadata.playbookText, sha256) !==
        metadata.inputSetSha256 ||
      reviewInputSetSha256(normalized, metadata.playbookText, sha256) !== metadata.inputSetSha256
    )
      return null;
    for (const row of bindings.rows) {
      assertDocumentVersion(row.document_metadata);
      assertExtractionVersion(row.extraction_metadata);
      const document = row.document_metadata;
      const extraction = row.extraction_metadata;
      if (
        document.id !== row.document_version_id ||
        document.matterId !== matter ||
        document.contentSha256 !== row.document_content_sha256 ||
        document.byteLength !== row.original_bytes.byteLength ||
        sha256(row.original_bytes) !== document.contentSha256 ||
        extraction.id !== row.extraction_version_id ||
        extraction.documentVersionId !== document.id ||
        extraction.documentContentSha256 !== document.contentSha256 ||
        extraction.textSha256 !== row.extraction_text_sha256 ||
        !extraction.normalizedText.isWellFormed() ||
        !Array.isArray(row.warnings) ||
        !row.warnings.every(
          (warning: unknown) => typeof warning === 'string' && warning.isWellFormed(),
        ) ||
        sha256(Buffer.from(extraction.normalizedText, 'utf8')) !== extraction.textSha256
      )
        return null;
      authoritativeInputs.push({
        document,
        extraction,
        warnings: Object.freeze([...(row.warnings as string[])]),
      });
    }
  } catch {
    return null;
  }
  const current = epoch.rows[0]?.revision;
  const access = {
    firmId,
    policyRevision: current === null || current === undefined ? null : revision(current),
    review: metadata,
    inputs: authoritativeInputs,
  };
  const decision = await assessAuthorizedReviewProcessingInTransaction(
    client,
    access,
    actor,
    matter,
    selected,
  );
  return { ...access, decision };
}

/** Only use after loadAuthorizedReviewInTransaction on this same open transaction. Its authority
 * and policy locks remain held; this helper avoids rereading confidential originals per profile. */
export async function assessAuthorizedReviewProcessingInTransaction(
  client: PoolClient,
  access: Pick<AuthorizedProcessingReview, 'firmId' | 'policyRevision' | 'inputs'>,
  actor: string,
  matter: string,
  selected?: ProcessingProfileIdentity,
): Promise<ProcessingAuthorizationDecision> {
  const { firmId } = access;
  const inputs: ProcessingAuthorizationSnapshot['inputs'][number][] = [];
  for (const input of access.inputs) {
    const processing = await client.query<{ active: boolean }>(
      `SELECT active FROM workbench.source_processing_grants WHERE firm_id=$1 AND matter_id=$2
      AND document_version_id=$3 AND profile_id=$4 AND configuration_sha256=$5`,
      [
        firmId,
        matter,
        input.document.id,
        selected?.profileId ?? '',
        selected?.configurationSha256 ?? '',
      ],
    );
    inputs.push({
      documentVersionId: input.document.id,
      readAllowed: true,
      processingApproved: processing.rows[0]?.active === true,
    });
  }
  const profileApproval = await client.query<{ active: boolean }>(
    'SELECT active FROM workbench.processing_profile_approvals WHERE firm_id=$1 AND profile_id=$2 AND configuration_sha256=$3',
    [firmId, selected?.profileId ?? '', selected?.configurationSha256 ?? ''],
  );
  const matterApproval = await client.query<{ active: boolean }>(
    'SELECT active FROM workbench.matter_processing_grants WHERE firm_id=$1 AND matter_id=$2 AND principal_id=$3 AND profile_id=$4 AND configuration_sha256=$5',
    [firmId, matter, actor, selected?.profileId ?? '', selected?.configurationSha256 ?? ''],
  );
  return authorizeProcessing({
    policyRevision: access.policyRevision,
    principalActive: true,
    firmActive: true,
    matterAccess: true,
    profileApproved: profileApproval.rows[0]?.active === true,
    matterApproved: matterApproval.rows[0]?.active === true,
    inputs,
  });
}
