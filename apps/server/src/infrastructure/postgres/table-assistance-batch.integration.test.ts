import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import type { CreateTableAssistanceBatchInput } from '@open-legal-workbench/contracts';
import { TableAssistance } from '../../application/table-assistance.js';
import { createTableAssistanceRequest } from '../../modules/table-assistance/index.js';
import type { TableAssistanceDraft } from '../../application/table-assistanceports.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { planTableAssistanceDispatch } from '../models/table-assistance.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { TableAssistanceRepository } from './table-assistance-repository.js';
import { ReviewTableRepository } from './review-table-repository.js';

test(
  'selected-cell batches preserve atomic consent, current authority and independent durable children',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Owned disposable PostgreSQL required');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_batch_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined, app: pg.Pool | undefined;
    let created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString(), max: 8 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.toString(), max: 8 });
      const tables = new ReviewTableRepository(app);
      const store = new TableAssistanceRepository(app, {
        planDispatch: planTableAssistanceDispatch,
        decodeReceipt: (input) =>
          JSON.parse(Buffer.from(input.receipt.bytes).toString('utf8')) as TableAssistanceDraft,
      });
      const fixture = async () => {
        const f = await createModelReviewFixture(owner!, app!);
        const actor = f.principal.id,
          matter = f.matter.id;
        const criteria = await tables.createCriteria(actor, matter, {
          setId: randomUUID(),
          operationId: randomUUID(),
          title: 'Owned batch questions',
          instructions: 'Inspect each exact row independently.',
          provenance: 'Owned synthetic batch fixture',
          sourceDocumentIds: [f.sources[1].documentVersionId],
          criteria: [0, 1, 2].map((n) => ({
            id: randomUUID(),
            question: `Owned question ${n + 1}?`,
            answerType: 'boolean' as const,
          })),
        });
        assert.ok(criteria);
        const made = await tables.createTable(actor, matter, {
          tableId: randomUUID(),
          operationId: randomUUID(),
          title: 'Owned batch table',
          criteriaSetId: criteria.criteria.set.id,
          criteriaVersion: 1,
          documentIds: [f.sources[0].documentVersionId],
        });
        assert.ok(made);
        const table = made.table.table.id;
        const input: CreateTableAssistanceBatchInput = {
          batchId: randomUUID(),
          operationId: randomUUID(),
          profileId: f.profile.id,
          configurationSha256: f.profile.configurationSha256,
          cells: made.table.cells.slice(0, 2).map((cell) => ({
            rowDocumentVersionId: cell.rowDocumentVersionId,
            criterionId: cell.criterionId,
            expectedCellRevision: cell.revision,
          })),
        };
        return { f, actor, matter, table, input };
      };
      const counts = async (
        subject: string,
        matterId: string,
        tableId: string,
        batchId: string,
      ) => {
        const result = await owner!.query<{
          child_runs: number;
          execution_runs: number;
          batches: number;
          items: number;
          child_operations: number;
          batch_operations: number;
          matter_outbox: number;
        }>(
          `SELECT
          (SELECT count(*)::integer FROM workbench.table_assistance_runs WHERE table_id=$3) AS child_runs,
          (SELECT count(*)::integer FROM workbench.execution_runs WHERE matter_id=$2) AS execution_runs,
          (SELECT count(*)::integer FROM workbench.table_assistance_batches WHERE id=$4) AS batches,
          (SELECT count(*)::integer FROM workbench.table_assistance_batch_items WHERE batch_id=$4) AS items,
          (SELECT count(*)::integer FROM workbench.table_assistance_operations WHERE actor_id=$1) AS child_operations,
          (SELECT count(*)::integer FROM workbench.table_assistance_batch_operations WHERE actor_id=$1) AS batch_operations,
          (SELECT count(*)::integer FROM workbench.outbox WHERE payload->>'matterId'=$2::text) AS matter_outbox`,
          [subject, matterId, tableId, batchId],
        );
        return result.rows[0];
      };
      const a = await fixture();
      const { actor, matter, table, input, f } = a;
      const firstAdmissions = await Promise.all([
        store.submitBatch(actor, matter, table, input, f.profile),
        store.submitBatch(actor, matter, table, input, f.profile),
      ]);
      const admitted = firstAdmissions.find((reply) => reply?.replay === false);
      assert.ok(admitted);
      await t.test(
        'concurrent first admission and later exact replay retain one ordered child set',
        async () => {
          assert.equal(firstAdmissions.filter((reply) => reply?.replay === false).length, 1);
          assert.equal(firstAdmissions.filter((reply) => reply?.replay === true).length, 1);
          for (const reply of firstAdmissions)
            assert.deepEqual(reply?.batch.cells, admitted.batch.cells);
          const replies = await Promise.all([
            store.submitBatch(actor, matter, table, input, f.profile),
            store.submitBatch(actor, matter, table, input, f.profile),
          ]);
          for (const reply of replies) {
            assert.equal(reply?.replay, true);
            assert.deepEqual(
              reply?.batch.cells.map((cell) => cell.run.id),
              admitted.batch.cells.map((cell) => cell.run.id),
            );
          }
          assert.equal(admitted.batch.selectedCount, 2);
          assert.equal(admitted.batch.counts.queued, 2);
          assert.equal(
            (
              await store.getBatch(
                actor.toUpperCase(),
                matter.toUpperCase(),
                table.toUpperCase(),
                input.batchId.toUpperCase(),
              )
            )?.id,
            input.batchId,
          );
          assert.equal(
            (
              await store.listBatches(
                actor.toUpperCase(),
                matter.toUpperCase(),
                table.toUpperCase(),
              )
            )?.[0]?.id,
            input.batchId,
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.table_assistance_batches WHERE id=$1', [
                input.batchId,
              ])
            ).rowCount,
            1,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_batch_items WHERE batch_id=$1',
                [input.batchId],
              )
            ).rowCount,
            2,
          );
        },
      );
      await t.test(
        'same operation changed selection or processor refuses without replacing intent',
        async () => {
          await assert.rejects(
            store.submitBatch(
              actor,
              matter,
              table,
              { ...input, cells: [...input.cells].reverse() },
              f.profile,
            ),
          );
          await assert.rejects(
            store.submitBatch(
              actor,
              matter,
              table,
              { ...input, cells: [input.cells[0]!] },
              f.profile,
            ),
          );
          const facade = new TableAssistance({
            store,
            profiles: [],
            availableDispatchers: new Set(),
          });
          assert.equal((await facade.submitBatch(actor, matter, table, input)).replay, true);
          await assert.rejects(
            facade.submitBatch(actor, matter, table, {
              ...input,
              configurationSha256: 'b'.repeat(64),
            }),
          );
        },
      );
      await t.test(
        'foreign and uncited-source revocation deny before detail, list, replay or cancel',
        async () => {
          const foreign = await createModelReviewFixture(owner!, app!);
          assert.equal(
            await store.getBatch(foreign.principal.id, matter, table, input.batchId),
            null,
          );
          assert.equal(await store.getBatch(actor, foreign.matter.id, table, input.batchId), null);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
          assert.equal(await store.getBatch(actor, matter, table, input.batchId), null);
          assert.equal(await store.listBatches(actor, matter, table), null);
          assert.equal(await store.replaySubmitBatch(actor, matter, table, input), null);
          assert.equal(
            await store.cancelBatch(actor, matter, table, input.batchId, randomUUID()),
            null,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
          assert.ok(await store.getBatch(actor, matter, table, input.batchId));
        },
      );
      await t.test('batch records are immutable and ordinary answers are untouched', async () => {
        await assert.rejects(
          app!.query(
            'UPDATE workbench.table_assistance_batches SET manifest_sha256=manifest_sha256 WHERE id=$1',
            [input.batchId],
          ),
        );
        await assert.rejects(
          app!.query('DELETE FROM workbench.table_assistance_batch_items WHERE batch_id=$1', [
            input.batchId,
          ]),
        );
        assert.ok(
          (await tables.getTable(actor, matter, table))?.cells.every(
            (cell) => cell.revision === 0 && cell.answer.state === 'unanswered',
          ),
        );
      });
      await t.test(
        'unknown dispatch remains terminal and cancellation retains hold and child identities',
        async () => {
          const lease = await store.claim('owned-batch-worker', 60_000, [f.profile]);
          assert.ok(lease);
          assert.ok(await store.prepareDispatch(lease, f.profile));
          assert.equal(await store.fail(lease, 'DISPATCH_OUTCOME_UNKNOWN'), true);
          const operationId = randomUUID();
          const cancelled = await store.cancelBatch(
            actor,
            matter,
            table,
            input.batchId,
            operationId,
          );
          assert.ok(cancelled);
          assert.equal(cancelled.batch.status, 'finished');
          assert.equal(cancelled.batch.counts.unknown, 1);
          assert.equal(cancelled.batch.counts.failed, 1);
          assert.equal(cancelled.batch.counts.cancelled, 1);
          assert.equal(
            (await store.cancelBatch(actor, matter, table, input.batchId, operationId))?.replay,
            true,
          );
          const ids = admitted.batch.cells.map((cell) => cell.run.id);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_budget_holds b JOIN workbench.table_assistance_dispatches d ON d.invocation_id=b.invocation_id WHERE d.run_id=ANY($1::uuid[])',
                [ids],
              )
            ).rowCount,
            1,
          );
          assert.equal(await store.claim('owned-recovery-worker', 60_000, [f.profile]), null);
          assert.deepEqual(
            (await store.getBatch(actor, matter, table, input.batchId))?.cells.map(
              (cell) => cell.run.id,
            ),
            ids,
          );
        },
      );
      await t.test(
        'locked or stale selected cell refuses the whole admission without hidden children',
        async () => {
          const b = await fixture();
          const selected = b.input.cells[1]!;
          await tables.changeCell(
            b.actor,
            b.matter,
            b.table,
            selected.rowDocumentVersionId,
            selected.criterionId,
            { kind: 'lock', locked: true, expectedRevision: 0, operationId: randomUUID() },
          );
          await assert.rejects(store.submitBatch(b.actor, b.matter, b.table, b.input, b.f.profile));
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_runs WHERE table_id=$1',
                [b.table],
              )
            ).rowCount,
            0,
          );
          assert.deepEqual(await store.listBatches(b.actor, b.matter, b.table), []);
          await tables.changeCell(
            b.actor,
            b.matter,
            b.table,
            selected.rowDocumentVersionId,
            selected.criterionId,
            { kind: 'lock', locked: false, expectedRevision: 1, operationId: randomUUID() },
          );
          await assert.rejects(store.submitBatch(b.actor, b.matter, b.table, b.input, b.f.profile));
          const fresh = {
            ...b.input,
            cells: b.input.cells.map((cell) => ({
              ...cell,
              expectedCellRevision: cell.criterionId === selected.criterionId ? 2 : 0,
            })),
          };
          assert.ok(await store.submitBatch(b.actor, b.matter, b.table, fresh, b.f.profile));
          await store.cancelBatch(b.actor, b.matter, b.table, fresh.batchId, randomUUID());
        },
      );
      await t.test(
        'overlap with a standalone active cell refuses every new batch child',
        async () => {
          const b = await fixture();
          const selected = b.input.cells[1]!;
          const runId = randomUUID();
          await store.submit(
            b.actor,
            b.matter,
            b.table,
            selected.rowDocumentVersionId,
            selected.criterionId,
            {
              runId,
              operationId: randomUUID(),
              profileId: b.f.profile.id,
              configurationSha256: b.f.profile.configurationSha256,
              expectedCellRevision: 0,
            },
            b.f.profile,
          );
          await assert.rejects(store.submitBatch(b.actor, b.matter, b.table, b.input, b.f.profile));
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_runs WHERE table_id=$1',
                [b.table],
              )
            ).rowCount,
            1,
          );
          assert.deepEqual(await store.listBatches(b.actor, b.matter, b.table), []);
          await store.cancel(b.actor, b.matter, b.table, runId, randomUUID());
        },
      );
      await t.test(
        'processing denial on the second selected row rolls back an otherwise allowed first child',
        async () => {
          const f = await createModelReviewFixture(owner!, app!);
          const actor = f.principal.id,
            matter = f.matter.id;
          const criteria = await tables.createCriteria(actor, matter, {
            setId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned source-free batch criteria',
            instructions: 'Inspect the selected row.',
            provenance: 'Owned synthetic fixture',
            sourceDocumentIds: [],
            criteria: [
              {
                id: randomUUID(),
                question: 'Is the synthetic notice present?',
                answerType: 'boolean',
              },
            ],
          });
          assert.ok(criteria);
          const made = await tables.createTable(actor, matter, {
            tableId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned two-row processing admission',
            criteriaSetId: criteria.criteria.set.id,
            criteriaVersion: 1,
            documentIds: f.sources.map((source) => source.documentVersionId),
          });
          assert.ok(made);
          const table = made.table.table.id;
          const cells = [...made.table.cells].sort((a, b) =>
            a.rowDocumentVersionId.localeCompare(b.rowDocumentVersionId),
          );
          assert.equal(cells.length, 2);
          const second = cells[1]!;
          await f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: matter,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              documentVersionId: second.rowDocumentVersionId,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned second-row processing denial',
          );
          const command: CreateTableAssistanceBatchInput = {
            batchId: randomUUID(),
            operationId: randomUUID(),
            profileId: f.profile.id,
            configurationSha256: f.profile.configurationSha256,
            cells: cells.map((cell) => ({
              rowDocumentVersionId: cell.rowDocumentVersionId,
              criterionId: cell.criterionId,
              expectedCellRevision: cell.revision,
            })),
          };
          assert.ok(await tables.getTable(actor, matter, table));
          assert.equal(
            (
              await store.preflight(
                actor,
                matter,
                table,
                cells[0]!.rowDocumentVersionId,
                cells[0]!.criterionId,
                [f.profile],
              )
            )?.processing[0]?.allowed,
            true,
          );
          assert.equal(
            (
              await store.preflight(
                actor,
                matter,
                table,
                second.rowDocumentVersionId,
                second.criterionId,
                [f.profile],
              )
            )?.processing[0]?.allowed,
            false,
          );
          const before = await counts(actor, matter, table, command.batchId);
          await assert.rejects(
            store.submitBatch(actor, matter, table, command, f.profile),
            (error: unknown) =>
              error instanceof Error && 'code' in error && error.code === 'PROCESSING_DENIED',
          );
          assert.deepEqual(await counts(actor, matter, table, command.batchId), before);
          assert.deepEqual(await store.listBatches(actor, matter, table), []);
          assert.equal((await store.replaySubmitBatch(actor, matter, table, command))?.batch, null);
        },
      );
      await t.test(
        'worker publication racing batch cancellation preserves completed children and cannot revive cancelled work',
        async () => {
          const b = await fixture();
          const detail = await tables.getTable(b.actor, b.matter, b.table);
          assert.ok(detail);
          const command = {
            ...b.input,
            cells: detail.cells.map((cell) => ({
              rowDocumentVersionId: cell.rowDocumentVersionId,
              criterionId: cell.criterionId,
              expectedCellRevision: cell.revision,
            })),
          };
          const admitted = await store.submitBatch(
            b.actor,
            b.matter,
            b.table,
            command,
            b.f.profile,
          );
          assert.ok(admitted);
          const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
          const captured = async () => {
            const lease = await store.claim(`owned-batch-race-dispatch-${randomUUID()}`, 60_000, [
              b.f.profile,
            ]);
            assert.ok(lease);
            assert.ok(admitted.batch.cells.some((cell) => cell.run.id === lease.runId));
            const prepared = await store.prepareDispatch(lease, b.f.profile);
            assert.ok(prepared);
            const core = createTableAssistanceRequest(prepared.manifest, prepared.source, sha256);
            const segment = core.context.segments[0]!;
            const draft: TableAssistanceDraft = {
              output: {
                schemaVersion: 1,
                outcome: 'suggested',
                value: { type: 'boolean', boolean: false },
                explanation: 'Owned synthetic concurrency fixture.',
                limitations: ['Engineering only.'],
                citations: [{ segmentId: segment.id, quote: segment.text.slice(0, 30) }],
              },
              returnedModel: b.f.profile.model,
              providerResponseId: `owned-batch-race-${randomUUID()}`,
            };
            assert.equal(
              await store.storeReceipt(lease, {
                bytes: Buffer.from(JSON.stringify(draft)),
                httpStatus: 200,
              }),
              true,
            );
            assert.equal(await store.parkResponse(lease), true);
            const validation = await store.claimValidation(
              `owned-batch-race-validate-${randomUUID()}`,
              60_000,
              [b.f.profile],
            );
            assert.ok(validation);
            assert.equal(validation.runId, lease.runId);
            return { lease: validation, draft };
          };
          const first = await captured();
          const completed = await store.publish(first.lease, b.f.profile, first.draft);
          assert.ok(completed);
          const racing = await captured();
          const operationId = randomUUID();
          const [publication, cancellation] = await Promise.all([
            store.publish(racing.lease, b.f.profile, racing.draft),
            store.cancelBatch(b.actor, b.matter, b.table, command.batchId, operationId),
          ]);
          assert.ok(cancellation);
          const ended = await store.getBatch(b.actor, b.matter, b.table, command.batchId);
          assert.ok(ended);
          assert.equal(ended.status, 'finished');
          assert.ok(ended.cancelledAt);
          assert.equal(ended.counts.completed, publication ? 2 : 1);
          assert.equal(ended.counts.cancelled, publication ? 1 : 2);
          assert.equal(
            ended.counts.queued + ended.counts.running + ended.counts.failed + ended.counts.unknown,
            0,
          );
          assert.deepEqual(
            ended.cells.map((cell) => cell.run.id),
            admitted.batch.cells.map((cell) => cell.run.id),
          );
          assert.equal(
            ended.cells.find((cell) => cell.run.id === first.lease.runId)?.run.status,
            'completed',
          );
          assert.equal(
            ended.cells.find((cell) => cell.run.id === racing.lease.runId)?.run.status,
            publication ? 'completed' : 'cancelled',
          );
          assert.deepEqual(
            await store.getResult(b.actor, b.matter, b.table, first.lease.runId),
            completed,
          );
          assert.equal(
            Boolean(await store.getResult(b.actor, b.matter, b.table, racing.lease.runId)),
            Boolean(publication),
          );
          assert.equal(await store.publish(racing.lease, b.f.profile, racing.draft), null);
          const replay = await store.cancelBatch(
            b.actor,
            b.matter,
            b.table,
            command.batchId,
            operationId,
          );
          assert.equal(replay?.replay, true);
          assert.deepEqual(replay?.batch, ended);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_dispatches WHERE run_id=ANY($1::uuid[])',
                [admitted.batch.cells.map((cell) => cell.run.id)],
              )
            ).rowCount,
            2,
          );
          assert.ok(
            (await tables.getTable(b.actor, b.matter, b.table))?.cells.every(
              (cell) => cell.revision === 0 && cell.answer.state === 'unanswered',
            ),
          );
        },
      );
      await t.test(
        'injected second-child failure rolls back batch, child runs, operation and outbox together',
        async () => {
          const b = await fixture();
          const before = await counts(b.actor, b.matter, b.table, b.input.batchId);
          await owner!.query(
            `CREATE FUNCTION workbench.fail_owned_batch_child() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.table_id='${b.table}'::uuid AND (SELECT count(*) FROM workbench.table_assistance_runs WHERE table_id=NEW.table_id)=1 THEN RAISE EXCEPTION 'owned batch child fault'; END IF; RETURN NEW; END $$`,
          );
          await owner!.query(
            'CREATE TRIGGER owned_batch_child_fault BEFORE INSERT ON workbench.table_assistance_runs FOR EACH ROW EXECUTE FUNCTION workbench.fail_owned_batch_child()',
          );
          try {
            await assert.rejects(
              store.submitBatch(b.actor, b.matter, b.table, b.input, b.f.profile),
              /owned batch child fault/,
            );
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.table_assistance_runs WHERE table_id=$1',
                  [b.table],
                )
              ).rowCount,
              0,
            );
            assert.equal(
              (
                await owner!.query('SELECT 1 FROM workbench.table_assistance_batches WHERE id=$1', [
                  b.input.batchId,
                ])
              ).rowCount,
              0,
            );
            assert.equal(
              (
                await owner!.query('SELECT 1 FROM workbench.execution_runs WHERE matter_id=$1', [
                  b.matter,
                ])
              ).rowCount,
              0,
            );
            assert.deepEqual(await counts(b.actor, b.matter, b.table, b.input.batchId), before);
          } finally {
            await owner!.query(
              'DROP TRIGGER owned_batch_child_fault ON workbench.table_assistance_runs',
            );
            await owner!.query('DROP FUNCTION workbench.fail_owned_batch_child()');
          }
          const replay = await store.submitBatch(b.actor, b.matter, b.table, b.input, b.f.profile);
          assert.equal(replay?.replay, false);
          await store.cancelBatch(b.actor, b.matter, b.table, b.input.batchId, randomUUID());
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
