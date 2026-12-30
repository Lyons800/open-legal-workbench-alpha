import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import type { ExtractionVersion } from '@open-legal-workbench/contracts';
import { createSourceSpan } from '../../modules/evidence/index.js';
import { MatterConversationNotes } from '../../application/matter-conversation-notes.js';
import { MatterConversations } from '../../application/matter-conversations.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { exerciseMatterConversation } from '../../test-support/matter-conversation-recovery.js';
import {
  exerciseMatterConversationNote,
  verifyMatterConversationNote,
} from '../../test-support/matter-conversation-note-recovery.js';
import { syntheticConversationReceipt } from '../../test-support/conversation-receipt.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { MatterConversationNotesRepository } from './matter-conversation-notes.js';
import { MatterConversationRepository } from './matter-conversation-repository.js';
import { MatterAssistantRepository } from './matter-assistant-repository.js';
import { MatterNotesRepository } from './matter-notes.js';
import { SourceSearchRepository } from './source-search-repository.js';
import { IdentityRepository } from './identity-repository.js';
import { WorkbenchRepository } from './repository.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { sha256 } from './review-table-records.js';
import {
  planMatterAssistantDispatch,
  decodeMatterAssistantResponse,
} from '../models/matter-assistant.js';

test(
  'conversation answer publication preserves immutable full-union authority and note journals',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString }),
      databaseName = `legal_conversation_notes_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const url = new URL(connectionString);
      url.pathname = '/' + databaseName;
      owner = new pg.Pool({ connectionString: url.href });
      await migrate(owner);
      await prepareApplicationRole(owner);
      url.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: url.href, max: 8 });
      const f = await createModelReviewFixture(owner, app),
        actor = f.principal.id,
        matter = f.matter.id;
      const workbench = new WorkbenchRepository(app);
      const addSource = async (text: string) => {
        const bytes = Buffer.from(text),
          now = new Date().toISOString();
        const document = {
          ...f.sources[0].documentVersion,
          id: randomUUID(),
          contentSha256: sha256(bytes),
          byteLength: bytes.length,
          createdAt: now,
        };
        const extraction = {
          ...f.sources[0].extractionVersion,
          id: randomUUID(),
          documentVersionId: document.id,
          documentContentSha256: document.contentSha256,
          normalizedText: text,
          textSha256: sha256(bytes),
          createdAt: now,
        };
        await workbench.storeDocument(actor, matter, {
          documentVersion: document,
          extractionVersion: extraction,
          filename: 'owned-notice.txt',
          warnings: [],
          originalBytes: bytes,
        });
        await f.operator.setSource(
          {
            firmId: f.principal.firmId,
            matterId: matter,
            documentVersionId: document.id,
            profileId: f.profile.id,
            configurationSha256: f.profile.configurationSha256,
            active: true,
            expectedRevision: await f.operator.getRevision(f.principal.firmId),
          },
          'Owned new note fixture source',
        );
        return document.id;
      };
      for (let i = 0; i < 4; i++)
        await addSource(`Owned notice source ${i}. Notice is ninety days. Unicode 😀 e\u0301.\n`);
      const search = new SourceSearchRepository(app);
      while (await search.rebuildNext()) {
        /* owned */
      }
      const conversations = new MatterConversationRepository(app, {
        planDispatch: planMatterAssistantDispatch,
      });
      const runs = new MatterAssistantRepository(app, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      });
      const service = new MatterConversations({
        store: conversations,
        profiles: [f.profile],
        availableDispatchers: new Set([f.profile.id]),
      });
      const thread = await exerciseMatterConversation({
        actorId: actor,
        matterId: matter,
        service,
        store: runs,
        profile: f.profile,
        decodeReceipt: decodeMatterAssistantResponse,
        receipt: syntheticConversationReceipt,
      });
      const notes = new MatterConversationNotesRepository(app),
        facade = new MatterConversationNotes({ store: notes });
      const proof = await exerciseMatterConversationNote(facade, thread);
      const original = (await facade.detail(actor, matter, proof.create.noteId)).versions[0]!;
      assert.equal(original.schemaVersion, 3);
      assert.equal(original.sources.length, 6);
      assert.equal(original.origin.savedRevision, 4);
      await t.test(
        'new repository preserves exact receipts and original citation bytes',
        async () => {
          await verifyMatterConversationNote(
            new MatterConversationNotes({ store: new MatterConversationNotesRepository(app!) }),
            proof,
          );
          const legacy = new MatterNotesRepository(app!);
          assert.equal(await legacy.get(actor, matter, proof.create.noteId), null);
          assert.equal(await legacy.getV2(actor, matter, proof.create.noteId), null);
          assert.deepEqual(await legacy.listV2(actor, matter), []);
        },
      );
      const colleague = await new IdentityRepository(owner).provisionPrincipal(
        { id: randomUUID(), firmId: f.principal.firmId, displayName: 'Owned note colleague' },
        'Owned note permission test',
      );
      await owner.query(
        'INSERT INTO workbench.matter_memberships(principal_id,matter_id,firm_id,active) VALUES($1,$2,$3,true)',
        [colleague.id, matter, f.principal.firmId],
      );
      await owner.query(
        'INSERT INTO workbench.document_access(principal_id,document_version_id,matter_id,firm_id,active) SELECT $1,document_version_id,matter_id,firm_id,true FROM workbench.document_access WHERE principal_id=$2 AND matter_id=$3',
        [colleague.id, actor, matter],
      );
      await t.test(
        'publication shares only selected answer with authorized colleague, never private ancestors',
        async () => {
          assert.equal(
            await conversations.detail(colleague.id, matter, thread.conversationId),
            null,
          );
          const shared = await notes.detail(colleague.id, matter, proof.create.noteId);
          assert.ok(shared);
          assert.deepEqual(shared.versions[0]!.origin, original.origin);
          assert.equal(Object.hasOwn(shared.versions[0]!.origin, 'history'), false);
          assert.equal(
            await notes.create(colleague.id, matter, thread.conversationId, proof.turnId, {
              ...proof.create,
              noteId: randomUUID(),
              operationId: randomUUID(),
            }),
            null,
          );
        },
      );
      await t.test(
        'uncited dependency revocation conceals list/detail/source/revision and exact replay',
        async () => {
          const uncited = original.sources.find(
            (source) =>
              !original.origin.spans.some(
                (span) => span.documentVersionId === source.documentVersionId,
              ),
          );
          assert.ok(uncited);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [actor, uncited.documentVersionId],
          );
          try {
            assert.equal(await notes.detail(actor, matter, proof.create.noteId), null);
            assert.deepEqual(await notes.list(actor, matter), []);
            assert.equal(
              await notes.source(
                actor,
                matter,
                proof.create.noteId,
                original.sources[0]!.documentVersionId,
              ),
              null,
            );
            assert.equal(
              await notes.revise(actor, matter, proof.create.noteId, {
                ...proof.revise,
                operationId: randomUUID(),
                expectedVersion: 2,
              }),
              null,
            );
            assert.equal(
              await notes.create(actor, matter, thread.conversationId, proof.turnId, proof.create),
              null,
            );
            assert.ok(await notes.detail(colleague.id, matter, proof.create.noteId));
          } finally {
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
              [actor, uncited.documentVersionId],
            );
          }
        },
      );
      await t.test(
        'concurrent revised prose uses CAS and atomic receipt/outbox, leaving origin immutable',
        async () => {
          const revised = {
            operationId: randomUUID(),
            expectedVersion: 2,
            title: 'Owned concurrent human revision',
            body: 'Human authored prose 😀 e\u0301.',
          };
          const results = await Promise.all([
            facade.revise(actor, matter, proof.create.noteId, revised),
            facade.revise(actor, matter, proof.create.noteId, revised),
          ]);
          assert.equal(results.filter((item) => item.replay).length, 1);
          await assert.rejects(
            facade.revise(actor, matter, proof.create.noteId, {
              ...revised,
              operationId: randomUUID(),
            }),
          );
          assert.deepEqual(results[0].note.versions.at(-1)!.origin, original.origin);
          assert.equal(
            (
              await owner!.query<{ n: number }>(
                'SELECT count(*)::integer AS n FROM workbench.outbox WHERE aggregate_id=$1 AND event_type=$2',
                [proof.create.noteId, 'matter-note-saved'],
              )
            ).rows[0]!.n,
            3,
          );
        },
      );
      await t.test(
        'later thread growth cannot expand a frozen note or exact receipt scope',
        async () => {
          const made = await service.create(actor, matter, {
            conversationId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned source cut boundary',
          });
          const cid = made.conversation.id;
          const firstPlan = (
            await service.createPlan(actor, matter, cid, {
              planId: randomUUID(),
              operationId: randomUUID(),
              expectedRevision: 0,
              expectedHeadTurnId: null,
              question: 'What notice is stated?',
            })
          ).plan;
          const first = {
            turnId: randomUUID(),
            runId: randomUUID(),
            operationId: randomUUID(),
            expectedRevision: 0,
            expectedHeadTurnId: null,
            planId: firstPlan.id,
            planSha256: firstPlan.planSha256,
            profileId: f.profile.id,
            configurationSha256: f.profile.configurationSha256,
          };
          await service.submit(actor, matter, cid, first);
          const lease = await runs.claimConversation('owned-note-cut-dispatch', 60000, [f.profile]);
          assert.ok(lease);
          const prepared = await runs.prepareDispatch(lease, f.profile);
          assert.ok(prepared);
          assert.equal(
            await runs.storeReceipt(lease, syntheticConversationReceipt(prepared, f.profile)),
            true,
          );
          assert.equal(await runs.parkResponse(lease), true);
          const validation = await runs.claimConversationValidation(
            'owned-note-cut-validation',
            60000,
            [f.profile],
          );
          assert.ok(validation);
          const validationInput = await runs.loadValidation(validation, f.profile);
          assert.ok(validationInput);
          const result = await runs.publish(
            validation,
            f.profile,
            decodeMatterAssistantResponse(validationInput),
          );
          assert.ok(result);
          const command = {
            noteId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned frozen answer',
            body: 'Human prose stays attached to the original exact cut.',
            expectedConversationRevision: 1,
            expectedHeadTurnId: first.turnId,
            resultId: result.id,
            resultContentSha256: result.contentSha256,
          };
          const saved = await facade.create(actor, matter, cid, first.turnId, command);
          const latestDocument = await addSource(
            'Owned later notice source. Notice is one hundred days.',
          );
          while (await search.rebuildNext()) {
            /* owned */
          }
          const nextPlan = (
            await service.createPlan(actor, matter, cid, {
              planId: randomUUID(),
              operationId: randomUUID(),
              expectedRevision: 1,
              expectedHeadTurnId: first.turnId,
              question: 'What notice is stated?',
            })
          ).plan;
          const next = {
            ...first,
            turnId: randomUUID(),
            runId: randomUUID(),
            operationId: randomUUID(),
            expectedRevision: 1,
            expectedHeadTurnId: first.turnId,
            planId: nextPlan.id,
            planSha256: nextPlan.planSha256,
          };
          await service.submit(actor, matter, cid, next);
          await assert.rejects(
            facade.create(actor, matter, cid, first.turnId, {
              ...command,
              noteId: randomUUID(),
              operationId: randomUUID(),
            }),
          );
          const currentSave = await facade.create(actor, matter, cid, first.turnId, {
            ...command,
            noteId: randomUUID(),
            operationId: randomUUID(),
            expectedConversationRevision: 2,
            expectedHeadTurnId: next.turnId,
          });
          assert.equal(currentSave.note.versions[0]!.sources.length, 7);
          const staleId = randomUUID();
          const c = await app!.connect();
          try {
            await c.query('BEGIN');
            await c.query(
              'INSERT INTO workbench.matter_notes(id,firm_id,matter_id,created_by,latest_version,created_at,updated_at) VALUES($1,$2,$3,$4,1,clock_timestamp(),clock_timestamp())',
              [staleId, f.principal.firmId, matter, actor],
            );
            const origin = saved.note.versions[0]!.origin!;
            assert.equal('savedRevision' in origin, true);
            if (!('savedRevision' in origin)) throw new Error('Wrong saved fixture origin.');
            await assert.rejects(
              c.query(
                'INSERT INTO workbench.matter_note_conversation_origins(note_id,conversation_id,turn_id,saved_head_turn_id,saved_revision,result_id,metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
                [staleId, cid, first.turnId, first.turnId, 1, result.id, JSON.stringify(origin)],
              ),
              /Stale conversation note publication/,
            );
          } finally {
            await c.query('ROLLBACK');
            c.release();
          }
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [actor, latestDocument],
          );
          try {
            assert.equal(await conversations.detail(actor, matter, cid), null);
            const replay = await facade.create(actor, matter, cid, first.turnId, command);
            assert.equal(replay.replay, true);
            assert.deepEqual(replay.note, saved.note);
            assert.equal(await notes.detail(actor, matter, currentSave.note.id), null);
            assert.ok(await notes.detail(actor, matter, saved.note.id));
          } finally {
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
              [actor, latestDocument],
            );
          }
          await service.cancel(actor, matter, cid, next.turnId, { operationId: randomUUID() });
        },
      );
      await t.test(
        'processing denial does not remove saved human work or exact save replay',
        async () => {
          await f.operator.setMatter(
            {
              firmId: f.principal.firmId,
              principalId: actor,
              matterId: matter,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned saved-note manual mode',
          );
          assert.ok(await notes.detail(actor, matter, proof.create.noteId));
          assert.equal(
            (await notes.create(actor, matter, thread.conversationId, proof.turnId, proof.create))
              ?.replay,
            true,
          );
        },
      );
      await t.test(
        'least-privileged role cannot alter immutable provenance or write incomplete journal',
        async () => {
          await assert.rejects(
            app!.query(
              'UPDATE workbench.matter_note_conversation_origins SET saved_revision=1 WHERE note_id=$1',
              [proof.create.noteId],
            ),
            /permission denied/,
          );
          await assert.rejects(
            app!.query('DELETE FROM workbench.matter_note_conversation_origins WHERE note_id=$1', [
              proof.create.noteId,
            ]),
            /permission denied/,
          );
          await assert.rejects(
            app!.query(
              'INSERT INTO workbench.matter_note_versions(note_id,version,metadata) VALUES($1,4,$2::jsonb)',
              [proof.create.noteId, JSON.stringify({ ...original, version: 4 })],
            ),
            /Incomplete matter note journal/,
          );
          assert.equal((await facade.detail(actor, matter, proof.create.noteId)).latestVersion, 3);
        },
      );
      await t.test(
        'v3 note commands canonicalize UUID aliases without changing receipts or access',
        async () => {
          const upper = (id: string) => id.toUpperCase();
          const command = {
            ...proof.create,
            noteId: upper(randomUUID()),
            operationId: upper(randomUUID()),
            expectedHeadTurnId: upper(proof.create.expectedHeadTurnId),
            resultId: upper(proof.create.resultId),
          };
          const saved = await facade.create(
            upper(actor),
            upper(matter),
            upper(thread.conversationId),
            upper(proof.turnId),
            command,
          );
          const noteId = command.noteId.toLowerCase();
          assert.equal(saved.note.id, noteId);
          const replay = await facade.create(
            actor,
            matter,
            thread.conversationId,
            proof.turnId,
            command,
          );
          assert.equal(replay.replay, true);
          assert.deepEqual(replay.receipt, saved.receipt);
          assert.ok(
            (await facade.list(upper(actor), upper(matter))).notes.some(
              (note) => note.noteId === noteId,
            ),
          );
          assert.deepEqual(
            await facade.detail(upper(actor), upper(matter), upper(noteId)),
            saved.note,
          );
          const source = saved.note.versions[0]!.sources[0]!;
          const opened = await facade.source(
            upper(actor),
            upper(matter),
            upper(noteId),
            upper(source.documentVersionId),
          );
          assert.equal(opened.extraction.id, source.extractionVersionId);
          const revision = {
            operationId: upper(randomUUID()),
            expectedVersion: 1,
            title: 'Canonical UUID revision',
            body: 'One immutable receipt across UUID letter case.',
          };
          const revised = await facade.revise(upper(actor), upper(matter), upper(noteId), revision);
          assert.equal(revised.receipt.appliedVersion, 2);
          const revisedReplay = await facade.revise(actor, matter, noteId, {
            ...revision,
            operationId: revision.operationId.toLowerCase(),
          });
          assert.equal(revisedReplay.replay, true);
          assert.deepEqual(revisedReplay.receipt, revised.receipt);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [actor, source.documentVersionId],
          );
          try {
            assert.equal(await notes.detail(upper(actor), upper(matter), upper(noteId)), null);
            assert.equal(
              await notes.source(
                upper(actor),
                upper(matter),
                upper(noteId),
                upper(source.documentVersionId),
              ),
              null,
            );
            assert.ok(
              !(await facade.list(upper(actor), upper(matter))).notes.some(
                (note) => note.noteId === noteId,
              ),
            );
            assert.equal(
              await notes.create(
                upper(actor),
                upper(matter),
                upper(thread.conversationId),
                upper(proof.turnId),
                command,
              ),
              null,
            );
          } finally {
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
              [actor, source.documentVersionId],
            );
          }
        },
      );
      await t.test(
        'legacy notes retain exact later extractions and independent same-original bindings in v3',
        async () => {
          const documentId = await addSource('Owned initial extraction 😀.');
          const source = await workbench.getDocument(actor, matter, documentId);
          assert.ok(source);
          const prefix = source.extractionVersion.normalizedText + '\n';
          const laterText = prefix + 'Owned later extraction e\u0301 😀.';
          const later = {
            ...source.extractionVersion,
            id: randomUUID(),
            normalizedText: laterText,
            textSha256: sha256(Buffer.from(laterText)),
            createdAt: new Date().toISOString(),
          };
          await owner!.query(
            'INSERT INTO workbench.extraction_versions(id,document_version_id,metadata) VALUES($1,$2,$3::jsonb)',
            [later.id, documentId, JSON.stringify(later)],
          );
          const legacy = new MatterNotesRepository(app!);
          const ref = (extraction: ExtractionVersion) => ({
            documentVersionId: documentId,
            documentContentSha256: source.documentVersion.contentSha256,
            extractionVersionId: extraction.id,
            extractionTextSha256: extraction.textSha256,
          });
          const manual = async (extraction: ExtractionVersion) => {
            const input = {
              noteId: randomUUID(),
              operationId: randomUUID(),
              title: 'Exact immutable extraction note',
              body: 'Human prose bound to one extraction.',
              sources: [ref(extraction)],
              origin: null,
            };
            assert.ok(await legacy.create(actor, matter, input));
            return input.noteId;
          };
          const laterNote = await manual(later);
          assert.ok(
            (await facade.list(actor, matter)).notes.some((note) => note.noteId === laterNote),
          );
          const initialNote = await manual(source.extractionVersion);
          const evidence = createSourceSpan(
            {
              documentVersion: source.documentVersion,
              extractionVersion: later,
              id: randomUUID(),
              startByte: Buffer.byteLength(prefix),
              endByte: Buffer.byteLength(laterText),
              createdAt: new Date().toISOString(),
            },
            sha256,
          );
          await workbench.storeEvidence(actor, matter, documentId, evidence);
          const evidenceNote = randomUUID();
          assert.ok(
            await legacy.createEvidence(actor, matter, {
              noteId: evidenceNote,
              operationId: randomUUID(),
              title: 'Later extraction evidence note',
              body: 'Human evidence retains its exact later extraction.',
              evidenceIds: [evidence.id],
            }),
          );
          const expected = [
            { id: initialNote, extraction: source.extractionVersion, schema: 1 },
            { id: laterNote, extraction: later, schema: 1 },
            { id: evidenceNote, extraction: later, schema: 2 },
          ];
          const listed = (await facade.list(actor, matter)).notes;
          for (const note of expected) {
            const summary = listed.find((item) => item.noteId === note.id);
            assert.ok(summary);
            assert.equal(summary.schemaVersion, note.schema);
            const detail = await facade.detail(actor, matter, note.id);
            assert.equal(detail.versions[0]!.sources[0]!.extractionVersionId, note.extraction.id);
            const opened = await facade.source(actor, matter, note.id, documentId);
            assert.equal(opened.extraction.id, note.extraction.id);
            assert.equal(opened.extraction.normalizedText, note.extraction.normalizedText);
          }
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [actor, documentId],
          );
          try {
            const concealed = (await facade.list(actor, matter)).notes;
            for (const note of expected) {
              assert.ok(!concealed.some((item) => item.noteId === note.id));
              assert.equal(await notes.detail(actor, matter, note.id), null);
              assert.equal(await notes.source(actor, matter, note.id, documentId), null);
            }
          } finally {
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
              [actor, documentId],
            );
          }
          for (const note of expected)
            assert.ok(
              (await facade.list(actor, matter)).notes.some((item) => item.noteId === note.id),
            );
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
