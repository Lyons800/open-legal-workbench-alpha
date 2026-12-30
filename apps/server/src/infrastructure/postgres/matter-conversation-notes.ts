import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type CreateMatterConversationNoteInput,
  type ReviseMatterNoteInput,
  type MatterConversation,
  type MatterConversationPlan,
  type MatterNoteDetailV3,
  type MatterNoteVersionV3,
  type MatterNoteSummaryV3,
} from '@open-legal-workbench/contracts';
import type { MatterConversationNoteStore } from '../../application/matter-conversation-noteports.js';
import { MatterAssistantError } from '../../application/matter-assistantports.js';
import { MatterConversationError } from '../../application/matter-conversationports.js';
import {
  createMatterConversationNoteOrigin,
  createMatterConversationNoteVersion,
  matterConversationContinuation,
  matterAssistantDigest,
  sameMatterAssistantValue,
  validateMatterConversationNoteSource,
} from '../../modules/matter-assistant/index.js';
import { transaction } from './repository.js';
import { databaseNow } from './execution-repository.js';
import { matterAuthority, requestHash, sha256, validIds } from './review-table-records.js';
import {
  authorizeRetrievalDependencies,
  authorizeRetrievalDependencyGroups,
} from './matter-retrieval-records.js';
import {
  conversationDependencies,
  conversationHistory,
  type ConversationRow,
} from './matter-conversation-records.js';
import { authorizedHumanNoteSources } from './matter-assistant-records.js';
import { MatterNotesRepository } from './matter-notes.js';

type NoteRow = {
  id: string;
  firm_id: string;
  matter_id: string;
  latest_version: number;
  metadata: MatterNoteVersionV3;
};
const conflict = (): never => {
  throw new MatterAssistantError('REVISION_CONFLICT');
};

/** Additive conversation publication adapter. Legacy authorization stays with its existing owner. */
export class MatterConversationNotesRepository implements MatterConversationNoteStore {
  private readonly legacy: MatterNotesRepository;
  constructor(private readonly pool: Pool) {
    this.legacy = new MatterNotesRepository(pool);
  }

  private async row(c: PoolClient, matter: string, id: string) {
    const result = await c.query<NoteRow>(
      `SELECT n.*,v.metadata FROM workbench.matter_notes n JOIN workbench.matter_note_versions v ON v.note_id=n.id AND v.version=1 WHERE n.id=$1 AND n.matter_id=$2`,
      [id, matter],
    );
    return result.rows[0] ?? null;
  }
  private async history(c: PoolClient, row: NoteRow): Promise<MatterNoteDetailV3> {
    const result = await c.query<{ latest_version: number; versions: MatterNoteVersionV3[] }>(
      `SELECT n.latest_version,jsonb_agg(v.metadata ORDER BY v.version) AS versions FROM workbench.matter_notes n JOIN workbench.matter_note_versions v ON v.note_id=n.id WHERE n.id=$1 GROUP BY n.id`,
      [row.id],
    );
    const found = result.rows[0];
    if (!found) throw new Error('Incomplete matter note history.');
    for (const [index, version] of found.versions.entries()) {
      assertContract('matter-note-version-v3', version);
      const { contentSha256, ...base } = version;
      if (
        version.version !== index + 1 ||
        version.noteId !== row.id ||
        version.matterId !== row.matter_id ||
        version.schemaVersion !== row.metadata.schemaVersion ||
        !sameMatterAssistantValue(version.sources, row.metadata.sources) ||
        !sameMatterAssistantValue(version.origin, row.metadata.origin) ||
        matterAssistantDigest(base, sha256) !== contentSha256
      )
        throw new Error('Invalid immutable matter note history.');
    }
    if (found.versions.length !== found.latest_version)
      throw new Error('Incomplete matter note journal.');
    return {
      id: row.id,
      matterId: row.matter_id,
      latestVersion: found.latest_version,
      versions: found.versions,
    };
  }
  private async authorizedRecord(c: PoolClient, actor: string, matter: string, id: string) {
    const row = await this.row(c, matter, id);
    if (!row) return null;
    assertContract('matter-note-version-v3', row.metadata);
    if (row.metadata.schemaVersion !== 3) {
      const legacy = await this.legacy.authorizedV2(c, actor, matter, id);
      return legacy ? { row } : null;
    }
    const access = await authorizeRetrievalDependencies(
      c,
      actor,
      matter,
      row.metadata.sources,
      undefined,
      'legacy',
    );
    if (!access || access.firmId !== row.firm_id) return null;
    const linked = await c.query<{ metadata: unknown }>(
      'SELECT metadata FROM workbench.matter_note_conversation_origins WHERE note_id=$1',
      [id],
    );
    if (!sameMatterAssistantValue(linked.rows[0]?.metadata, row.metadata.origin))
      throw new Error('Incomplete immutable conversation note origin.');
    const { contentSha256, ...base } = row.metadata;
    if (matterAssistantDigest(base, sha256) !== contentSha256)
      throw new Error('Invalid immutable conversation note digest.');
    return { row };
  }
  private async authorized(c: PoolClient, actor: string, matter: string, id: string) {
    const found = await this.authorizedRecord(c, actor, matter, id);
    if (!found) return null;
    return {
      row: found.row,
      detail:
        found.row.metadata.schemaVersion === 3
          ? await this.history(c, found.row)
          : await this.legacy.detailV2(c, found.row),
    };
  }
  private async operation(
    c: PoolClient,
    actor: string,
    operation: string,
    hash: string,
    note: string,
  ) {
    await c.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('matter-note-operation:'||$1::text||':'||$2::text,0))",
      [actor, operation],
    );
    const result = await c.query<{
      note_id: string;
      applied_version: number;
      request_sha256: string;
    }>(
      'SELECT note_id,applied_version,request_sha256 FROM workbench.matter_note_operations WHERE actor_id=$1 AND operation_id=$2',
      [actor, operation],
    );
    const receipt = result.rows[0];
    if (receipt && (receipt.note_id !== note || receipt.request_sha256 !== hash)) return conflict();
    return receipt;
  }
  private async write(
    c: PoolClient,
    actor: string,
    matter: string,
    operation: string,
    hash: string,
    version: MatterNoteVersionV3,
  ) {
    await c.query(
      'INSERT INTO workbench.matter_note_versions(note_id,version,metadata) VALUES($1,$2,$3::jsonb)',
      [version.noteId, version.version, JSON.stringify(version)],
    );
    await c.query(
      'INSERT INTO workbench.matter_note_operations(actor_id,operation_id,note_id,applied_version,request_sha256) VALUES($1,$2,$3,$4,$5)',
      [actor, operation, version.noteId, version.version, hash],
    );
    await c.query(
      'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
      [
        randomUUID(),
        'matter-note-saved',
        version.noteId,
        JSON.stringify({
          matterId: matter,
          principalId: actor,
          operationId: operation,
          version: version.version,
        }),
      ],
    );
  }
  private async mutation(
    c: PoolClient,
    actor: string,
    matter: string,
    note: string,
    operation: string,
    appliedVersion: number,
    replay: boolean,
  ) {
    const found = await this.authorized(c, actor, matter, note);
    if (!found) return null;
    const applied = found.detail.versions.find((v) => v.version === appliedVersion);
    if (!applied) throw new Error('Incomplete matter note receipt.');
    return {
      note: found.detail,
      receipt: {
        operationId: operation,
        noteId: note,
        appliedVersion,
        contentSha256: applied.contentSha256,
      },
      replay,
    };
  }
  async create(
    actor: string,
    matter: string,
    conversation: string,
    turn: string,
    raw: CreateMatterConversationNoteInput,
  ) {
    assertContract('create-matter-conversation-note-input', raw);
    if (!validIds(actor, matter, conversation, turn)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    conversation = conversation.toLowerCase();
    turn = turn.toLowerCase();
    const input = {
      ...raw,
      noteId: raw.noteId.toLowerCase(),
      operationId: raw.operationId.toLowerCase(),
      expectedHeadTurnId: raw.expectedHeadTurnId.toLowerCase(),
      resultId: raw.resultId.toLowerCase(),
    };
    const hash = requestHash({
      kind: 'matter-conversation-note-create',
      matter,
      conversation,
      turn,
      ...input,
    });
    return transaction(this.pool, async (c) => {
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('matter-conversation-thread:'||$1::text,0))",
        [conversation],
      );
      const rows = await c.query<ConversationRow & { plan: MatterConversationPlan | null }>(
        `SELECT n.*,p.metadata AS plan FROM workbench.matter_conversations n LEFT JOIN workbench.matter_conversation_turns t ON t.id=n.head_turn_id LEFT JOIN workbench.matter_conversation_plans p ON p.id=t.plan_id WHERE n.id=$1 AND n.matter_id=$2 AND n.subject_id=$3`,
        [conversation, matter, actor],
      );
      const row = rows.rows[0];
      if (!row?.plan) return null;
      // A committed publication freezes its own scope. Subsequent private thread growth must
      // not enlarge a saved receipt's disclosure dependencies. Recheck after the shared lock.
      const existing = await c.query<{ note_id: string }>(
        'SELECT note_id FROM workbench.matter_note_operations WHERE actor_id=$1 AND operation_id=$2',
        [actor, input.operationId],
      );
      if (existing.rows[0]) {
        if (!(await this.authorizedRecord(c, actor, matter, existing.rows[0].note_id))) return null;
        const receipt = await this.operation(c, actor, input.operationId, hash, input.noteId);
        if (!receipt) throw new Error('Missing immutable matter note receipt.');
        return this.mutation(
          c,
          actor,
          matter,
          input.noteId,
          input.operationId,
          receipt.applied_version,
          true,
        );
      }
      const dependencies = conversationDependencies([row.plan]);
      const access = await authorizeRetrievalDependencies(
        c,
        actor,
        matter,
        dependencies,
        undefined,
        'legacy',
      );
      if (!access || access.firmId !== row.firm_id) return null;
      const prior = await this.operation(c, actor, input.operationId, hash, input.noteId);
      if (prior)
        return this.mutation(
          c,
          actor,
          matter,
          input.noteId,
          input.operationId,
          prior.applied_version,
          true,
        );
      if (
        row.revision !== input.expectedConversationRevision ||
        row.head_turn_id !== input.expectedHeadTurnId
      )
        throw new MatterConversationError('CONVERSATION_CONFLICT');
      const history = await conversationHistory(c, conversation);
      if (history.length !== row.revision) throw new Error('Incomplete conversation journal.');
      const target = history.find((item) => item.turn.id === turn);
      if (
        !target?.result ||
        target.result.outcome !== 'answered' ||
        target.run.status !== 'completed'
      )
        return null;
      if (
        target.result.id !== input.resultId ||
        target.result.contentSha256 !== input.resultContentSha256
      )
        return conflict();
      const plans = await c.query<{ metadata: MatterConversationPlan }>(
        'SELECT metadata FROM workbench.matter_conversation_plans WHERE id=$1 AND conversation_id=$2',
        [target.turn.planId, conversation],
      );
      const plan = plans.rows[0]?.metadata;
      if (!plan) throw new Error('Incomplete conversation plan.');
      const view: MatterConversation = {
        schemaVersion: 1,
        id: row.id,
        matterId: matter,
        title: row.title,
        createdBy: row.subject_id,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
        revision: row.revision,
        headTurnId: row.head_turn_id,
        dependencies,
        continuation: matterConversationContinuation(history.map((item) => item.run)),
      };
      const origin = createMatterConversationNoteOrigin(
        { conversation: view, turn: target.turn, plan, run: target.run, result: target.result },
        sha256,
      );
      // Resolve cited sources only; authorization above includes every admitted attempt's input.
      for (const ref of origin.contextSources.filter((ref) =>
        origin.spans.some((span) => span.documentVersionId === ref.documentVersionId),
      )) {
        const material = await authorizedHumanNoteSources(c, actor, matter, [ref]);
        if (!material || material.sources.length !== 1) return null;
        validateMatterConversationNoteSource(
          matter,
          ref,
          material.sources[0]!,
          origin.spans.filter((span) => span.documentVersionId === ref.documentVersionId),
          sha256,
        );
      }
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended('matter-note:'||$1::text,0))", [
        input.noteId,
      ]);
      if (
        (await c.query('SELECT 1 FROM workbench.matter_notes WHERE id=$1', [input.noteId])).rowCount
      )
        return conflict();
      const now = new Date(await databaseNow(c)).toISOString();
      const version = createMatterConversationNoteVersion(
        {
          noteId: input.noteId,
          matterId: matter,
          version: 1,
          title: input.title,
          body: input.body,
          sources: dependencies,
          origin,
          createdBy: actor,
          createdAt: now,
        },
        sha256,
      );
      await c.query(
        'INSERT INTO workbench.matter_notes(id,firm_id,matter_id,created_by,latest_version,created_at,updated_at) VALUES($1,$2,$3,$4,1,$5,$5)',
        [input.noteId, access.firmId, matter, actor, now],
      );
      for (const ref of dependencies)
        await c.query(
          'INSERT INTO workbench.matter_note_sources(note_id,document_version_id,extraction_version_id,metadata) VALUES($1,$2,$3,$4::jsonb)',
          [input.noteId, ref.documentVersionId, ref.extractionVersionId, JSON.stringify(ref)],
        );
      await c.query(
        'INSERT INTO workbench.matter_note_conversation_origins(note_id,conversation_id,turn_id,saved_head_turn_id,saved_revision,result_id,metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
        [
          input.noteId,
          conversation,
          turn,
          row.head_turn_id,
          row.revision,
          origin.resultId,
          JSON.stringify(origin),
        ],
      );
      await this.write(c, actor, matter, input.operationId, hash, version);
      return this.mutation(c, actor, matter, input.noteId, input.operationId, 1, false);
    });
  }
  async detail(actor: string, matter: string, note: string) {
    if (!validIds(actor, matter, note)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    note = note.toLowerCase();
    return transaction(
      this.pool,
      async (c) => (await this.authorized(c, actor, matter, note))?.detail ?? null,
    );
  }
  async list(actor: string, matter: string) {
    if (!validIds(actor, matter)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    return transaction(this.pool, async (c) => {
      if (!(await matterAuthority(c, actor, matter))) return null;
      const rows = await c.query<NoteRow>(
        `SELECT n.*,v.metadata FROM workbench.matter_notes n JOIN workbench.matter_note_versions v ON v.note_id=n.id AND v.version=n.latest_version WHERE n.matter_id=$1 ORDER BY n.updated_at DESC,n.id DESC LIMIT 100`,
        [matter],
      );
      for (const row of rows.rows) assertContract('matter-note-version-v3', row.metadata);
      const allowed = await authorizeRetrievalDependencyGroups(
        c,
        actor,
        matter,
        rows.rows.map((row) => row.metadata.sources),
        'legacy',
      );
      if (!allowed) return null;
      const summaries: MatterNoteSummaryV3[] = [];
      for (const [index, row] of rows.rows.entries()) {
        if (!allowed.has(index)) continue;
        const found = await this.authorizedRecord(c, actor, matter, row.id);
        if (!found) continue;
        // Read the current pointer and latest immutable metadata in one statement; summaries
        // do not materialize historical versions or full source bodies for the ledger.
        const current = await c.query<{ metadata: MatterNoteVersionV3 }>(
          `SELECT v.metadata FROM workbench.matter_notes n JOIN workbench.matter_note_versions v ON v.note_id=n.id AND v.version=n.latest_version WHERE n.id=$1`,
          [row.id],
        );
        const latest = current.rows[0]?.metadata;
        if (!latest) throw new Error('Incomplete matter note journal.');
        assertContract('matter-note-version-v3', latest);
        const { contentSha256, ...base } = latest;
        if (
          matterAssistantDigest(base, sha256) !== contentSha256 ||
          latest.schemaVersion !== found.row.metadata.schemaVersion ||
          !sameMatterAssistantValue(latest.sources, found.row.metadata.sources) ||
          !sameMatterAssistantValue(latest.origin, found.row.metadata.origin)
        )
          throw new Error('Invalid immutable matter note summary.');
        summaries.push({
          noteId: latest.noteId,
          matterId: matter,
          version: latest.version,
          schemaVersion: latest.schemaVersion,
          title: latest.title,
          sourceCount: latest.sources.length,
          createdBy: latest.createdBy,
          createdAt: latest.createdAt,
          contentSha256: latest.contentSha256,
        });
      }
      return summaries;
    });
  }
  async revise(actor: string, matter: string, note: string, raw: ReviseMatterNoteInput) {
    assertContract('revise-matter-note-input', raw);
    if (!validIds(actor, matter, note)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    note = note.toLowerCase();
    // Existing formats retain their original journal and request-hash semantics.
    const format = await this.pool.query<{ schema: number }>(
      "SELECT (metadata->>'schemaVersion')::integer AS schema FROM workbench.matter_note_versions WHERE note_id=$1 AND version=1",
      [note],
    );
    if (format.rows[0]?.schema !== 3) return this.legacy.reviseV2(actor, matter, note, raw);
    const input = { ...raw, operationId: raw.operationId.toLowerCase() };
    const hash = requestHash({
      kind: 'matter-conversation-note-revise',
      matter,
      noteId: note,
      ...input,
    });
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, note);
      if (!found || found.row.metadata.schemaVersion !== 3) return null;
      const prior = await this.operation(c, actor, input.operationId, hash, note);
      if (prior)
        return this.mutation(
          c,
          actor,
          matter,
          note,
          input.operationId,
          prior.applied_version,
          true,
        );
      const locked = await c.query<{ latest_version: number }>(
        'SELECT latest_version FROM workbench.matter_notes WHERE id=$1 FOR UPDATE',
        [note],
      );
      const current = locked.rows[0]!.latest_version;
      if (current !== input.expectedVersion || current >= 100) return conflict();
      const now = new Date(await databaseNow(c)).toISOString();
      const version = createMatterConversationNoteVersion(
        {
          noteId: note,
          matterId: matter,
          version: current + 1,
          title: input.title,
          body: input.body,
          sources: found.row.metadata.sources,
          origin: found.row.metadata.origin,
          createdBy: actor,
          createdAt: now,
        },
        sha256,
      );
      await c.query(
        'UPDATE workbench.matter_notes SET latest_version=$2,updated_at=$3 WHERE id=$1',
        [note, version.version, now],
      );
      await this.write(c, actor, matter, input.operationId, hash, version);
      return this.mutation(c, actor, matter, note, input.operationId, version.version, false);
    });
  }
  async source(actor: string, matter: string, note: string, document: string) {
    if (!validIds(actor, matter, note, document)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    note = note.toLowerCase();
    document = document.toLowerCase();
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, note);
      if (!found) return null;
      const version = found.row.metadata;
      const ref = version.sources.find((source) => source.documentVersionId === document);
      if (!ref) return null;
      const material = await authorizedHumanNoteSources(c, actor, matter, [ref]);
      const source = material?.sources[0];
      if (!source) return null;
      if (version.schemaVersion === 3)
        validateMatterConversationNoteSource(
          matter,
          ref,
          source,
          version.origin.spans.filter((span) => span.documentVersionId === document),
          sha256,
        );
      return {
        matterId: matter,
        ownerId: note,
        sources: version.sources,
        ...source,
        warnings: [...source.warnings],
      };
    });
  }
}
