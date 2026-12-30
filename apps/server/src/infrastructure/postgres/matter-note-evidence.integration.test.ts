import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { assertContract } from '@open-legal-workbench/contracts';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { createSourceSpan } from '../../modules/evidence/index.js';
import { MatterAssistantError } from '../../application/matter-assistantports.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { MatterNotesRepository } from './matter-notes.js';
import { WorkbenchRepository } from './repository.js';
import { sha256 } from './review-table-records.js';
test(
  'human notes atomically retain exact saved evidence and immutable versioned authority',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString });
    const name = `legal_note_evidence_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${name}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${name}`;
      owner = new pg.Pool({ connectionString: address.toString(), max: 8 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.toString(), max: 8 });
      const f = await createModelReviewFixture(owner, app),
        foreign = await createModelReviewFixture(owner, app),
        actor = f.principal.id,
        matter = f.matter.id,
        notes = new MatterNotesRepository(app),
        workbench = new WorkbenchRepository(app);
      const source = f.sources[0],
        start = Buffer.byteLength(
          source.normalizedText.slice(0, source.normalizedText.indexOf('Éire')),
        ),
        span = createSourceSpan(
          {
            documentVersion: source.documentVersion,
            extractionVersion: source.extractionVersion,
            id: randomUUID(),
            startByte: start,
            endByte: start + Buffer.byteLength('Éire 😀'),
            createdAt: new Date().toISOString(),
          },
          sha256,
        );
      await workbench.storeEvidence(actor, matter, source.documentVersionId, span);
      const command = {
        noteId: randomUUID(),
        operationId: randomUUID(),
        title: 'Human source note',
        body: 'I read this passage; prose remains my judgment.',
        evidenceIds: [span.id],
      };
      await t.test(
        'preflight independently returns canonical bytes and source identity',
        async () => {
          const selected = await notes.preflightEvidence(actor, matter, [span.id]);
          assert.ok(selected);
          assert.deepEqual(selected.evidence, [span]);
          assert.equal(selected.sources[0]?.extractionVersionId, span.extractionVersionId);
        },
      );
      const saved = await notes.createEvidence(actor, matter, command);
      assert.ok(saved);
      assertContract('matter-note-mutation-v2', saved);
      await t.test('new shape is invisible to v1 and exact source opens through v2', async () => {
        assert.equal(saved.note.versions[0]?.schemaVersion, 2);
        assert.equal(saved.note.versions[0]?.origin, null);
        assert.equal(await notes.get(actor, matter, command.noteId), null);
        assert.deepEqual(await notes.list(actor, matter), []);
        assert.equal(
          await notes.source(actor, matter, command.noteId, span.documentVersionId),
          null,
        );
        assert.equal(
          await notes.revise(actor, matter, command.noteId, {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: 'Old',
            body: 'Old',
          }),
          null,
        );
        assert.equal(
          (await notes.sourceV2(actor, matter, command.noteId, span.documentVersionId))?.extraction
            .id,
          span.extractionVersionId,
        );
      });
      const edit = {
        operationId: randomUUID(),
        expectedVersion: 1,
        title: 'Revised human note',
        body: 'My different conclusion does not certify support.',
      };
      const revised = await notes.reviseV2(actor, matter, command.noteId, edit);
      assert.ok(revised);
      await t.test(
        'revisions and receipts retain original immutable evidence after later edits',
        async () => {
          assert.equal(revised.receipt.appliedVersion, 2);
          assert.equal(revised.note.versions[1]?.createdBy, actor);
          const latest = revised.note.versions[1];
          assert.ok(latest);
          assert.equal(latest.schemaVersion, 2);
          if (latest.schemaVersion === 2) assert.deepEqual(latest.evidence, [span]);
          const replay = await notes.createEvidence(actor, matter, command);
          assert.equal(replay?.replay, true);
          assert.equal(replay?.receipt.appliedVersion, 1);
          assert.deepEqual(replay?.receipt, saved.receipt);
          assert.deepEqual(
            (await notes.reviseV2(actor, matter, command.noteId, edit))?.receipt,
            revised.receipt,
          );
          await assert.rejects(
            notes.createEvidence(actor, matter, { ...command, body: 'Changed intent' }),
            (e) => e instanceof MatterAssistantError && e.code === 'REVISION_CONFLICT',
          );
        },
      );
      await t.test(
        'stale and concurrent revisions have one winner and preserve history',
        async () => {
          await assert.rejects(
            notes.reviseV2(actor, matter, command.noteId, { ...edit, operationId: randomUUID() }),
            (e) => e instanceof MatterAssistantError && e.code === 'REVISION_CONFLICT',
          );
          const edits = await Promise.allSettled(
            ['A', 'B'].map((body) =>
              notes.reviseV2(actor, matter, command.noteId, {
                ...edit,
                expectedVersion: 2,
                operationId: randomUUID(),
                body,
              }),
            ),
          );
          assert.equal(edits.filter((r) => r.status === 'fulfilled').length, 1);
          assert.equal((await notes.getV2(actor, matter, command.noteId))?.versions.length, 3);
        },
      );
      await t.test(
        'foreign, missing, duplicate and case-duplicate identities cannot attach',
        async () => {
          assert.equal(
            await notes.preflightEvidence(foreign.principal.id, foreign.matter.id, [span.id]),
            null,
          );
          assert.equal(await notes.preflightEvidence(actor, matter, [randomUUID()]), null);
          await assert.rejects(
            notes.preflightEvidence(actor, matter, [span.id, span.id.toUpperCase()]),
            (e) => e instanceof MatterAssistantError && e.code === 'INPUT_LIMIT',
          );
          assert.equal(await notes.getV2(actor, foreign.matter.id, command.noteId), null);
        },
      );
      await t.test(
        'application role and owner triggers preserve immutable links and exact metadata',
        async () => {
          await assert.rejects(
            app!.query('DELETE FROM workbench.matter_note_evidence WHERE note_id=$1', [
              command.noteId,
            ]),
            (e) => typeof e === 'object' && e !== null && 'code' in e && e.code === '42501',
          );
          await assert.rejects(
            owner!.query('DELETE FROM workbench.matter_note_evidence WHERE note_id=$1', [
              command.noteId,
            ]),
            (e) => typeof e === 'object' && e !== null && 'code' in e && e.code === '55000',
          );
        },
      );
      await t.test(
        'outbox failure rolls back note evidence sources version and receipt before exact retry',
        async () => {
          const attempt = { ...command, noteId: randomUUID(), operationId: randomUUID() };
          await owner!.query(
            `CREATE FUNCTION workbench.owned_fail_evidence_note() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='matter-note-saved' THEN RAISE EXCEPTION 'Owned note outbox failure';END IF;RETURN NEW;END;$$;CREATE TRIGGER owned_fail_evidence_note BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.owned_fail_evidence_note()`,
          );
          try {
            await assert.rejects(
              notes.createEvidence(actor, matter, attempt),
              /Owned note outbox failure/,
            );
          } finally {
            await owner!.query(
              'DROP TRIGGER owned_fail_evidence_note ON workbench.outbox;DROP FUNCTION workbench.owned_fail_evidence_note()',
            );
          }
          for (const table of [
            'matter_note_evidence',
            'matter_note_sources',
            'matter_note_versions',
            'matter_note_operations',
          ])
            assert.equal(
              (
                await owner!.query(`SELECT 1 FROM workbench.${table} WHERE note_id=$1`, [
                  attempt.noteId,
                ])
              ).rowCount,
              0,
            );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.matter_notes WHERE id=$1', [
                attempt.noteId,
              ])
            ).rowCount,
            0,
          );
          assert.equal((await notes.createEvidence(actor, matter, attempt))?.replay, false);
        },
      );
      await t.test('new and legacy commands share one principal operation namespace', async () => {
        const operationId = randomUUID();
        assert.ok(
          await notes.create(actor, matter, {
            noteId: randomUUID(),
            operationId,
            title: 'Legacy',
            body: 'Manual',
            sources: [],
            origin: null,
          }),
        );
        await assert.rejects(
          notes.createEvidence(actor, matter, { ...command, noteId: randomUUID(), operationId }),
          (e) => e instanceof MatterAssistantError && e.code === 'REVISION_CONFLICT',
        );
      });
      await t.test(
        'schema20 database rejects missing profile and incomplete citation shapes under constrained role',
        async () => {
          for (const mutate of [
            (v: Record<string, unknown>) => {
              delete v.schemaVersion;
            },
            (v: Record<string, unknown>) => {
              v.schemaVersion = 2;
            },
            (v: Record<string, unknown>) => {
              v.schemaVersion = 2;
              v.evidence = [span];
            },
          ]) {
            const c = await app!.connect(),
              id = randomUUID(),
              op = randomUUID(),
              version: Record<string, unknown> = {
                schemaVersion: 1,
                noteId: id,
                matterId: matter,
                version: 1,
                title: 'Owned invalid metadata',
                body: 'Owned',
                sources: [],
                origin: null,
                createdBy: actor,
                createdAt: new Date().toISOString(),
                contentSha256: 'f'.repeat(64),
              };
            mutate(version);
            try {
              await c.query('BEGIN');
              await c.query(
                'INSERT INTO workbench.matter_notes(id,firm_id,matter_id,created_by,latest_version,created_at,updated_at) VALUES($1,$2,$3,$4,1,clock_timestamp(),clock_timestamp())',
                [id, f.principal.firmId, matter, actor],
              );
              await c.query(
                'INSERT INTO workbench.matter_note_versions(note_id,version,metadata) VALUES($1,1,$2::jsonb)',
                [id, JSON.stringify(version)],
              );
              await c.query(
                'INSERT INTO workbench.matter_note_operations(actor_id,operation_id,note_id,applied_version,request_sha256) VALUES($1,$2,$3,1,$4)',
                [actor, op, id, 'f'.repeat(64)],
              );
              await c.query(
                "INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,'matter-note-saved',$2,$3::jsonb)",
                [randomUUID(), id, JSON.stringify({ version: 1 })],
              );
              await assert.rejects(
                c.query('COMMIT'),
                (e) => typeof e === 'object' && e !== null && 'code' in e && e.code === '23514',
              );
            } finally {
              await c.query('ROLLBACK');
              c.release();
            }
          }
        },
      );
      await t.test(
        'four-source bound is explicit only after the complete union is authorized',
        async () => {
          const ids = [span.id];
          for (let index = 0; index < 4; index++) {
            const base = f.sources[index % 2]!;
            const documentVersion = { ...base.documentVersion, id: randomUUID() },
              extractionVersion = {
                ...base.extractionVersion,
                id: randomUUID(),
                documentVersionId: documentVersion.id,
              };
            await workbench.storeDocument(actor, matter, {
              documentVersion,
              extractionVersion,
              filename: 'Owned budget.txt',
              warnings: [],
              originalBytes: Buffer.from(base.normalizedText),
            });
            const evidence = createSourceSpan(
              {
                documentVersion,
                extractionVersion,
                id: randomUUID(),
                startByte: 0,
                endByte: 9,
                createdAt: new Date().toISOString(),
              },
              sha256,
            );
            await workbench.storeEvidence(actor, matter, documentVersion.id, evidence);
            ids.push(evidence.id);
          }
          await assert.rejects(
            notes.preflightEvidence(actor, matter, ids),
            (e) => e instanceof MatterAssistantError && e.code === 'INPUT_LIMIT',
          );
          assert.equal(
            await notes.preflightEvidence(foreign.principal.id, foreign.matter.id, ids),
            null,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [actor, span.documentVersionId],
          );
          assert.equal(await notes.preflightEvidence(actor, matter, ids), null);
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
            [actor, span.documentVersionId],
          );
        },
      );
      await t.test(
        'quotation budget accepts exactly65536 UTF8 bytes and rejects one more only after authority',
        async () => {
          const text = '😀'.repeat(16384) + 'a',
            bytes = Buffer.from(text),
            digest = sha256(bytes),
            base = f.sources[0];
          const documentVersion = {
              ...base.documentVersion,
              id: randomUUID(),
              contentSha256: digest,
              byteLength: bytes.byteLength,
            },
            extractionVersion = {
              ...base.extractionVersion,
              id: randomUUID(),
              documentVersionId: documentVersion.id,
              documentContentSha256: digest,
              normalizedText: text,
              textSha256: digest,
            };
          await workbench.storeDocument(actor, matter, {
            documentVersion,
            extractionVersion,
            filename: 'Owned quote budget.txt',
            warnings: [],
            originalBytes: bytes,
          });
          const spans = [];
          for (const endByte of [65536, 65537]) {
            const span = createSourceSpan(
              {
                documentVersion,
                extractionVersion,
                id: randomUUID(),
                startByte: 0,
                endByte,
                createdAt: new Date().toISOString(),
              },
              sha256,
            );
            await workbench.storeEvidence(actor, matter, documentVersion.id, span);
            spans.push(span);
          }
          assert.equal(
            (await notes.preflightEvidence(actor, matter, [spans[0]!.id]))?.evidence[0]?.endByte,
            65536,
          );
          await assert.rejects(
            notes.preflightEvidence(actor, matter, [spans[1]!.id]),
            (e) => e instanceof MatterAssistantError && e.code === 'INPUT_LIMIT',
          );
          await assert.rejects(
            notes.createEvidence(actor, matter, {
              ...command,
              noteId: randomUUID(),
              operationId: randomUUID(),
              evidenceIds: [spans[1]!.id],
            }),
            (e) => e instanceof MatterAssistantError && e.code === 'INPUT_LIMIT',
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [actor, documentVersion.id],
          );
          assert.equal(await notes.preflightEvidence(actor, matter, [spans[1]!.id]), null);
        },
      );
      await t.test(
        'a revocation that wins the source grant lock defeats a concurrent create',
        async () => {
          const blocker = await owner!.connect(),
            attempt = { ...command, noteId: randomUUID(), operationId: randomUUID() };
          let pending: ReturnType<typeof notes.createEvidence> | undefined;
          try {
            await blocker.query('BEGIN');
            await blocker.query(
              'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
              [actor, span.documentVersionId],
            );
            pending = notes.createEvidence(actor, matter, attempt);
            let waiting = false;
            for (let n = 0; n < 100; n++) {
              const state = await owner!.query(
                "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND usename='legal_workbench_app' AND wait_event_type='Lock' AND query LIKE '%lock_authorized_document%'",
              );
              if (state.rowCount) {
                waiting = true;
                break;
              }
              await delay(10);
            }
            assert.ok(waiting, 'Owned create must wait behind source grant revocation');
            await blocker.query('COMMIT');
            assert.equal(await pending, null);
            assert.equal(
              (
                await owner!.query('SELECT 1 FROM workbench.matter_notes WHERE id=$1', [
                  attempt.noteId,
                ])
              ).rowCount,
              0,
            );
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await pending;
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
              [actor, span.documentVersionId],
            );
          }
        },
      );
      await t.test(
        'revocation hides reads revisions source inspection preflight and original replay',
        async () => {
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [actor, span.documentVersionId],
          );
          assert.equal(await notes.getV2(actor, matter, command.noteId), null);
          assert.ok(!(await notes.listV2(actor, matter))?.some((n) => n.noteId === command.noteId));
          assert.equal(
            await notes.sourceV2(actor, matter, command.noteId, span.documentVersionId),
            null,
          );
          assert.equal(await notes.createEvidence(actor, matter, command), null);
          assert.equal(
            await notes.reviseV2(actor, matter, command.noteId, {
              ...edit,
              operationId: randomUUID(),
              expectedVersion: 3,
            }),
            null,
          );
          assert.equal(await notes.preflightEvidence(actor, matter, [span.id]), null);
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName: name, created, pools: [app, owner] });
    }
  },
);
