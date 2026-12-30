import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import type { TableAssistanceResult } from '@open-legal-workbench/contracts';
import {
  TableAssistanceError,
  type TableAssistancePlanner,
  type TableAssistanceDraft,
} from '../../application/table-assistanceports.js';
import {
  createTableAssistanceManifest,
  createTableAssistanceRequest,
} from '../../modules/table-assistance/index.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { ReviewTableRepository } from './review-table-repository.js';
import { TableAssistanceRepository } from './table-assistance-repository.js';
import { ModelReviewRepository } from './model-review-repository.js';
import { parseProcessingConfiguration } from '../../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../../test-support/processing.js';
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
export const syntheticTablePlanner: TableAssistancePlanner = (args) => {
  const manifest = createTableAssistanceManifest(
    {
      id: args.runId,
      firmId: args.firmId,
      matterId: args.matterId,
      principalId: args.principalId,
      table: args.table.table,
      criteriaVersion: args.table.criteriaVersion,
      criterionId: args.criterionId,
      row: args.row,
      expectedCellRevision: args.expectedCellRevision,
      origin: args.origin,
      policyRevision: args.policyRevision,
      processor: {
        profileId: args.profile.id,
        configurationSha256: args.profile.configurationSha256,
      },
      budget: args.profile.reviewBudget!,
    },
    sha256,
  );
  const request = createTableAssistanceRequest(manifest, args.source, sha256);
  return {
    manifest,
    body: request.body,
    requestSha256: request.requestSha256,
    contextSha256: request.context.contextSha256,
  };
};
const code = (expected: string) => (e: unknown) =>
  e instanceof TableAssistanceError && e.code === expected;
test(
  'table assistance binds exact cells, fences dispatch, journals receipts and scopes immutable suggestions',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Owned disposable cluster required');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_cell_${randomUUID().replaceAll('-', '')}`;
    const address = new URL(connectionString);
    let owner: pg.Pool | undefined;
    let app: pg.Pool | undefined;
    let created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: appAddress.toString(), max: 8 });
      const f = await createModelReviewFixture(owner, app);
      const foreign = await createModelReviewFixture(owner, app);
      const tables = new ReviewTableRepository(app);
      const store = new TableAssistanceRepository(app, {
        planDispatch: syntheticTablePlanner,
        decodeReceipt: (input) =>
          JSON.parse(Buffer.from(input.receipt.bytes).toString('utf8')) as TableAssistanceDraft,
      });
      const actor = f.principal.id,
        matter = f.matter.id;
      const criteria = await tables.createCriteria(actor, matter, {
        setId: randomUUID(),
        operationId: randomUUID(),
        title: 'Owned exact cell criteria',
        instructions: 'Use only the original row source.',
        provenance: 'Owned synthetic cell fixture',
        sourceDocumentIds: [],
        criteria: [
          { id: randomUUID(), question: 'What notice period is stated?', answerType: 'text' },
          { id: randomUUID(), question: 'Is notice required?', answerType: 'boolean' },
        ],
      });
      assert.ok(criteria);
      const made = await tables.createTable(actor, matter, {
        tableId: randomUUID(),
        operationId: randomUUID(),
        title: 'Owned cell table',
        criteriaSetId: criteria.criteria.set.id,
        criteriaVersion: 1,
        documentIds: f.sources.map((s) => s.documentVersionId),
      });
      assert.ok(made);
      const table = made.table.table.id,
        row = f.sources[0].documentVersionId,
        criterion = criteria.criteria.versions[0]!.criteria[0]!.id;
      const input = () => ({
        runId: randomUUID(),
        operationId: randomUUID(),
        profileId: f.profile.id,
        configurationSha256: f.profile.configurationSha256,
        expectedCellRevision: 0,
      });
      const request = input();
      await t.test('enqueue and replay preserve one exact manifest and receipt', async () => {
        const run = await store.submit(actor, matter, table, row, criterion, request, f.profile);
        assert.equal(run?.run.status, 'queued');
        assert.equal(
          (await store.submit(actor, matter, table, row, criterion, request, f.profile))?.run.id,
          request.runId,
        );
        assert.equal(
          (await owner!.query('SELECT 1 FROM workbench.table_assistance_runs')).rowCount,
          1,
        );
        await assert.rejects(
          store.submit(
            actor,
            matter,
            table,
            row,
            criterion,
            { ...request, expectedCellRevision: 1 },
            f.profile,
          ),
          code('RUN_CONFLICT'),
        );
      });
      await t.test(
        'foreign access and omitted source revocation deny before replay or status',
        async () => {
          assert.equal(await store.get(foreign.principal.id, matter, table, request.runId), null);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
          assert.equal(await store.get(actor, matter, table, request.runId), null);
          assert.equal(
            await store.submit(actor, matter, table, row, criterion, request, f.profile),
            null,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
        },
      );
      let lease = await store.claim('owned-cell-worker', 60_000, [f.profile]);
      assert.ok(lease);
      await t.test('worker lease is exclusive and rejects stale fence', async () => {
        assert.equal(await store.claim('other-worker', 60_000, [f.profile]), null);
        assert.equal(
          await store.prepareDispatch({ ...lease!, fence: lease!.fence + 1 }, f.profile),
          null,
        );
      });
      const prepared = await store.prepareDispatch(lease, f.profile);
      assert.ok(prepared);
      await t.test(
        'dispatch intent and outstanding hold are atomic and cannot dispatch again',
        async () => {
          assert.equal(
            (await owner!.query('SELECT 1 FROM workbench.table_assistance_dispatches')).rowCount,
            1,
          );
          assert.equal(
            (await owner!.query('SELECT 1 FROM workbench.table_assistance_budget_holds')).rowCount,
            1,
          );
          assert.equal(await store.prepareDispatch(lease!, f.profile), null);
        },
      );
      const core = createTableAssistanceRequest(prepared.manifest, prepared.source, sha256);
      const segment = core.context.segments[0]!;
      const quote = segment.text.slice(0, Math.min(30, segment.text.length));
      const draft = {
        output: {
          schemaVersion: 1,
          outcome: 'suggested',
          value: { type: 'text', text: 'Owned provisional notice observation' },
          explanation: 'Owned engineering fixture; no legal-quality claim.',
          limitations: ['Synthetic response only.'],
          citations: [{ segmentId: segment.id, quote }],
        },
        returnedModel: f.profile.model,
        providerResponseId: 'owned-response',
      };
      const body = Buffer.from(JSON.stringify(draft));
      await t.test(
        'raw receipt is durable and immutable and cancellation cannot revive it',
        async () => {
          assert.equal(
            await store.storeReceipt(lease!, {
              bytes: body,
              httpStatus: 200,
              providerRequestId: 'owned-request',
            }),
            true,
          );
          await assert.rejects(
            owner!.query(
              'UPDATE workbench.table_assistance_receipts SET metadata=metadata WHERE run_id=$1',
              [request.runId],
            ),
            /Immutable/,
          );
          assert.equal(await store.parkResponse(lease!), true);
          assert.equal(await store.storeReceipt(lease!, { bytes: body, httpStatus: 200 }), false);
        },
      );
      lease = await store.claimValidation('owned-validator', 60_000, [f.profile]);
      assert.ok(lease);
      const validation = await store.loadValidation(lease, f.profile);
      assert.ok(validation);
      let result: TableAssistanceResult;
      await t.test(
        'independent immutable receipt decoding rejects substituted semantic output',
        async () => {
          await assert.rejects(
            store.publish(lease, f.profile, {
              ...draft,
              output: { ...draft.output, value: { type: 'text', text: 'Fabricated substitution' } },
            }),
            code('RUN_CONFLICT'),
          );
        },
      );
      await t.test(
        'validated suggestions retain evidence without writing answers or generic spans',
        async () => {
          const saved = await store.publish(lease, f.profile, draft);
          assert.ok(saved);
          result = saved;
          assert.equal((await store.get(actor, matter, table, request.runId))?.status, 'completed');
          assert.deepEqual(await store.getResult(actor, matter, table, request.runId), result);
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.evidence_spans WHERE id=$1', [
                result.spans[0]!.id,
              ])
            ).rowCount,
            0,
          );
          const current = await tables.getTable(actor, matter, table);
          assert.equal(
            current?.cells.find(
              (c) => c.rowDocumentVersionId === row && c.criterionId === criterion,
            )?.revision,
            0,
          );
          assert.equal(await store.publish(lease, f.profile, draft), null);
        },
      );
      await t.test(
        'completed results inherit uncited row restrictions and foreign matter boundaries',
        async () => {
          assert.equal(await store.getResult(actor, foreign.matter.id, table, request.runId), null);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
          assert.equal(await store.getResult(actor, matter, table, request.runId), null);
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
        },
      );
      await t.test(
        'cancel is principal-scoped idempotent and retains no-dispatch truth',
        async () => {
          const req = input();
          await store.submit(actor, matter, table, row, criterion, req, f.profile);
          const operationId = randomUUID();
          assert.equal(
            (await store.cancel(actor, matter, table, req.runId, operationId))?.run.status,
            'cancelled',
          );
          assert.equal(
            (await store.cancel(actor, matter, table, req.runId, operationId))?.run.status,
            'cancelled',
          );
          assert.equal(await store.claim('cancelled-worker', 60_000, [f.profile]), null);
          assert.equal((await store.get(actor, matter, table, req.runId))?.phase, 'not-dispatched');
        },
      );
      await t.test(
        'preflight declares exact configuration and processing denial is independent of readability',
        async () => {
          const before = await store.preflight(actor, matter, table, row, criterion, [f.profile]);
          assert.equal(before?.expectedCellRevision, 0);
          assert.equal(before?.processing[0]?.allowed, true);
          await assert.rejects(
            store.submit(
              actor,
              matter,
              table,
              row,
              criterion,
              { ...input(), configurationSha256: '0'.repeat(64) },
              f.profile,
            ),
            code('PROCESSOR_UNAVAILABLE'),
          );
          const revision = await f.operator.getRevision(f.principal.firmId);
          await f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: matter,
              documentVersionId: row,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision: revision,
            },
            'Owned processing revocation fixture',
          );
          assert.equal(
            (await store.preflight(actor, matter, table, row, criterion, [f.profile]))
              ?.processing[0]?.allowed,
            false,
          );
          assert.ok(await store.getResult(actor, matter, table, request.runId));
          await assert.rejects(
            store.submit(actor, matter, table, row, criterion, input(), f.profile),
            code('PROCESSING_DENIED'),
          );
          await f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: matter,
              documentVersionId: row,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: true,
              expectedRevision: revision + 1,
            },
            'Owned processing restoration fixture',
          );
        },
      );
      await t.test(
        'independent table cells enqueue concurrently without shared-lock conversion deadlock',
        async () => {
          const second = criteria.criteria.versions[0]!.criteria[1]!.id;
          const commands = [input(), input()];
          const runs = await Promise.all([
            store.submit(actor, matter, table, row, criterion, commands[0]!, f.profile),
            store.submit(actor, matter, table, row, second, commands[1]!, f.profile),
          ]);
          assert.equal(runs.length, 2);
          for (const run of runs) {
            assert.ok(run);
            await store.cancel(actor, matter, table, run.run.id, randomUUID());
          }
        },
      );
      await t.test(
        'manual and assistance operations may reuse an identity without lock inversion',
        async () => {
          const second = criteria.criteria.versions[0]!.criteria[1]!.id;
          const operationId = randomUUID();
          const req = { ...input(), operationId };
          const [queued, changed] = await Promise.all([
            store.submit(actor, matter, table, row, criterion, req, f.profile),
            tables.changeCell(actor, matter, table, row, second, {
              kind: 'lock',
              locked: true,
              expectedRevision: 0,
              operationId,
            }),
          ]);
          assert.ok(queued);
          assert.ok(changed);
          await store.cancel(actor, matter, table, req.runId, randomUUID());
        },
      );
      await t.test(
        'old review invocations and table invocations share the same outstanding budget in both directions',
        async () => {
          const capped = parseProcessingConfiguration({
            schemaVersion: 1,
            profiles: [
              {
                ...syntheticProcessingConfiguration.profiles[0],
                reviewBudget: {
                  currency: 'EUR',
                  reservationMicros: 100000,
                  maxOutstandingMicros: 100000,
                  maxConcurrentInvocations: 1,
                },
              },
            ],
          })[0]!;
          for (const tableFirst of [true, false]) {
            const g = await createModelReviewFixture(owner!, app!, capped);
            const human = new ReviewTableRepository(app!);
            const scoped = new TableAssistanceRepository(app!, {
              planDispatch: syntheticTablePlanner,
              decodeReceipt: (value) =>
                JSON.parse(
                  Buffer.from(value.receipt.bytes).toString('utf8'),
                ) as TableAssistanceDraft,
            });
            const old = new ModelReviewRepository(app!);
            const local = await human.createCriteria(g.principal.id, g.matter.id, {
              setId: randomUUID(),
              operationId: randomUUID(),
              title: 'Owned shared budget',
              instructions: 'Owned budget fixture.',
              provenance: 'Owned synthetic fixture.',
              sourceDocumentIds: [],
              criteria: [{ id: randomUUID(), question: 'What is notice?', answerType: 'text' }],
            });
            assert.ok(local);
            const tab = await human.createTable(g.principal.id, g.matter.id, {
              tableId: randomUUID(),
              operationId: randomUUID(),
              title: 'Owned shared budget table',
              criteriaSetId: local.criteria.set.id,
              criteriaVersion: 1,
              documentIds: g.sources.map((v) => v.documentVersionId),
            });
            assert.ok(tab);
            const req = {
              ...input(),
              profileId: capped.id,
              configurationSha256: capped.configurationSha256,
            };
            await scoped.submit(
              g.principal.id,
              g.matter.id,
              tab.table.table.id,
              g.sources[0].documentVersionId,
              local.criteria.versions[0]!.criteria[0]!.id,
              req,
              capped,
            );
            await old.submit(g.principal.id, g.matter.id, g.review.id, g.input, capped);
            const tableLease = await scoped.claim('owned-shared-table', 60000, [capped]);
            const oldLease = await old.claim('owned-shared-old', 60000, [capped]);
            assert.ok(tableLease);
            assert.ok(oldLease);
            if (tableFirst) {
              assert.ok(await scoped.prepareDispatch(tableLease, capped));
              assert.equal(await old.prepareDispatch(oldLease, capped), null);
            } else {
              assert.ok(await old.prepareDispatch(oldLease, capped));
              assert.equal(await scoped.prepareDispatch(tableLease, capped), null);
            }
            assert.equal(
              (
                await owner!.query<{ count: number }>(
                  'SELECT count(*)::integer AS count FROM (SELECT invocation_id FROM workbench.model_review_budget_reservations WHERE firm_id=$1 UNION ALL SELECT invocation_id FROM workbench.table_assistance_budget_holds WHERE firm_id=$1) b',
                  [g.principal.firmId],
                )
              ).rows[0]!.count,
              1,
            );
          }
        },
      );
      await t.test('a changed human cell is refused before enqueue', async () => {
        await tables.changeCell(actor, matter, table, row, criterion, {
          kind: 'lock',
          locked: true,
          expectedRevision: 0,
          operationId: randomUUID(),
        });
        await assert.rejects(
          store.submit(actor, matter, table, row, criterion, input(), f.profile),
          code('REVISION_CONFLICT'),
        );
        await tables.changeCell(actor, matter, table, row, criterion, {
          kind: 'lock',
          locked: false,
          expectedRevision: 1,
          operationId: randomUUID(),
        });
      });
      await t.test(
        'crashed dispatch becomes unknown and never silently submits again',
        async () => {
          const req = { ...input(), expectedCellRevision: 2 };
          await store.submit(actor, matter, table, row, criterion, req, f.profile);
          const active = await store.claim('crashed-worker', 60_000, [f.profile]);
          assert.ok(active);
          assert.ok(await store.prepareDispatch(active, f.profile));
          await owner!.query(
            "UPDATE workbench.execution_runs SET snapshot=jsonb_set(snapshot,'{lease,expiresAtMs}','0'::jsonb) WHERE id=$1",
            [req.runId],
          );
          assert.equal(await store.claim('recovery-worker', 60_000, [f.profile]), null);
          const ended = await store.get(actor, matter, table, req.runId);
          assert.equal(ended?.phase, 'unknown');
          assert.equal(ended?.errorCode, 'DISPATCH_OUTCOME_UNKNOWN');
          assert.equal(await store.storeReceipt(active, { bytes: body, httpStatus: 200 }), false);
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
