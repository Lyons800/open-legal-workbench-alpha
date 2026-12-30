import { createHash, randomUUID } from 'node:crypto';
import {
  assertContract,
  type CreateModelReviewRunInput,
  type ModelReviewRunStatus,
  type Matter,
} from '@open-legal-workbench/contracts';
import type { Pool, PoolClient } from 'pg';
import {
  ModelReviewExecutionError,
  type ModelReviewWorkerStore,
  type ModelReviewLease,
  type ModelReviewReceipt,
  type ModelReviewResponseMetadata,
  type ModelReviewFailureCode,
  type PreparedModelReview,
} from '../../application/model-reviewports.js';
import {
  createModelReviewManifest,
  createModelReviewRequest,
  modelReviewArgumentsSha256,
  createModelInvocation,
  markModelInvocationDispatching,
  recordModelResponse,
  markModelInvocationUnknown,
  normalizeModelResponseMetadata,
  type ModelReviewManifest,
  type ModelInvocation,
} from '../../modules/model-review/index.js';
import {
  assertLease,
  createRun,
  claimRun,
  cancelRun,
  failRun,
  heartbeatRun,
  checkpointRun,
  exhaustRun,
  RunConflict,
  type Run,
} from '../../modules/execution/domain.js';
import type { ModelReviewDispatchPlanner } from '../../application/assessmentports.js';
import type { AssessmentFailureCode } from '../../application/assessmentports.js';
import type { ConfiguredProcessor, ProcessorLimits } from '../../processing-configuration.js';
import { databaseNow, persistRunTransition } from './execution-repository.js';
import {
  loadAuthorizedReviewInTransaction,
  type AuthorizedProcessingReview,
} from './processing-repository.js';
import { transaction, RepositoryConflict } from './repository.js';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const identity = (profile: ConfiguredProcessor) => ({
  profileId: profile.id,
  configurationSha256: profile.configurationSha256,
});
export interface ModelReviewIdentityRow {
  id: string;
  firm_id: string;
  matter_id: string;
  subject_id: string;
  review_id: string;
  profile_id: string;
  configuration_sha256: string;
  workflow_version: number;
}
export interface ModelReviewRow extends ModelReviewIdentityRow {
  arguments_sha256: string;
  enqueue_key: string;
  manifest: ModelReviewManifest;
  manifest_sha256: string;
  limits: ProcessorLimits;
  active: boolean;
  error_code: AssessmentFailureCode | null;
  created_at: Date;
  updated_at: Date;
  run: Run;
  invocation: ModelInvocation;
  invocation_id: string;
  result_id: string | null;
  validation_fence: string | null;
}
const rowColumns =
  'j.*,r.snapshot AS run,i.snapshot AS invocation,i.id AS invocation_id,p.result_id';
const joined =
  'FROM workbench.model_review_runs j JOIN workbench.execution_runs r ON r.id=j.id JOIN workbench.model_invocations i ON i.run_id=j.id LEFT JOIN workbench.assessment_publications p ON p.run_id=j.id';
const identityColumns =
  'j.id,j.firm_id,j.matter_id,j.subject_id,j.review_id,j.profile_id,j.configuration_sha256,j.workflow_version';
export function status(row: ModelReviewRow): ModelReviewRunStatus {
  if (row.run.status === 'completed') throw new ModelReviewExecutionError('RUN_CONFLICT');
  const value = {
    id: row.id,
    matterId: row.matter_id,
    reviewId: row.review_id,
    status: row.run.status,
    phase: row.invocation.state,
    attempt: row.run.attempt,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(row.error_code ? { errorCode: row.error_code } : {}),
  };
  assertContract('model-review-run-status', value);
  return Object.freeze(value);
}
export function validLease(row: ModelReviewRow, lease: ModelReviewLease, now: number): boolean {
  if (
    row.id !== lease.runId ||
    row.profile_id !== lease.profileId ||
    row.configuration_sha256 !== lease.configurationSha256
  )
    return false;
  try {
    assertLease(row.run, lease.workerId, lease.fence, now);
    return true;
  } catch (error) {
    if (error instanceof RunConflict) return false;
    throw error;
  }
}
export function canonicalManifest(
  row: ModelReviewRow,
  access: AuthorizedProcessingReview,
): ModelReviewManifest {
  const manifest = createModelReviewManifest(row.manifest, sha256);
  if (
    manifest.manifestSha256 !== row.manifest_sha256 ||
    manifest.manifestSha256 !== row.run.inputSha256 ||
    manifest.id !== row.id ||
    manifest.principalId !== row.subject_id ||
    manifest.firmId !== row.firm_id ||
    manifest.matterId !== row.matter_id ||
    manifest.reviewId !== row.review_id ||
    manifest.inputSetSha256 !== access.review.inputSetSha256 ||
    manifest.processor.profileId !== row.profile_id ||
    manifest.processor.configurationSha256 !== row.configuration_sha256
  )
    throw new ModelReviewExecutionError('RUN_CONFLICT');
  return manifest;
}
export async function outbox(
  client: PoolClient,
  row: ModelReviewIdentityRow,
  type: string,
): Promise<void> {
  await client.query(
    'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
    [
      randomUUID(),
      type,
      row.id,
      JSON.stringify({ runId: row.id, matterId: row.matter_id, reviewId: row.review_id }),
    ],
  );
}
export async function persist(
  client: PoolClient,
  row: ModelReviewRow,
  next: Run,
  invocation: ModelInvocation,
  error: AssessmentFailureCode | null,
  event: string,
): Promise<ModelReviewRow> {
  await persistRunTransition(client, row.run, next);
  if (invocation !== row.invocation)
    await client.query(
      'UPDATE workbench.model_invocations SET snapshot=$2::jsonb,updated_at=clock_timestamp() WHERE id=$1',
      [row.invocation_id, JSON.stringify(invocation)],
    );
  const updated = await client.query<{ updated_at: Date }>(
    'UPDATE workbench.model_review_runs SET active=$2,error_code=$3,updated_at=clock_timestamp() WHERE id=$1 RETURNING updated_at',
    [row.id, next.status === 'queued' || next.status === 'running', error],
  );
  await outbox(client, row, event);
  return {
    ...row,
    run: next,
    invocation,
    error_code: error,
    active: next.status === 'queued' || next.status === 'running',
    updated_at: updated.rows[0]!.updated_at,
  };
}
export async function stop(
  client: PoolClient,
  row: ModelReviewRow,
  code: ModelReviewFailureCode,
): Promise<ModelReviewRow> {
  if (
    row.run.status === 'cancelled' ||
    row.run.status === 'failed' ||
    row.run.status === 'completed'
  )
    return row;
  const invocation =
    row.invocation.state === 'dispatching'
      ? markModelInvocationUnknown(row.invocation)
      : row.invocation;
  return persist(client, row, cancelRun(row.run), invocation, code, 'model-review.cancelled');
}
export async function lookup(
  client: PoolClient,
  runId: string,
): Promise<ModelReviewIdentityRow | null> {
  const result = await client.query<ModelReviewIdentityRow>(
    `SELECT ${identityColumns} FROM workbench.model_review_runs j WHERE j.id=$1`,
    [runId],
  );
  return result.rows[0] ?? null;
}
export async function locked(
  client: PoolClient,
  id: string,
  skip = false,
): Promise<ModelReviewRow | null> {
  const result = await client.query<ModelReviewRow>(
    `SELECT ${rowColumns} ${joined} WHERE j.id=$1 FOR UPDATE OF r,j,i${skip ? ' SKIP LOCKED' : ''}`,
    [id],
  );
  return result.rows[0] ?? null;
}
export async function accessFor(
  client: PoolClient,
  row: ModelReviewIdentityRow,
  profile?: ConfiguredProcessor,
): Promise<AuthorizedProcessingReview | null> {
  return loadAuthorizedReviewInTransaction(
    client,
    row.subject_id,
    row.matter_id,
    row.review_id,
    profile
      ? identity(profile)
      : { profileId: row.profile_id, configurationSha256: row.configuration_sha256 },
  );
}
export function matches(
  row: ModelReviewIdentityRow,
  profile: ConfiguredProcessor | undefined,
): profile is ConfiguredProcessor {
  return (
    !!profile?.reviewBudget &&
    profile.id === row.profile_id &&
    profile.configurationSha256 === row.configuration_sha256
  );
}

/** All provider effects remain outside these transactions. One journal intent can produce send work once. */
export interface ModelReviewRepositoryOptions<TStatus> {
  readonly workflowVersion: 1 | 2;
  readonly projectStatus: (row: ModelReviewRow) => TStatus;
  readonly planDispatch?: ModelReviewDispatchPlanner;
}
export class ModelReviewRepository<
  TStatus = ModelReviewRunStatus,
> implements ModelReviewWorkerStore {
  constructor(
    private readonly pool: Pool,
    private readonly options?: ModelReviewRepositoryOptions<TStatus>,
  ) {}
  private get workflowVersion(): 1 | 2 {
    return this.options?.workflowVersion ?? 1;
  }
  private project(row: ModelReviewRow): TStatus {
    return this.options ? this.options.projectStatus(row) : (status(row) as TStatus);
  }

  async submit(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateModelReviewRunInput,
    profile: ConfiguredProcessor,
  ): Promise<TStatus | null> {
    if (
      ![principalId, matterId, reviewId].every(
        (value) => typeof value === 'string' && uuid.test(value),
      )
    )
      return null;
    const actor = principalId.toLowerCase(),
      matter = matterId.toLowerCase(),
      review = reviewId.toLowerCase();
    let accepted: CreateModelReviewRunInput;
    let argumentsSha256: string;
    try {
      assertContract('create-model-review-run-input', input);
      accepted = structuredClone(input);
      accepted = {
        ...accepted,
        idempotencyKey: accepted.idempotencyKey.toLowerCase(),
        inputs: accepted.inputs.map((source) => ({
          ...source,
          documentVersionId: source.documentVersionId.toLowerCase(),
        })) as CreateModelReviewRunInput['inputs'],
      };
      argumentsSha256 = modelReviewArgumentsSha256(accepted, sha256);
    } catch {
      throw new ModelReviewExecutionError('INVALID_INPUT');
    }
    if (profile.id !== accepted.profileId || !profile.reviewBudget)
      throw new ModelReviewExecutionError('PROCESSOR_UNAVAILABLE');
    try {
      return await transaction(this.pool, async (client) => {
        const access = await loadAuthorizedReviewInTransaction(
          client,
          actor,
          matter,
          review,
          identity(profile),
        );
        if (!access) return null;
        // Lock the case after policy/current source authority; it serializes competing starts without
        // locking another run in the opposite order to its worker.
        const caseRow = await client.query<{ revision: string }>(
          'SELECT revision FROM workbench.review_cases WHERE id=$1 FOR UPDATE',
          [review],
        );
        const existing = await client.query<ModelReviewRow>(
          `SELECT ${rowColumns} ${joined} WHERE j.firm_id=$1 AND j.subject_id=$2 AND j.enqueue_key=$3 AND j.workflow_version=$4`,
          [access.firmId, actor, accepted.idempotencyKey, this.workflowVersion],
        );
        if (existing.rows[0]) {
          if (
            existing.rows[0].review_id !== review ||
            existing.rows[0].matter_id !== matter ||
            existing.rows[0].arguments_sha256 !== argumentsSha256
          )
            throw new ModelReviewExecutionError('RUN_CONFLICT');
          return this.project(existing.rows[0]);
        }
        if (Number(caseRow.rows[0]?.revision) !== accepted.expectedReviewRevision)
          throw new ModelReviewExecutionError('REVISION_CONFLICT');
        if (!access.decision.allowed) throw new ModelReviewExecutionError('PROCESSING_DENIED');
        if (
          access.review.inputDocuments.length > 2 ||
          accepted.inputs.length !== access.review.inputDocuments.length ||
          accepted.inputs.some(
            (source) =>
              !access.review.inputDocuments.some(
                (binding) => binding.documentVersionId === source.documentVersionId,
              ),
          )
        )
          throw new ModelReviewExecutionError('INVALID_INPUT');
        const currentMatter = await client.query<{ jurisdiction: Matter['jurisdiction'] }>(
          'SELECT jurisdiction FROM workbench.matters WHERE id=$1 AND firm_id=$2',
          [matter, access.firmId],
        );
        const jurisdiction = currentMatter.rows[0]?.jurisdiction;
        const runId = randomUUID();
        let manifest: ModelReviewManifest;
        try {
          manifest = createModelReviewManifest(
            {
              id: runId,
              firmId: access.firmId,
              matterId: matter,
              reviewId: review,
              principalId: actor,
              reviewRevision: accepted.expectedReviewRevision,
              policyRevision: access.decision.policyRevision,
              inputSetSha256: access.review.inputSetSha256,
              jurisdictionProfile: jurisdiction!,
              ...(access.review.playbookText === undefined
                ? {}
                : { playbookText: access.review.playbookText }),
              criteria: accepted.criteria,
              inputs: accepted.inputs.map((source) => ({
                ...access.review.inputDocuments.find(
                  (binding) => binding.documentVersionId === source.documentVersionId,
                )!,
                role: source.role,
              })),
              processor: identity(profile),
              promptVersion:
                this.workflowVersion === 2
                  ? 'contract-review-segments-v1'
                  : 'contract-review-request-v1',
              responseSchemaVersion: 'criterion-assessments-v1',
              budget: profile.reviewBudget!,
            },
            sha256,
          );
        } catch {
          throw new ModelReviewExecutionError('INVALID_INPUT');
        }
        const sources = access.inputs.map(({ document, extraction }) => ({
          documentVersionId: document.id,
          extractionVersionId: extraction.id,
          normalizedText: extraction.normalizedText,
        }));
        const plan =
          this.workflowVersion === 2
            ? this.options?.planDispatch?.(manifest, access.inputs, profile)
            : undefined;
        if (this.workflowVersion === 2 && !plan)
          throw new ModelReviewExecutionError('PROCESSOR_UNAVAILABLE');
        const request = plan ?? createModelReviewRequest(manifest, sources, sha256);
        if (
          !request.body.isWellFormed() ||
          sha256(Buffer.from(request.body, 'utf8')) !== request.requestSha256
        )
          throw new ModelReviewExecutionError('INVALID_INPUT');
        if (request.inputBytes > profile.limits.maxInputBytes)
          throw new ModelReviewExecutionError('INPUT_LIMIT');
        const run = createRun({
          id: runId,
          firmId: access.firmId,
          matterId: matter,
          subjectId: actor,
          inputSha256: manifest.manifestSha256,
        });
        const invocation = createModelInvocation({
          id: randomUUID(),
          runId,
          manifestSha256: manifest.manifestSha256,
          requestSha256: request.requestSha256,
        });
        await client.query(
          'INSERT INTO workbench.execution_runs(id,firm_id,matter_id,subject_id,revision,snapshot) VALUES($1,$2,$3,$4,0,$5::jsonb)',
          [runId, access.firmId, matter, actor, JSON.stringify(run)],
        );
        const inserted = await client.query<ModelReviewRow>(
          `INSERT INTO workbench.model_review_runs(id,firm_id,matter_id,subject_id,review_id,profile_id,configuration_sha256,enqueue_key,arguments_sha256,manifest_sha256,manifest,limits,workflow_version)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13) RETURNING *`,
          [
            runId,
            access.firmId,
            matter,
            actor,
            review,
            profile.id,
            profile.configurationSha256,
            accepted.idempotencyKey,
            argumentsSha256,
            manifest.manifestSha256,
            JSON.stringify(manifest),
            JSON.stringify(profile.limits),
            this.workflowVersion,
          ],
        );
        await client.query(
          'INSERT INTO workbench.model_invocations(id,run_id,firm_id,profile_id,manifest_sha256,request_sha256,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
          [
            invocation.id,
            runId,
            access.firmId,
            profile.id,
            manifest.manifestSha256,
            request.requestSha256,
            JSON.stringify(invocation),
          ],
        );
        if (plan)
          await client.query(
            `INSERT INTO workbench.assessment_contexts(run_id,context_sha256,manifest_sha256,request_sha256,adapter_version,requested_model,context)
          VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
            [
              runId,
              plan.context.contextSha256,
              manifest.manifestSha256,
              plan.requestSha256,
              plan.adapterVersion,
              plan.requestedModel,
              JSON.stringify(plan.context),
            ],
          );
        await outbox(
          client,
          {
            id: runId,
            firm_id: access.firmId,
            matter_id: matter,
            subject_id: actor,
            review_id: review,
            profile_id: profile.id,
            configuration_sha256: profile.configurationSha256,
            workflow_version: this.workflowVersion,
          },
          'model-review.queued',
        );
        return this.project({
          ...inserted.rows[0]!,
          run,
          invocation,
          invocation_id: invocation.id,
        });
      });
    } catch (error) {
      if (error instanceof RepositoryConflict) throw new ModelReviewExecutionError('RUN_CONFLICT');
      throw error;
    }
  }

  async list(principalId: string, matterId: string, reviewId: string): Promise<readonly TStatus[]> {
    if (
      ![principalId, matterId, reviewId].every(
        (value) => typeof value === 'string' && uuid.test(value),
      )
    )
      return [];
    return transaction(this.pool, async (client) => {
      const access = await loadAuthorizedReviewInTransaction(
        client,
        principalId.toLowerCase(),
        matterId.toLowerCase(),
        reviewId.toLowerCase(),
      );
      if (!access) return [];
      const rows = await client.query<ModelReviewRow>(
        `SELECT ${rowColumns} ${joined} WHERE j.subject_id=$1 AND j.matter_id=$2 AND j.review_id=$3 AND j.firm_id=$4 AND j.workflow_version=$5 ORDER BY j.created_at DESC,j.id DESC LIMIT 200`,
        [principalId, matterId, reviewId, access.firmId, this.workflowVersion],
      );
      return Object.freeze(rows.rows.map((row) => this.project(row)));
    });
  }
  async get(
    principalId: string,
    matterId: string,
    reviewId: string,
    runId: string,
  ): Promise<TStatus | null> {
    return this.publicOperation(principalId, matterId, reviewId, runId, false);
  }
  async cancel(
    principalId: string,
    matterId: string,
    reviewId: string,
    runId: string,
  ): Promise<TStatus | null> {
    return this.publicOperation(principalId, matterId, reviewId, runId, true);
  }
  private async publicOperation(
    actor: string,
    matter: string,
    review: string,
    id: string,
    cancel: boolean,
  ): Promise<TStatus | null> {
    if (
      ![actor, matter, review, id].every((value) => typeof value === 'string' && uuid.test(value))
    )
      return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    review = review.toLowerCase();
    id = id.toLowerCase();
    return transaction(this.pool, async (client) => {
      const target = await lookup(client, id);
      if (
        !target ||
        target.workflow_version !== this.workflowVersion ||
        target.subject_id !== actor ||
        target.matter_id !== matter ||
        target.review_id !== review
      )
        return null;
      if (!(await loadAuthorizedReviewInTransaction(client, actor, matter, review))) return null;
      const row = cancel
        ? await locked(client, id)
        : (await client.query<ModelReviewRow>(`SELECT ${rowColumns} ${joined} WHERE j.id=$1`, [id]))
            .rows[0];
      if (!row) return null;
      if (!cancel || !row.active) return this.project(row);
      const invocation =
        row.invocation.state === 'dispatching'
          ? markModelInvocationUnknown(row.invocation)
          : row.invocation;
      return this.project(
        await persist(client, row, cancelRun(row.run), invocation, null, 'model-review.cancelled'),
      );
    });
  }

  async claim(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null> {
    if (
      !workerId ||
      workerId.length > 180 ||
      !Number.isSafeInteger(leaseMs) ||
      leaseMs < 100 ||
      leaseMs > 300000
    )
      throw new ModelReviewExecutionError('INVALID_INPUT');
    const candidates = await this.pool.query<ModelReviewIdentityRow>(
      `SELECT ${identityColumns} ${joined} WHERE j.workflow_version=$1 AND j.active AND
      ((r.snapshot->>'status'='queued' AND i.snapshot->>'state'='not-dispatched') OR
       (r.snapshot->>'status'='running' AND (r.snapshot->'lease'->>'expiresAtMs')::bigint<=floor(extract(epoch FROM clock_timestamp())*1000)))
      ORDER BY j.created_at,j.id LIMIT 20`,
      [this.workflowVersion],
    );
    for (const candidate of candidates.rows) {
      const claimed = await transaction(this.pool, async (client) => {
        const profile = profiles.find((item) => item.id === candidate.profile_id);
        const access = await accessFor(client, candidate, profile);
        const row = await locked(client, candidate.id, true);
        if (!row || !row.active) return null;
        const now = await databaseNow(client);
        if (row.run.lease && row.run.lease.expiresAtMs > now) return null;
        if (row.run.status === 'queued' && row.invocation.state !== 'not-dispatched') return null;
        if (!access) {
          await stop(client, row, 'ACCESS_REVOKED');
          return null;
        }
        if (!matches(row, profile)) {
          await stop(client, row, 'PROCESSOR_UNAVAILABLE');
          return null;
        }
        if (!access.decision.allowed) {
          await stop(client, row, 'PROCESSING_DENIED');
          return null;
        }
        canonicalManifest(row, access);
        const maxAttempts = row.invocation.state === 'not-dispatched' ? 3 : 100;
        if (row.run.attempt >= maxAttempts) {
          await persist(
            client,
            row,
            exhaustRun(row.run, now, maxAttempts),
            row.invocation.state === 'dispatching'
              ? markModelInvocationUnknown(row.invocation)
              : row.invocation,
            row.invocation.state === 'dispatching'
              ? 'DISPATCH_OUTCOME_UNKNOWN'
              : 'ATTEMPTS_EXHAUSTED',
            'model-review.failed',
          );
          return null;
        }
        const next = claimRun(row.run, workerId, now, leaseMs, maxAttempts);
        if (row.invocation.state === 'dispatching' || row.invocation.state === 'unknown') {
          const uncertain =
            row.invocation.state === 'dispatching'
              ? markModelInvocationUnknown(row.invocation)
              : row.invocation;
          await persistRunTransition(client, row.run, next);
          await persist(
            client,
            { ...row, run: next },
            failRun(next, workerId, next.fence, now, false, maxAttempts),
            uncertain,
            'DISPATCH_OUTCOME_UNKNOWN',
            'model-review.failed',
          );
          return null;
        }
        await persist(client, row, next, row.invocation, null, 'model-review.claimed');
        return Object.freeze({
          runId: row.id,
          workerId,
          fence: next.fence,
          profileId: row.profile_id,
          configurationSha256: row.configuration_sha256,
          hasReceipt: row.invocation.state === 'response-recorded',
        });
      });
      if (claimed) return claimed;
    }
    return null;
  }

  async workerContext(
    client: PoolClient,
    lease: ModelReviewLease,
    profile?: ConfiguredProcessor,
  ): Promise<{ row: ModelReviewRow; access: AuthorizedProcessingReview; now: number } | null> {
    if (!uuid.test(lease.runId)) return null;
    const target = await lookup(client, lease.runId);
    if (!target || target.workflow_version !== this.workflowVersion) return null;
    const access = await accessFor(client, target, profile);
    const row = await locked(client, target.id);
    if (!row) return null;
    const now = await databaseNow(client);
    if (!validLease(row, lease, now)) return null;
    if (!access) {
      await stop(client, row, 'ACCESS_REVOKED');
      return null;
    }
    if (profile && !matches(row, profile)) {
      await stop(client, row, 'PROCESSOR_UNAVAILABLE');
      return null;
    }
    if (!access.decision.allowed) {
      await stop(client, row, 'PROCESSING_DENIED');
      return null;
    }
    canonicalManifest(row, access);
    return { row, access, now };
  }

  async prepareDispatch(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
  ): Promise<PreparedModelReview | null> {
    return transaction(this.pool, async (client) => {
      const context = await this.workerContext(client, lease, profile);
      if (!context) return null;
      const { row, access } = context;
      // An exact retry after a lost acknowledgement is not permission to send a second request.
      if (row.invocation.state !== 'not-dispatched') return null;
      const manifest = canonicalManifest(row, access);
      const sources = access.inputs.map(({ document, extraction }) => ({
        documentVersionId: document.id,
        extractionVersionId: extraction.id,
        normalizedText: extraction.normalizedText,
      }));
      const plan =
        this.workflowVersion === 2
          ? this.options?.planDispatch?.(manifest, access.inputs, profile)
          : undefined;
      if (this.workflowVersion === 2 && !plan)
        throw new ModelReviewExecutionError('PROCESSOR_UNAVAILABLE');
      const request = plan ?? createModelReviewRequest(manifest, sources, sha256);
      if (
        !request.body.isWellFormed() ||
        sha256(Buffer.from(request.body, 'utf8')) !== request.requestSha256
      )
        throw new ModelReviewExecutionError('INVALID_INPUT');
      if (plan) {
        const saved = await client.query<{
          context_sha256: string;
          request_sha256: string;
          adapter_version: string;
          requested_model: string;
        }>(
          'SELECT context_sha256,request_sha256,adapter_version,requested_model FROM workbench.assessment_contexts WHERE run_id=$1',
          [row.id],
        );
        const binding = saved.rows[0];
        if (
          !binding ||
          binding.context_sha256 !== plan.context.contextSha256 ||
          binding.request_sha256 !== plan.requestSha256 ||
          binding.adapter_version !== plan.adapterVersion ||
          binding.requested_model !== plan.requestedModel
        )
          throw new ModelReviewExecutionError('PROCESSOR_UNAVAILABLE');
      }
      if (
        request.requestSha256 !== row.invocation.requestSha256 ||
        request.inputBytes > profile.limits.maxInputBytes
      )
        throw new ModelReviewExecutionError('INPUT_LIMIT');
      const budget = manifest.budget;
      await client.query(
        'INSERT INTO workbench.model_review_budget_guards(firm_id,profile_id,currency) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [row.firm_id, row.profile_id, budget.currency],
      );
      const guard = await client.query<{ currency: string }>(
        'SELECT currency FROM workbench.model_review_budget_guards WHERE firm_id=$1 AND profile_id=$2 FOR UPDATE',
        [row.firm_id, row.profile_id],
      );
      const held = await client.query<{ amount: string }>(
        'SELECT COALESCE(sum(amount_micros),0)::text AS amount FROM (SELECT amount_micros FROM workbench.model_review_budget_reservations WHERE firm_id=$1 AND profile_id=$2 UNION ALL SELECT amount_micros FROM workbench.table_assistance_budget_holds WHERE firm_id=$1 AND profile_id=$2 UNION ALL SELECT amount_micros FROM workbench.matter_assistant_budget_holds WHERE firm_id=$1 AND profile_id=$2) holds',
        [row.firm_id, row.profile_id],
      );
      let currentNow = await databaseNow(client);
      // Acquiring the shared budget guard may outlast the lease. The old check before that wait
      // cannot authorize a new disclosure or reservation afterward.
      if (!validLease(row, lease, currentNow)) return null;
      const outstanding = BigInt(held.rows[0]!.amount);
      if (guard.rows[0]?.currency !== budget.currency) {
        if (outstanding !== 0n) {
          await persist(
            client,
            row,
            failRun(row.run, lease.workerId, lease.fence, currentNow, false, 100),
            row.invocation,
            'BUDGET_UNAVAILABLE',
            'model-review.failed',
          );
          return null;
        }
        await client.query(
          'UPDATE workbench.model_review_budget_guards SET currency=$3 WHERE firm_id=$1 AND profile_id=$2',
          [row.firm_id, row.profile_id, budget.currency],
        );
      }
      const concurrent = await client.query<{ count: number }>(
        `SELECT ((SELECT count(*) FROM workbench.model_invocations WHERE firm_id=$1 AND profile_id=$2 AND snapshot->>'state'='dispatching')+(SELECT count(*) FROM workbench.table_assistance_runs WHERE firm_id=$1 AND profile_id=$2 AND phase='dispatching')+(SELECT count(*) FROM workbench.matter_assistant_runs WHERE firm_id=$1 AND profile_id=$2 AND phase='dispatching'))::integer AS count`,
        [row.firm_id, row.profile_id],
      );
      currentNow = await databaseNow(client);
      if (!validLease(row, lease, currentNow)) return null;
      if (
        outstanding + BigInt(budget.reservationMicros) > BigInt(budget.maxOutstandingMicros) ||
        concurrent.rows[0]!.count >= budget.maxConcurrentInvocations
      ) {
        await persist(
          client,
          row,
          failRun(row.run, lease.workerId, lease.fence, currentNow, false, 100),
          row.invocation,
          'BUDGET_UNAVAILABLE',
          'model-review.failed',
        );
        return null;
      }
      await client.query(
        'INSERT INTO workbench.model_review_budget_reservations(invocation_id,firm_id,profile_id,currency,amount_micros) VALUES($1,$2,$3,$4,$5)',
        [row.invocation_id, row.firm_id, row.profile_id, budget.currency, budget.reservationMicros],
      );
      const dispatched = markModelInvocationDispatching(row.invocation);
      await persist(client, row, row.run, dispatched, null, 'model-review.dispatching');
      return {
        manifest,
        invocationId: row.invocation_id,
        body: request.body,
        requestSha256: request.requestSha256,
        sources,
        ...(plan
          ? {
              protocol: {
                adapterVersion: plan.adapterVersion,
                contextSha256: plan.context.contextSha256,
                requestedModel: plan.requestedModel,
              },
            }
          : {}),
      };
    });
  }

  async heartbeat(
    lease: ModelReviewLease,
    leaseMs: number,
    profile: ConfiguredProcessor,
  ): Promise<boolean> {
    return transaction(this.pool, async (client) => {
      const context = await this.workerContext(client, lease, profile);
      if (!context) return false;
      await persist(
        client,
        context.row,
        heartbeatRun(context.row.run, lease.workerId, lease.fence, context.now, leaseMs),
        context.row.invocation,
        null,
        'model-review.heartbeat',
      );
      return true;
    });
  }

  async storeReceipt(lease: ModelReviewLease, receipt: ModelReviewReceipt): Promise<boolean> {
    // Snapshot the untrusted transport's mutable buffers before any database wait.
    const bytes = Buffer.from(receipt.bytes);
    const providerRequestId = receipt.providerRequestId;
    const httpStatus = receipt.httpStatus;
    const reportedUsage = receipt.usage;
    const usage = reportedUsage
      ? { inputTokens: reportedUsage.inputTokens, outputTokens: reportedUsage.outputTokens }
      : undefined;
    if (
      bytes.length < 1 ||
      bytes.length > 262144 ||
      (httpStatus !== undefined &&
        (!Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599)) ||
      (providerRequestId !== undefined &&
        (typeof providerRequestId !== 'string' ||
          !providerRequestId.trim() ||
          [...providerRequestId].length > 180 ||
          !providerRequestId.isWellFormed() ||
          /[\u0000-\u001f\u007f]/u.test(providerRequestId))) ||
      (usage &&
        (!Number.isSafeInteger(usage.inputTokens) ||
          usage.inputTokens < 0 ||
          !Number.isSafeInteger(usage.outputTokens) ||
          usage.outputTokens < 0))
    )
      throw new ModelReviewExecutionError('INVALID_INPUT');
    return transaction(this.pool, async (client) => {
      const context = await this.workerContext(client, lease);
      if (!context) return false;
      const { row, now } = context;
      if (bytes.length > row.limits.maxResponseBytes)
        throw new ModelReviewExecutionError('INPUT_LIMIT');
      const responseSha256 = sha256(bytes);
      if (row.invocation.state === 'response-recorded') {
        const previous = row.invocation.receipt;
        if (
          previous?.responseSha256 !== responseSha256 ||
          previous.byteLength !== bytes.length ||
          previous.providerRequestId !== providerRequestId ||
          previous.httpStatus !== httpStatus ||
          (previous.usage === undefined) !== (usage === undefined) ||
          previous.usage?.inputTokens !== usage?.inputTokens ||
          previous.usage?.outputTokens !== usage?.outputTokens
        )
          throw new ModelReviewExecutionError('RUN_CONFLICT');
        return true;
      }
      if (row.invocation.state !== 'dispatching') return false;
      const metadata = {
        id: randomUUID(),
        responseSha256,
        byteLength: bytes.length,
        recordedAt: new Date(now).toISOString(),
        ...(providerRequestId === undefined ? {} : { providerRequestId }),
        ...(httpStatus === undefined ? {} : { httpStatus }),
        ...(usage === undefined ? {} : { usage }),
      };
      const recorded = recordModelResponse(row.invocation, metadata);
      await client.query(
        'INSERT INTO workbench.model_invocation_receipts(invocation_id,id,response_bytes,response_sha256,metadata) VALUES($1,$2,$3,$4,$5::jsonb)',
        [row.invocation_id, metadata.id, bytes, responseSha256, JSON.stringify(metadata)],
      );
      await persist(client, row, row.run, recorded, null, 'model-review.response-recorded');
      return true;
    });
  }

  async parkResponse(lease: ModelReviewLease): Promise<boolean> {
    return transaction(this.pool, async (client) => {
      const context = await this.workerContext(client, lease);
      if (!context) return false;
      if (context.row.invocation.state !== 'response-recorded') return false;
      await persist(
        client,
        context.row,
        checkpointRun(context.row.run, lease.workerId, lease.fence, context.now),
        context.row.invocation,
        null,
        'model-review.response-parked',
      );
      return true;
    });
  }

  async fail(
    lease: ModelReviewLease,
    code: ModelReviewFailureCode,
    metadata?: ModelReviewResponseMetadata,
  ): Promise<boolean> {
    let acceptedMetadata: ModelReviewResponseMetadata | undefined;
    try {
      acceptedMetadata =
        metadata === undefined ? undefined : normalizeModelResponseMetadata(metadata);
    } catch {
      throw new ModelReviewExecutionError('INVALID_INPUT');
    }
    if (
      ![
        'PROCESSING_DENIED',
        'PROCESSOR_UNAVAILABLE',
        'BUDGET_UNAVAILABLE',
        'DISPATCH_OUTCOME_UNKNOWN',
        'RESPONSE_INVALID',
        'RESPONSE_LIMIT',
        'ATTEMPTS_EXHAUSTED',
        'ACCESS_REVOKED',
        'INTERNAL_ERROR',
      ].includes(code)
    )
      throw new ModelReviewExecutionError('INVALID_INPUT');
    return transaction(this.pool, async (client) => {
      const context = await this.workerContext(client, lease);
      if (!context) return false;
      const { row, now } = context;
      if (row.invocation.state === 'response-recorded') {
        await persist(
          client,
          row,
          checkpointRun(row.run, lease.workerId, lease.fence, now),
          row.invocation,
          null,
          'model-review.response-parked',
        );
        return true;
      }
      const invocation =
        row.invocation.state === 'dispatching'
          ? markModelInvocationUnknown(row.invocation, acceptedMetadata)
          : row.invocation;
      await persist(
        client,
        row,
        failRun(row.run, lease.workerId, lease.fence, now, false, 100),
        invocation,
        code,
        'model-review.failed',
      );
      return true;
    });
  }
}
