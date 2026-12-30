import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type AssessmentResult,
  type AssessmentRunStatus,
  type AssessmentPromotionReceipt,
  type PromoteAssessmentInput,
  type CreateModelReviewRunInput,
  type AssessmentPublishedResultSummary,
  type AssessmentRunRequestSummary,
} from '@open-legal-workbench/contracts';
import type {
  AssessmentWorkspaceStore,
  AssessmentWorkspaceSnapshot,
} from '../../application/assessment-workspaceports.js';
import type { ProcessingProfileIdentity } from '../../modules/processing/index.js';
import type {
  AssessmentExecutionStore,
  AssessmentDraft,
  AssessmentFailureCode,
  AssessmentValidationInput,
  ModelReviewDispatchPlanner,
  AssessmentReceiptDecoder,
} from '../../application/assessmentports.js';
import {
  ModelReviewExecutionError,
  type ModelReviewLease,
  type ModelReviewReceipt,
  type ModelReviewFailureCode,
  type ModelReviewResponseMetadata,
} from '../../application/model-reviewports.js';
import { claimRun, exhaustRun, completeRun, failRun } from '../../modules/execution/domain.js';
import {
  createAssessmentContext,
  createAssessmentResult,
  canPromoteAssessmentRow,
  AssessmentValidationError,
  type AssessmentContext,
} from '../../modules/model-review/index.js';
import { resolveEvidence } from '../../modules/evidence/index.js';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import { databaseNow } from './execution-repository.js';
import {
  ModelReviewRepository,
  lookup,
  locked,
  accessFor,
  matches,
  stop,
  persist,
  canonicalManifest,
  validLease,
  type ModelReviewRow,
} from './model-review-repository.js';
import {
  loadAuthorizedReviewInTransaction,
  assessAuthorizedReviewProcessingInTransaction,
  type AuthorizedProcessingReview,
} from './processing-repository.js';
import { addReviewFindingInTransaction, authorizedCase, detail } from './review-repository.js';
import { transaction, RepositoryConflict } from './repository.js';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const isArray = (value: unknown): boolean => Array.isArray(value);
function json(value: unknown, depth = 0): string {
  if (depth > 64) throw new ModelReviewExecutionError('INVALID_INPUT');
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => json(item, depth + 1)).join(',')}]`;
  if (
    typeof value !== 'object' ||
    value === null ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)
  )
    throw new ModelReviewExecutionError('INVALID_INPUT');
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${json(Reflect.get(value, key), depth + 1)}`)
    .join(',')}}`;
}
function draftValue(draft: AssessmentDraft): unknown {
  return {
    output: draft.output,
    returnedModel: draft.returnedModel,
    providerResponseId: draft.providerResponseId,
    ...(draft.usage === undefined
      ? {}
      : {
          usage: { inputTokens: draft.usage.inputTokens, outputTokens: draft.usage.outputTokens },
        }),
  };
}
function status(row: ModelReviewRow): AssessmentRunStatus {
  const value = {
    id: row.id,
    matterId: row.matter_id,
    reviewId: row.review_id,
    status: row.run.status,
    phase:
      row.run.status === 'completed'
        ? 'published'
        : row.run.status === 'running' &&
            row.invocation.state === 'response-recorded' &&
            Number(row.validation_fence) === row.run.fence
          ? 'validating'
          : row.invocation.state,
    attempt: row.run.attempt,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(row.result_id ? { resultId: row.result_id } : {}),
    ...(row.error_code ? { errorCode: row.error_code } : {}),
  };
  assertContract('assessment-run-status', value);
  return Object.freeze(value);
}
interface ResultRow {
  metadata: unknown;
  run_id: string;
  firm_id: string;
  matter_id: string;
  review_id: string;
  manifest_sha256: string;
  context_sha256: string;
  response_sha256: string;
  content_sha256: string;
}
function readResult(row: ResultRow): AssessmentResult {
  const result = row.metadata;
  assertContract('assessment-result', result);
  if (
    result.runId !== row.run_id ||
    result.matterId !== row.matter_id ||
    result.reviewId !== row.review_id ||
    result.manifestSha256 !== row.manifest_sha256 ||
    result.contextSha256 !== row.context_sha256 ||
    result.responseSha256 !== row.response_sha256 ||
    result.contentSha256 !== row.content_sha256
  )
    throw new ModelReviewExecutionError('RUN_CONFLICT');
  return result;
}
const failureCodes = new Set<AssessmentFailureCode>([
  'PROCESSING_DENIED',
  'PROCESSOR_UNAVAILABLE',
  'BUDGET_UNAVAILABLE',
  'DISPATCH_OUTCOME_UNKNOWN',
  'RESPONSE_INVALID',
  'RESPONSE_LIMIT',
  'ATTEMPTS_EXHAUSTED',
  'ACCESS_REVOKED',
  'INTERNAL_ERROR',
  'PROVIDER_REFUSAL',
  'RESPONSE_INCOMPLETE',
  'PROVIDER_ERROR',
  'INVALID_ASSESSMENT',
  'INVALID_EVIDENCE',
  'VALIDATION_FAILED',
]);

/** Workflow two shares the durable dispatcher, with a transport-free publication/recovery boundary. */
export class AssessmentRepository implements AssessmentExecutionStore, AssessmentWorkspaceStore {
  private readonly queue: ModelReviewRepository<AssessmentRunStatus>;
  constructor(
    private readonly pool: Pool,
    private readonly options: {
      readonly planDispatch: ModelReviewDispatchPlanner;
      readonly decodeReceipt: AssessmentReceiptDecoder;
    },
  ) {
    this.queue = new ModelReviewRepository(pool, {
      workflowVersion: 2,
      projectStatus: status,
      planDispatch: options.planDispatch,
    });
  }

  async workspace(
    actor: string,
    matter: string,
    review: string,
    profiles: readonly ProcessingProfileIdentity[],
  ): Promise<AssessmentWorkspaceSnapshot | null> {
    if (![actor, matter, review].every((value) => typeof value === 'string' && uuid.test(value)))
      return null;
    if (
      !isArray(profiles) ||
      profiles.length > 16 ||
      profiles.some(
        (profile) =>
          !profile ||
          !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(profile.profileId) ||
          profile.profileId.length > 64 ||
          !/^[a-f0-9]{64}$/.test(profile.configurationSha256),
      ) ||
      new Set(profiles.map((profile) => profile.profileId)).size !== profiles.length
    )
      throw new ModelReviewExecutionError('INVALID_INPUT');
    const selected = profiles.map((profile) => ({
      profileId: profile.profileId,
      configurationSha256: profile.configurationSha256,
    }));
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    review = review.toLowerCase();
    return transaction(this.pool, async (client) => {
      const access = await loadAuthorizedReviewInTransaction(client, actor, matter, review);
      if (!access) return null;
      const processing = [];
      for (const profile of selected)
        processing.push({
          ...profile,
          decision: await assessAuthorizedReviewProcessingInTransaction(
            client,
            access,
            actor,
            matter,
            profile,
          ),
        });
      const rows = await client.query<{
        id: string;
        run_id: string;
        created_at: Date;
        processor: unknown;
        criterion_count: number;
      }>(
        `SELECT id,run_id,created_at,metadata->'processor' AS processor,jsonb_array_length(metadata->'assessments')::integer AS criterion_count FROM workbench.assessment_results
        WHERE review_id=$1 AND matter_id=$2 AND firm_id=$3 ORDER BY created_at DESC,id DESC LIMIT 201`,
        [review, matter, access.firmId],
      );
      const results: AssessmentPublishedResultSummary[] = rows.rows.slice(0, 200).map((row) => {
        assertContract('assessment-processor', row.processor);
        const value = {
          id: row.id,
          runId: row.run_id,
          createdAt: row.created_at.toISOString(),
          profileId: row.processor.profileId,
          requestedModel: row.processor.requestedModel,
          returnedModel: row.processor.returnedModel,
          criterionCount: row.criterion_count,
        };
        assertContract('assessment-published-result-summary', value);
        return Object.freeze(value);
      });
      const links = await client.query<{ metadata: unknown }>(
        `SELECT p.metadata FROM workbench.assessment_promotions p JOIN workbench.review_findings f ON f.id=p.finding_id AND f.review_id=p.review_id WHERE p.review_id=$1 AND p.firm_id=$2 ORDER BY f.review_revision,p.id LIMIT 201`,
        [review, access.firmId],
      );
      if (links.rows.length > 200) throw new ModelReviewExecutionError('RUN_CONFLICT');
      const promotions = links.rows.map((row) => {
        assertContract('assessment-promotion', row.metadata);
        return Object.freeze(row.metadata);
      });
      return Object.freeze({
        reviewId: access.review.id,
        inputSetSha256: access.review.inputSetSha256,
        supportedInputSet: access.inputs.length <= 2,
        processing: Object.freeze(processing),
        results: Object.freeze(results),
        resultsTruncated: rows.rows.length > 200,
        promotions: Object.freeze(promotions),
      });
    });
  }

  async requestSummary(
    actor: string,
    matter: string,
    review: string,
    runId: string,
  ): Promise<AssessmentRunRequestSummary | null> {
    if (
      ![actor, matter, review, runId].every(
        (value) => typeof value === 'string' && uuid.test(value),
      )
    )
      return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    review = review.toLowerCase();
    runId = runId.toLowerCase();
    return transaction(this.pool, async (client) => {
      const target = await lookup(client, runId);
      if (
        !target ||
        target.workflow_version !== 2 ||
        target.subject_id !== actor ||
        target.matter_id !== matter ||
        target.review_id !== review
      )
        return null;
      const access = await loadAuthorizedReviewInTransaction(client, actor, matter, review);
      if (!access) return null;
      const rows = await client.query<ModelReviewRow & { requested_model: string }>(
        `SELECT j.*,r.snapshot AS run,i.snapshot AS invocation,i.id AS invocation_id,p.result_id,c.requested_model
        FROM workbench.model_review_runs j JOIN workbench.execution_runs r ON r.id=j.id JOIN workbench.model_invocations i ON i.run_id=j.id JOIN workbench.assessment_contexts c ON c.run_id=j.id LEFT JOIN workbench.assessment_publications p ON p.run_id=j.id WHERE j.id=$1 AND j.workflow_version=2`,
        [runId],
      );
      const row = rows.rows[0];
      if (!row) return null;
      const manifest = canonicalManifest(row, access);
      const request = {
        runId: row.id,
        idempotencyKey: row.enqueue_key,
        reviewId: row.review_id,
        matterId: row.matter_id,
        reviewRevision: manifest.reviewRevision,
        inputSetSha256: manifest.inputSetSha256,
        jurisdictionProfile: manifest.jurisdictionProfile,
        profileId: manifest.processor.profileId,
        configurationSha256: manifest.processor.configurationSha256,
        requestedModel: row.requested_model,
        inputs: manifest.inputs.map((input) => ({
          documentVersionId: input.documentVersionId,
          extractionVersionId: input.extractionVersionId,
          role: input.role,
        })),
        criteria: manifest.criteria.map((criterion) => ({ ...criterion })),
      };
      assertContract('assessment-run-request-summary', request);
      for (const input of request.inputs) Object.freeze(input);
      for (const criterion of request.criteria) Object.freeze(criterion);
      Object.freeze(request.inputs);
      Object.freeze(request.criteria);
      return Object.freeze(request);
    });
  }
  submit(
    actor: string,
    matter: string,
    review: string,
    input: CreateModelReviewRunInput,
    profile: ConfiguredProcessor,
  ) {
    return this.queue.submit(actor, matter, review, input, profile);
  }
  list(actor: string, matter: string, review: string) {
    return this.queue.list(actor, matter, review);
  }
  get(actor: string, matter: string, review: string, id: string) {
    return this.queue.get(actor, matter, review, id);
  }
  cancel(actor: string, matter: string, review: string, id: string) {
    return this.queue.cancel(actor, matter, review, id);
  }
  claim(worker: string, leaseMs: number, profiles: readonly ConfiguredProcessor[]) {
    return this.queue.claim(worker, leaseMs, profiles);
  }
  prepareDispatch(lease: ModelReviewLease, profile: ConfiguredProcessor) {
    return this.queue.prepareDispatch(lease, profile);
  }
  heartbeat(lease: ModelReviewLease, leaseMs: number, profile: ConfiguredProcessor) {
    return this.queue.heartbeat(lease, leaseMs, profile);
  }
  storeReceipt(lease: ModelReviewLease, receipt: ModelReviewReceipt) {
    return this.queue.storeReceipt(lease, receipt);
  }
  parkResponse(lease: ModelReviewLease) {
    return this.queue.parkResponse(lease);
  }
  fail(
    lease: ModelReviewLease,
    code: ModelReviewFailureCode,
    metadata?: ModelReviewResponseMetadata,
  ) {
    return this.queue.fail(lease, code, metadata);
  }

  async claimValidation(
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
    const candidates = await this.pool.query<{
      id: string;
    }>(`SELECT j.id FROM workbench.model_review_runs j JOIN workbench.execution_runs r ON r.id=j.id JOIN workbench.model_invocations i ON i.run_id=j.id
      WHERE j.workflow_version=2 AND j.active AND i.snapshot->>'state'='response-recorded' AND (r.snapshot->>'status'='queued' OR (r.snapshot->>'status'='running' AND (r.snapshot->'lease'->>'expiresAtMs')::bigint<=floor(extract(epoch FROM clock_timestamp())*1000))) ORDER BY j.created_at,j.id LIMIT 20`);
    for (const candidate of candidates.rows) {
      const lease = await transaction(this.pool, async (client) => {
        const target = await lookup(client, candidate.id);
        if (!target || target.workflow_version !== 2) return null;
        const profile = profiles.find((item) => item.id === target.profile_id);
        const access = await accessFor(client, target, profile);
        const row = await locked(client, target.id, true);
        if (!row || !row.active || row.invocation.state !== 'response-recorded') return null;
        const now = await databaseNow(client);
        if (row.run.lease && row.run.lease.expiresAtMs > now) return null;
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
        if (row.run.attempt >= 100) {
          await persist(
            client,
            row,
            exhaustRun(row.run, now, 100),
            row.invocation,
            'ATTEMPTS_EXHAUSTED',
            'assessment.failed',
          );
          return null;
        }
        const next = claimRun(row.run, workerId, now, leaseMs, 100);
        await persist(client, row, next, row.invocation, null, 'assessment.validation-claimed');
        await client.query(
          'UPDATE workbench.model_review_runs SET validation_fence=$2 WHERE id=$1',
          [row.id, next.fence],
        );
        return Object.freeze({
          runId: row.id,
          workerId,
          fence: next.fence,
          profileId: row.profile_id,
          configurationSha256: row.configuration_sha256,
          hasReceipt: true,
        });
      });
      if (lease) return lease;
    }
    return null;
  }

  private async validationInput(
    client: PoolClient,
    row: ModelReviewRow,
    access: AuthorizedProcessingReview,
  ): Promise<AssessmentValidationInput> {
    const manifest = canonicalManifest(row, access);
    if (
      row.workflow_version !== 2 ||
      row.invocation.state !== 'response-recorded' ||
      !row.invocation.receipt
    )
      throw new ModelReviewExecutionError('RUN_CONFLICT');
    const saved = await client.query<{
      context: AssessmentContext;
      context_sha256: string;
      request_sha256: string;
      adapter_version: string;
      requested_model: string;
      response_bytes: Buffer;
      metadata: unknown;
      response_sha256: string;
    }>(
      `SELECT c.context,c.context_sha256,c.request_sha256,c.adapter_version,c.requested_model,r.response_bytes,r.metadata,r.response_sha256
      FROM workbench.assessment_contexts c JOIN workbench.model_invocation_receipts r ON r.invocation_id=$2 WHERE c.run_id=$1`,
      [row.id, row.invocation_id],
    );
    const record = saved.rows[0];
    if (!record) throw new ModelReviewExecutionError('RUN_CONFLICT');
    const context = createAssessmentContext(manifest, access.inputs, sha256);
    if (
      json(context) !== json(record.context) ||
      context.contextSha256 !== record.context_sha256 ||
      record.request_sha256 !== row.invocation.requestSha256 ||
      sha256(record.response_bytes) !== record.response_sha256 ||
      record.response_sha256 !== row.invocation.receipt.responseSha256 ||
      json(record.metadata) !== json(row.invocation.receipt)
    )
      throw new ModelReviewExecutionError('RUN_CONFLICT');
    return {
      manifest,
      context,
      sources: access.inputs,
      invocationId: row.invocation_id,
      requestSha256: record.request_sha256,
      adapterVersion: record.adapter_version,
      requestedModel: record.requested_model,
      receipt: { bytes: Buffer.from(record.response_bytes), metadata: row.invocation.receipt },
    };
  }
  async loadValidation(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
  ): Promise<AssessmentValidationInput | null> {
    return transaction(this.pool, async (client) => {
      const context = await this.queue.workerContext(client, lease, profile);
      if (!context || Number(context.row.validation_fence) !== lease.fence) return null;
      return this.validationInput(client, context.row, context.access);
    });
  }

  async publish(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
    draft: AssessmentDraft,
  ): Promise<AssessmentResult | null> {
    let accepted: string;
    try {
      accepted = json(draftValue(draft));
    } catch {
      throw new AssessmentValidationError('INVALID_ASSESSMENT');
    }
    if (Buffer.byteLength(accepted, 'utf8') > 524288)
      throw new AssessmentValidationError('INVALID_ASSESSMENT');
    return transaction(this.pool, async (client) => {
      const target = await lookup(client, lease.runId);
      if (!target || target.workflow_version !== 2) return null;
      const access = await accessFor(client, target, profile);
      const row = await locked(client, target.id);
      if (!row) return null;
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
      const input = await this.validationInput(client, row, access);
      const decoded = this.options.decodeReceipt(input);
      let authoritative: string;
      try {
        authoritative = json(draftValue(decoded));
      } catch {
        throw new AssessmentValidationError('INVALID_ASSESSMENT');
      }
      if (authoritative !== accepted) throw new ModelReviewExecutionError('RUN_CONFLICT');
      const argumentsSha256 = sha256(
        Buffer.from(
          json({
            runId: row.id,
            manifestSha256: input.manifest.manifestSha256,
            contextSha256: input.context.contextSha256,
            responseSha256: input.receipt.metadata.responseSha256,
            draft: draftValue(decoded),
          }),
        ),
      );
      const publication = await client.query<{ result_id: string; arguments_sha256: string }>(
        'SELECT result_id,arguments_sha256 FROM workbench.assessment_publications WHERE run_id=$1',
        [row.id],
      );
      if (row.run.status === 'completed') {
        const previous = publication.rows[0];
        if (!previous || previous.arguments_sha256 !== argumentsSha256)
          throw new ModelReviewExecutionError('RUN_CONFLICT');
        const result = await client.query<ResultRow>(
          'SELECT * FROM workbench.assessment_results WHERE id=$1 AND run_id=$2',
          [previous.result_id, row.id],
        );
        if (!result.rows[0]) throw new ModelReviewExecutionError('RUN_CONFLICT');
        return readResult(result.rows[0]);
      }
      let now = await databaseNow(client);
      if (!validLease(row, lease, now) || Number(row.validation_fence) !== lease.fence) return null;
      const resultId = randomUUID(),
        createdAt = new Date(now).toISOString();
      const built = createAssessmentResult(
        input.manifest,
        input.context,
        input.sources,
        decoded.output,
        {
          id: resultId,
          invocationId: input.invocationId,
          responseSha256: input.receipt.metadata.responseSha256,
          createdAt,
          processor: {
            profileId: row.profile_id,
            configurationSha256: row.configuration_sha256,
            adapterVersion: input.adapterVersion,
            requestedModel: input.requestedModel,
            returnedModel: decoded.returnedModel,
          },
          providerResponseId: decoded.providerResponseId,
          ...(input.receipt.metadata.providerRequestId === undefined
            ? {}
            : { providerRequestId: input.receipt.metadata.providerRequestId }),
          ...(decoded.usage === undefined ? {} : { usage: decoded.usage }),
          newSpanId: randomUUID,
        },
        sha256,
      );
      now = await databaseNow(client);
      if (!validLease(row, lease, now)) return null;
      for (const span of built.spans) {
        const source = input.sources.find(
          (item) =>
            item.document.id === span.documentVersionId &&
            item.extraction.id === span.extractionVersionId,
        );
        if (!source) throw new ModelReviewExecutionError('RUN_CONFLICT');
        resolveEvidence(
          { documentVersion: source.document, extractionVersion: source.extraction, span },
          sha256,
        );
        await client.query(
          'INSERT INTO workbench.evidence_spans(id,document_version_id,extraction_version_id,metadata) VALUES($1,$2,$3,$4::jsonb)',
          [span.id, span.documentVersionId, span.extractionVersionId, JSON.stringify(span)],
        );
      }
      const result = built.result;
      await client.query(
        `INSERT INTO workbench.assessment_results(id,run_id,invocation_id,response_receipt_id,response_sha256,context_sha256,manifest_sha256,firm_id,matter_id,review_id,input_set_sha256,content_sha256,metadata,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14)`,
        [
          result.id,
          row.id,
          row.invocation_id,
          input.receipt.metadata.id,
          result.responseSha256,
          result.contextSha256,
          result.manifestSha256,
          row.firm_id,
          row.matter_id,
          row.review_id,
          input.manifest.inputSetSha256,
          result.contentSha256,
          JSON.stringify(result),
          createdAt,
        ],
      );
      for (const span of built.spans)
        await client.query(
          'INSERT INTO workbench.assessment_result_spans(result_id,span_id) VALUES($1,$2)',
          [result.id, span.id],
        );
      const commit = {
        idempotencyKey: `assessment-publication-v1:${row.id}`,
        argumentsSha256,
        artifactVersionId: result.id,
      };
      await client.query(
        'INSERT INTO workbench.assessment_publications(run_id,result_id,idempotency_key,arguments_sha256,metadata) VALUES($1,$2,$3,$4,$5::jsonb)',
        [row.id, result.id, commit.idempotencyKey, argumentsSha256, JSON.stringify(commit)],
      );
      now = await databaseNow(client);
      if (!validLease(row, lease, now)) throw new ModelReviewExecutionError('RUN_CONFLICT');
      await persist(
        client,
        row,
        completeRun(row.run, lease.workerId, lease.fence, now, commit),
        row.invocation,
        null,
        'assessment.published',
      );
      if (!validLease(row, lease, await databaseNow(client)))
        throw new ModelReviewExecutionError('RUN_CONFLICT');
      return result;
    });
  }

  async failValidation(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
    code: AssessmentFailureCode,
  ): Promise<boolean> {
    if (!failureCodes.has(code)) throw new ModelReviewExecutionError('INVALID_INPUT');
    return transaction(this.pool, async (client) => {
      const context = await this.queue.workerContext(client, lease, profile);
      if (
        !context ||
        context.row.invocation.state !== 'response-recorded' ||
        Number(context.row.validation_fence) !== lease.fence
      )
        return false;
      await persist(
        client,
        context.row,
        failRun(context.row.run, lease.workerId, lease.fence, context.now, false, 100),
        context.row.invocation,
        code,
        'assessment.failed',
      );
      return true;
    });
  }

  async getResult(
    actor: string,
    matter: string,
    review: string,
    resultId: string,
  ): Promise<AssessmentResult | null> {
    if (![actor, matter, review, resultId].every((value) => uuid.test(value))) return null;
    return transaction(this.pool, async (client) => {
      const access = await loadAuthorizedReviewInTransaction(
        client,
        actor.toLowerCase(),
        matter.toLowerCase(),
        review.toLowerCase(),
      );
      if (!access) return null;
      const result = await client.query<ResultRow>(
        'SELECT * FROM workbench.assessment_results WHERE id=$1 AND review_id=$2 AND matter_id=$3 AND firm_id=$4',
        [resultId, review, matter, access.firmId],
      );
      return result.rows[0] ? readResult(result.rows[0]) : null;
    });
  }

  async promote(
    actor: string,
    matter: string,
    review: string,
    resultId: string,
    criterionId: string,
    input: PromoteAssessmentInput,
  ): Promise<AssessmentPromotionReceipt | null> {
    if (![actor, matter, review, resultId].every((value) => uuid.test(value))) return null;
    assertContract('promote-assessment-input', input);
    const request = structuredClone(input);
    if (request.criterionId !== criterionId) throw new ModelReviewExecutionError('INVALID_INPUT');
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    review = review.toLowerCase();
    resultId = resultId.toLowerCase();
    const argumentsSha256 = sha256(
      Buffer.from(
        json({
          resultId,
          criterionId,
          title: request.title,
          details: request.details,
          expectedReviewRevision: request.expectedReviewRevision,
        }),
      ),
    );
    try {
      return await transaction(this.pool, async (client) => {
        const access = await loadAuthorizedReviewInTransaction(client, actor, matter, review);
        if (!access) return null;
        const current = await authorizedCase(client, actor, matter, review, true);
        if (!current) return null;
        const previous = await client.query<{
          metadata: unknown;
          arguments_sha256: string;
          result_id: string;
          criterion_id: string;
        }>(
          'SELECT metadata,arguments_sha256,result_id,criterion_id FROM workbench.assessment_promotions WHERE firm_id=$1 AND principal_id=$2 AND operation_key=$3',
          [access.firmId, actor, request.idempotencyKey],
        );
        if (previous.rows[0]) {
          if (
            previous.rows[0].arguments_sha256 !== argumentsSha256 ||
            previous.rows[0].result_id !== resultId ||
            previous.rows[0].criterion_id !== criterionId
          )
            throw new ModelReviewExecutionError('RUN_CONFLICT');
          const provenance = previous.rows[0].metadata;
          assertContract('assessment-promotion', provenance);
          return { review: await detail(client, current), provenance };
        }
        const stored = await client.query<ResultRow>(
          'SELECT * FROM workbench.assessment_results WHERE id=$1 AND review_id=$2 AND matter_id=$3 AND firm_id=$4',
          [resultId, review, matter, access.firmId],
        );
        if (!stored.rows[0]) return null;
        const result = readResult(stored.rows[0]);
        const suggestion = result.assessments.find((item) => item.criterionId === criterionId);
        if (!suggestion) return null;
        if (!canPromoteAssessmentRow(suggestion))
          throw new ModelReviewExecutionError('INVALID_INPUT');
        if (
          (
            await client.query(
              'SELECT 1 FROM workbench.assessment_promotions WHERE result_id=$1 AND criterion_id=$2',
              [resultId, criterionId],
            )
          ).rowCount
        )
          throw new ModelReviewExecutionError('RUN_CONFLICT');
        const changed = await addReviewFindingInTransaction(client, actor, matter, review, {
          title: request.title,
          details: request.details,
          spanIds: [...suggestion.spanIds],
          expectedRevision: request.expectedReviewRevision,
        });
        if (!changed) return null;
        // detail() orders immutable findings by their committed case revision.
        const appended = changed.findings.at(-1);
        if (
          !appended ||
          appended.createdBy !== actor ||
          appended.title !== request.title.trim() ||
          appended.details !== request.details
        )
          throw new ModelReviewExecutionError('RUN_CONFLICT');
        const provenance = {
          id: randomUUID(),
          resultId,
          criterionId,
          findingId: appended.id,
          createdBy: actor,
          createdAt: appended.createdAt,
        };
        assertContract('assessment-promotion', provenance);
        await client.query(
          `INSERT INTO workbench.assessment_promotions(id,firm_id,review_id,result_id,criterion_id,finding_id,principal_id,operation_key,arguments_sha256,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
          [
            provenance.id,
            access.firmId,
            review,
            resultId,
            criterionId,
            appended.id,
            actor,
            request.idempotencyKey,
            argumentsSha256,
            JSON.stringify(provenance),
          ],
        );
        await client.query(
          'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
          [
            randomUUID(),
            'assessment.promoted',
            resultId,
            JSON.stringify({
              resultId,
              criterionId,
              findingId: appended.id,
              reviewId: review,
              matterId: matter,
            }),
          ],
        );
        return { review: changed, provenance };
      });
    } catch (error) {
      if (error instanceof RepositoryConflict) throw new ModelReviewExecutionError('RUN_CONFLICT');
      throw error;
    }
  }
}
