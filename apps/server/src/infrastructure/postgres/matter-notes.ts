import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type CreateMatterNoteInput,
  type ReviseMatterNoteInput,
  type MatterNoteDetail,
  type MatterNoteOrigin,
  type MatterNoteVersionV2,
  type MatterNoteDetailV2,
  type CreateMatterEvidenceNoteInput,
} from '@open-legal-workbench/contracts';
import {
  createMatterNoteVersion,
  createMatterEvidenceNoteVersion,
  matterAssistantDigest,
  normalizeMatterAssistantSources,
  matterAssistantResultDigest,
  sameMatterAssistantValue,
} from '../../modules/matter-assistant/index.js';
import { MatterAssistantError } from '../../application/matter-assistantports.js';
import { resolveMatterNoteEvidence } from './matter-note-evidence.js';
import { transaction } from './repository.js';
import { databaseNow } from './execution-repository.js';
import {
  authorizedLegacyNoteSources,
  authorizedHumanNoteSources,
} from './matter-assistant-records.js';
import { validIds, matterAuthority, requestHash, sha256 } from './review-table-records.js';
interface NoteRow {
  id: string;
  firm_id: string;
  matter_id: string;
  latest_version: number;
}
const conflict = (): never => {
  throw new MatterAssistantError('REVISION_CONFLICT');
};
export class MatterNotesRepository {
  constructor(private readonly pool: Pool) {}
  private async detail(c: PoolClient, note: NoteRow): Promise<MatterNoteDetail> {
    // Capture the revision pointer and complete immutable history in one READ COMMITTED snapshot.
    // A source-authorized reader can race a revision without observing a mixed-generation detail.
    const r = await c.query<{ latest_version: number; versions: unknown[] }>(
      'SELECT n.latest_version,jsonb_agg(v.metadata ORDER BY v.version) AS versions FROM workbench.matter_notes n JOIN workbench.matter_note_versions v ON v.note_id=n.id WHERE n.id=$1 GROUP BY n.id',
      [note.id],
    );
    const row = r.rows[0];
    if (!row) throw new Error('Missing matter note history');
    const versions = row.versions.map((metadata) => {
      assertContract('matter-note-version', metadata);
      return metadata;
    });
    const detail = {
      id: note.id,
      matterId: note.matter_id,
      latestVersion: row.latest_version,
      versions,
    };
    assertContract('matter-note-detail', detail);
    return detail;
  }
  private async authorized(c: PoolClient, actor: string, matter: string, id: string) {
    const r = await c.query<NoteRow>(
      'SELECT id,firm_id,matter_id,latest_version FROM workbench.matter_notes WHERE id=$1 AND matter_id=$2',
      [id, matter],
    );
    const note = r.rows[0];
    if (!note) return null;
    const first = await c.query<{ metadata: unknown }>(
      'SELECT metadata FROM workbench.matter_note_versions WHERE note_id=$1 AND version=1',
      [id],
    );
    const version = first.rows[0]?.metadata;
    if ((version as { schemaVersion?: unknown })?.schemaVersion !== 1) return null;
    assertContract('matter-note-version', version);
    const access = await authorizedLegacyNoteSources(c, actor, matter, version.sources);
    return access && access.firmId === note.firm_id ? { note, version, access } : null;
  }
  private async operation(
    c: PoolClient,
    actor: string,
    operation: string,
    hash: string,
    noteId: string,
  ) {
    await c.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('matter-note-operation:'||$1::text||':'||$2::text,0))",
      [actor, operation],
    );
    const r = await c.query<{ note_id: string; applied_version: number; request_sha256: string }>(
      'SELECT note_id,applied_version,request_sha256 FROM workbench.matter_note_operations WHERE actor_id=$1 AND operation_id=$2',
      [actor, operation],
    );
    const receipt = r.rows[0];
    if (receipt && (receipt.request_sha256 !== hash || receipt.note_id !== noteId))
      return conflict();
    return receipt;
  }
  private async mutation(
    c: PoolClient,
    actor: string,
    matter: string,
    noteId: string,
    operationId: string,
    appliedVersion: number,
    replay: boolean,
  ) {
    const found = await this.authorized(c, actor, matter, noteId);
    if (!found) return null;
    const note = await this.detail(c, found.note),
      applied = note.versions.find((v) => v.version === appliedVersion);
    if (!applied) throw new Error('Incomplete matter note receipt');
    return {
      note,
      receipt: { operationId, noteId, appliedVersion, contentSha256: applied.contentSha256 },
      replay,
    };
  }
  private async writeVersion(
    c: PoolClient,
    actor: string,
    matter: string,
    noteId: string,
    operation: string,
    hash: string,
    version: MatterNoteVersionV2,
  ) {
    await c.query(
      'INSERT INTO workbench.matter_note_versions(note_id,version,metadata) VALUES($1,$2,$3::jsonb)',
      [noteId, version.version, JSON.stringify(version)],
    );
    await c.query(
      'INSERT INTO workbench.matter_note_operations(actor_id,operation_id,note_id,applied_version,request_sha256) VALUES($1,$2,$3,$4,$5)',
      [actor, operation, noteId, version.version, hash],
    );
    await c.query(
      'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
      [
        randomUUID(),
        'matter-note-saved',
        noteId,
        JSON.stringify({
          matterId: matter,
          principalId: actor,
          operationId: operation,
          version: version.version,
        }),
      ],
    );
  }
  async create(actor: string, matter: string, raw: CreateMatterNoteInput) {
    assertContract('create-matter-note-input', raw);
    if (!validIds(actor, matter)) return null;
    const input = {
      ...raw,
      noteId: raw.noteId.toLowerCase(),
      operationId: raw.operationId.toLowerCase(),
      sources: normalizeMatterAssistantSources(raw.sources),
      origin: raw.origin
        ? {
            ...raw.origin,
            runId: raw.origin.runId.toLowerCase(),
            resultId: raw.origin.resultId.toLowerCase(),
          }
        : null,
    };
    const hash = requestHash({ kind: 'matter-note-create', matter, ...input });
    return transaction(this.pool, async (c) => {
      const access = await authorizedLegacyNoteSources(c, actor, matter, input.sources, 'refuse');
      if (!access) return null;
      const receipt = await this.operation(c, actor, input.operationId, hash, input.noteId);
      if (receipt)
        return this.mutation(
          c,
          actor,
          matter,
          input.noteId,
          input.operationId,
          receipt.applied_version,
          true,
        );
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended('matter-note:'||$1::text,0))", [
        input.noteId,
      ]);
      if (
        (await c.query('SELECT 1 FROM workbench.matter_notes WHERE id=$1', [input.noteId])).rowCount
      )
        return conflict();
      let origin: MatterNoteOrigin = null;
      if (input.origin) {
        const coordinate = await c.query<{
          manifest: {
            sources: unknown;
            retrieval?: unknown;
            conversation?: unknown;
            schemaVersion?: number;
          };
        }>(
          'SELECT manifest FROM workbench.matter_assistant_runs WHERE id=$1 AND matter_id=$2 AND firm_id=$3',
          [input.origin.runId, matter, access.firmId],
        );
        if (
          coordinate.rows[0]?.manifest.retrieval ||
          coordinate.rows[0]?.manifest.conversation ||
          coordinate.rows[0]?.manifest.schemaVersion === 3
        )
          return null;
        const refs = coordinate.rows[0]?.manifest.sources;
        if (!Array.isArray(refs) || !sameMatterAssistantValue(refs, input.sources))
          return conflict();
        if (!(await authorizedLegacyNoteSources(c, actor, matter, input.sources))) return null;
        const r = await c.query<{ metadata: unknown }>(
          'SELECT metadata FROM workbench.matter_assistant_results WHERE run_id=$1',
          [input.origin.runId],
        );
        const result = r.rows[0]?.metadata;
        if (!result) return null;
        assertContract('matter-assistant-result', result);
        if (
          result.outcome !== 'answered' ||
          result.id !== input.origin.resultId ||
          result.contentSha256 !== input.origin.resultContentSha256 ||
          matterAssistantResultDigest(result, sha256) !== result.contentSha256 ||
          !sameMatterAssistantValue(result.sources, input.sources)
        )
          return conflict();
        origin = {
          runId: result.runId,
          resultId: result.id,
          resultContentSha256: result.contentSha256,
          question: result.question,
          answer: result.answer,
          spans: structuredClone(result.spans),
        };
      }
      const now = new Date(await databaseNow(c)).toISOString();
      const version = createMatterNoteVersion(
        {
          noteId: input.noteId,
          matterId: matter,
          version: 1,
          title: input.title,
          body: input.body,
          sources: input.sources,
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
      for (const source of input.sources)
        await c.query(
          'INSERT INTO workbench.matter_note_sources(note_id,document_version_id,extraction_version_id,metadata) VALUES($1,$2,$3,$4::jsonb)',
          [
            input.noteId,
            source.documentVersionId,
            source.extractionVersionId,
            JSON.stringify(source),
          ],
        );
      await this.writeVersion(c, actor, matter, input.noteId, input.operationId, hash, version);
      return this.mutation(c, actor, matter, input.noteId, input.operationId, 1, false);
    });
  }
  async revise(actor: string, matter: string, noteId: string, input: ReviseMatterNoteInput) {
    assertContract('revise-matter-note-input', input);
    if (!validIds(actor, matter, noteId)) return null;
    const hash = requestHash({ kind: 'matter-note-revise', matter, noteId, ...input });
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, noteId);
      if (!found) return null;
      const prior = await this.operation(c, actor, input.operationId, hash, noteId);
      if (prior)
        return this.mutation(
          c,
          actor,
          matter,
          noteId,
          input.operationId,
          prior.applied_version,
          true,
        );
      const lock = await c.query<NoteRow>(
        'SELECT id,firm_id,matter_id,latest_version FROM workbench.matter_notes WHERE id=$1 FOR UPDATE',
        [noteId],
      );
      const note = lock.rows[0]!;
      if (note.latest_version !== input.expectedVersion || note.latest_version >= 100)
        return conflict();
      const now = new Date(await databaseNow(c)).toISOString(),
        version = createMatterNoteVersion(
          {
            noteId,
            matterId: matter,
            version: note.latest_version + 1,
            title: input.title,
            body: input.body,
            sources: found.version.sources,
            origin: found.version.origin,
            createdBy: actor,
            createdAt: now,
          },
          sha256,
        );
      await c.query(
        'UPDATE workbench.matter_notes SET latest_version=$2,updated_at=$3 WHERE id=$1',
        [noteId, version.version, now],
      );
      await this.writeVersion(c, actor, matter, noteId, input.operationId, hash, version);
      return this.mutation(c, actor, matter, noteId, input.operationId, version.version, false);
    });
  }
  async get(actor: string, matter: string, note: string) {
    if (!validIds(actor, matter, note)) return null;
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, note);
      return found ? this.detail(c, found.note) : null;
    });
  }
  async list(actor: string, matter: string) {
    if (!validIds(actor, matter)) return null;
    return transaction(this.pool, async (c) => {
      if (!(await matterAuthority(c, actor, matter))) return null;
      const r = await c.query<{ id: string }>(
        'SELECT id FROM workbench.matter_notes WHERE matter_id=$1 ORDER BY updated_at DESC,id DESC LIMIT 100',
        [matter],
      );
      const notes = [];
      for (const row of r.rows) {
        const found = await this.authorized(c, actor, matter, row.id);
        if (!found) continue;
        const detail = await this.detail(c, found.note);
        notes.push(detail.versions.at(-1)!);
      }
      return notes;
    });
  }
  async source(actor: string, matter: string, note: string, document: string) {
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, note);
      if (!found) return null;
      const source = found.access.sources.find((s) => s.document.id === document);
      return source
        ? {
            matterId: matter,
            ownerId: note,
            sources: found.version.sources,
            ...source,
            warnings: [...source.warnings],
          }
        : null;
    });
  }
  async detailV2(c: PoolClient, note: NoteRow): Promise<MatterNoteDetailV2> {
    const r = await c.query<{ latest_version: number; versions: unknown[] }>(
      'SELECT n.latest_version,jsonb_agg(v.metadata ORDER BY v.version) AS versions FROM workbench.matter_notes n JOIN workbench.matter_note_versions v ON v.note_id=n.id WHERE n.id=$1 GROUP BY n.id',
      [note.id],
    );
    const row = r.rows[0];
    if (!row) throw new Error('Missing matter note history');
    const versions = row.versions.map((v) => {
      assertContract('matter-note-version-v2', v);
      if (v.schemaVersion === 2) {
        const { contentSha256, ...base } = v;
        if (matterAssistantDigest(base, sha256) !== contentSha256)
          throw new Error('Invalid matter note content digest');
      }
      return v;
    });
    const detail = {
      id: note.id,
      matterId: note.matter_id,
      latestVersion: row.latest_version,
      versions,
    };
    assertContract('matter-note-detail-v2', detail);
    return detail;
  }
  async authorizedV2(c: PoolClient, actor: string, matter: string, id: string) {
    const r = await c.query<NoteRow>(
      'SELECT id,firm_id,matter_id,latest_version FROM workbench.matter_notes WHERE id=$1 AND matter_id=$2',
      [id, matter],
    );
    const note = r.rows[0];
    if (!note) return null;
    const first = await c.query<{ metadata: unknown }>(
      'SELECT metadata FROM workbench.matter_note_versions WHERE note_id=$1 AND version=1',
      [id],
    );
    const version = first.rows[0]?.metadata;
    if ((version as { schemaVersion?: unknown })?.schemaVersion === 3) return null;
    assertContract('matter-note-version-v2', version);
    const access = await (
      version.schemaVersion === 2 ? authorizedHumanNoteSources : authorizedLegacyNoteSources
    )(c, actor, matter, version.sources);
    if (!access || access.firmId !== note.firm_id) return null;
    if (version.schemaVersion === 2) {
      let selected: Awaited<ReturnType<typeof resolveMatterNoteEvidence>>;
      try {
        selected = await resolveMatterNoteEvidence(
          c,
          actor,
          matter,
          version.evidence.map((s) => s.id),
        );
      } catch (error) {
        // An inherited table can gain historical restrictions after this immutable note was
        // authored. Its now-unsupported union hides this note, not unrelated manual notes.
        if (error instanceof MatterAssistantError && error.code === 'INPUT_LIMIT') return null;
        throw error;
      }
      if (
        !selected ||
        !sameMatterAssistantValue(selected.sources, version.sources) ||
        !sameMatterAssistantValue(selected.evidence, version.evidence)
      )
        return null;
      const links = await c.query<{ metadata: unknown }>(
        'SELECT s.metadata FROM workbench.matter_note_evidence linked JOIN workbench.evidence_spans s ON s.id=linked.span_id WHERE linked.note_id=$1 ORDER BY s.id',
        [id],
      );
      if (
        !sameMatterAssistantValue(
          links.rows.map((r) => r.metadata),
          version.evidence,
        )
      )
        throw new Error('Incomplete matter note evidence');
      const { contentSha256, ...base } = version;
      if (matterAssistantDigest(base, sha256) !== contentSha256)
        throw new Error('Invalid matter note content digest');
    }
    return { note, version, access };
  }
  private async mutationV2(
    c: PoolClient,
    actor: string,
    matter: string,
    noteId: string,
    operationId: string,
    appliedVersion: number,
    replay: boolean,
  ) {
    const found = await this.authorizedV2(c, actor, matter, noteId);
    if (!found) return null;
    const note = await this.detailV2(c, found.note),
      applied = note.versions.find((v) => v.version === appliedVersion);
    if (!applied) throw new Error('Incomplete matter note receipt');
    return {
      note,
      receipt: { operationId, noteId, appliedVersion, contentSha256: applied.contentSha256 },
      replay,
    };
  }
  async preflightEvidence(actor: string, matter: string, evidenceIds: readonly string[]) {
    if (!validIds(actor, matter, ...evidenceIds)) return null;
    return transaction(this.pool, async (c) => {
      const selected = await resolveMatterNoteEvidence(c, actor, matter, evidenceIds, 'refuse');
      return selected
        ? { matterId: matter, evidence: selected.evidence, sources: selected.sources }
        : null;
    });
  }
  async createEvidence(actor: string, matter: string, raw: CreateMatterEvidenceNoteInput) {
    assertContract('create-matter-evidence-note-input', raw);
    if (!validIds(actor, matter)) return null;
    const input = {
      ...raw,
      noteId: raw.noteId.toLowerCase(),
      operationId: raw.operationId.toLowerCase(),
      evidenceIds: raw.evidenceIds.map((s) => s.toLowerCase()).sort(),
    };
    if (new Set(input.evidenceIds).size !== input.evidenceIds.length)
      throw new MatterAssistantError('INPUT_LIMIT');
    const hash = requestHash({ kind: 'matter-note-evidence-create', matter, ...input });
    return transaction(this.pool, async (c) => {
      const selected = await resolveMatterNoteEvidence(
        c,
        actor,
        matter,
        input.evidenceIds,
        'refuse',
      );
      if (!selected) return null;
      const receipt = await this.operation(c, actor, input.operationId, hash, input.noteId);
      if (receipt)
        return this.mutationV2(
          c,
          actor,
          matter,
          input.noteId,
          input.operationId,
          receipt.applied_version,
          true,
        );
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended('matter-note:'||$1::text,0))", [
        input.noteId,
      ]);
      if (
        (await c.query('SELECT 1 FROM workbench.matter_notes WHERE id=$1', [input.noteId])).rowCount
      )
        return conflict();
      const now = new Date(await databaseNow(c)).toISOString();
      const version = createMatterEvidenceNoteVersion(
        {
          noteId: input.noteId,
          matterId: matter,
          version: 1,
          title: input.title,
          body: input.body,
          sources: selected.sources,
          evidence: selected.evidence,
          createdBy: actor,
          createdAt: now,
        },
        sha256,
      );
      await c.query(
        'INSERT INTO workbench.matter_notes(id,firm_id,matter_id,created_by,latest_version,created_at,updated_at) VALUES($1,$2,$3,$4,1,$5,$5)',
        [input.noteId, selected.access.firmId, matter, actor, now],
      );
      for (const source of version.sources)
        await c.query(
          'INSERT INTO workbench.matter_note_sources(note_id,document_version_id,extraction_version_id,metadata) VALUES($1,$2,$3,$4::jsonb)',
          [
            input.noteId,
            source.documentVersionId,
            source.extractionVersionId,
            JSON.stringify(source),
          ],
        );
      for (const span of version.evidence)
        await c.query('INSERT INTO workbench.matter_note_evidence(note_id,span_id) VALUES($1,$2)', [
          input.noteId,
          span.id,
        ]);
      await this.writeVersion(c, actor, matter, input.noteId, input.operationId, hash, version);
      return this.mutationV2(c, actor, matter, input.noteId, input.operationId, 1, false);
    });
  }
  async reviseV2(actor: string, matter: string, noteId: string, input: ReviseMatterNoteInput) {
    assertContract('revise-matter-note-input', input);
    if (!validIds(actor, matter, noteId)) return null;
    const hash = requestHash({ kind: 'matter-note-revise', matter, noteId, ...input });
    return transaction(this.pool, async (c) => {
      const found = await this.authorizedV2(c, actor, matter, noteId);
      if (!found) return null;
      const prior = await this.operation(c, actor, input.operationId, hash, noteId);
      if (prior)
        return this.mutationV2(
          c,
          actor,
          matter,
          noteId,
          input.operationId,
          prior.applied_version,
          true,
        );
      const lock = await c.query<NoteRow>(
        'SELECT id,firm_id,matter_id,latest_version FROM workbench.matter_notes WHERE id=$1 FOR UPDATE',
        [noteId],
      );
      const note = lock.rows[0]!;
      if (note.latest_version !== input.expectedVersion || note.latest_version >= 100)
        return conflict();
      const now = new Date(await databaseNow(c)).toISOString();
      const common = {
        noteId,
        matterId: matter,
        version: note.latest_version + 1,
        title: input.title,
        body: input.body,
        sources: found.version.sources,
        createdBy: actor,
        createdAt: now,
      };
      const version =
        found.version.schemaVersion === 2
          ? createMatterEvidenceNoteVersion({ ...common, evidence: found.version.evidence }, sha256)
          : createMatterNoteVersion({ ...common, origin: found.version.origin }, sha256);
      await c.query(
        'UPDATE workbench.matter_notes SET latest_version=$2,updated_at=$3 WHERE id=$1',
        [noteId, version.version, now],
      );
      await this.writeVersion(c, actor, matter, noteId, input.operationId, hash, version);
      return this.mutationV2(c, actor, matter, noteId, input.operationId, version.version, false);
    });
  }
  async getV2(actor: string, matter: string, note: string) {
    if (!validIds(actor, matter, note)) return null;
    return transaction(this.pool, async (c) => {
      const found = await this.authorizedV2(c, actor, matter, note);
      return found ? this.detailV2(c, found.note) : null;
    });
  }
  async listV2(actor: string, matter: string) {
    if (!validIds(actor, matter)) return null;
    return transaction(this.pool, async (c) => {
      if (!(await matterAuthority(c, actor, matter))) return null;
      const r = await c.query<{ id: string }>(
        'SELECT id FROM workbench.matter_notes WHERE matter_id=$1 ORDER BY updated_at DESC,id DESC LIMIT 100',
        [matter],
      );
      const notes: MatterNoteVersionV2[] = [];
      for (const row of r.rows) {
        const found = await this.authorizedV2(c, actor, matter, row.id);
        if (found) notes.push((await this.detailV2(c, found.note)).versions.at(-1)!);
      }
      return notes;
    });
  }
  async sourceV2(actor: string, matter: string, note: string, document: string) {
    if (!validIds(actor, matter, note, document)) return null;
    return transaction(this.pool, async (c) => {
      const found = await this.authorizedV2(c, actor, matter, note);
      if (!found) return null;
      const source = found.access.sources.find((s) => s.document.id === document);
      return source
        ? {
            matterId: matter,
            ownerId: note,
            sources: found.version.sources,
            ...source,
            warnings: [...source.warnings],
          }
        : null;
    });
  }
}
