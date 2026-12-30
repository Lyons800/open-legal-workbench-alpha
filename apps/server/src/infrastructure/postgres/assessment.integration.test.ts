import { MatterNotesRepository } from './matter-notes.js';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  parseContract,
  type CriterionAssessmentsOutput,
  type PromoteAssessmentInput,
} from '@open-legal-workbench/contracts';
import { ModelReviewExecutionError } from '../../application/model-reviewports.js';
import type { AssessmentDraft } from '../../application/assessmentports.js';
import {
  createModelReviewFixture,
  type ModelReviewFixture,
} from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import {
  AssessmentValidationError,
  createAssessmentResult,
  type AssessmentContext,
} from '../../modules/model-review/index.js';
import { planAssessmentDispatch, decodeAssessmentResponse } from '../models/responses.js';
import { AssessmentRepository } from './assessment-repository.js';
import { ModelReviewRepository } from './model-review-repository.js';
import { WorkbenchRepository } from './repository.js';
import { ReviewRepository } from './review-repository.js';
import { TaskRepository } from './task-repository.js';
import { startCandidateHttp } from '../../test-support/candidate-http.js';
import { commitAuthoredPdfFixture } from '../../test-support/pdf-ingestion.js';
import { ownedPreProfileReviewPool } from '../../test-support/historical-review-profile.js';
import { ReviewError } from '../../modules/reviews/index.js';
import { createSourceSpan } from '../../modules/evidence/index.js';
import { prepareApplicationRole } from './application-role.js';
import { migrate } from './migrate.js';
const code = (value: ModelReviewExecutionError['code']) => (error: unknown) =>
  error instanceof ModelReviewExecutionError && error.code === value;
const sqlCode = (value: string) => (error: unknown) =>
  error !== null && typeof error === 'object' && 'code' in error && error.code === value;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

test(
  'version-two assessment publication and human promotion are exact, authorized and atomic',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the isolated PostgreSQL runner');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_assessment_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined, application: pg.Pool | undefined;
    let created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString(), max: 12 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      application = new pg.Pool({ connectionString: appAddress.toString(), max: 12 });
      const repo = new AssessmentRepository(application, {
        planDispatch: planAssessmentDispatch,
        decodeReceipt: decodeAssessmentResponse,
      });
      const legacy = new ModelReviewRepository(application);
      const fixture = () =>
        createModelReviewFixture(owner!, application!, undefined, {
          warnings: [[], ['Owned warning from the uncited amendment extraction.']],
        });
      const submit = (f: ModelReviewFixture) =>
        repo.submit(f.principal.id, f.matter.id, f.review.id, f.input, f.profile);
      const get = (f: ModelReviewFixture, id: string) =>
        repo.get(f.principal.id, f.matter.id, f.review.id, id);
      const expired = async (id: string) => {
        for (let attempt = 0; attempt < 200; attempt++) {
          const result = await owner!.query<{ expired: boolean }>(
            "SELECT (snapshot->'lease'->>'expiresAtMs')::bigint<=floor(extract(epoch FROM clock_timestamp())*1000) AS expired FROM workbench.execution_runs WHERE id=$1",
            [id],
          );
          if (result.rows[0]?.expired) return;
          await delay(10);
        }
        assert.fail('Owned validation lease did not expire');
      };
      const capture = async (
        f: ModelReviewFixture,
        mutate?: (output: CriterionAssessmentsOutput) => void,
        leaseMs = 30000,
        executor = repo,
      ) => {
        const queued = await executor.submit(
          f.principal.id,
          f.matter.id,
          f.review.id,
          f.input,
          f.profile,
        );
        assert.ok(queued);
        const dispatch = await executor.claim(`owned-dispatch-${randomUUID()}`, 30000, [f.profile]);
        assert.ok(dispatch);
        assert.equal(dispatch.runId, queued.id);
        const prepared = await executor.prepareDispatch(dispatch, f.profile);
        assert.ok(prepared);
        const stored = await owner!.query<{ context: AssessmentContext }>(
          'SELECT context FROM workbench.assessment_contexts WHERE run_id=$1',
          [queued.id],
        );
        const context = stored.rows[0]!.context;
        const segment = context.segments.find(
          (item) => item.documentVersionId === f.sources[0].documentVersionId,
        );
        assert.ok(segment);
        const output: CriterionAssessmentsOutput = {
          schemaVersion: 1,
          assessments: [
            {
              criterionId: f.input.criteria[0]!.id,
              outcome: 'evidenced-issue',
              explanation: 'Owned synthetic assessment for inspection, not legal advice.',
              limitations: ['The amendment remains part of the complete input lineage.'],
              citations: [{ segmentId: segment.id, quote: 'Notice is thirty days.' }],
              suggestion: {
                title: 'Check amended notice',
                details: 'Inspect the exact contract and amendment before making a decision.',
              },
            },
          ],
        };
        mutate?.(output);
        const body = Buffer.from(
          JSON.stringify({
            id: 'resp_owned_assessment',
            object: 'response',
            status: 'completed',
            model: f.profile.model,
            error: null,
            incomplete_details: null,
            output: [
              {
                type: 'message',
                role: 'assistant',
                status: 'completed',
                content: [{ type: 'output_text', text: JSON.stringify(output), annotations: [] }],
              },
            ],
            usage: { input_tokens: 31, output_tokens: 17, total_tokens: 48 },
          }),
        );
        assert.equal(sha256(Buffer.from(prepared.body)), prepared.requestSha256);
        assert.equal(
          await executor.storeReceipt(dispatch, {
            bytes: body,
            httpStatus: 200,
            providerRequestId: 'req_owned_assessment',
          }),
          true,
        );
        assert.equal(await executor.parkResponse(dispatch), true);
        const lease = await executor.claimValidation(`owned-validator-${randomUUID()}`, leaseMs, [
          f.profile,
        ]);
        assert.ok(lease);
        assert.equal(lease.runId, queued.id);
        const input = await executor.loadValidation(lease, f.profile);
        assert.ok(input);
        return {
          queued,
          dispatch,
          lease,
          input,
          draft: decodeAssessmentResponse(input),
          prepared,
          body,
        };
      };

      await t.test(
        'a pre-profile review with uncited PDF lineage stays concealed and cannot dispatch',
        async () => {
          const f = await fixture();
          const actor = f.principal.id;
          const matter = f.matter.id;
          const txt = f.sources[0].documentVersionId;
          const pdf = await commitAuthoredPdfFixture(application!, actor, matter);
          const documentId = pdf.staging.documentVersionId;
          const historicalPool = ownedPreProfileReviewPool(application!, documentId);
          const previous = new AssessmentRepository(historicalPool, {
            planDispatch: planAssessmentDispatch,
            decodeReceipt: decodeAssessmentResponse,
          });
          const input = {
            title: 'Owned historical mixed review',
            documentIds: [txt, documentId],
            playbookText: 'Inspect notice.',
          };
          const historical = await new ReviewRepository(historicalPool).create(
            actor,
            matter,
            input,
          );
          await f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: matter,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              documentVersionId: documentId,
              active: true,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned historical processing fixture',
          );

          const old: ModelReviewFixture = {
            ...f,
            review: historical.review,
            input: {
              ...f.input,
              idempotencyKey: randomUUID(),
              expectedReviewRevision: historical.review.revision,
              inputs: [
                { documentVersionId: txt, role: 'contract' as const },
                { documentVersionId: documentId, role: 'amendment' as const },
              ],
            },
          };
          const captured = await capture(old, undefined, 30000, previous);
          const result = await previous.publish(captured.lease, f.profile, captured.draft);
          assert.ok(result);
          const spanId = result.assessments[0]!.spanIds[0]!;
          const workbench = new WorkbenchRepository(application!);
          const span = await workbench.getEvidence(actor, matter, txt, spanId);
          assert.ok(span);
          const manual = await workbench.storeEvidence(actor, matter, txt, {
            ...span,
            id: randomUUID(),
          });
          const pending = await previous.submit(
            actor,
            matter,
            old.review.id,
            {
              ...old.input,
              idempotencyKey: randomUUID(),
            },
            f.profile,
          );
          assert.ok(pending);
          const task = {
            taskId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned review task',
            instructions: 'Inspect the same review.',
            dueOn: null,
            reviewId: old.review.id,
          };
          assert.ok(await new TaskRepository(historicalPool).create(actor, matter, task));
          const tasks = new TaskRepository(application!);
          assert.ok(
            await tasks.create(actor, matter, {
              ...task,
              taskId: randomUUID(),
              operationId: randomUUID(),
              reviewId: null,
            }),
          );
          assert.equal(await tasks.get(actor, matter, task.taskId), null);
          const visibleTasks = await tasks.list(actor, matter);
          assert.ok(visibleTasks);
          assert.equal(visibleTasks.tasks.length, 1);
          assert.equal(visibleTasks.tasks[0]?.subject.kind, 'matter');

          const api = await startCandidateHttp(application!, actor);
          try {
            const base = `/api/matters/${matter}/reviews`;
            const evidence = `/api/matters/${matter}/documents/${txt}/evidence`;
            const files = await api.request(`/api/matters/${matter}/documents`);
            assert.equal(files.status, 409);
            const options = await api.request(`/api/matters/${matter}/review-source-options`);
            assert.equal(options.status, 200);
            const choices = parseContract('document-list', await options.json()).documents;
            assert.deepEqual(
              new Set(choices.map((choice) => choice.id)),
              new Set(f.sources.map((source) => source.documentVersionId)),
            );
            assert.ok(choices.every((choice) => choice.mediaType === 'text/plain'));
            const response = await api.request(base, 'POST', true, input);
            assert.equal(response.status, 409);
            assert.deepEqual(await response.json(), {
              error: {
                code: 'SOURCE_PROFILE_UNSUPPORTED',
                message: 'Review cases support DOCX and TXT sources. Review your source selection.',
              },
            });
            assert.equal(
              (
                await api.request(base, 'POST', true, {
                  ...input,
                  documentIds: [documentId, randomUUID()],
                })
              ).status,
              404,
            );
            assert.equal((await api.request(`${base}/${old.review.id}`)).status, 404);
            assert.equal(
              (await api.request(`${base}/${old.review.id}/edit-proposals`)).status,
              404,
            );
            const v2 = `/api/v2/matters/${matter}/reviews/${old.review.id}`;
            assert.equal((await api.request(`${v2}/assessment-workspace`)).status, 404);
            assert.equal((await api.request(`${v2}/assessments/${result.id}`)).status, 404);
            const list = await api.request(evidence);
            assert.equal(list.status, 200);
            assert.deepEqual(parseContract('evidence-list', await list.json()).spans, [manual]);
            assert.equal((await api.request(`${evidence}/${span.id}`)).status, 404);
            assert.equal((await api.request(`${evidence}/${manual.id}`)).status, 200);

            const supported = await api.request(base, 'POST', true, {
              ...input,
              documentIds: [txt],
            });
            assert.equal(supported.status, 201);
            const reviews = await api.request(base);
            assert.equal(reviews.status, 200);
            const visible = parseContract('review-list', await reviews.json()).reviews;
            assert.equal(visible.length, 2);
            assert.ok(visible.some((entry) => entry.id === f.review.id));
            assert.ok(!visible.some((entry) => entry.id === old.review.id));
          } finally {
            await api.close();
          }
          assert.equal(await repo.get(actor, matter, old.review.id, pending.id), null);
          assert.equal(await legacy.get(actor, matter, old.review.id, pending.id), null);
          assert.equal(await repo.submit(actor, matter, old.review.id, old.input, f.profile), null);
          assert.equal(
            await repo.claim('owned-historical-review-worker', 30_000, [f.profile]),
            null,
          );
          assert.deepEqual(
            (
              await owner!.query(
                `SELECT j.error_code,r.snapshot->>'status' AS status
           FROM workbench.model_review_runs j JOIN workbench.execution_runs r ON r.id=j.id WHERE j.id=$1`,
                [pending.id],
              )
            ).rows,
            [{ error_code: 'ACCESS_REVOKED', status: 'cancelled' }],
          );
        },
      );

      await t.test('human note attachments preserve uncited assessment inputs', async () => {
        const f = await fixture();
        const captured = await capture(f);
        const result = await repo.publish(captured.lease, f.profile, captured.draft);
        assert.ok(result);
        const notes = new MatterNotesRepository(application!);
        const span = await new WorkbenchRepository(application!).getEvidence(
          f.principal.id,
          f.matter.id,
          f.sources[0].documentVersionId,
          result.assessments[0]!.spanIds[0]!,
        );
        assert.ok(span);
        const command = {
          noteId: randomUUID(),
          operationId: randomUUID(),
          title: 'Human assessment evidence note',
          body: 'The quote remains separate from my interpretation.',
          evidenceIds: [span.id],
        };
        const selected = await notes.preflightEvidence(f.principal.id, f.matter.id, [span.id]);
        assert.ok(selected);
        assert.equal(selected.sources.length, 2);
        const made = await notes.createEvidence(f.principal.id, f.matter.id, command);
        assert.ok(made);
        await owner!.query(
          'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
          [f.principal.id, f.sources[1].documentVersionId],
        );
        assert.equal(await notes.getV2(f.principal.id, f.matter.id, command.noteId), null);
        assert.equal(
          await notes.sourceV2(f.principal.id, f.matter.id, command.noteId, span.documentVersionId),
          null,
        );
        assert.equal(await notes.createEvidence(f.principal.id, f.matter.id, command), null);
      });
      await t.test(
        'C context/wire identity is born atomically and legacy v1 cannot observe, claim or mutate it',
        async () => {
          const f = await fixture();
          const queued = await submit(f);
          assert.ok(queued);
          const row = await owner!.query<{
            workflow_version: number;
            request_sha256: string;
            context: AssessmentContext;
          }>(
            `SELECT j.workflow_version,c.request_sha256,c.context FROM workbench.model_review_runs j JOIN workbench.assessment_contexts c ON c.run_id=j.id WHERE j.id=$1`,
            [queued.id],
          );
          assert.equal(row.rows[0]?.workflow_version, 2);
          assert.match(row.rows[0].request_sha256, /^[a-f0-9]{64}$/);
          assert.equal(
            row.rows[0].context.warnings[1]?.warnings[0],
            'Owned warning from the uncited amendment extraction.',
          );
          assert.equal(await legacy.get(f.principal.id, f.matter.id, f.review.id, queued.id), null);
          assert.deepEqual(await legacy.list(f.principal.id, f.matter.id, f.review.id), []);
          assert.equal(
            await legacy.cancel(f.principal.id, f.matter.id, f.review.id, queued.id),
            null,
          );
          assert.equal(await legacy.claim('owned-legacy', 30000, [f.profile]), null);
          await assert.rejects(
            owner!.query('UPDATE workbench.model_review_runs SET workflow_version=1 WHERE id=$1', [
              queued.id,
            ]),
            sqlCode('55000'),
          );
          await assert.rejects(
            owner!.query(
              "UPDATE workbench.assessment_contexts SET requested_model='changed' WHERE run_id=$1",
              [queued.id],
            ),
            sqlCode('55000'),
          );
          await repo.cancel(f.principal.id, f.matter.id, f.review.id, queued.id);
        },
      );

      await t.test(
        'canonical spans/result/receipt/completion/outbox roll back together and exact publication retry returns the original result',
        async () => {
          const f = await fixture();
          const captured = await capture(f);
          const wrong: AssessmentDraft = { ...captured.draft, returnedModel: 'other-owned-model' };
          await assert.rejects(
            repo.publish(captured.lease, f.profile, wrong),
            code('RUN_CONFLICT'),
          );
          await owner!.query(
            `CREATE FUNCTION workbench.fail_assessment_publication_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='assessment.published' THEN RAISE EXCEPTION 'Owned publication failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_assessment_publication_fixture BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.fail_assessment_publication_fixture()`,
          );
          try {
            await assert.rejects(
              repo.publish(captured.lease, f.profile, captured.draft),
              /Owned publication failure/,
            );
          } finally {
            await owner!.query(
              'DROP TRIGGER fail_assessment_publication_fixture ON workbench.outbox; DROP FUNCTION workbench.fail_assessment_publication_fixture()',
            );
          }
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.assessment_results WHERE run_id=$1', [
                captured.queued.id,
              ])
            ).rowCount,
            0,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.evidence_spans WHERE document_version_id=$1',
                [f.sources[0].documentVersionId],
              )
            ).rowCount,
            0,
          );
          assert.equal((await get(f, captured.queued.id))?.phase, 'validating');
          const result = await repo.publish(captured.lease, f.profile, captured.draft);
          assert.ok(result);
          assert.deepEqual(await repo.publish(captured.lease, f.profile, captured.draft), result);
          assert.equal(result.providerResponseId, 'resp_owned_assessment');
          assert.equal(result.providerRequestId, 'req_owned_assessment');
          assert.deepEqual(result.usage, { inputTokens: 31, outputTokens: 17 });
          assert.equal(
            result.warnings.find(
              (item) => item.documentVersionId === f.sources[1].documentVersionId,
            )?.warnings[0],
            'Owned warning from the uncited amendment extraction.',
          );
          const completed = await get(f, captured.queued.id);
          assert.equal(completed?.status, 'completed');
          assert.equal(completed.phase, 'published');
          assert.equal(completed.resultId, result.id);
          const spanId = result.assessments[0]!.spanIds[0]!;
          const span = await new WorkbenchRepository(application!).getEvidenceBinding(
            f.principal.id,
            f.matter.id,
            f.sources[0].documentVersionId,
            spanId,
          );
          assert.ok(span);
          assert.equal(span.span.quote, 'Notice is thirty days.');
          assert.equal(
            span.span.startByte,
            Buffer.from(f.sources[0].normalizedText).indexOf(Buffer.from(span.span.quote)),
          );
          assert.equal(
            (
              await owner!.query(
                "SELECT 1 FROM workbench.outbox WHERE aggregate_id=$1 AND event_type='assessment.published'",
                [captured.queued.id],
              )
            ).rowCount,
            1,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.assessment_publications WHERE run_id=$1',
                [captured.queued.id],
              )
            ).rowCount,
            1,
          );
          assert.deepEqual(
            await repo.getResult(f.principal.id, f.matter.id, f.review.id, result.id),
            result,
          );
          await assert.rejects(
            owner!.query(
              "UPDATE workbench.assessment_results SET metadata=jsonb_set(metadata,'{providerResponseId}','\"changed\"') WHERE id=$1",
              [result.id],
            ),
            sqlCode('55000'),
          );
        },
      );

      await t.test(
        'invalid evidence terminally fails validation while retaining the original bounded response and reservation',
        async () => {
          const f = await fixture();
          const captured = await capture(f, (output) => {
            output.assessments[0]!.citations[0]!.quote = 'This literal text is absent.';
          });
          await assert.rejects(
            repo.publish(captured.lease, f.profile, captured.draft),
            (error: unknown) =>
              error instanceof AssessmentValidationError && error.code === 'INVALID_EVIDENCE',
          );
          assert.equal(
            await repo.failValidation(captured.lease, f.profile, 'INVALID_EVIDENCE'),
            true,
          );
          const failed = await get(f, captured.queued.id);
          assert.equal(failed?.status, 'failed');
          assert.equal(failed.phase, 'response-recorded');
          assert.equal(failed.errorCode, 'INVALID_EVIDENCE');
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.assessment_results WHERE run_id=$1', [
                captured.queued.id,
              ])
            ).rowCount,
            0,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_invocation_receipts WHERE invocation_id=$1',
                [captured.prepared.invocationId],
              )
            ).rowCount,
            1,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_review_budget_reservations WHERE invocation_id=$1',
                [captured.prepared.invocationId],
              )
            ).rowCount,
            1,
          );
        },
      );

      await t.test(
        'publication blocked beyond its lease rolls back every write and a new fence validates the same receipt without inference',
        async () => {
          const f = await fixture();
          const captured = await capture(f, undefined, 1000);
          const blocker = await owner!.connect();
          let blocking = false;
          let pending: ReturnType<AssessmentRepository['publish']> | undefined;
          await owner!.query(
            `CREATE FUNCTION workbench.hold_assessment_publication_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='assessment.published' THEN PERFORM pg_advisory_xact_lock(472031,702); END IF; RETURN NEW; END $$; CREATE TRIGGER hold_assessment_publication_fixture BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.hold_assessment_publication_fixture()`,
          );
          try {
            await blocker.query('BEGIN');
            blocking = true;
            await blocker.query('SELECT pg_advisory_xact_lock(472031,702)');
            pending = repo.publish(captured.lease, f.profile, captured.draft);
            void pending.catch(() => undefined);
            let waiting = false;
            for (let count = 0; count < 100; count++) {
              const waits = await owner!.query<{ count: number }>(
                "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'INSERT INTO workbench.outbox%'",
              );
              if (waits.rows[0]?.count) {
                waiting = true;
                break;
              }
              await delay(10);
            }
            assert.ok(waiting, 'Owned publication reaches its held outbox insert');
            await expired(captured.queued.id);
            await blocker.query('COMMIT');
            blocking = false;
            await assert.rejects(pending, code('RUN_CONFLICT'));
          } finally {
            if (blocking) await blocker.query('ROLLBACK');
            blocker.release();
            if (pending) await pending.catch(() => undefined);
            await owner!.query(
              'DROP TRIGGER hold_assessment_publication_fixture ON workbench.outbox; DROP FUNCTION workbench.hold_assessment_publication_fixture()',
            );
          }
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.assessment_results WHERE run_id=$1', [
                captured.queued.id,
              ])
            ).rowCount,
            0,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.evidence_spans WHERE document_version_id=$1',
                [f.sources[0].documentVersionId],
              )
            ).rowCount,
            0,
          );
          const fresh = await repo.claimValidation('owned-recovery-validator', 30000, [f.profile]);
          assert.ok(fresh);
          assert.ok(fresh.fence > captured.lease.fence);
          assert.equal(await repo.publish(captured.lease, f.profile, captured.draft), null);
          assert.ok(await repo.publish(fresh, f.profile, captured.draft));
        },
      );

      await t.test(
        'promotion is one human-authored v1 finding with CAS, provenance and an idempotent receipt',
        async () => {
          const f = await fixture();
          const captured = await capture(f);
          const result = await repo.publish(captured.lease, f.profile, captured.draft);
          assert.ok(result);
          const criterionId = result.assessments[0]!.criterionId;
          const input: PromoteAssessmentInput = {
            criterionId,
            title: 'Human-edited notice annotation',
            details: 'The lawyer records this annotation after inspection.',
            expectedReviewRevision: f.review.revision,
            idempotencyKey: randomUUID(),
          };
          await assert.rejects(
            repo.promote(f.principal.id, f.matter.id, f.review.id, result.id, criterionId, {
              ...input,
              expectedReviewRevision: f.review.revision + 1,
            }),
            (error: unknown) => error instanceof ReviewError && error.code === 'REVISION_CONFLICT',
          );
          await owner!.query(
            `CREATE FUNCTION workbench.fail_assessment_promotion_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Owned promotion failure'; END $$; CREATE TRIGGER fail_assessment_promotion_fixture BEFORE INSERT ON workbench.assessment_promotions FOR EACH ROW EXECUTE FUNCTION workbench.fail_assessment_promotion_fixture()`,
          );
          try {
            await assert.rejects(
              repo.promote(f.principal.id, f.matter.id, f.review.id, result.id, criterionId, input),
              /Owned promotion failure/,
            );
          } finally {
            await owner!.query(
              'DROP TRIGGER fail_assessment_promotion_fixture ON workbench.assessment_promotions; DROP FUNCTION workbench.fail_assessment_promotion_fixture()',
            );
          }
          assert.equal(
            (await new ReviewRepository(application!).get(f.principal.id, f.matter.id, f.review.id))
              ?.review.revision,
            f.review.revision,
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.review_findings WHERE review_id=$1', [
                f.review.id,
              ])
            ).rowCount,
            0,
          );
          const receipt = await repo.promote(
            f.principal.id,
            f.matter.id,
            f.review.id,
            result.id,
            criterionId,
            input,
          );
          assert.ok(receipt);
          assert.equal(receipt.review.review.revision, f.review.revision + 1);
          assert.equal(receipt.review.findings[0]?.createdBy, f.principal.id);
          assert.equal(receipt.review.findings[0]?.title, input.title);
          assert.deepEqual(receipt.review.findings[0]?.spanIds, result.assessments[0]!.spanIds);
          assert.equal(receipt.provenance.findingId, receipt.review.findings[0]?.id);
          assert.deepEqual(
            await repo.promote(
              f.principal.id,
              f.matter.id,
              f.review.id,
              result.id,
              criterionId,
              input,
            ),
            receipt,
          );
          await assert.rejects(
            repo.promote(f.principal.id, f.matter.id, f.review.id, result.id, criterionId, {
              ...input,
              title: 'Changed arguments',
            }),
            code('RUN_CONFLICT'),
          );
          await assert.rejects(
            repo.promote(f.principal.id, f.matter.id, f.review.id, result.id, criterionId, {
              ...input,
              idempotencyKey: randomUUID(),
            }),
            code('RUN_CONFLICT'),
          );
          const evidence = new WorkbenchRepository(application!);
          const generatedSpanId = result.assessments[0]!.spanIds[0]!;
          const humanSpan = createSourceSpan(
            {
              id: randomUUID(),
              documentVersion: f.sources[0].documentVersion,
              extractionVersion: f.sources[0].extractionVersion,
              startByte: 0,
              endByte: 9,
              createdAt: new Date().toISOString(),
            },
            sha256,
          );
          await evidence.storeEvidence(
            f.principal.id,
            f.matter.id,
            f.sources[0].documentVersionId,
            humanSpan,
          );
          const reviews = new ReviewRepository(application!);
          const smaller = await reviews.create(f.principal.id, f.matter.id, {
            title: 'Owned source-only human case',
            documentIds: [f.sources[0].documentVersionId],
          });
          assert.equal(
            await reviews.addFinding(f.principal.id, f.matter.id, smaller.review.id, {
              title: 'Reject generated-span laundering',
              details: 'The amendment cannot be silently omitted.',
              spanIds: [generatedSpanId],
              expectedRevision: 0,
            }),
            null,
          );
          const humanFinding = await reviews.addFinding(
            f.principal.id,
            f.matter.id,
            smaller.review.id,
            {
              title: 'Ordinary human evidence remains available',
              details: 'This quote was independently saved from the readable source.',
              spanIds: [humanSpan.id],
              expectedRevision: 0,
            },
          );
          assert.ok(humanFinding);
          assert.ok(
            await evidence.getEvidence(
              f.principal.id,
              f.matter.id,
              f.sources[0].documentVersionId,
              generatedSpanId,
            ),
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          assert.equal(
            await repo.getResult(f.principal.id, f.matter.id, f.review.id, result.id),
            null,
          );
          assert.equal(await get(f, captured.queued.id), null);
          assert.equal(
            await repo.promote(
              f.principal.id,
              f.matter.id,
              f.review.id,
              result.id,
              criterionId,
              input,
            ),
            null,
          );
          assert.equal(
            await evidence.getEvidence(
              f.principal.id,
              f.matter.id,
              f.sources[0].documentVersionId,
              generatedSpanId,
            ),
            null,
          );
          assert.equal(
            await evidence.getEvidenceBinding(
              f.principal.id,
              f.matter.id,
              f.sources[0].documentVersionId,
              generatedSpanId,
            ),
            null,
          );
          assert.deepEqual(
            (
              await evidence.listEvidence(
                f.principal.id,
                f.matter.id,
                f.sources[0].documentVersionId,
              )
            ).map((span) => span.id),
            [humanSpan.id],
          );
          assert.ok(
            await evidence.getEvidence(
              f.principal.id,
              f.matter.id,
              f.sources[0].documentVersionId,
              humanSpan.id,
            ),
          );
          assert.equal(await reviews.get(f.principal.id, f.matter.id, f.review.id), null);
          const retainedHumanCase = await reviews.get(
            f.principal.id,
            f.matter.id,
            smaller.review.id,
          );
          assert.deepEqual(retainedHumanCase?.findings[0]?.spanIds, [humanSpan.id]);
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          await assert.rejects(
            owner!.query(
              "UPDATE workbench.assessment_promotions SET criterion_id='changed' WHERE id=$1",
              [receipt.provenance.id],
            ),
            sqlCode('55000'),
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.review_findings WHERE review_id=$1', [
                f.review.id,
              ])
            ).rowCount,
            1,
          );
        },
      );

      await t.test('the nonowner cannot publish a valid result under a different run', async () => {
        const source = await fixture();
        const captured = await capture(source);
        const other = await fixture();
        const wrongRun = await submit(other);
        assert.ok(wrongRun);
        const result = createAssessmentResult(
          captured.input.manifest,
          captured.input.context,
          captured.input.sources,
          captured.draft.output,
          {
            id: randomUUID(),
            invocationId: captured.input.invocationId,
            responseSha256: captured.input.receipt.metadata.responseSha256,
            createdAt: new Date().toISOString(),
            processor: {
              profileId: source.profile.id,
              configurationSha256: source.profile.configurationSha256,
              adapterVersion: captured.input.adapterVersion,
              requestedModel: captured.input.requestedModel,
              returnedModel: captured.draft.returnedModel,
            },
            providerResponseId: captured.draft.providerResponseId,
            providerRequestId: 'req_owned_assessment',
            usage: { inputTokens: 31, outputTokens: 17 },
            newSpanId: randomUUID,
          },
          sha256,
        ).result;
        const client = await application!.connect();
        try {
          await client.query('BEGIN');
          // Stage a valid result as publication itself does before its deferred completion check.
          await client.query(
            `INSERT INTO workbench.assessment_results(id,run_id,invocation_id,response_receipt_id,response_sha256,context_sha256,manifest_sha256,firm_id,matter_id,review_id,input_set_sha256,content_sha256,metadata,created_at)
              VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14)`,
            [
              result.id,
              captured.queued.id,
              captured.input.invocationId,
              captured.input.receipt.metadata.id,
              result.responseSha256,
              result.contextSha256,
              result.manifestSha256,
              source.principal.firmId,
              source.matter.id,
              source.review.id,
              captured.input.manifest.inputSetSha256,
              result.contentSha256,
              JSON.stringify(result),
              result.createdAt,
            ],
          );
          const commit = {
            idempotencyKey: 'owned-cross-run-attempt',
            argumentsSha256: '0'.repeat(64),
            artifactVersionId: result.id,
          };
          await assert.rejects(
            client.query(
              'INSERT INTO workbench.assessment_publications(run_id,result_id,idempotency_key,arguments_sha256,metadata) VALUES($1,$2,$3,$4,$5::jsonb)',
              [
                wrongRun.id,
                result.id,
                commit.idempotencyKey,
                commit.argumentsSha256,
                JSON.stringify(commit),
              ],
            ),
            (error: unknown) =>
              sqlCode('23503')(error) &&
              typeof error === 'object' &&
              error !== null &&
              'constraint' in error &&
              error.constraint === 'assessment_publications_run_id_result_id_fkey',
          );
        } finally {
          await client.query('ROLLBACK');
          client.release();
        }
        assert.equal(
          (
            await owner!.query('SELECT 1 FROM workbench.assessment_results WHERE id=$1', [
              result.id,
            ])
          ).rowCount,
          0,
        );
        await repo.cancel(
          source.principal.id,
          source.matter.id,
          source.review.id,
          captured.queued.id,
        );
        await repo.cancel(other.principal.id, other.matter.id, other.review.id, wrongRun.id);
      });

      await t.test(
        'processing revocation after receipt prevents publication without erasing retained input or budget',
        async () => {
          const f = await fixture();
          const captured = await capture(f);
          await f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: f.matter.id,
              documentVersionId: f.sources[1].documentVersionId,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned validation revoke',
          );
          assert.equal(await repo.publish(captured.lease, f.profile, captured.draft), null);
          assert.equal((await get(f, captured.queued.id))?.status, 'cancelled');
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.assessment_results WHERE run_id=$1', [
                captured.queued.id,
              ])
            ).rowCount,
            0,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_invocation_receipts WHERE invocation_id=$1',
                [captured.prepared.invocationId],
              )
            ).rowCount,
            1,
          );
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
    }
  },
);
