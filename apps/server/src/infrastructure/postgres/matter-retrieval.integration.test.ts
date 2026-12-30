import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import pg from 'pg';
import type {
  DocumentVersion,
  ExtractionVersion,
  MatterRetrievalPlan,
} from '@open-legal-workbench/contracts';
import { MatterRetrieval } from '../../application/matter-retrieval.js';
import { MatterRetrievalError } from '../../application/matter-retrievalports.js';
import { MatterAssistantError } from '../../application/matter-assistantports.js';
import {
  createMatterAssistantContext,
  createMatterNoteVersion,
  retrievalContextSources,
} from '../../modules/matter-assistant/index.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import {
  exerciseMatterRetrieval,
  verifyMatterRetrieval,
} from '../../test-support/matter-retrieval-recovery.js';
import {
  planMatterAssistantDispatch,
  decodeMatterAssistantResponse,
} from '../models/matter-assistant.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { WorkbenchRepository } from './repository.js';
import { MatterAssistantRepository } from './matter-assistant-repository.js';
import { MatterRetrievalRepository } from './matter-retrieval-repository.js';
import { SourceSearchRepository } from './source-search-repository.js';
import { sha256 } from './review-table-records.js';
test(
  'retrieved matter questions freeze exact whole passages and retain complete scope authority through execution',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString }),
      databaseName = `legal_retrieval_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.toString(), max: 6 });
      const f = await createModelReviewFixture(owner, app),
        foreign = await createModelReviewFixture(owner, app),
        actor = f.principal.id,
        matter = f.matter.id;
      const wb = new WorkbenchRepository(app),
        search = new SourceSearchRepository(app),
        plans = new MatterRetrievalRepository(app),
        runs = new MatterAssistantRepository(app, {
          planDispatch: planMatterAssistantDispatch,
          decodeReceipt: decodeMatterAssistantResponse,
        }),
        service = new MatterRetrieval({
          plans,
          runs,
          profiles: [f.profile],
          availableDispatchers: new Set([f.profile.id]),
        });
      const add = async (text: string) => {
        const bytes = Buffer.from(text),
          createdAt = new Date().toISOString();
        const documentVersion: DocumentVersion = {
          schemaVersion: 1,
          id: randomUUID(),
          matterId: matter,
          contentSha256: sha256(bytes),
          byteLength: bytes.length,
          mediaType: 'text/plain',
          createdAt,
        };
        const extractionVersion: ExtractionVersion = {
          schemaVersion: 1,
          id: randomUUID(),
          documentVersionId: documentVersion.id,
          documentContentSha256: documentVersion.contentSha256,
          normalizedText: text,
          textSha256: sha256(bytes),
          textEncoding: 'utf-8',
          extractorId: 'owned-retrieval',
          extractorVersion: '1',
          configurationSha256: 'a'.repeat(64),
          createdAt,
        };
        await wb.storeDocument(actor, matter, {
          documentVersion,
          extractionVersion,
          filename: 'owned.txt',
          warnings: [],
          originalBytes: bytes,
        });
        const expectedRevision = await f.operator.getRevision(f.principal.firmId);
        await f.operator.setSource(
          {
            firmId: f.principal.firmId,
            matterId: matter,
            documentVersionId: documentVersion.id,
            profileId: f.profile.id,
            configurationSha256: f.profile.configurationSha256,
            active: true,
            expectedRevision,
          },
          'Owned retrieval fixture',
        );
        return { documentVersion, extractionVersion };
      };
      await add('Only an unrelated invoice.');
      await add('Independent correspondence.');
      const large = await add(
        `${'Unrelated background. '.repeat(4000)}\ufeffLongnotice Éire é is ninety days. Separate final phrase.`,
      );
      const create = (question = 'What notice is stated?') => ({
        planId: randomUUID(),
        operationId: randomUUID(),
        question,
      });
      await t.test(
        'incomplete indexing, empty matches and unsupported queries are named nondispatchable plans',
        async () => {
          const pending = await service.createPlan(actor, matter, create());
          assert.equal(pending.plan.outcome, 'incomplete-index');
          assert.equal(pending.plan.coverage.pending, 5);
          await assert.rejects(
            service.preflight(actor, matter, pending.plan.id),
            (e) => e instanceof MatterRetrievalError && e.code === 'RETRIEVAL_NOT_READY',
          );
          while (await search.rebuildNext()) {
            /* controller-owned projections */
          }
          for (const [question, outcome] of [
            ['what is the', 'no-searchable-terms'],
            ['zephyrmissing', 'no-matches'],
            ['a'.repeat(1025), 'unsupported-query'],
            [
              'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho',
              'too-many-terms',
            ],
          ] as const) {
            const response = await service.createPlan(actor, matter, create(question));
            assert.equal(response.plan.outcome, outcome);
            await assert.rejects(
              service.submit(actor, matter, {
                runId: randomUUID(),
                operationId: randomUUID(),
                planId: response.plan.id,
                planSha256: response.plan.planSha256,
                profileId: f.profile.id,
                configurationSha256: f.profile.configurationSha256,
              }),
              (e) => e instanceof MatterRetrievalError && e.code === 'RETRIEVAL_NOT_READY',
            );
          }
          assert.equal(
            (await owner!.query('SELECT 1 FROM workbench.matter_assistant_dispatches')).rowCount,
            0,
          );
        },
      );
      let plan: MatterRetrievalPlan;
      const command = create();
      await t.test(
        'natural questions rank canonical passages and replay the immutable plan after index replacement',
        async () => {
          const response = await service.createPlan(actor, matter, command);
          plan = response.plan;
          assert.equal(plan.outcome, 'ready');
          assert.equal(plan.scope.length, 5);
          assert.ok(plan.passages.length > 0);
          assert.deepEqual(plan.terms, ['notice', 'stated']);
          assert.ok(plan.passages.every((hit) => hit.quote.includes('Notice')));
          const copy = await service.createPlan(actor, matter, command);
          assert.deepEqual(copy.plan, plan);
          assert.equal(copy.replay, true);
          await assert.rejects(
            service.createPlan(actor, matter, { ...command, question: 'Changed question.' }),
            (e) => e instanceof MatterRetrievalError && e.code === 'RETRIEVAL_CONFLICT',
          );
          await assert.rejects(
            app!.query(
              'UPDATE workbench.matter_retrieval_plans SET metadata=metadata WHERE id=$1',
              [plan.id],
            ),
          );
          await owner!.query(
            'DELETE FROM workbench.source_search_projections WHERE document_version_id=$1',
            [plan.passages[0]!.documentVersionId],
          );
          assert.deepEqual((await service.plan(actor, matter, plan.id)).plan, plan);
          while (await search.rebuildNext()) {
            /* rebuilt projection cannot rewrite the saved plan */
          }
          assert.equal(await plans.get(foreign.principal.id, matter, plan.id), null);
        },
      );
      await t.test(
        'corrupt candidate ranges fail unavailable instead of producing a plausible saved plan',
        async () => {
          const id = f.sources[0].documentVersionId;
          await owner!.query(
            'UPDATE workbench.source_search_passages SET start_byte=start_byte+1,end_byte=end_byte+1 WHERE document_version_id=$1',
            [id],
          );
          try {
            await assert.rejects(
              service.createPlan(actor, matter, create('notice')),
              (error) =>
                error instanceof MatterRetrievalError && error.code === 'RETRIEVAL_UNAVAILABLE',
            );
          } finally {
            await owner!.query(
              'UPDATE workbench.source_search_passages SET start_byte=start_byte-1,end_byte=end_byte-1 WHERE document_version_id=$1',
              [id],
            );
          }
        },
      );
      await t.test(
        'retrieval accepts a large genuine extraction without fake hashes or sending the full document',
        async () => {
          const longPlan = (await service.createPlan(actor, matter, create('Longnotice'))).plan;
          assert.equal(longPlan.outcome, 'ready');
          assert.equal(longPlan.passages[0]!.documentVersionId, large.documentVersion.id);
          assert.equal(
            longPlan.passages[0]!.extractionTextSha256,
            large.extractionVersion.textSha256,
          );
          assert.ok(Buffer.byteLength(large.extractionVersion.normalizedText) > 65536);
          const ready = await service.preflight(actor, matter, longPlan.id);
          assert.equal(ready.preflight.profiles[0]!.processingAllowed, true);
          const run = await service.submit(actor, matter, {
            runId: randomUUID(),
            operationId: randomUUID(),
            planId: longPlan.id,
            planSha256: longPlan.planSha256,
            profileId: f.profile.id,
            configurationSha256: f.profile.configurationSha256,
          });
          await service.cancel(actor, matter, run.run.id, { operationId: randomUUID() });
        },
      );
      const runInput = () => ({
        runId: randomUUID(),
        operationId: randomUUID(),
        planId: plan.id,
        planSha256: plan.planSha256,
        profileId: f.profile.id,
        configurationSha256: f.profile.configurationSha256,
      });
      let admitted: Awaited<ReturnType<typeof service.submit>>;
      await t.test(
        'all-scope processing authority includes sources never selected or cited',
        async () => {
          const unselected = plan.scope.find(
            (ref) =>
              !retrievalContextSources(plan).some(
                (selected) => selected.documentVersionId === ref.documentVersionId,
              ),
          )!;
          const change = async (active: boolean) =>
            f.operator.setSource(
              {
                firmId: f.principal.firmId,
                matterId: matter,
                documentVersionId: unselected.documentVersionId,
                profileId: f.profile.id,
                configurationSha256: f.profile.configurationSha256,
                active,
                expectedRevision: await f.operator.getRevision(f.principal.firmId),
              },
              'Owned retrieval policy fixture',
            );
          await change(false);
          assert.equal(
            (await service.preflight(actor, matter, plan.id)).preflight.profiles[0]!
              .processingAllowed,
            false,
          );
          await assert.rejects(
            service.submit(actor, matter, runInput()),
            (e) => e instanceof MatterAssistantError && e.code === 'PROCESSING_DENIED',
          );
          await change(true);
          const input = runInput();
          admitted = await service.submit(actor, matter, input);
          assert.equal((await service.submit(actor, matter, input)).replay, true);
          assert.equal(await runs.get(actor, matter, admitted.run.id), null);
          assert.deepEqual(await runs.list(actor, matter), []);
          assert.equal(
            await runs.source(
              actor,
              matter,
              admitted.run.id,
              admitted.run.sources[0]!.documentVersionId,
            ),
            null,
          );
        },
      );
      const lease = await runs.claim('owned-retrieval-dispatch', 60000, [f.profile]);
      assert.ok(lease);
      const prepared = await runs.prepareDispatch(lease, f.profile);
      assert.ok(prepared);
      const context = createMatterAssistantContext(prepared.manifest, prepared.sources, sha256),
        segment = context.segments[0]!;
      await t.test(
        'dispatch freezes exact sent excerpts and forbids stale or duplicate sends',
        async () => {
          assert.equal(prepared.manifest.schemaVersion, 2);
          assert.equal(prepared.manifest.retrieval!.planSha256, plan.planSha256);
          assert.deepEqual(
            context.segments.map((s) => s.text),
            plan.passages.map((p) => p.quote),
          );
          assert.equal(context.segmentPolicyVersion, 'matter-retrieved-passages-v1');
          assert.equal(await runs.prepareDispatch(lease, f.profile), null);
          assert.equal(
            await runs.prepareDispatch({ ...lease, fence: lease.fence + 1 }, f.profile),
            null,
          );
        },
      );
      const output = {
        schemaVersion: 1,
        outcome: 'answered',
        answer: 'Owned provisional answer.',
        explanation: 'Inspect the cited excerpt.',
        limitations: ['Lexical excerpt selection; not a legal completeness assessment.'],
        citations: [{ segmentId: segment.id, quote: segment.text }],
      };
      const receipt = {
        bytes: Buffer.from(
          JSON.stringify({
            id: 'resp_owned_retrieval',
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
      };
      assert.equal(await runs.storeReceipt(lease, receipt), true);
      assert.equal(await runs.parkResponse(lease), true);
      const validationLease = await runs.claimValidation('owned-retrieval-validation', 60000, [
        f.profile,
      ]);
      assert.ok(validationLease);
      const validation = await runs.loadValidation(validationLease, f.profile);
      assert.ok(validation);
      const draft = decodeMatterAssistantResponse(validation),
        result = await runs.publish(validationLease, f.profile, draft);
      assert.ok(result);
      await t.test(
        'validated answer inspection retains the scope; legacy note origin cannot drop uncited dependencies',
        async () => {
          const response = await service.result(actor, matter, admitted.run.id);
          assert.equal(response.result.id, result.id);
          assert.equal(response.plan.scope.length, 5);
          assert.equal(response.result.spans[0]!.startByte, segment.startByte);
          assert.equal(await runs.getResult(actor, matter, admitted.run.id), null);
          assert.equal(
            await runs.createNote(actor, matter, {
              noteId: randomUUID(),
              operationId: randomUUID(),
              title: 'Must not weaken scope',
              body: 'Edited prose',
              sources: result.sources,
              origin: {
                runId: result.runId,
                resultId: result.id,
                resultContentSha256: result.contentSha256,
              },
            }),
            null,
          );
          const version = createMatterNoteVersion(
            {
              noteId: randomUUID(),
              matterId: matter,
              version: 1,
              title: 'Direct SQL cannot weaken scope',
              body: 'Owned prose',
              sources: result.sources,
              origin: {
                runId: result.runId,
                resultId: result.id,
                resultContentSha256: result.contentSha256,
                question: result.question,
                answer: output.answer,
                spans: result.spans,
              },
              createdBy: actor,
              createdAt: new Date().toISOString(),
            },
            sha256,
          );
          const client = await app!.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              'INSERT INTO workbench.matter_notes(id,firm_id,matter_id,created_by,latest_version,created_at,updated_at) VALUES($1,$2,$3,$4,1,$5,$5)',
              [version.noteId, f.principal.firmId, matter, actor, version.createdAt],
            );
            await assert.rejects(
              client.query(
                'INSERT INTO workbench.matter_note_versions(note_id,version,metadata) VALUES($1,1,$2::jsonb)',
                [version.noteId, JSON.stringify(version)],
              ),
              /Retrieved note adoption/,
            );
          } finally {
            await client.query('ROLLBACK');
            client.release();
          }
          const unselected = plan.scope.find(
            (ref) =>
              !result.sources.some(
                (selected) => selected.documentVersionId === ref.documentVersionId,
              ),
          )!;
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [unselected.documentVersionId, actor],
          );
          assert.equal(await plans.get(actor, matter, plan.id), null);
          assert.equal(await runs.get(actor, matter, admitted.run.id, true), null);
          assert.equal(await runs.getResult(actor, matter, admitted.run.id, true), null);
          assert.equal(
            await runs.source(
              actor,
              matter,
              admitted.run.id,
              result.sources[0]!.documentVersionId,
              false,
              true,
            ),
            null,
          );
          assert.deepEqual(await runs.list(actor, matter, true), []);
          const replacementPlan = (await service.createPlan(actor, matter, create())).plan;
          const next = await service.submit(actor, matter, {
            ...runInput(),
            runId: randomUUID(),
            operationId: randomUUID(),
            planId: replacementPlan.id,
            planSha256: replacementPlan.planSha256,
          });
          let sourceLockQueries = 0;
          const trackedPool = new Proxy(app!, {
            get(target, key) {
              if (key !== 'connect') {
                return Reflect.get(target, key) as unknown;
              }
              return async () => {
                const connected = await target.connect();
                return new Proxy(connected, {
                  get(clientTarget, clientKey) {
                    if (clientKey === 'query')
                      return async (text: string, values?: unknown[]) => {
                        if (text.includes('lock_authorized_document')) sourceLockQueries++;
                        return connected.query(text, values);
                      };
                    return Reflect.get(clientTarget, clientKey) as unknown;
                  },
                });
              };
            },
          });
          const history = await new MatterAssistantRepository(trackedPool, {
            planDispatch: planMatterAssistantDispatch,
            decodeReceipt: decodeMatterAssistantResponse,
          }).listRetrieved(actor, matter);
          assert.deepEqual(
            history?.map((item) => item.run.id),
            [next.run.id],
          );
          assert.equal(sourceLockQueries, 1);
          assert.ok(history);
          const first = history[0];
          assert.ok(first);
          assert.equal(Object.hasOwn(first.plan, 'scope'), false);
          await service.cancel(actor, matter, next.run.id, { operationId: randomUUID() });
        },
      );
      await t.test(
        'concurrent exact preview commands reconcile and duplicate plan IDs report a typed conflict',
        async () => {
          const input = create('notice');
          const [first, second] = await Promise.all([
            service.createPlan(actor, matter, input),
            service.createPlan(actor, matter, input),
          ]);
          assert.deepEqual(first.plan, second.plan);
          assert.equal(Number(first.replay) + Number(second.replay), 1);
          await assert.rejects(
            service.createPlan(actor, matter, { ...input, operationId: randomUUID() }),
            (error) => error instanceof MatterRetrievalError && error.code === 'RETRIEVAL_CONFLICT',
          );
        },
      );
      await t.test(
        'portable recovery exercises fresh owner reads and exact operation replay without consuming legacy queues',
        async () => {
          const proof = await exerciseMatterRetrieval({
            actorId: actor,
            matterId: matter,
            service,
            store: runs,
            search,
            profile: f.profile,
            decodeReceipt: decodeMatterAssistantResponse,
            receipt: (request) => {
              const wire = JSON.parse(request.body) as { input: { content: { text: string }[] }[] };
              const owned = JSON.parse(wire.input[0]!.content[0]!.text) as {
                context: { segments: { id: string; text: string }[] };
              };
              const first = owned.context.segments[0]!;
              const peer = JSON.parse(receipt.bytes.toString('utf8')) as {
                output: { content: { text: string }[] }[];
              };
              peer.output[0]!.content[0]!.text = JSON.stringify({
                answer: { ...output, citations: [{ segmentId: first.id, quote: first.text }] },
              });
              return { ...receipt, bytes: Buffer.from(JSON.stringify(peer)) };
            },
          });
          await verifyMatterRetrieval(service, runs, proof);
        },
      );
      await t.test(
        'an actual accessible 501st source is a retained cap dependency and cannot authorize dispatch',
        async () => {
          const cappedMatter = await wb.createMatter(actor, {
            id: randomUUID(),
            reference: 'OWNED-CAP',
            title: 'Owned bounded cap fixture',
            jurisdiction: 'ireland',
          });
          for (let i = 0; i < 501; i++) {
            const bytes = Buffer.from('Owned notice.'),
              createdAt = new Date().toISOString();
            const d: DocumentVersion = {
              schemaVersion: 1,
              id: randomUUID(),
              matterId: cappedMatter.id,
              contentSha256: sha256(bytes),
              mediaType: 'text/plain',
              byteLength: bytes.length,
              createdAt,
            };
            const e: ExtractionVersion = {
              schemaVersion: 1,
              id: randomUUID(),
              documentVersionId: d.id,
              documentContentSha256: d.contentSha256,
              textSha256: sha256(bytes),
              normalizedText: bytes.toString('utf8'),
              textEncoding: 'utf-8',
              extractorId: 'owned-cap',
              extractorVersion: '1',
              configurationSha256: 'a'.repeat(64),
              createdAt,
            };
            await wb.storeDocument(actor, cappedMatter.id, {
              documentVersion: d,
              extractionVersion: e,
              filename: 'owned-cap.txt',
              warnings: [],
              originalBytes: bytes,
            });
          }
          const response = await service.createPlan(actor, cappedMatter.id, create('notice'));
          assert.equal(response.plan.outcome, 'scope-capped');
          assert.equal(response.plan.scope.length, 500);
          assert.ok(response.plan.cappedSentinel);
          assert.equal(response.plan.coverage.total, 500);
          assert.equal(response.plan.coverage.capped, true);
          await assert.rejects(
            service.preflight(actor, cappedMatter.id, response.plan.id),
            (error) =>
              error instanceof MatterRetrievalError && error.code === 'RETRIEVAL_NOT_READY',
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [response.plan.cappedSentinel.documentVersionId, actor],
          );
          assert.equal(await plans.get(actor, cappedMatter.id, response.plan.id), null);
        },
      );
      await t.test(
        'the actual model worker refuses an incompatible ledger before touching queued retrieved work',
        async () => {
          const before = await owner!.query(
            'SELECT id,active,phase,error_code FROM workbench.matter_assistant_runs ORDER BY id',
          );
          const version = await owner!.query<{ sha256: string }>(
            'SELECT sha256 FROM workbench.schema_migrations WHERE version=21',
          );
          assert.ok(version.rows[0]);
          await owner!.query('UPDATE workbench.schema_migrations SET sha256=$1 WHERE version=21', [
            '0'.repeat(64),
          ]);
          try {
            const child = spawnSync(
              process.execPath,
              [fileURLToPath(new URL('../../model-worker.js', import.meta.url)), '--once'],
              {
                env: {
                  PATH: process.env.PATH ?? '/usr/bin:/bin',
                  LEGAL_DATABASE_URL: address.toString(),
                  LEGAL_ASSESSMENT_WORKER_MODE: '1',
                  LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED: '1',
                },
                encoding: 'utf8',
                timeout: 10000,
              },
            );
            assert.equal(child.signal, null);
            assert.equal(child.status, 1);
            assert.match(child.stderr, /Assessment worker refused or unavailable/);
            assert.equal(child.stdout.includes('Assessment worker started.'), false);
            assert.deepEqual(
              (
                await owner!.query(
                  'SELECT id,active,phase,error_code FROM workbench.matter_assistant_runs ORDER BY id',
                )
              ).rows,
              before.rows,
            );
          } finally {
            await owner!.query(
              'UPDATE workbench.schema_migrations SET sha256=$1 WHERE version=21',
              [version.rows[0].sha256],
            );
          }
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
