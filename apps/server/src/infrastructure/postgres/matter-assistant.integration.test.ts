import { parseProcessingConfiguration } from '../../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../../test-support/processing.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import type { MatterAssistantResult } from '@open-legal-workbench/contracts';
import { MatterAssistantError } from '../../application/matter-assistantports.js';
import {
  createMatterAssistantRequest,
  normalizeMatterAssistantSources,
} from '../../modules/matter-assistant/index.js';
import {
  planMatterAssistantDispatch,
  decodeMatterAssistantResponse,
} from '../models/matter-assistant.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { MatterAssistantRepository } from './matter-assistant-repository.js';
import { ReviewTableRepository } from './review-table-repository.js';
import { TableAssistanceRepository } from './table-assistance-repository.js';
import {
  planTableAssistanceDispatch,
  decodeTableAssistanceResponse,
} from '../models/table-assistance.js';
import { ModelReviewRepository } from './model-review-repository.js';
import { sha256 } from './review-table-records.js';
const code = (expected: string) => (e: unknown) =>
  e instanceof MatterAssistantError && e.code === expected;
test(
  'matter assistance and notes preserve exact full source authority, durable execution and independent human versions',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString }),
      name = `legal_matter_${randomUUID().replaceAll('-', '')}`,
      address = new URL(connectionString);
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${name}`);
      created = true;
      address.pathname = `/${name}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: appAddress.toString(), max: 8 });
      const f = await createModelReviewFixture(owner, app),
        foreign = await createModelReviewFixture(owner, app);
      const actor = f.principal.id,
        matter = f.matter.id;
      const sources = normalizeMatterAssistantSources(
          f.sources.map((s) => ({
            documentVersionId: s.documentVersionId,
            documentContentSha256: s.documentVersion.contentSha256,
            extractionVersionId: s.extractionVersionId,
            extractionTextSha256: s.extractionVersion.textSha256,
          })),
        ),
        store = new MatterAssistantRepository(app, {
          planDispatch: planMatterAssistantDispatch,
          decodeReceipt: decodeMatterAssistantResponse,
        });
      const input = () => ({
          runId: randomUUID(),
          operationId: randomUUID(),
          profileId: f.profile.id,
          configurationSha256: f.profile.configurationSha256,
          question: 'What notice is stated?',
          sources,
        }),
        request = input();
      await t.test(
        'preflight and enqueue bind the exact sorted source union and principal-scoped replay',
        async () => {
          assert.equal(
            (await store.preflight(actor, matter, sources, [f.profile]))?.processing[0]?.allowed,
            true,
          );
          const made = await store.submit(actor, matter, request, f.profile);
          assert.equal(made?.run.status, 'queued');
          assert.deepEqual(made?.run.sources, sources);
          assert.equal(made?.run.requestedBy, actor);
          assert.equal((await store.replaySubmit(actor, matter, request))?.replay, true);
          await assert.rejects(
            store.submit(actor, matter, { ...request, question: 'Changed intent' }, f.profile),
            code('RUN_CONFLICT'),
          );
          assert.equal(
            (await owner!.query('SELECT 1 FROM workbench.matter_assistant_runs')).rowCount,
            1,
          );
        },
      );
      await t.test(
        'exact version hashes and duplicate document identities cannot be forged',
        async () => {
          await assert.rejects(
            store.submit(
              actor,
              matter,
              { ...input(), sources: [{ ...sources[0]!, extractionTextSha256: 'f'.repeat(64) }] },
              f.profile,
            ),
          );
          await assert.rejects(
            store.submit(
              actor,
              matter,
              { ...input(), sources: [sources[0]!, sources[0]!] },
              f.profile,
            ),
          );
          assert.equal(await store.submit(actor, foreign.matter.id, input(), f.profile), null);
          assert.equal(await store.get(foreign.principal.id, matter, request.runId), null);
        },
      );
      const lease = await store.claim('owned-matter-dispatch', 60000, [f.profile]);
      assert.ok(lease);
      await t.test('leases reject competing workers and stale fences before dispatch', async () => {
        assert.equal(await store.claim('competing', 60000, [f.profile]), null);
        assert.equal(
          await store.prepareDispatch({ ...lease, fence: lease.fence + 1 }, f.profile),
          null,
        );
      });
      const prepared = await store.prepareDispatch(lease, f.profile);
      assert.ok(prepared);
      const context = createMatterAssistantRequest(
          prepared.manifest,
          prepared.sources,
          sha256,
        ).context,
        segment = context.segments[0]!;
      const output = {
        schemaVersion: 1,
        outcome: 'answered',
        answer: 'Owned notice summary for engineering verification.',
        explanation:
          'Both selected sources were supplied; citation location is mechanically checked.',
        limitations: ['Synthetic result; no legal acceptance.'],
        citations: [{ segmentId: segment.id, quote: segment.text }],
      };
      const receipt = {
        bytes: Buffer.from(
          JSON.stringify({
            id: 'resp_owned_matter',
            object: 'response',
            error: null,
            incomplete_details: null,
            status: 'completed',
            model: f.profile.model,
            output: [
              {
                type: 'message',
                role: 'assistant',
                status: 'completed',
                content: [
                  {
                    type: 'output_text',
                    text: JSON.stringify({ answer: output }),
                    annotations: [],
                  },
                ],
              },
            ],
            usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 },
          }),
        ),
        httpStatus: 200,
        providerRequestId: 'owned-matter-request',
      };
      await t.test(
        'dispatch intent and retained budget hold commit once, with no second send',
        async () => {
          assert.equal(await store.prepareDispatch(lease, f.profile), null);
          assert.equal(
            (await owner!.query('SELECT 1 FROM workbench.matter_assistant_dispatches')).rowCount,
            1,
          );
          assert.equal(
            (await owner!.query('SELECT 1 FROM workbench.matter_assistant_budget_holds')).rowCount,
            1,
          );
          assert.equal(await store.storeReceipt(lease, receipt), true);
          await assert.rejects(
            owner!.query(
              'UPDATE workbench.matter_assistant_receipts SET metadata=metadata WHERE run_id=$1',
              [request.runId],
            ),
            /Immutable/,
          );
          assert.equal(await store.parkResponse(lease), true);
        },
      );
      const validationLease = await store.claimValidation('owned-matter-validation', 60000, [
        f.profile,
      ]);
      assert.ok(validationLease);
      const validation = await store.loadValidation(validationLease, f.profile);
      assert.ok(validation);
      const draft = decodeMatterAssistantResponse(validation);
      let result: MatterAssistantResult;
      await t.test(
        'publication independently decodes durable bytes and refuses plausible worker substitution',
        async () => {
          await assert.rejects(
            store.publish(validationLease, f.profile, {
              ...draft,
              output: { ...output, answer: 'Substituted answer' },
            }),
            code('RUN_CONFLICT'),
          );
          const saved = await store.publish(validationLease, f.profile, draft);
          assert.ok(saved);
          result = saved;
          assert.equal(saved.outcome, 'answered');
          assert.equal(saved.sources.length, 2);
          assert.equal(saved.spans.length, 1);
          assert.equal(saved.spans[0]!.quote, segment.text);
          assert.equal((await store.get(actor, matter, request.runId))?.phase, 'validated');
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.evidence_spans WHERE id=$1', [
                saved.spans[0]!.id,
              ])
            ).rowCount,
            0,
          );
          assert.equal(await store.publish(validationLease, f.profile, draft), null);
        },
      );
      const noteInput = () => ({
        noteId: randomUUID(),
        operationId: randomUUID(),
        title: 'Owned reviewed note',
        body: 'Human interpretation after inspecting source.',
        sources,
        origin: {
          runId: request.runId,
          resultId: result.id,
          resultContentSha256: result.contentSha256,
        },
      });
      let noteId = '';
      let createCommand: ReturnType<typeof noteInput>;
      await t.test(
        'explicit editable note creation preserves machine origin separately with exact result identity',
        async () => {
          createCommand = noteInput();
          noteId = createCommand.noteId;
          const made = await store.createNote(actor, matter, createCommand);
          assert.equal(made?.receipt.appliedVersion, 1);
          assert.equal(made?.note.versions[0]?.body, createCommand.body);
          assert.equal(
            made?.note.versions[0]?.origin?.answer,
            result.outcome === 'answered' ? result.answer : null,
          );
          assert.deepEqual(made?.note.versions[0]?.origin?.spans, result.spans);
          assert.equal((await store.createNote(actor, matter, createCommand))?.replay, true);
          await assert.rejects(
            store.createNote(actor, matter, { ...createCommand, body: 'changed intent' }),
            code('REVISION_CONFLICT'),
          );
          for (const origin of [
            { ...createCommand.origin, resultContentSha256: '0'.repeat(64) },
            { ...createCommand.origin, resultId: randomUUID() },
          ])
            await assert.rejects(
              store.createNote(actor, matter, { ...noteInput(), origin }),
              code('REVISION_CONFLICT'),
            );
          await assert.rejects(
            store.createNote(actor, matter, { ...noteInput(), sources: [sources[0]!] }),
            code('REVISION_CONFLICT'),
          );
        },
      );
      await t.test(
        'CAS note revisions retain all origins/sources and replay the original applied receipt after later edits',
        async () => {
          const change = {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: 'Human note v2',
            body: 'Edited human prose, independent from machine citations.',
          };
          const saved = await store.reviseNote(actor, matter, noteId, change);
          assert.equal(saved?.receipt.appliedVersion, 2);
          assert.deepEqual(saved?.note.versions[1]?.sources, sources);
          assert.deepEqual(saved?.note.versions[1]?.origin, saved?.note.versions[0]?.origin);
          await store.reviseNote(actor, matter, noteId, {
            operationId: randomUUID(),
            expectedVersion: 2,
            title: 'Human v3',
            body: 'Third saved version.',
          });
          const replay = await store.reviseNote(actor, matter, noteId, change);
          assert.equal(replay?.receipt.appliedVersion, 2);
          assert.equal(replay?.note.latestVersion, 3);
          assert.equal(replay?.replay, true);
          await assert.rejects(
            store.reviseNote(actor, matter, noteId, { ...change, operationId: randomUUID() }),
            code('REVISION_CONFLICT'),
          );
          const race = await Promise.allSettled([
            store.reviseNote(actor, matter, noteId, {
              operationId: randomUUID(),
              expectedVersion: 3,
              title: 'RaceA',
              body: 'A',
            }),
            store.reviseNote(actor, matter, noteId, {
              operationId: randomUUID(),
              expectedVersion: 3,
              title: 'RaceB',
              body: 'B',
            }),
          ]);
          assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
          assert.equal(race.filter((r) => r.status === 'rejected').length, 1);
        },
      );
      await t.test(
        'source-free manual notes remain useful without model processing or source selection',
        async () => {
          const command = {
            noteId: randomUUID(),
            operationId: randomUUID(),
            title: 'Meeting note',
            body: 'Human-authored meeting note.',
            sources: [],
            origin: null,
          };
          const saved = await store.createNote(actor, matter, command);
          assert.ok(saved);
          assert.deepEqual(saved.note.versions[0]?.sources, []);
          assert.equal(saved.note.versions[0]?.origin, null);
          assert.equal(await store.getNote(foreign.principal.id, matter, command.noteId), null);
        },
      );
      await t.test(
        'revocation of an uncited source hides results, status, source inspectors, notes and replay',
        async () => {
          const uncited = sources.find(
            (s) => s.documentVersionId !== result.spans[0]!.documentVersionId,
          )!;
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [uncited.documentVersionId, actor],
          );
          assert.equal(await store.get(actor, matter, request.runId), null);
          assert.equal(await store.getResult(actor, matter, request.runId), null);
          assert.equal(
            await store.source(actor, matter, request.runId, result.spans[0]!.documentVersionId),
            null,
          );
          assert.equal(await store.getNote(actor, matter, noteId), null);
          assert.equal(
            await store.source(actor, matter, noteId, result.spans[0]!.documentVersionId, true),
            null,
          );
          assert.equal(await store.createNote(actor, matter, createCommand), null);
          assert.equal((await store.list(actor, matter))?.length, 0);
          assert.equal(
            (await store.listNotes(actor, matter))?.some((n) => n.noteId === noteId),
            false,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [uncited.documentVersionId, actor],
          );
          const source = await store.source(
            actor,
            matter,
            noteId,
            result.spans[0]!.documentVersionId,
            true,
          );
          assert.equal(source?.sources.length, 2);
          assert.equal(source?.extraction.normalizedText, segment.text);
        },
      );
      await t.test('read and human note save need no continuing processor approval', async () => {
        let revision = await f.operator.getRevision(f.principal.firmId);
        ({ revision } = await f.operator.setProfile(
          {
            firmId: f.principal.firmId,
            profileId: f.profile.id,
            configurationSha256: f.profile.configurationSha256,
            active: false,
            expectedRevision: revision,
          },
          'Owned revoke processing',
        ));
        assert.ok(await store.getResult(actor, matter, request.runId));
        assert.ok(await store.createNote(actor, matter, noteInput()));
        await f.operator.setProfile(
          {
            firmId: f.principal.firmId,
            profileId: f.profile.id,
            configurationSha256: f.profile.configurationSha256,
            active: true,
            expectedRevision: revision,
          },
          'Owned restore processing',
        );
      });
      await t.test('queued cancellation is idempotent and cannot be revived', async () => {
        const q = input();
        await store.submit(actor, matter, q, f.profile);
        const operationId = randomUUID();
        assert.equal(
          (await store.cancel(actor, matter, q.runId, operationId))?.run.status,
          'cancelled',
        );
        assert.equal((await store.cancel(actor, matter, q.runId, operationId))?.replay, true);
        assert.equal(await store.claim('cancelled', 60000, [f.profile]), null);
      });
      await t.test(
        'unknown submission retains one invocation, uncertainty trace and budget without redispatch',
        async () => {
          const q = input();
          await store.submit(actor, matter, q, f.profile);
          const claim = await store.claim('uncertain', 60000, [f.profile]);
          assert.ok(claim);
          assert.ok(await store.prepareDispatch(claim, f.profile));
          assert.equal(
            await store.fail(claim, 'DISPATCH_OUTCOME_UNKNOWN', {
              httpStatus: 502,
              providerRequestId: 'owned-uncertain',
            }),
            true,
          );
          assert.equal((await store.get(actor, matter, q.runId))?.phase, 'unknown');
          assert.equal(await store.claim('cannot-resend', 60000, [f.profile]), null);
          assert.equal(
            (await owner!.query('SELECT 1 FROM workbench.matter_assistant_budget_holds')).rowCount,
            2,
          );
        },
      );
      await t.test(
        'shared currency and outstanding holds include matter runs in both old assessment and table dispatch admission',
        async () => {
          await assert.rejects(
            owner!.query(
              "UPDATE workbench.model_review_budget_guards SET currency='GBP' WHERE firm_id=$1 AND profile_id=$2",
              [f.principal.firmId, f.profile.id],
            ),
            /currency/,
          );
          const low = {
            ...f.profile,
            reviewBudget: { ...f.profile.reviewBudget!, maxOutstandingMicros: 200000 },
          };
          const tables = new ReviewTableRepository(app!);
          const criteria = await tables.createCriteria(actor, matter, {
            setId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned budget',
            instructions: '',
            provenance: 'Owned',
            sourceDocumentIds: [],
            criteria: [{ id: randomUUID(), question: 'Notice?', answerType: 'text' }],
          });
          assert.ok(criteria);
          const table = await tables.createTable(actor, matter, {
            tableId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned budget table',
            criteriaSetId: criteria.criteria.set.id,
            criteriaVersion: 1,
            documentIds: [sources[0]!.documentVersionId],
          });
          assert.ok(table);
          const cells = new TableAssistanceRepository(app!, {
            planDispatch: planTableAssistanceDispatch,
            decodeReceipt: decodeTableAssistanceResponse,
          });
          const child = {
            runId: randomUUID(),
            operationId: randomUUID(),
            profileId: low.id,
            configurationSha256: low.configurationSha256,
            expectedCellRevision: 0,
          };
          await cells.submit(
            actor,
            matter,
            table.table.table.id,
            sources[0]!.documentVersionId,
            criteria.criteria.versions[0]!.criteria[0]!.id,
            child,
            low,
          );
          const claim = await cells.claim('shared-table-budget', 60000, [low]);
          assert.ok(claim);
          assert.equal(await cells.prepareDispatch(claim, low), null);
          assert.equal(
            (await cells.get(actor, matter, table.table.table.id, child.runId))?.errorCode,
            'BUDGET_UNAVAILABLE',
          );
          const reviews = new ModelReviewRepository(app!);
          const old = await reviews.submit(
            actor,
            matter,
            f.review.id,
            { ...f.input, idempotencyKey: randomUUID() },
            low,
          );
          assert.ok(old);
          const oldLease = await reviews.claim('shared-assessment-budget', 60000, [low]);
          assert.ok(oldLease);
          assert.equal(await reviews.prepareDispatch(oldLease, low), null);
        },
      );
      await t.test(
        'source revocation before dispatch and after receipt prevents any publication',
        async () => {
          for (const stage of ['queued', 'receipt'] as const) {
            const g = await createModelReviewFixture(owner!, app!);
            const refs = normalizeMatterAssistantSources(
                g.sources.map((s) => ({
                  documentVersionId: s.documentVersionId,
                  documentContentSha256: s.documentVersion.contentSha256,
                  extractionVersionId: s.extractionVersionId,
                  extractionTextSha256: s.extractionVersion.textSha256,
                })),
              ),
              q = { ...input(), sources: refs },
              actor = g.principal.id,
              matter = g.matter.id;
            await store.submit(actor, matter, q, g.profile);
            let claim = await store.claim('revoke-dispatch', 60000, [g.profile]);
            assert.ok(claim);
            if (stage === 'receipt') {
              const prepared = await store.prepareDispatch(claim, g.profile);
              assert.ok(prepared);
              await store.storeReceipt(claim, receipt);
              await store.parkResponse(claim);
              claim = (await store.claimValidation('revoke-validator', 60000, [g.profile]))!;
              assert.ok(claim);
            }
            await owner!.query(
              'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
              [refs[1]!.documentVersionId, actor],
            );
            assert.equal(
              stage === 'queued'
                ? await store.prepareDispatch(claim, g.profile)
                : await store.loadValidation(claim, g.profile),
              null,
            );
            assert.equal(await store.publish(claim, g.profile, draft), null);
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.matter_assistant_results WHERE run_id=$1',
                  [q.runId],
                )
              ).rowCount,
              0,
            );
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
              [refs[1]!.documentVersionId, actor],
            );
            assert.equal(await store.fail(claim, 'ACCESS_REVOKED'), true);
          }
        },
      );
      await t.test(
        'actual lease expiry fences stale receipt writers and captured responses recover without a second inference',
        async () => {
          const g = await createModelReviewFixture(owner!, app!),
            refs = normalizeMatterAssistantSources(
              g.sources.map((s) => ({
                documentVersionId: s.documentVersionId,
                documentContentSha256: s.documentVersion.contentSha256,
                extractionVersionId: s.extractionVersionId,
                extractionTextSha256: s.extractionVersion.textSha256,
              })),
            ),
            q = { ...input(), sources: refs },
            actor = g.principal.id,
            matter = g.matter.id;
          await store.submit(actor, matter, q, g.profile);
          const old = await store.claim('expired-before-send', 100, [g.profile]);
          assert.ok(old);
          await new Promise((resolve) => setTimeout(resolve, 125));
          const lease = await store.claim('replacement', 60000, [g.profile]);
          assert.ok(lease);
          assert.ok(lease.fence > old.fence);
          assert.equal(await store.prepareDispatch(old, g.profile), null);
          const prepared = await store.prepareDispatch(lease, g.profile);
          assert.ok(prepared);
          const context = createMatterAssistantRequest(
              prepared.manifest,
              prepared.sources,
              sha256,
            ).context,
            segment = context.segments[0]!;
          const envelope = JSON.parse(receipt.bytes.toString()) as {
            output: { content: { text: string }[] }[];
          };
          envelope.output[0]!.content[0]!.text = JSON.stringify({
            answer: { ...output, citations: [{ segmentId: segment.id, quote: segment.text }] },
          });
          const ownReceipt = { ...receipt, bytes: Buffer.from(JSON.stringify(envelope)) };
          assert.equal(await store.storeReceipt(old, ownReceipt), false);
          assert.equal(await store.storeReceipt(lease, ownReceipt), true);
          await store.parkResponse(lease);
          const first = await store.claimValidation('expired-validator', 100, [g.profile]);
          assert.ok(first);
          await new Promise((resolve) => setTimeout(resolve, 125));
          const replacement = await store.claimValidation('replacement-validator', 60000, [
            g.profile,
          ]);
          assert.ok(replacement);
          const validation = await store.loadValidation(replacement, g.profile);
          assert.ok(validation);
          assert.equal(
            await store.publish(first, g.profile, decodeMatterAssistantResponse(validation)),
            null,
          );
          assert.ok(
            await store.publish(replacement, g.profile, decodeMatterAssistantResponse(validation)),
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.matter_assistant_dispatches WHERE run_id=$1',
                [q.runId],
              )
            ).rowCount,
            1,
          );
          assert.equal(await store.claim('no-resend-after-recovery', 60000, [g.profile]), null);
        },
      );
      await t.test(
        'expired dispatch becomes unknown and retains exactly one hold instead of redispatching',
        async () => {
          const g = await createModelReviewFixture(owner!, app!),
            refs = normalizeMatterAssistantSources(
              g.sources.map((s) => ({
                documentVersionId: s.documentVersionId,
                documentContentSha256: s.documentVersion.contentSha256,
                extractionVersionId: s.extractionVersionId,
                extractionTextSha256: s.extractionVersion.textSha256,
              })),
            ),
            q = { ...input(), sources: refs },
            actor = g.principal.id,
            matter = g.matter.id;
          await store.submit(actor, matter, q, g.profile);
          const lease = await store.claim('expired-after-send', 100, [g.profile]);
          assert.ok(lease);
          assert.ok(await store.prepareDispatch(lease, g.profile));
          await new Promise((resolve) => setTimeout(resolve, 125));
          assert.equal(await store.claim('no-inference-retry', 60000, [g.profile]), null);
          assert.equal((await store.get(actor, matter, q.runId))?.phase, 'unknown');
          assert.equal(await store.storeReceipt(lease, receipt), false);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.matter_assistant_budget_holds WHERE firm_id=$1',
                [g.principal.firmId],
              )
            ).rowCount,
            1,
          );
        },
      );
      await t.test(
        'cancellation after dispatch prevents late capture and validation while preserving its hold',
        async () => {
          const g = await createModelReviewFixture(owner!, app!),
            refs = normalizeMatterAssistantSources(
              g.sources.map((s) => ({
                documentVersionId: s.documentVersionId,
                documentContentSha256: s.documentVersion.contentSha256,
                extractionVersionId: s.extractionVersionId,
                extractionTextSha256: s.extractionVersion.textSha256,
              })),
            ),
            q = { ...input(), sources: refs };
          await store.submit(g.principal.id, g.matter.id, q, g.profile);
          const lease = await store.claim('cancel-after-send', 60000, [g.profile]);
          assert.ok(lease);
          assert.ok(await store.prepareDispatch(lease, g.profile));
          assert.equal(
            (await store.cancel(g.principal.id, g.matter.id, q.runId, randomUUID()))?.run.status,
            'cancelled',
          );
          assert.equal(await store.storeReceipt(lease, receipt), false);
          assert.equal(await store.publish(lease, g.profile, draft), null);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.matter_assistant_budget_holds WHERE firm_id=$1',
                [g.principal.firmId],
              )
            ).rowCount,
            1,
          );
        },
      );
      await t.test(
        'removed configurations reconcile queued work without credentials or holds',
        async () => {
          const g = await createModelReviewFixture(owner!, app!),
            refs = normalizeMatterAssistantSources(
              g.sources.map((s) => ({
                documentVersionId: s.documentVersionId,
                documentContentSha256: s.documentVersion.contentSha256,
                extractionVersionId: s.extractionVersionId,
                extractionTextSha256: s.extractionVersion.textSha256,
              })),
            ),
            q = { ...input(), sources: refs };
          await store.submit(g.principal.id, g.matter.id, q, g.profile);
          assert.equal(await store.claim('empty-catalog', 60000, []), null);
          assert.equal(
            (await store.get(g.principal.id, g.matter.id, q.runId))?.errorCode,
            'PROCESSOR_UNAVAILABLE',
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.matter_assistant_budget_holds WHERE firm_id=$1',
                [g.principal.firmId],
              )
            ).rowCount,
            0,
          );
        },
      );
      await t.test(
        'old assessment outstanding reservations also deny new matter dispatch in the shared guard',
        async () => {
          const profile = parseProcessingConfiguration({
              schemaVersion: 1,
              profiles: [
                {
                  ...syntheticProcessingConfiguration.profiles[0],
                  reviewBudget: {
                    currency: 'EUR',
                    reservationMicros: 100000,
                    maxOutstandingMicros: 100000,
                    maxConcurrentInvocations: 2,
                  },
                },
              ],
            })[0]!,
            g = await createModelReviewFixture(owner!, app!, profile),
            refs = normalizeMatterAssistantSources(
              g.sources.map((s) => ({
                documentVersionId: s.documentVersionId,
                documentContentSha256: s.documentVersion.contentSha256,
                extractionVersionId: s.extractionVersionId,
                extractionTextSha256: s.extractionVersion.textSha256,
              })),
            ),
            q = { ...input(), configurationSha256: profile.configurationSha256, sources: refs },
            old = new ModelReviewRepository(app!);
          await old.submit(g.principal.id, g.matter.id, g.review.id, g.input, profile);
          const oldLease = await old.claim('old-reservation', 60000, [profile]);
          assert.ok(oldLease);
          assert.ok(await old.prepareDispatch(oldLease, profile));
          await store.submit(g.principal.id, g.matter.id, q, profile);
          const lease = await store.claim('matter-shared-budget', 60000, [profile]);
          assert.ok(lease);
          assert.equal(await store.prepareDispatch(lease, profile), null);
          assert.equal(
            (await store.get(g.principal.id, g.matter.id, q.runId))?.errorCode,
            'BUDGET_UNAVAILABLE',
          );
        },
      );
      await t.test(
        'constrained SQL cannot append source lineage or mismatch extraction/metadata identities after note creation',
        async () => {
          const command = {
            noteId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned immutable lineage',
            body: 'Source-free authored note.',
            sources: [],
            origin: null,
          };
          await store.createNote(actor, matter, command);
          const ref = sources[0]!;
          const add = (document: string, extraction: string, metadata: unknown) =>
            app!.query(
              'INSERT INTO workbench.matter_note_sources(note_id,document_version_id,extraction_version_id,metadata) VALUES($1,$2,$3,$4::jsonb)',
              [command.noteId, document, extraction, JSON.stringify(metadata)],
            );
          await assert.rejects(
            add(ref.documentVersionId, ref.extractionVersionId, ref),
            /Incomplete matter note journal/,
          );
          await assert.rejects(
            add(ref.documentVersionId, sources[1]!.extractionVersionId, {
              ...ref,
              extractionVersionId: sources[1]!.extractionVersionId,
            }),
            /foreign key/,
          );
          await assert.rejects(
            add(ref.documentVersionId, ref.extractionVersionId, {
              ...ref,
              documentVersionId: randomUUID(),
            }),
            /check constraint/,
          );
          await assert.rejects(
            add(ref.documentVersionId, ref.extractionVersionId, {
              documentVersionId: ref.documentVersionId,
              extractionVersionId: ref.extractionVersionId,
            }),
            /check constraint/,
          );
          const foreignRef = {
            documentVersionId: foreign.sources[0].documentVersionId,
            documentContentSha256: foreign.sources[0].documentVersion.contentSha256,
            extractionVersionId: foreign.sources[0].extractionVersionId,
            extractionTextSha256: foreign.sources[0].extractionVersion.textSha256,
          };
          await assert.rejects(
            add(foreignRef.documentVersionId, foreignRef.extractionVersionId, foreignRef),
            /Incomplete matter note journal/,
          );
          assert.deepEqual(
            (await store.getNote(actor, matter, command.noteId))?.versions[0]?.sources,
            [],
          );
          assert.equal(
            (
              await owner!.query(
                "SELECT 1 FROM pg_trigger WHERE tgrelid='workbench.matter_note_sources'::regclass AND tgname='exact_matter_note_sources_journal' AND tgdeferrable AND tginitdeferred",
              )
            ).rowCount,
            1,
          );
        },
      );
      await t.test(
        'a concurrent note revision between authority coordinates and detail returns one coherent snapshot',
        async () => {
          const command = {
            noteId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned snapshot',
            body: 'Original human text.',
            sources: [],
            origin: null,
          };
          await store.createNote(actor, matter, command);
          const observed = Promise.withResolvers<void>(),
            resume = Promise.withResolvers<void>();
          let paused = false;
          const readPool = new Proxy(app!, {
            get(target, key) {
              if (key !== 'connect') return Reflect.get(target, key) as unknown;
              return async () => {
                const client = await target.connect();
                return new Proxy(client, {
                  get(target, key) {
                    if (key !== 'query') return Reflect.get(target, key) as unknown;
                    return async (text: string, values?: unknown[]) => {
                      const response = await target.query(text, values);
                      if (
                        !paused &&
                        text ===
                          'SELECT id,firm_id,matter_id,latest_version FROM workbench.matter_notes WHERE id=$1 AND matter_id=$2'
                      ) {
                        paused = true;
                        observed.resolve();
                        await resume.promise;
                      }
                      return response;
                    };
                  },
                });
              };
            },
          });
          const reader = new MatterAssistantRepository(readPool, {
            planDispatch: planMatterAssistantDispatch,
            decodeReceipt: decodeMatterAssistantResponse,
          });
          const reading = reader.getNote(actor, matter, command.noteId);
          try {
            await observed.promise;
            const edited = await store.reviseNote(actor, matter, command.noteId, {
              operationId: randomUUID(),
              expectedVersion: 1,
              title: command.title,
              body: 'Revision committed while reader awaited source authority.',
            });
            assert.equal(edited?.receipt.appliedVersion, 2);
            resume.resolve();
            const detail = await reading;
            assert.ok(detail);
            assert.equal(detail.latestVersion, 2);
            assert.deepEqual(
              detail.versions.map((v) => v.version),
              [1, 2],
            );
            assert.equal(detail.versions.at(-1)?.version, detail.latestVersion);
          } finally {
            resume.resolve();
            await reading;
          }
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName: name, created, pools: [app, owner] });
    }
  },
);
