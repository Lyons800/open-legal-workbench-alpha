import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type CreateMatterConversationInput,
  type CreateMatterConversationPlanInput,
  type CreateMatterConversationTurnInput,
  type MatterConversation,
  type MatterConversationPlan,
  type MatterConversationTurn,
  type MatterConversationContextTurn,
  type ReviewInputDocument,
  type MatterConversationRunStatus,
  type MatterConversationResult,
} from '@open-legal-workbench/contracts';
import {
  MatterConversationError,
  type MatterConversationStore,
} from '../../application/matter-conversationports.js';
import {
  MatterAssistantError,
  type MatterAssistantPlanner,
  type MatterAssistantReceiptDecoder,
} from '../../application/matter-assistantports.js';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import {
  createMatterConversationPlan,
  createMatterAssistantManifest,
  createMatterConversationRequest,
  matterConversationContinuation,
  sameMatterAssistantValue,
} from '../../modules/matter-assistant/index.js';
import { cancelRun } from '../../modules/execution/domain.js';
import { transaction, RepositoryConflict } from './repository.js';
import { databaseNow, persistRunTransition } from './execution-repository.js';
import { matterAuthority, requestHash, sha256, validIds } from './review-table-records.js';
import {
  authorizeRetrievalDependencies,
  authorizeRetrievalDependencyGroups,
} from './matter-retrieval-records.js';
import { retrievalDependencies } from '../../modules/matter-assistant/index.js';
import { MatterRetrievalRepository } from './matter-retrieval-repository.js';
import { authorizedHumanNoteSources } from './matter-assistant-records.js';
import { insertMatterAssistantRun } from './matter-assistant-admission.js';
import {
  authorizeConversationManifest,
  conversationDependencies,
  conversationHistory,
  conversationRun,
  type ConversationRow,
} from './matter-conversation-records.js';

const conflict = (): never => {
  throw new MatterConversationError('CONVERSATION_CONFLICT');
};
const normalize = <T extends object>(raw: T): T =>
  Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [
      key,
      key.endsWith('Id') && typeof value === 'string' ? value.toLowerCase() : value,
    ]),
  ) as T;
type CurrentRow = ConversationRow & { plan: MatterConversationPlan | null };

export class MatterConversationRepository implements MatterConversationStore {
  constructor(
    private readonly pool: Pool,
    private readonly options: {
      readonly planDispatch: MatterAssistantPlanner;
      readonly decodeReceipt?: MatterAssistantReceiptDecoder;
    },
  ) {}
  private async threadLock(c: PoolClient, ids: readonly string[]) {
    await c.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('matter-conversation-thread:'||id::text,0)) FROM unnest($1::uuid[]) id ORDER BY id",
      [[...new Set(ids)].sort()],
    );
  }
  private async row(c: PoolClient, actor: string, matter: string, id: string) {
    const rows = await c.query<CurrentRow>(
      `SELECT n.*,p.metadata AS plan FROM workbench.matter_conversations n
       LEFT JOIN workbench.matter_conversation_turns t ON t.id=n.head_turn_id
       LEFT JOIN workbench.matter_conversation_plans p ON p.id=t.plan_id
       WHERE n.id=$1 AND n.matter_id=$2 AND n.subject_id=$3`,
      [id, matter, actor],
    );
    return rows.rows[0] ?? null;
  }
  private async authority(
    c: PoolClient,
    actor: string,
    matter: string,
    id: string,
    extra: readonly MatterConversationPlan[] = [],
    profile?: ConfiguredProcessor,
  ) {
    await this.threadLock(c, [id]);
    const row = await this.row(c, actor, matter, id);
    if (!row) return null;
    const dependencies = conversationDependencies([...(row.plan ? [row.plan] : []), ...extra]);
    const access = await authorizeRetrievalDependencies(
      c,
      actor,
      matter,
      dependencies,
      profile,
      'legacy',
    );
    if (!access || access.firmId !== row.firm_id) return null;
    const history = await conversationHistory(c, id);
    if (history.length !== row.revision) throw new Error('Incomplete conversation journal.');
    return { row, access, history, conversation: this.view(row, history) };
  }
  private view(
    row: CurrentRow,
    history: Awaited<ReturnType<typeof conversationHistory>>,
  ): MatterConversation {
    const value: MatterConversation = {
      schemaVersion: 1,
      id: row.id,
      matterId: row.matter_id,
      title: row.title,
      createdBy: row.subject_id,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      revision: row.revision,
      headTurnId: row.head_turn_id,
      dependencies: row.plan?.dependencies ?? [],
      continuation: matterConversationContinuation(history.map((item) => item.run)),
    };
    assertContract('matter-conversation', value);
    return value;
  }
  private async operationLock(c: PoolClient, actor: string, operation: string) {
    await c.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('matter-conversation-operation:'||$1::text||':'||$2::text,0))",
      [actor, operation],
    );
  }
  private requireHead(
    conversation: MatterConversation,
    input: Pick<CreateMatterConversationPlanInput, 'expectedRevision' | 'expectedHeadTurnId'>,
  ) {
    if (
      conversation.revision !== input.expectedRevision ||
      conversation.headTurnId !== input.expectedHeadTurnId
    )
      conflict();
    if (!conversation.continuation.allowed)
      throw new MatterConversationError(
        conversation.continuation.reason === 'unknown'
          ? 'CONVERSATION_UNKNOWN'
          : conversation.continuation.reason === 'pending'
            ? 'CONVERSATION_PENDING'
            : 'CONVERSATION_CONTEXT_LIMIT',
      );
  }
  private async plan(
    c: PoolClient,
    actor: string,
    matter: string,
    conversation: string,
    id: string,
  ) {
    const rows = await c.query<{ metadata: MatterConversationPlan }>(
      'SELECT metadata FROM workbench.matter_conversation_plans WHERE id=$1 AND conversation_id=$2 AND matter_id=$3 AND subject_id=$4',
      [id, conversation, matter, actor],
    );
    return rows.rows[0]?.metadata ?? null;
  }
  async create(actor: string, matter: string, raw: CreateMatterConversationInput) {
    assertContract('create-matter-conversation-input', raw);
    if (!validIds(actor, matter)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    [actor, matter] = [actor, matter].map((id) => id.toLowerCase()) as [string, string];
    const input = normalize(raw),
      hash = requestHash({ kind: 'matter-conversation-create', matter, ...input });
    return transaction(this.pool, async (c) => {
      await this.threadLock(c, [input.conversationId]);
      const firm = await matterAuthority(c, actor, matter);
      if (!firm) return null;
      await this.operationLock(c, actor, input.operationId);
      const prior = await c.query<{
        conversation_id: string;
        kind: string;
        request_sha256: string;
      }>(
        'SELECT conversation_id,kind,request_sha256 FROM workbench.matter_conversation_operations WHERE actor_id=$1 AND operation_id=$2',
        [actor, input.operationId],
      );
      if (prior.rows[0]) {
        if (
          prior.rows[0].kind !== 'create' ||
          prior.rows[0].request_sha256 !== hash ||
          prior.rows[0].conversation_id !== input.conversationId
        )
          conflict();
        const current = await this.authority(c, actor, matter, prior.rows[0].conversation_id);
        if (!current) return null;
        return { conversation: current.conversation, replay: true };
      }
      const collision = await c.query('SELECT 1 FROM workbench.matter_conversations WHERE id=$1', [
        input.conversationId,
      ]);
      if (collision.rowCount) conflict();
      const now = new Date(await databaseNow(c)).toISOString();
      await c.query(
        'INSERT INTO workbench.matter_conversations(id,firm_id,matter_id,subject_id,title,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$6)',
        [input.conversationId, firm, matter, actor, input.title, now],
      );
      await c.query(
        "INSERT INTO workbench.matter_conversation_operations(actor_id,operation_id,conversation_id,kind,request_sha256) VALUES($1,$2,$3,'create',$4)",
        [actor, input.operationId, input.conversationId, hash],
      );
      const current = await this.authority(c, actor, matter, input.conversationId);
      return current ? { conversation: current.conversation, replay: false } : null;
    });
  }
  async list(actor: string, matter: string) {
    if (!validIds(actor, matter)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    return transaction(this.pool, async (c) => {
      const owned = await c.query<{ id: string }>(
        'SELECT id FROM workbench.matter_conversations WHERE matter_id=$1 AND subject_id=$2 ORDER BY updated_at DESC,id DESC LIMIT 100',
        [matter, actor],
      );
      await this.threadLock(
        c,
        owned.rows.map((row) => row.id),
      );
      if (!(await matterAuthority(c, actor, matter))) return null;
      const rows = await c.query<
        ConversationRow & {
          dependencies: ReviewInputDocument[];
          first_question: string | null;
          states: Pick<MatterConversationRunStatus, 'status' | 'phase'>[];
        }
      >(
        `SELECT n.*,COALESCE(p.metadata->'dependencies','[]'::jsonb) AS dependencies,
          CASE WHEN n.revision=0 THEN NULL ELSE COALESCE(p.metadata#>>'{history,0,run,question}',p.metadata->>'question') END AS first_question,
          COALESCE((SELECT jsonb_agg(jsonb_build_object('status',e.snapshot->>'status','phase',j.phase) ORDER BY t.number)
            FROM workbench.matter_conversation_turns t JOIN workbench.matter_assistant_runs j ON j.id=t.run_id
            JOIN workbench.execution_runs e ON e.id=j.id WHERE t.conversation_id=n.id),'[]'::jsonb) AS states
         FROM workbench.matter_conversations n
         LEFT JOIN workbench.matter_conversation_turns h ON h.id=n.head_turn_id
         LEFT JOIN workbench.matter_conversation_plans p ON p.id=h.plan_id
         WHERE n.matter_id=$1 AND n.subject_id=$2 AND n.id=ANY($3::uuid[])
         ORDER BY n.updated_at DESC,n.id DESC`,
        [matter, actor, owned.rows.map((row) => row.id)],
      );
      const allowed = await authorizeRetrievalDependencyGroups(
        c,
        actor,
        matter,
        rows.rows.map((row) => row.dependencies),
        'legacy',
      );
      if (!allowed) return null;
      const conversations = rows.rows.flatMap((row, index) =>
        allowed.has(index)
          ? [
              {
                schemaVersion: 1 as const,
                id: row.id,
                matterId: row.matter_id,
                title: row.title,
                createdBy: row.subject_id,
                createdAt: row.created_at.toISOString(),
                updatedAt: row.updated_at.toISOString(),
                revision: row.revision,
                headTurnId: row.head_turn_id,
                continuation: matterConversationContinuation(row.states),
                sourceCount: row.dependencies.length,
                firstQuestion: row.first_question,
              },
            ]
          : [],
      );
      return { matterId: matter, conversations };
    });
  }
  async detail(actor: string, matter: string, conversation: string) {
    if (!validIds(actor, matter, conversation)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    return transaction(this.pool, async (c) => {
      const found = await this.authority(c, actor, matter, conversation);
      return found ? { conversation: found.conversation, turns: found.history } : null;
    });
  }
  async createPlan(
    actor: string,
    matter: string,
    conversation: string,
    raw: CreateMatterConversationPlanInput,
  ) {
    assertContract('create-matter-conversation-plan-input', raw);
    if (!validIds(actor, matter, conversation)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    const input = normalize(raw),
      hash = requestHash({ kind: 'matter-conversation-plan', matter, conversation, ...input });
    const existing = async (c: PoolClient) => {
      const saved = await c.query<{
        id: string;
        conversation_id: string;
        request_sha256: string;
        metadata: MatterConversationPlan;
      }>(
        'SELECT id,conversation_id,request_sha256,metadata FROM workbench.matter_conversation_plans WHERE subject_id=$1 AND operation_id=$2',
        [actor, input.operationId],
      );
      if (!saved.rows[0]) return undefined;
      if (
        saved.rows[0].id !== input.planId ||
        saved.rows[0].conversation_id !== conversation ||
        saved.rows[0].request_sha256 !== hash
      )
        conflict();
      const found = await this.authority(c, actor, matter, saved.rows[0].conversation_id, [
        saved.rows[0].metadata,
      ]);
      if (!found) return null;
      return { conversation: found.conversation, plan: saved.rows[0].metadata, replay: true };
    };
    try {
      return await transaction(this.pool, async (c) => {
        await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await c.query("SET LOCAL statement_timeout='10000ms'");
        await this.threadLock(c, [conversation]);
        const previous = await existing(c);
        if (previous !== undefined) return previous;
        const row = await this.row(c, actor, matter, conversation);
        if (!row) return null;
        const result = await new MatterRetrievalRepository(this.pool).createInTransaction(
          c,
          actor,
          matter,
          { planId: input.planId, operationId: input.operationId, question: input.question },
          { additionalDependencies: row.plan?.dependencies ?? [], allowExisting: false },
        );
        if (!result) return null;
        const refs = [...(row.plan?.dependencies ?? []), ...retrievalDependencies(result.plan)];
        const unique = [...new Map(refs.map((ref) => [ref.documentVersionId, ref])).values()];
        const access = await authorizeRetrievalDependencies(
          c,
          actor,
          matter,
          unique,
          undefined,
          'legacy',
        );
        if (!access) return null;
        const found = await this.authority(c, actor, matter, conversation);
        if (!found) return null;
        await c.query('SELECT id FROM workbench.matter_conversations WHERE id=$1 FOR UPDATE', [
          conversation,
        ]);
        this.requireHead(found.conversation, input);
        const history: MatterConversationContextTurn[] = found.history.map((entry) => ({
          ...entry,
          contextDisposition:
            entry.run.status === 'cancelled'
              ? 'excluded-cancelled'
              : entry.run.status === 'failed'
                ? 'excluded-failed'
                : 'included',
        }));
        const plan = createMatterConversationPlan(
          {
            id: input.planId,
            matterId: matter,
            conversationId: conversation,
            requestedBy: actor,
            expectedRevision: input.expectedRevision,
            expectedHeadTurnId: input.expectedHeadTurnId,
            question: input.question,
            retrieval: result.plan,
            history,
            createdAt: new Date(await databaseNow(c)).toISOString(),
          },
          sha256,
        );
        await c.query(
          'INSERT INTO workbench.matter_conversation_plans(id,conversation_id,firm_id,matter_id,subject_id,operation_id,request_sha256,plan_sha256,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)',
          [
            plan.id,
            conversation,
            access.firmId,
            matter,
            actor,
            input.operationId,
            hash,
            plan.planSha256,
            JSON.stringify(plan),
          ],
        );
        return { conversation: found.conversation, plan, replay: false };
      });
    } catch (error) {
      if (
        error instanceof RepositoryConflict ||
        (error && typeof error === 'object' && 'code' in error && String(error.code) === '40001')
      )
        return transaction(this.pool, async (c) => {
          const prior = await existing(c);
          if (prior !== undefined) return prior;
          return conflict();
        });
      if (error && typeof error === 'object' && 'code' in error && String(error.code) === '55P03')
        throw new MatterConversationError('CONVERSATION_UNAVAILABLE');
      throw error;
    }
  }
  async getPlan(actor: string, matter: string, conversation: string, id: string) {
    if (!validIds(actor, matter, conversation, id)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    id = id.toLowerCase();
    return transaction(this.pool, async (c) => {
      const plan = await this.plan(c, actor, matter, conversation, id);
      if (!plan) return null;
      const found = await this.authority(c, actor, matter, conversation, [plan]);
      return found ? { conversation: found.conversation, plan, replay: false } : null;
    });
  }
  async preflight(
    actor: string,
    matter: string,
    conversation: string,
    id: string,
    profiles: readonly ConfiguredProcessor[],
  ) {
    if (!validIds(actor, matter, conversation, id)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    id = id.toLowerCase();
    return transaction(this.pool, async (c) => {
      const plan = await this.plan(c, actor, matter, conversation, id);
      if (!plan) return null;
      const found = await this.authority(c, actor, matter, conversation, [plan], profiles[0]);
      if (!found) return null;
      this.requireHead(found.conversation, plan);
      const processing = [];
      for (const profile of profiles) {
        const permitted = await this.authority(c, actor, matter, conversation, [plan], profile);
        if (!permitted) return null;
        processing.push({
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
          allowed: permitted.access.processingAllowed && Boolean(profile.reviewBudget),
        });
      }
      return { conversation: found.conversation, plan, processing };
    });
  }
  private async turnResponse(
    c: PoolClient,
    actor: string,
    matter: string,
    conversation: string,
    id: string,
    replay: boolean,
  ) {
    const found = await this.authority(c, actor, matter, conversation);
    if (!found) return null;
    const turn = found.history.find((entry) => entry.turn.id === id);
    if (!turn) return null;
    const plan = await this.plan(c, actor, matter, conversation, turn.turn.planId);
    if (!plan) return null;
    return { conversation: found.conversation, turn: turn.turn, run: turn.run, plan, replay };
  }
  private async replay(
    c: PoolClient,
    actor: string,
    matter: string,
    conversation: string,
    input: CreateMatterConversationTurnInput,
  ) {
    const prior = await c.query<{
      kind: string;
      turn_id: string | null;
      request_sha256: string;
      conversation_id: string;
    }>(
      'SELECT kind,turn_id,request_sha256,conversation_id FROM workbench.matter_conversation_operations WHERE actor_id=$1 AND operation_id=$2',
      [actor, input.operationId],
    );
    if (!prior.rows[0]) return null;
    if (
      prior.rows[0].conversation_id !== conversation ||
      prior.rows[0].kind !== 'append' ||
      !prior.rows[0].turn_id ||
      prior.rows[0].request_sha256 !==
        requestHash({ kind: 'matter-conversation-append', matter, conversation, ...input })
    )
      conflict();
    const current = await this.authority(c, actor, matter, prior.rows[0].conversation_id);
    if (!current) return null;
    return this.turnResponse(c, actor, matter, conversation, prior.rows[0].turn_id!, true);
  }
  async replaySubmit(
    actor: string,
    matter: string,
    conversation: string,
    raw: CreateMatterConversationTurnInput,
  ) {
    assertContract('create-matter-conversation-turn-input', raw);
    if (!validIds(actor, matter, conversation)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    const input = normalize(raw);
    return transaction(this.pool, async (c) => {
      const found = await this.authority(c, actor, matter, conversation);
      if (!found) return null;
      await this.operationLock(c, actor, input.operationId);
      return this.replay(c, actor, matter, conversation, input);
    });
  }
  async submit(
    actor: string,
    matter: string,
    conversation: string,
    raw: CreateMatterConversationTurnInput,
    profile: ConfiguredProcessor,
  ) {
    assertContract('create-matter-conversation-turn-input', raw);
    if (!validIds(actor, matter, conversation)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    const input = normalize(raw);
    return transaction(this.pool, async (c) => {
      const plan = await this.plan(c, actor, matter, conversation, input.planId);
      if (!plan) return null;
      const found = await this.authority(c, actor, matter, conversation, [plan], profile);
      if (!found) return null;
      await this.operationLock(c, actor, input.operationId);
      const previous = await this.replay(c, actor, matter, conversation, input);
      if (previous) return previous;
      await c.query('SELECT id FROM workbench.matter_conversations WHERE id=$1 FOR UPDATE', [
        conversation,
      ]);
      const current = await this.authority(c, actor, matter, conversation, [plan], profile);
      if (!current) return null;
      this.requireHead(current.conversation, input);
      if (
        plan.expectedRevision !== input.expectedRevision ||
        plan.expectedHeadTurnId !== input.expectedHeadTurnId ||
        plan.planSha256 !== input.planSha256
      )
        conflict();
      if (plan.outcome !== 'ready') throw new MatterConversationError('CONVERSATION_NOT_READY');
      if (!current.access.processingAllowed || current.access.policyRevision === null)
        throw new MatterAssistantError('PROCESSING_DENIED');
      if (
        !profile.reviewBudget ||
        profile.id !== input.profileId ||
        profile.configurationSha256 !== input.configurationSha256
      )
        throw new MatterAssistantError('PROCESSOR_UNAVAILABLE');
      const binding = { turnId: input.turnId, turnNumber: input.expectedRevision + 1, plan };
      const manifest = createMatterAssistantManifest(
        {
          id: input.runId,
          firmId: current.access.firmId,
          matterId: matter,
          principalId: actor,
          question: plan.question,
          sources: plan.contextSources,
          policyRevision: current.access.policyRevision,
          processor: { profileId: profile.id, configurationSha256: profile.configurationSha256 },
          budget: profile.reviewBudget,
          conversation: binding,
        },
        sha256,
      );
      const canonical = await authorizeConversationManifest(c, actor, matter, manifest, profile);
      if (
        !canonical?.processingAllowed ||
        !('conversationMaterials' in canonical) ||
        !canonical.conversationMaterials
      )
        throw new MatterAssistantError('PROCESSING_DENIED');
      const prepared = this.options.planDispatch({
        runId: input.runId,
        firmId: current.access.firmId,
        matterId: matter,
        principalId: actor,
        question: plan.question,
        refs: plan.contextSources,
        policyRevision: current.access.policyRevision,
        profile,
        sources: [],
        conversation: binding,
        conversationMaterials: canonical.conversationMaterials,
      });
      const expected = createMatterConversationRequest(
        manifest,
        canonical.conversationMaterials,
        sha256,
      );
      if (
        !sameMatterAssistantValue(manifest, prepared.manifest) ||
        sha256(Buffer.from(prepared.body)) !== prepared.requestSha256 ||
        expected.context.contextSha256 !== prepared.contextSha256
      )
        throw new MatterAssistantError('PROCESSOR_UNAVAILABLE');
      if (Buffer.byteLength(prepared.body) > Math.min(profile.limits.maxInputBytes, 131072))
        throw new MatterAssistantError('INPUT_LIMIT');
      const now = new Date(await databaseNow(c)).toISOString();
      const turn: MatterConversationTurn = {
        id: input.turnId,
        conversationId: conversation,
        number: binding.turnNumber,
        runId: input.runId,
        planId: plan.id,
        planSha256: plan.planSha256,
        createdBy: actor,
        createdAt: now,
      };
      assertContract('matter-conversation-turn', turn);
      await c.query(
        'INSERT INTO workbench.matter_conversation_turns(id,conversation_id,number,run_id,plan_id,plan_sha256,metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
        [
          turn.id,
          conversation,
          turn.number,
          turn.runId,
          plan.id,
          plan.planSha256,
          JSON.stringify(turn),
        ],
      );
      await insertMatterAssistantRun(c, {
        actor,
        matter,
        operationId: input.operationId,
        requestSha256: requestHash({
          kind: 'matter-conversation-append',
          matter,
          conversation,
          ...input,
        }),
        profile,
        prepared,
      });
      await c.query(
        "INSERT INTO workbench.matter_conversation_operations(actor_id,operation_id,conversation_id,kind,turn_id,request_sha256) VALUES($1,$2,$3,'append',$4,$5)",
        [
          actor,
          input.operationId,
          conversation,
          turn.id,
          requestHash({ kind: 'matter-conversation-append', matter, conversation, ...input }),
        ],
      );
      await c.query(
        'UPDATE workbench.matter_conversations SET revision=revision+1,head_turn_id=$2,updated_at=clock_timestamp() WHERE id=$1',
        [conversation, turn.id],
      );
      return this.turnResponse(c, actor, matter, conversation, turn.id, false);
    });
  }
  async getTurn(actor: string, matter: string, conversation: string, turn: string) {
    if (!validIds(actor, matter, conversation, turn)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    turn = turn.toLowerCase();
    return transaction(this.pool, (c) =>
      this.turnResponse(c, actor, matter, conversation, turn, false),
    );
  }
  async cancel(
    actor: string,
    matter: string,
    conversation: string,
    turn: string,
    operationId: string,
  ) {
    if (!validIds(actor, matter, conversation, turn, operationId)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    turn = turn.toLowerCase();
    operationId = operationId.toLowerCase();
    return transaction(this.pool, async (c) => {
      const found = await this.turnResponse(c, actor, matter, conversation, turn, false);
      if (!found) return null;
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('matter-assistant-operation:'||$1::text||':'||$2::text,0))",
        [actor, operationId],
      );
      const hash = requestHash({ kind: 'matter-conversation-cancel', matter, conversation, turn });
      const prior = await c.query<{ run_id: string; request_sha256: string; kind: string }>(
        'SELECT run_id,request_sha256,kind FROM workbench.matter_assistant_operations WHERE actor_id=$1 AND operation_id=$2',
        [actor, operationId],
      );
      if (prior.rows[0]) {
        if (
          prior.rows[0].kind !== 'cancel' ||
          prior.rows[0].run_id !== found.run.id ||
          prior.rows[0].request_sha256 !== hash
        )
          conflict();
        return this.turnResponse(c, actor, matter, conversation, turn, true);
      }
      const row = await conversationRun(c, found.run.id, true);
      if (!row) return null;
      if (row.phase === 'unknown') throw new MatterConversationError('CONVERSATION_UNKNOWN');
      if (row.run.status === 'completed' || row.run.status === 'failed') conflict();
      await persistRunTransition(c, row.run, cancelRun(row.run));
      await c.query(
        'UPDATE workbench.matter_assistant_runs SET active=false,updated_at=clock_timestamp() WHERE id=$1',
        [row.id],
      );
      await c.query(
        "INSERT INTO workbench.matter_assistant_operations(actor_id,operation_id,run_id,kind,request_sha256) VALUES($1,$2,$3,'cancel',$4)",
        [actor, operationId, row.id, hash],
      );
      await c.query(
        'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
        [
          randomUUID(),
          'matter-assistant-cancelled',
          row.id,
          JSON.stringify({ runId: row.id, principalId: actor, matterId: matter, operationId }),
        ],
      );
      return this.turnResponse(c, actor, matter, conversation, turn, false);
    });
  }
  async result(actor: string, matter: string, conversation: string, turn: string) {
    if (!validIds(actor, matter, conversation, turn)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    turn = turn.toLowerCase();
    return transaction(this.pool, async (c) => {
      const found = await this.turnResponse(c, actor, matter, conversation, turn, false);
      if (!found) return null;
      const result = await c.query<{
        metadata: MatterConversationResult;
      }>('SELECT metadata FROM workbench.matter_assistant_results WHERE run_id=$1', [found.run.id]);
      if (!result.rows[0]) return null;
      assertContract('matter-conversation-result', result.rows[0].metadata);
      const { replay: ignored, ...envelope } = found;
      void ignored;
      return { ...envelope, result: result.rows[0].metadata };
    });
  }
  async source(
    actor: string,
    matter: string,
    conversation: string,
    turn: string,
    document: string,
  ) {
    if (!validIds(actor, matter, conversation, turn, document)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    turn = turn.toLowerCase();
    document = document.toLowerCase();
    return transaction(this.pool, async (c) => {
      const found = await this.turnResponse(c, actor, matter, conversation, turn, false);
      if (!found) return null;
      const ref = found.run.sources.find((value) => value.documentVersionId === document);
      if (!ref) return null;
      const selected = await authorizedHumanNoteSources(c, actor, matter, [ref]);
      const source = selected?.sources[0];
      return source
        ? {
            source: {
              matterId: matter,
              ownerId: found.run.id,
              sources: found.run.sources,
              ...source,
              warnings: [...source.warnings],
            },
            conversationId: conversation,
            turnId: turn,
            planSha256: found.plan.planSha256,
          }
        : null;
    });
  }
}
