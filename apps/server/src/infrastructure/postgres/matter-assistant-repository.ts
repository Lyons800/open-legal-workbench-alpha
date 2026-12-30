import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type CreateMatterAssistantInput,
  type CreateMatterNoteInput,
  type CreateMatterEvidenceNoteInput,
  type ReviseMatterNoteInput,
  type ReviewInputDocument,
  type MatterAssistantRunStatus,
  type MatterRetrievalPlan,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import {
  MatterAssistantError,
  type MatterAssistantStore,
  type MatterAssistantWorkerStore,
  type MatterAssistantPlanner,
  type PreparedMatterAssistant,
  type MatterAssistantReceiptDecoder,
  type MatterAssistantDraft,
} from '../../application/matter-assistantports.js';
import type {
  ModelReviewLease,
  ModelReviewReceipt,
  ModelReviewResponseMetadata,
} from '../../application/model-reviewports.js';
import {
  claimRun,
  cancelRun,
  failRun,
  completeRun,
  heartbeatRun,
  checkpointRun,
  exhaustRun,
  type Run,
} from '../../modules/execution/domain.js';
import { normalizeModelResponseMetadata } from '../../modules/model-review/index.js';
import { canonicalReviewTableJson } from '../../modules/review-tables/index.js';
import {
  createMatterAssistantManifest,
  createMatterAssistantRequest,
  createMatterAssistantResult,
  createMatterAssistantContext,
  createMatterConversationContext,
  createMatterConversationResult,
  sameMatterAssistantValue,
  type MatterAssistantResultAuthor,
  normalizeCreateMatterAssistantInput,
} from '../../modules/matter-assistant/index.js';
import { transaction } from './repository.js';
import { databaseNow, persistRunTransition } from './execution-repository.js';
import { validIds, requestHash, sha256 } from './review-table-records.js';
import {
  authorizedSelectedAssistantSources,
  authorizedHumanNoteSources,
  authorizedRetrievedMatterSources,
  authorizedAssistantManifest,
  validLease,
  status,
  joined,
  rowColumns,
  type MatterAssistantRow,
  type AuthorizedMatterAssistant,
} from './matter-assistant-records.js';
import { matterAuthority } from './review-table-records.js';
import { MatterNotesRepository } from './matter-notes.js';
import { insertMatterAssistantRun } from './matter-assistant-admission.js';
import { authorizeConversationManifest } from './matter-conversation-records.js';
import { authorizeRetrievalScope, authorizeRetrievalScopes } from './matter-retrieval-records.js';
const same = (a: unknown, b: unknown) =>
  canonicalReviewTableJson(a) === canonicalReviewTableJson(b);
const profileMatches = (row: MatterAssistantRow, p: ConfiguredProcessor) =>
  row.profile_id === p.id && row.configuration_sha256 === p.configurationSha256;
const failure = (code: MatterAssistantError['code']): never => {
  throw new MatterAssistantError(code);
};
const normalize = (...ids: string[]) => ids.map((v) => v.toLowerCase());
const enqueueHash = (
  matter: string,
  input: CreateMatterAssistantInput,
  retrieval?: MatterRetrievalPlan,
) =>
  requestHash({
    kind: 'matter-assistant-enqueue',
    matter,
    ...input,
    ...(retrieval
      ? { retrievalPlanId: retrieval.id, retrievalPlanSha256: retrieval.planSha256 }
      : {}),
  });

export class MatterAssistantRepository implements MatterAssistantStore, MatterAssistantWorkerStore {
  constructor(
    private readonly pool: Pool,
    private readonly options: {
      readonly planDispatch: MatterAssistantPlanner;
      readonly decodeReceipt: MatterAssistantReceiptDecoder;
    },
  ) {}
  private manifestAccess(
    c: PoolClient,
    actor: string,
    matter: string,
    manifest: PreparedMatterAssistant['manifest'],
    profile?: ConfiguredProcessor,
    materialize = true,
  ): Promise<AuthorizedMatterAssistant | null> {
    return manifest.conversation
      ? authorizeConversationManifest(c, actor, matter, manifest, profile, materialize)
      : authorizedAssistantManifest(c, actor, matter, manifest, profile);
  }
  private async row(c: PoolClient, id: string, lock = false): Promise<MatterAssistantRow | null> {
    const r = await c.query<MatterAssistantRow>(
      `SELECT ${rowColumns} ${joined} WHERE j.id=$1${lock ? ' FOR UPDATE OF j,e' : ''}`,
      [id],
    );
    return r.rows[0] ?? null;
  }
  private async workerRow(
    c: PoolClient,
    id: string,
    profile?: ConfiguredProcessor,
  ): Promise<MatterAssistantRow | null> {
    const found = await this.row(c, id);
    if (
      !found ||
      !(await this.manifestAccess(
        c,
        found.subject_id,
        found.matter_id,
        found.manifest,
        profile,
        false,
      ))
    )
      return null;
    return this.row(c, id, true);
  }
  private async event(
    c: PoolClient,
    row: Pick<MatterAssistantRow, 'id' | 'subject_id' | 'matter_id'>,
    type: string,
    extra: Record<string, unknown> = {},
  ) {
    await c.query(
      'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
      [
        randomUUID(),
        type,
        row.id,
        JSON.stringify({
          runId: row.id,
          principalId: row.subject_id,
          matterId: row.matter_id,
          ...extra,
        }),
      ],
    );
  }
  private async persist(
    c: PoolClient,
    row: MatterAssistantRow,
    next: Run,
    phase = row.phase,
    error: MatterAssistantRunStatus['errorCode'] | null = null,
  ) {
    await persistRunTransition(c, row.run, next);
    const active = next.status === 'queued' || next.status === 'running';
    await c.query(
      'UPDATE workbench.matter_assistant_runs SET active=$2,phase=$3,error_code=$4,updated_at=clock_timestamp() WHERE id=$1',
      [row.id, active, phase, error],
    );
    row.run = next;
    row.phase = phase;
    row.error_code = error;
    row.active = active;
    const r = await c.query<{ updated_at: Date }>(
      'SELECT updated_at FROM workbench.matter_assistant_runs WHERE id=$1',
      [row.id],
    );
    row.updated_at = r.rows[0]!.updated_at;
  }
  private async authorized(
    c: PoolClient,
    actor: string,
    matter: string,
    run: string,
    retrieved = false,
  ) {
    // Coordinates and immutable bindings are not disclosed until every contributing source is authorized.
    const row = await this.row(c, run);
    if (
      !row ||
      row.matter_id !== matter ||
      row.manifest.conversation ||
      Boolean(row.manifest.retrieval) !== retrieved
    )
      return null;
    const scope = row.manifest.retrieval
      ? await authorizeRetrievalScope(c, actor, matter, row.manifest.retrieval)
      : null;
    const access = row.manifest.retrieval
      ? scope
        ? { ...scope, sources: [] }
        : null
      : await authorizedSelectedAssistantSources(c, actor, matter, row.manifest.sources);
    return access && access.firmId === row.firm_id ? { row, access } : null;
  }
  async preflight(
    actor: string,
    matter: string,
    refs: readonly ReviewInputDocument[],
    profiles: readonly ConfiguredProcessor[],
    retrieval?: MatterRetrievalPlan,
  ) {
    if (!validIds(actor, matter)) return null;
    return transaction(this.pool, async (c) => {
      const authorize = (profile?: ConfiguredProcessor) =>
        retrieval
          ? authorizedRetrievedMatterSources(c, actor, matter, refs, retrieval, profile)
          : authorizedSelectedAssistantSources(c, actor, matter, refs, profile, 'refuse');
      const base = await authorize(profiles[0]);
      if (!base) return null;
      const processing = [];
      for (const profile of profiles) {
        const access = await authorize(profile);
        if (!access) return null;
        processing.push({
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
          allowed: access.processingAllowed && Boolean(profile.reviewBudget),
        });
      }
      return { processing };
    });
  }
  async replaySubmit(
    actor: string,
    matter: string,
    raw: CreateMatterAssistantInput,
    retrieval?: MatterRetrievalPlan,
  ) {
    const input = normalizeCreateMatterAssistantInput(raw);
    if (!validIds(actor, matter)) return null;
    [actor, matter] = normalize(actor, matter) as [string, string];
    return transaction(this.pool, async (c) => {
      const access = retrieval
        ? await authorizedRetrievedMatterSources(c, actor, matter, input.sources, retrieval)
        : await authorizedSelectedAssistantSources(
            c,
            actor,
            matter,
            input.sources,
            undefined,
            'refuse',
          );
      if (!access) return null;
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('matter-assistant-operation:'||$1::text||':'||$2::text,0))",
        [actor, input.operationId],
      );
      const prior = await c.query<{ run_id: string; request_sha256: string; kind: string }>(
        'SELECT run_id,request_sha256,kind FROM workbench.matter_assistant_operations WHERE actor_id=$1 AND operation_id=$2',
        [actor, input.operationId],
      );
      const receipt = prior.rows[0];
      if (!receipt) return { run: null, replay: false };
      const priorRun = await this.row(c, receipt.run_id);
      if (
        !priorRun ||
        priorRun.manifest.conversation ||
        Boolean(priorRun.manifest.retrieval) !== Boolean(retrieval)
      )
        return null;
      if (
        receipt.kind !== 'enqueue' ||
        receipt.request_sha256 !== enqueueHash(matter, input, retrieval) ||
        receipt.run_id !== input.runId
      )
        return failure('RUN_CONFLICT');
      const found = await this.authorized(c, actor, matter, input.runId, Boolean(retrieval));
      if (!found || found.row.subject_id !== actor) return failure('RUN_CONFLICT');
      return { run: status(found.row), replay: true };
    });
  }
  async submit(
    actor: string,
    matter: string,
    raw: CreateMatterAssistantInput,
    profile: ConfiguredProcessor,
    retrieval?: MatterRetrievalPlan,
  ) {
    const input = normalizeCreateMatterAssistantInput(raw);
    if (!validIds(actor, matter)) return null;
    [actor, matter] = normalize(actor, matter) as [string, string];
    return transaction(this.pool, async (c) => {
      const access = retrieval
        ? await authorizedRetrievedMatterSources(
            c,
            actor,
            matter,
            input.sources,
            retrieval,
            profile,
          )
        : await authorizedSelectedAssistantSources(
            c,
            actor,
            matter,
            input.sources,
            profile,
            'refuse',
          );
      if (!access) return null;
      if (!access.processingAllowed || access.policyRevision === null)
        return failure('PROCESSING_DENIED');
      if (
        profile.id !== input.profileId ||
        profile.configurationSha256 !== input.configurationSha256 ||
        !profile.reviewBudget
      )
        return failure('PROCESSOR_UNAVAILABLE');
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('matter-assistant-operation:'||$1::text||':'||$2::text,0))",
        [actor, input.operationId],
      );
      const hash = enqueueHash(matter, input, retrieval);
      const prior = await c.query<{ run_id: string; request_sha256: string; kind: string }>(
        'SELECT run_id,request_sha256,kind FROM workbench.matter_assistant_operations WHERE actor_id=$1 AND operation_id=$2',
        [actor, input.operationId],
      );
      if (prior.rows[0]) {
        const priorRun = await this.row(c, prior.rows[0].run_id);
        if (
          !priorRun ||
          priorRun.manifest.conversation ||
          Boolean(priorRun.manifest.retrieval) !== Boolean(retrieval)
        )
          return null;
        if (
          prior.rows[0].kind !== 'enqueue' ||
          prior.rows[0].request_sha256 !== hash ||
          prior.rows[0].run_id !== input.runId
        )
          return failure('RUN_CONFLICT');
        const row = await this.row(c, input.runId);
        if (!row) return failure('RUN_CONFLICT');
        return { run: status(row), replay: true };
      }
      if (await this.row(c, input.runId)) return failure('RUN_CONFLICT');
      const plan = this.options.planDispatch({
        runId: input.runId,
        firmId: access.firmId,
        matterId: matter,
        principalId: actor,
        question: input.question,
        refs: input.sources,
        policyRevision: access.policyRevision,
        profile,
        sources: access.sources,
        ...(retrieval ? { retrieval } : {}),
      });
      const reconstructed = createMatterAssistantManifest(
        {
          id: input.runId,
          firmId: access.firmId,
          matterId: matter,
          principalId: actor,
          question: input.question,
          sources: input.sources,
          policyRevision: access.policyRevision,
          processor: { profileId: profile.id, configurationSha256: profile.configurationSha256 },
          budget: profile.reviewBudget,
          ...(retrieval ? { retrieval } : {}),
        },
        sha256,
      );
      if (!sameMatterAssistantValue(reconstructed, plan.manifest))
        return failure('PROCESSOR_UNAVAILABLE');
      const expected = createMatterAssistantRequest(plan.manifest, access.sources, sha256);
      if (
        sha256(Buffer.from(plan.body)) !== plan.requestSha256 ||
        expected.context.contextSha256 !== plan.contextSha256
      )
        return failure('PROCESSOR_UNAVAILABLE');
      if (
        expected.inputBytes > profile.limits.maxInputBytes ||
        Buffer.byteLength(plan.body) > 131072
      )
        return failure('INPUT_LIMIT');
      const row = await insertMatterAssistantRun(c, {
        actor,
        matter,
        operationId: input.operationId,
        requestSha256: hash,
        profile,
        prepared: plan,
      });
      return { run: status(row), replay: false };
    });
  }
  async list(actor: string, matter: string, retrieved = false) {
    if (!validIds(actor, matter)) return null;
    return transaction(this.pool, async (c) => {
      if (!(await matterAuthority(c, actor, matter))) return null;
      const rows = await c.query<MatterAssistantRow>(
        `SELECT ${rowColumns} ${joined} WHERE j.matter_id=$1 AND NOT (j.manifest ? 'conversation') AND (j.manifest ? 'retrieval')=$2 ORDER BY j.created_at DESC,j.id DESC LIMIT 100`,
        [matter, retrieved],
      );
      const result = [];
      for (const row of rows.rows) {
        if (await this.authorized(c, actor, matter, row.id, retrieved)) result.push(status(row));
      }
      return result;
    });
  }
  async listRetrieved(actor: string, matter: string) {
    if (!validIds(actor, matter)) return null;
    return transaction(this.pool, async (c) => {
      await c.query("SET LOCAL statement_timeout='5000ms'");
      await c.query("SET LOCAL lock_timeout='500ms'");
      const rows = await c.query<MatterAssistantRow>(
        `SELECT ${rowColumns} ${joined} WHERE j.matter_id=$1 AND j.manifest ? 'retrieval' ORDER BY j.created_at DESC,j.id DESC LIMIT 100`,
        [matter],
      );
      const allowed = await authorizeRetrievalScopes(
        c,
        actor,
        matter,
        rows.rows.map((row) => row.manifest.retrieval!),
      );
      if (!allowed) return null;
      return rows.rows
        .filter((row) => allowed.has(row.manifest.retrieval!.id))
        .map((row) => ({
          run: status(row),
          plan: {
            id: row.manifest.retrieval!.id,
            planSha256: row.manifest.retrieval!.planSha256,
            scopeCount: row.manifest.retrieval!.scope.length,
            passageCount: row.manifest.retrieval!.passages.length,
          },
        }));
    });
  }
  async get(actor: string, matter: string, run: string, retrieved = false) {
    if (!validIds(actor, matter, run)) return null;
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, run, retrieved);
      return found ? status(found.row) : null;
    });
  }
  async getRetrievalPlan(actor: string, matter: string, run: string) {
    if (!validIds(actor, matter, run)) return null;
    return transaction(
      this.pool,
      async (c) =>
        (await this.authorized(c, actor, matter, run, true))?.row.manifest.retrieval ?? null,
    );
  }
  async cancel(actor: string, matter: string, run: string, operationId: string, retrieved = false) {
    if (!validIds(actor, matter, run, operationId)) return null;
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, run, retrieved);
      if (!found || found.row.subject_id !== actor) return null;
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('matter-assistant-operation:'||$1::text||':'||$2::text,0))",
        [actor, operationId],
      );
      const hash = requestHash({ kind: 'matter-assistant-cancel', matter, run }),
        prior = await c.query<{ request_sha256: string }>(
          'SELECT request_sha256 FROM workbench.matter_assistant_operations WHERE actor_id=$1 AND operation_id=$2',
          [actor, operationId],
        );
      if (prior.rows[0]) {
        if (prior.rows[0].request_sha256 !== hash) return failure('RUN_CONFLICT');
        return { run: status((await this.row(c, run))!), replay: true };
      }
      const row = (await this.row(c, run, true))!;
      if (row.run.status === 'completed' || row.run.status === 'failed')
        return failure('RUN_CONFLICT');
      await this.persist(c, row, cancelRun(row.run));
      await c.query(
        "INSERT INTO workbench.matter_assistant_operations(actor_id,operation_id,run_id,kind,request_sha256) VALUES($1,$2,$3,'cancel',$4)",
        [actor, operationId, run, hash],
      );
      await this.event(c, row, 'matter-assistant-cancelled', { operationId });
      return { run: status(row), replay: false };
    });
  }
  async getResult(actor: string, matter: string, run: string, retrieved = false) {
    if (!validIds(actor, matter, run)) return null;
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, run, retrieved);
      if (!found || found.row.run.status !== 'completed') return null;
      const r = await c.query<{ metadata: unknown }>(
        'SELECT metadata FROM workbench.matter_assistant_results WHERE run_id=$1',
        [run],
      );
      const result = r.rows[0]?.metadata;
      assertContract('matter-assistant-result', result);
      return result;
    });
  }
  private notes() {
    return new MatterNotesRepository(this.pool);
  }
  preflightNoteEvidence(actor: string, matter: string, evidenceIds: readonly string[]) {
    return this.notes().preflightEvidence(actor, matter, evidenceIds);
  }
  createEvidenceNote(actor: string, matter: string, input: CreateMatterEvidenceNoteInput) {
    return this.notes().createEvidence(actor, matter, input);
  }
  listNotesV2(actor: string, matter: string) {
    return this.notes().listV2(actor, matter);
  }
  getNoteV2(actor: string, matter: string, note: string) {
    return this.notes().getV2(actor, matter, note);
  }
  reviseNoteV2(actor: string, matter: string, note: string, input: ReviseMatterNoteInput) {
    return this.notes().reviseV2(actor, matter, note, input);
  }
  noteSourceV2(actor: string, matter: string, note: string, document: string) {
    return this.notes().sourceV2(actor, matter, note, document);
  }
  createNote(actor: string, matter: string, input: CreateMatterNoteInput) {
    return this.notes().create(actor, matter, input);
  }
  reviseNote(actor: string, matter: string, note: string, input: ReviseMatterNoteInput) {
    return this.notes().revise(actor, matter, note, input);
  }
  listNotes(actor: string, matter: string) {
    return this.notes().list(actor, matter);
  }
  getNote(actor: string, matter: string, note: string) {
    return this.notes().get(actor, matter, note);
  }
  async source(
    actor: string,
    matter: string,
    owner: string,
    document: string,
    note = false,
    retrieved = false,
  ) {
    if (!validIds(actor, matter, owner, document)) return null;
    if (note) return this.notes().source(actor, matter, owner, document);
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, owner, retrieved);
      if (!found) return null;
      const ref = found.row.manifest.sources.find(
        (source) => source.documentVersionId === document,
      );
      const selected =
        retrieved && ref ? await authorizedHumanNoteSources(c, actor, matter, [ref]) : found.access;
      const source = selected?.sources.find((s) => s.document.id === document);
      return source
        ? {
            matterId: matter,
            ownerId: owner,
            sources: [...found.row.manifest.sources],
            ...source,
            warnings: [...source.warnings],
          }
        : null;
    });
  }
  private async workerAccess(
    c: PoolClient,
    row: MatterAssistantRow,
    profile: ConfiguredProcessor,
    materialize = false,
  ): Promise<AuthorizedMatterAssistant | null> {
    if (!profileMatches(row, profile) || !same(row.limits, profile.limits)) return null;
    const access = await this.manifestAccess(
      c,
      row.subject_id,
      row.matter_id,
      row.manifest,
      profile,
      materialize,
    );
    if (!access || !access.processingAllowed) return null;
    return access;
  }
  async claim(workerId: string, leaseMs: number, profiles: readonly ConfiguredProcessor[]) {
    return this.claimKind(workerId, leaseMs, profiles, false);
  }
  async claimConversation(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ) {
    return this.claimKind(workerId, leaseMs, profiles, false, undefined, true);
  }
  async claimConversationValidation(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ) {
    return this.claimKind(workerId, leaseMs, profiles, true, undefined, true);
  }
  async claimRetrieved(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ) {
    return this.claimKind(workerId, leaseMs, profiles, false, true);
  }
  async claimRetrievedValidation(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ) {
    return this.claimKind(workerId, leaseMs, profiles, true, true);
  }
  async claimValidation(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ) {
    return this.claimKind(workerId, leaseMs, profiles, true);
  }
  private async claimKind(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
    validation: boolean,
    retrievedOnly?: boolean,
    conversationOnly?: boolean,
  ): Promise<ModelReviewLease | null> {
    return transaction(this.pool, async (c) => {
      const candidates = await c.query<{ id: string }>(
        `SELECT j.id ${joined} WHERE j.active AND j.phase=$1 AND ($2::boolean IS NULL OR (j.manifest ? 'retrieval')=$2) AND ($3::boolean IS NULL OR (j.manifest ? 'conversation')=$3) AND (e.snapshot->>'status'='queued' OR (e.snapshot->>'status'='running' AND (e.snapshot->'lease'->>'expiresAtMs')::bigint <= floor(extract(epoch FROM clock_timestamp())*1000))) ORDER BY j.created_at,j.id LIMIT 100`,
        [
          validation ? 'response-recorded' : 'not-dispatched',
          retrievedOnly ?? null,
          conversationOnly ?? null,
        ],
      );
      // Expired dispatch intent without a durable receipt is unknown, never a second dispatch.
      if (!validation) {
        const unknown = await c.query<MatterAssistantRow>(
          `SELECT ${rowColumns} ${joined} WHERE j.active AND j.phase='dispatching' AND ($1::boolean IS NULL OR (j.manifest ? 'retrieval')=$1) AND ($2::boolean IS NULL OR (j.manifest ? 'conversation')=$2) AND (e.snapshot->'lease'->>'expiresAtMs')::bigint<=floor(extract(epoch FROM clock_timestamp())*1000) FOR UPDATE OF j,e SKIP LOCKED LIMIT 100`,
          [retrievedOnly ?? null, conversationOnly ?? null],
        );
        for (const row of unknown.rows) {
          const now = await databaseNow(c);
          await c.query(
            "INSERT INTO workbench.matter_assistant_uncertainties(run_id,metadata) VALUES($1,'{}'::jsonb)",
            [row.id],
          );
          if (row.run.attempt >= 100) {
            await this.persist(
              c,
              row,
              exhaustRun(row.run, now, 100),
              'unknown',
              'DISPATCH_OUTCOME_UNKNOWN',
            );
            await this.event(c, row, 'matter-assistant-unknown');
            continue;
          }
          const next = claimRun(row.run, workerId, now, leaseMs, 100);
          await this.persist(c, row, next);
          await this.persist(
            c,
            row,
            failRun(next, workerId, next.fence, await databaseNow(c), false, 100),
            'unknown',
            'DISPATCH_OUTCOME_UNKNOWN',
          );
          await this.event(c, row, 'matter-assistant-unknown');
        }
      }
      for (const candidate of candidates.rows) {
        const identity = await this.row(c, candidate.id);
        if (!identity) continue;
        const profile = profiles.find((p) => p.id === identity.profile_id);
        const current = await this.manifestAccess(
          c,
          identity.subject_id,
          identity.matter_id,
          identity.manifest,
          profile,
          false,
        );
        const access =
          profile && profileMatches(identity, profile)
            ? await this.workerAccess(c, identity, profile)
            : null;
        const r = await c.query<MatterAssistantRow>(
          `SELECT ${rowColumns} ${joined} WHERE j.id=$1 FOR UPDATE OF j,e SKIP LOCKED`,
          [candidate.id],
        );
        const row = r.rows[0];
        if (
          !row ||
          !row.active ||
          row.phase !== (validation ? 'response-recorded' : 'not-dispatched')
        )
          continue;
        const now = await databaseNow(c);
        if (row.run.lease && row.run.lease.expiresAtMs > now) continue;
        const maxAttempts = validation ? 100 : 3;
        if (row.run.attempt >= maxAttempts) {
          await this.persist(
            c,
            row,
            exhaustRun(row.run, now, maxAttempts),
            row.phase,
            'ATTEMPTS_EXHAUSTED',
          );
          await this.event(c, row, 'matter-assistant-failed');
          continue;
        }
        const next = claimRun(row.run, workerId, now, leaseMs, maxAttempts);
        if (!access) {
          await this.persist(c, row, next);
          await this.persist(
            c,
            row,
            failRun(next, workerId, next.fence, now, false, 100),
            row.phase,
            !current
              ? 'ACCESS_REVOKED'
              : !profile || !profileMatches(row, profile) || !same(row.limits, profile.limits)
                ? 'PROCESSOR_UNAVAILABLE'
                : !current.processingAllowed
                  ? 'PROCESSING_DENIED'
                  : 'PROCESSING_DENIED',
          );
          await this.event(c, row, 'matter-assistant-failed');
          continue;
        }
        await this.persist(c, row, next);
        return {
          runId: row.id,
          workerId,
          fence: next.fence,
          profileId: row.profile_id,
          configurationSha256: row.configuration_sha256,
          hasReceipt: validation,
        };
      }
      return null;
    });
  }
  private prepared(
    row: MatterAssistantRow,
    access: AuthorizedMatterAssistant,
    invocationId: string,
  ): PreparedMatterAssistant {
    return {
      manifest: row.manifest,
      invocationId,
      body: row.prepared_body,
      requestSha256: row.prepared_sha256,
      contextSha256: row.context_sha256,
      sources: access.sources,
      ...(access.conversationMaterials
        ? { conversationMaterials: access.conversationMaterials }
        : {}),
    };
  }
  async prepareDispatch(lease: ModelReviewLease, profile: ConfiguredProcessor) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId, profile);
      if (!row || !validLease(row, lease, await databaseNow(c)) || row.phase !== 'not-dispatched')
        return null;
      const access = await this.workerAccess(c, row, profile, true);
      if (!access) {
        await this.persist(
          c,
          row,
          failRun(row.run, lease.workerId, lease.fence, await databaseNow(c), false, 100),
          row.phase,
          'PROCESSING_DENIED',
        );
        return null;
      }
      const replanned = this.options.planDispatch({
        runId: row.id,
        firmId: row.firm_id,
        matterId: row.matter_id,
        principalId: row.subject_id,
        question: row.manifest.question,
        refs: row.manifest.sources,
        policyRevision: row.manifest.policyRevision,
        profile,
        sources: access.sources,
        ...(row.manifest.retrieval ? { retrieval: row.manifest.retrieval } : {}),
        ...(row.manifest.conversation
          ? {
              conversation: row.manifest.conversation,
              conversationMaterials: access.conversationMaterials,
            }
          : {}),
      });
      if (
        !same(replanned.manifest, row.manifest) ||
        replanned.body !== row.prepared_body ||
        replanned.requestSha256 !== row.prepared_sha256 ||
        replanned.contextSha256 !== row.context_sha256
      )
        return failure('PROCESSOR_UNAVAILABLE');
      const budget = row.manifest.budget;
      if (!profile.reviewBudget || !same(budget, profile.reviewBudget)) return null;
      await c.query(
        'INSERT INTO workbench.model_review_budget_guards(firm_id,profile_id,currency) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [row.firm_id, row.profile_id, budget.currency],
      );
      const guard = await c.query<{ currency: string }>(
        'SELECT currency FROM workbench.model_review_budget_guards WHERE firm_id=$1 AND profile_id=$2 FOR UPDATE',
        [row.firm_id, row.profile_id],
      );
      const held = await c.query<{ amount: string }>(
        `SELECT COALESCE(sum(amount_micros),0)::text AS amount FROM (SELECT amount_micros FROM workbench.model_review_budget_reservations WHERE firm_id=$1 AND profile_id=$2 UNION ALL SELECT amount_micros FROM workbench.table_assistance_budget_holds WHERE firm_id=$1 AND profile_id=$2 UNION ALL SELECT amount_micros FROM workbench.matter_assistant_budget_holds WHERE firm_id=$1 AND profile_id=$2) b`,
        [row.firm_id, row.profile_id],
      );
      const concurrent = await c.query<{ count: number }>(
        `SELECT ((SELECT count(*) FROM workbench.model_invocations WHERE firm_id=$1 AND profile_id=$2 AND snapshot->>'state'='dispatching')+(SELECT count(*) FROM workbench.table_assistance_runs WHERE firm_id=$1 AND profile_id=$2 AND phase='dispatching')+(SELECT count(*) FROM workbench.matter_assistant_runs WHERE firm_id=$1 AND profile_id=$2 AND phase='dispatching'))::integer AS count`,
        [row.firm_id, row.profile_id],
      );
      if (!validLease(row, lease, await databaseNow(c))) return null;
      if (
        guard.rows[0]?.currency !== budget.currency ||
        BigInt(held.rows[0]!.amount) + BigInt(budget.reservationMicros) >
          BigInt(budget.maxOutstandingMicros) ||
        concurrent.rows[0]!.count >= budget.maxConcurrentInvocations
      ) {
        await this.persist(
          c,
          row,
          failRun(row.run, lease.workerId, lease.fence, await databaseNow(c), false, 100),
          row.phase,
          'BUDGET_UNAVAILABLE',
        );
        return null;
      }
      const invocationId = randomUUID();
      await c.query(
        'INSERT INTO workbench.matter_assistant_dispatches(run_id,invocation_id,firm_id,profile_id,request_sha256,dispatched_at) VALUES($1,$2,$3,$4,$5,clock_timestamp())',
        [row.id, invocationId, row.firm_id, row.profile_id, row.prepared_sha256],
      );
      await c.query(
        'INSERT INTO workbench.matter_assistant_budget_holds(invocation_id,firm_id,profile_id,currency,amount_micros) VALUES($1,$2,$3,$4,$5)',
        [invocationId, row.firm_id, row.profile_id, budget.currency, budget.reservationMicros],
      );
      await this.persist(c, row, row.run, 'dispatching');
      await this.event(c, row, 'matter-assistant-dispatching');
      return this.prepared(row, access, invocationId);
    });
  }
  async heartbeat(lease: ModelReviewLease, leaseMs: number, profile: ConfiguredProcessor) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId, profile);
      if (
        !row ||
        !validLease(row, lease, await databaseNow(c)) ||
        !(await this.workerAccess(c, row, profile))
      )
        return false;
      await this.persist(
        c,
        row,
        heartbeatRun(row.run, lease.workerId, lease.fence, await databaseNow(c), leaseMs),
      );
      return true;
    });
  }
  async storeReceipt(lease: ModelReviewLease, receipt: ModelReviewReceipt) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId);
      if (!row || !validLease(row, lease, await databaseNow(c)) || row.phase !== 'dispatching')
        return false;
      if (
        receipt.bytes.byteLength < 1 ||
        receipt.bytes.byteLength > Math.min(262144, row.limits.maxResponseBytes)
      )
        return false;
      const metadata = {
        ...(receipt.httpStatus === undefined ? {} : { httpStatus: receipt.httpStatus }),
        ...(receipt.providerRequestId === undefined
          ? {}
          : { providerRequestId: receipt.providerRequestId }),
        ...(receipt.usage === undefined ? {} : { usage: receipt.usage }),
      };
      normalizeModelResponseMetadata(metadata);
      await c.query(
        'INSERT INTO workbench.matter_assistant_receipts(run_id,response_bytes,response_sha256,metadata) VALUES($1,$2,$3,$4::jsonb)',
        [row.id, Buffer.from(receipt.bytes), sha256(receipt.bytes), JSON.stringify(metadata)],
      );
      await this.persist(c, row, row.run, 'response-recorded');
      await this.event(c, row, 'matter-assistant-response-recorded');
      return true;
    });
  }
  async parkResponse(lease: ModelReviewLease) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId);
      if (
        !row ||
        !validLease(row, lease, await databaseNow(c)) ||
        row.phase !== 'response-recorded'
      )
        return false;
      await this.persist(
        c,
        row,
        checkpointRun(row.run, lease.workerId, lease.fence, await databaseNow(c)),
      );
      return true;
    });
  }
  async fail(
    lease: ModelReviewLease,
    code: NonNullable<MatterAssistantRunStatus['errorCode']>,
    metadata?: ModelReviewResponseMetadata,
  ) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId);
      if (!row || !validLease(row, lease, await databaseNow(c))) return false;
      const phase = row.phase === 'dispatching' ? 'unknown' : row.phase;
      if (phase === 'unknown')
        await c.query(
          'INSERT INTO workbench.matter_assistant_uncertainties(run_id,metadata) VALUES($1,$2::jsonb)',
          [row.id, JSON.stringify(normalizeModelResponseMetadata(metadata ?? {}))],
        );
      await this.persist(
        c,
        row,
        failRun(row.run, lease.workerId, lease.fence, await databaseNow(c), false, 100),
        phase,
        phase === 'unknown' ? 'DISPATCH_OUTCOME_UNKNOWN' : code,
      );
      await this.event(c, row, 'matter-assistant-failed');
      return true;
    });
  }
  async loadValidation(lease: ModelReviewLease, profile: ConfiguredProcessor) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId, profile);
      if (
        !row ||
        !validLease(row, lease, await databaseNow(c)) ||
        row.phase !== 'response-recorded'
      )
        return null;
      const access = await this.workerAccess(c, row, profile, true);
      if (!access) return null;
      const receipt = await c.query<{
        response_bytes: Buffer;
        metadata: ModelReviewResponseMetadata;
      }>(
        'SELECT response_bytes,metadata FROM workbench.matter_assistant_receipts WHERE run_id=$1',
        [row.id],
      );
      const dispatch = await c.query<{ invocation_id: string }>(
        'SELECT invocation_id FROM workbench.matter_assistant_dispatches WHERE run_id=$1',
        [row.id],
      );
      if (!receipt.rows[0] || !dispatch.rows[0]) return null;
      return {
        ...this.prepared(row, access, dispatch.rows[0].invocation_id),
        profile,
        receipt: { bytes: receipt.rows[0].response_bytes, ...receipt.rows[0].metadata },
      };
    });
  }
  async publish(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
    draft: MatterAssistantDraft,
  ) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId, profile);
      if (
        !row ||
        !validLease(row, lease, await databaseNow(c)) ||
        row.phase !== 'response-recorded'
      )
        return null;
      const access = await this.workerAccess(c, row, profile, true);
      if (!access) {
        await this.persist(
          c,
          row,
          failRun(row.run, lease.workerId, lease.fence, await databaseNow(c), false, 100),
          row.phase,
          'PROCESSING_DENIED',
        );
        return null;
      }
      const receipt = await c.query<{
        response_bytes: Buffer;
        response_sha256: string;
        metadata: ModelReviewResponseMetadata;
      }>(
        'SELECT response_bytes,response_sha256,metadata FROM workbench.matter_assistant_receipts WHERE run_id=$1',
        [row.id],
      );
      const dispatch = await c.query<{ invocation_id: string }>(
        'SELECT invocation_id FROM workbench.matter_assistant_dispatches WHERE run_id=$1',
        [row.id],
      );
      if (!receipt.rows[0] || !dispatch.rows[0]) return null;
      const input = {
        ...this.prepared(row, access, dispatch.rows[0].invocation_id),
        profile,
        receipt: { bytes: receipt.rows[0].response_bytes, ...receipt.rows[0].metadata },
      };
      // Decode the immutable bounded bytes again inside the publication transaction. A worker's
      // claimed interpretation cannot substitute a different value under the same byte digest.
      const decoded = this.options.decodeReceipt(input);
      if (!same(decoded, draft)) return failure('RUN_CONFLICT');
      const context = row.manifest.conversation
        ? createMatterConversationContext(row.manifest, access.conversationMaterials!, sha256)
        : createMatterAssistantContext(row.manifest, access.sources, sha256);
      const author: MatterAssistantResultAuthor = {
        id: randomUUID(),
        invocationId: dispatch.rows[0].invocation_id,
        responseSha256: receipt.rows[0].response_sha256,
        createdAt: new Date(await databaseNow(c)).toISOString(),
        processor: {
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
          adapterVersion: 'matter-responses-v1',
          requestedModel: profile.model,
          returnedModel: decoded.returnedModel,
        },
        providerResponseId: decoded.providerResponseId,
        ...(receipt.rows[0].metadata.providerRequestId === undefined
          ? {}
          : { providerRequestId: receipt.rows[0].metadata.providerRequestId }),
        ...(decoded.usage === undefined ? {} : { usage: decoded.usage }),
        newSpanId: randomUUID,
      };
      const result = row.manifest.conversation
        ? createMatterConversationResult(
            row.manifest,
            context,
            access.conversationMaterials!,
            decoded.output,
            author,
            sha256,
          )
        : createMatterAssistantResult(
            row.manifest,
            context,
            access.sources,
            decoded.output,
            author,
            sha256,
          );
      await c.query(
        'INSERT INTO workbench.matter_assistant_results(run_id,id,manifest_sha256,response_sha256,metadata) VALUES($1,$2,$3,$4,$5::jsonb)',
        [row.id, result.id, row.manifest_sha256, result.responseSha256, JSON.stringify(result)],
      );
      const next = completeRun(row.run, lease.workerId, lease.fence, await databaseNow(c), {
        idempotencyKey: row.id,
        argumentsSha256: result.contentSha256,
        artifactVersionId: result.id,
      });
      await this.persist(c, row, next, 'validated');
      await this.event(c, row, 'matter-assistant-completed', { resultId: result.id });
      return result;
    });
  }
}
