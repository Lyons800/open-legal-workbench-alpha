import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import pg from 'pg';
import type {
  TableAssistanceDraft,
  TableAssistancePlanner,
  PreparedTableAssistance,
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
const sha = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
const planner: TableAssistancePlanner = (input) => {
  const manifest = createTableAssistanceManifest(
    {
      id: input.runId,
      firmId: input.firmId,
      matterId: input.matterId,
      principalId: input.principalId,
      table: input.table.table,
      criteriaVersion: input.table.criteriaVersion,
      criterionId: input.criterionId,
      row: input.row,
      expectedCellRevision: input.expectedCellRevision,
      origin: input.origin,
      policyRevision: input.policyRevision,
      processor: {
        profileId: input.profile.id,
        configurationSha256: input.profile.configurationSha256,
      },
      budget: input.profile.reviewBudget!,
    },
    sha,
  );
  const prepared = createTableAssistanceRequest(manifest, input.source, sha);
  return {
    manifest,
    body: prepared.body,
    requestSha256: prepared.requestSha256,
    contextSha256: prepared.context.contextSha256,
  };
};
const decoder = (value: { receipt: { bytes: Uint8Array } }) =>
  JSON.parse(Buffer.from(value.receipt.bytes).toString('utf8')) as TableAssistanceDraft;
function receipt(prepared: PreparedTableAssistance) {
  const core = createTableAssistanceRequest(prepared.manifest, prepared.source, sha);
  const segment = core.context.segments[0]!;
  return {
    bytes: Buffer.from(
      JSON.stringify({
        output: {
          schemaVersion: 1,
          outcome: 'suggested',
          value: { type: 'text', text: 'Owned fenced observation' },
          explanation: 'Owned deterministic recovery fixture.',
          limitations: ['Synthetic engineering evidence only.'],
          citations: [{ segmentId: segment.id, quote: segment.text }],
        },
        returnedModel: 'synthetic-model-v1',
        providerResponseId: 'owned-fenced-response',
      }),
    ),
    httpStatus: 200,
  };
}
async function until(check: () => Promise<boolean>, description: string) {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    if (await check()) return;
    await delay(10);
  }
  assert.fail(description);
}
test(
  'table execution recovery fences old workers and orders policy changes against actual commit locks',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_cell_recovery_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined, app: pg.Pool | undefined;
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
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.toString(), max: 12 });
      const fixture = async () => {
        const f = await createModelReviewFixture(owner!, app!);
        const tables = new ReviewTableRepository(app!);
        const criteria = await tables.createCriteria(f.principal.id, f.matter.id, {
          setId: randomUUID(),
          operationId: randomUUID(),
          title: 'Owned recovery question',
          instructions: 'Inspect exact original source.',
          provenance: 'Owned deterministic recovery fixture.',
          sourceDocumentIds: [],
          criteria: [{ id: randomUUID(), question: 'What notice is stated?', answerType: 'text' }],
        });
        assert.ok(criteria);
        const table = await tables.createTable(f.principal.id, f.matter.id, {
          tableId: randomUUID(),
          operationId: randomUUID(),
          title: 'Owned recovery table',
          criteriaSetId: criteria.criteria.set.id,
          criteriaVersion: 1,
          documentIds: f.sources.map((v) => v.documentVersionId),
        });
        assert.ok(table);
        const store = new TableAssistanceRepository(app!, {
          planDispatch: planner,
          decodeReceipt: decoder,
        });
        const command = {
          runId: randomUUID(),
          operationId: randomUUID(),
          profileId: f.profile.id,
          configurationSha256: f.profile.configurationSha256,
          expectedCellRevision: 0,
        };
        const subject = {
          actor: f.principal.id,
          matter: f.matter.id,
          table: table.table.table.id,
          row: f.sources[0].documentVersionId,
          criterion: criteria.criteria.versions[0]!.criteria[0]!.id,
        };
        const submit = () =>
          store.submit(
            subject.actor,
            subject.matter,
            subject.table,
            subject.row,
            subject.criterion,
            command,
            f.profile,
          );
        await submit();
        const current = () =>
          store.get(subject.actor, subject.matter, subject.table, command.runId);
        const revoke = async () =>
          f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: subject.matter,
              documentVersionId: subject.row,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned policy race revocation',
          );
        return { f, store, command, subject, current, revoke };
      };
      const waiting = async (fragment: string) =>
        (
          await owner!.query<{ count: number }>(
            "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1",
            [`%${fragment}%`],
          )
        ).rows[0]!.count;
      await t.test(
        'actual lease expiry and reclaim fence prepare, receipt, validation and publication against the previous worker',
        async () => {
          const g = await fixture();
          const old = await g.store.claim('owned-old-worker', 100, [g.f.profile]);
          assert.ok(old);
          await until(
            async () =>
              (
                await owner!.query<{ expired: boolean }>(
                  "SELECT (snapshot->'lease'->>'expiresAtMs')::bigint<=floor(extract(epoch FROM clock_timestamp())*1000) AS expired FROM workbench.execution_runs WHERE id=$1",
                  [old.runId],
                )
              ).rows[0]!.expired,
            'Wait for owned actual lease expiry',
          );
          const next = await g.store.claim('owned-new-worker', 60000, [g.f.profile]);
          assert.ok(next);
          assert.ok(next.fence > old.fence);
          assert.equal(await g.store.prepareDispatch(old, g.f.profile), null);
          const prepared = await g.store.prepareDispatch(next, g.f.profile);
          assert.ok(prepared);
          const response = receipt(prepared);
          assert.equal(await g.store.storeReceipt(old, response), false);
          assert.equal(await g.store.storeReceipt(next, response), true);
          assert.equal(await g.store.parkResponse(next), true);
          const validator = await g.store.claimValidation('owned-new-validator', 60000, [
            g.f.profile,
          ]);
          assert.ok(validator);
          const validation = await g.store.loadValidation(validator, g.f.profile);
          assert.ok(validation);
          const draft = decoder(validation);
          assert.equal(await g.store.publish(old, g.f.profile, draft), null);
          assert.equal(await g.store.publish(next, g.f.profile, draft), null);
          assert.ok(await g.store.publish(validator, g.f.profile, draft));
        },
      );
      await t.test(
        'missing and changed pinned configurations terminate without trapping the cell or allocating holds',
        async () => {
          for (const changed of [false, true]) {
            const g = await fixture();
            assert.equal(
              await g.store.claim(
                'owned-unavailable-worker',
                60000,
                changed ? [{ ...g.f.profile, configurationSha256: '0'.repeat(64) }] : [],
              ),
              null,
            );
            assert.equal((await g.current())?.errorCode, 'PROCESSOR_UNAVAILABLE');
            assert.equal((await g.current())?.status, 'failed');
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.table_assistance_budget_holds WHERE firm_id=$1',
                  [g.f.principal.firmId],
                )
              ).rowCount,
              0,
            );
          }
        },
      );
      await t.test(
        'the actual restricted worker executable reconciles final-profile removal with an empty private catalog',
        async () => {
          const g = await fixture();
          const directory = await mkdtemp(join(tmpdir(), 'legal-table-empty-catalog-'));
          try {
            const configuration = join(directory, 'processors.json');
            await writeFile(configuration, JSON.stringify({ schemaVersion: 1, profiles: [] }), {
              mode: 0o600,
            });
            const worker = spawnSync(
              process.execPath,
              [fileURLToPath(new URL('../../model-worker.js', import.meta.url)), '--once'],
              {
                env: {
                  PATH: process.env.PATH,
                  LEGAL_DATABASE_URL: app!.options.connectionString!,
                  LEGAL_ASSESSMENT_WORKER_MODE: '1',
                  LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED: '1',
                  LEGAL_PROCESSOR_CONFIG_FILE: configuration,
                },
                encoding: 'utf8',
                timeout: 15000,
                maxBuffer: 8192,
              },
            );
            assert.equal(worker.status, 0, worker.stderr);
            assert.match(worker.stdout, /Assessment worker started/);
            assert.equal((await g.current())?.errorCode, 'PROCESSOR_UNAVAILABLE');
            assert.equal((await g.current())?.status, 'failed');
          } finally {
            await rm(directory, { recursive: true, force: true });
          }
        },
      );
      await t.test(
        'expired final pre-dispatch attempt becomes terminal without poisoning the next claim',
        async () => {
          const g = await fixture();
          await owner!.query(
            "UPDATE workbench.execution_runs SET snapshot=jsonb_set(snapshot,'{attempt}','3'::jsonb) WHERE id=$1",
            [g.command.runId],
          );
          assert.equal(await g.store.claim('owned-attempt-recovery', 60000, [g.f.profile]), null);
          assert.equal((await g.current())?.errorCode, 'ATTEMPTS_EXHAUSTED');
          assert.equal(await g.store.claim('owned-post-exhaustion', 60000, [g.f.profile]), null);
        },
      );
      await t.test(
        'the final receipt-validation attempt preserves captured bytes and holds without another dispatch',
        async () => {
          const g = await fixture();
          const lease = await g.store.claim('owned-last-validation-dispatch', 60000, [g.f.profile]);
          assert.ok(lease);
          const prepared = await g.store.prepareDispatch(lease, g.f.profile);
          assert.ok(prepared);
          await g.store.storeReceipt(lease, receipt(prepared));
          await g.store.parkResponse(lease);
          await owner!.query(
            "UPDATE workbench.execution_runs SET snapshot=jsonb_set(snapshot,'{attempt}','100'::jsonb) WHERE id=$1",
            [g.command.runId],
          );
          assert.equal(
            await g.store.claimValidation('owned-last-validation-recovery', 60000, [g.f.profile]),
            null,
          );
          assert.equal((await g.current())?.errorCode, 'ATTEMPTS_EXHAUSTED');
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_receipts WHERE run_id=$1',
                [g.command.runId],
              )
            ).rowCount,
            1,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_budget_holds WHERE firm_id=$1',
                [g.f.principal.firmId],
              )
            ).rowCount,
            1,
          );
          assert.equal(
            await g.store.claim('owned-no-redispatch-received', 60000, [g.f.profile]),
            null,
          );
        },
      );
      await t.test(
        'an expired dispatch at the final attempt remains unknown and retains its outstanding hold',
        async () => {
          const g = await fixture();
          const lease = await g.store.claim('owned-last-dispatch', 60000, [g.f.profile]);
          assert.ok(lease);
          assert.ok(await g.store.prepareDispatch(lease, g.f.profile));
          await owner!.query(
            "UPDATE workbench.execution_runs SET snapshot=jsonb_set(jsonb_set(snapshot,'{attempt}','100'::jsonb),'{lease,expiresAtMs}','0'::jsonb) WHERE id=$1",
            [g.command.runId],
          );
          assert.equal(
            await g.store.claim('owned-last-unknown-recovery', 60000, [g.f.profile]),
            null,
          );
          assert.equal((await g.current())?.phase, 'unknown');
          assert.equal((await g.current())?.errorCode, 'DISPATCH_OUTCOME_UNKNOWN');
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_uncertainties WHERE run_id=$1',
                [g.command.runId],
              )
            ).rowCount,
            1,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_budget_holds WHERE firm_id=$1',
                [g.f.principal.firmId],
              )
            ).rowCount,
            1,
          );
        },
      );
      await t.test(
        'unknown responses preserve bounded usage metadata and outstanding accounting holds',
        async () => {
          const g = await fixture();
          const lease = await g.store.claim('owned-unknown-worker', 60000, [g.f.profile]);
          assert.ok(lease);
          assert.ok(await g.store.prepareDispatch(lease, g.f.profile));
          assert.equal(
            await g.store.fail(lease, 'DISPATCH_OUTCOME_UNKNOWN', {
              httpStatus: 200,
              providerRequestId: 'owned-uncertain-trace',
              usage: { inputTokens: 20, outputTokens: 4 },
            }),
            true,
          );
          const saved = await owner!.query<{ metadata: unknown }>(
            'SELECT metadata FROM workbench.table_assistance_uncertainties WHERE run_id=$1',
            [g.command.runId],
          );
          assert.deepEqual(saved.rows[0]!.metadata, {
            httpStatus: 200,
            providerRequestId: 'owned-uncertain-trace',
            usage: { inputTokens: 20, outputTokens: 4 },
          });
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_budget_holds WHERE firm_id=$1',
                [g.f.principal.firmId],
              )
            ).rowCount,
            1,
          );
          assert.equal(await g.store.claim('owned-unknown-retry', 60000, [g.f.profile]), null);
        },
      );
      await t.test(
        'a processing revocation queued first wins before dispatch and leaves no dispatch or hold',
        async () => {
          const g = await fixture();
          const lease = await g.store.claim('owned-denied-dispatch', 60000, [g.f.profile]);
          assert.ok(lease);
          const blocker = await owner!.connect();
          let revoked: ReturnType<typeof g.revoke> | undefined;
          let prepared: ReturnType<typeof g.store.prepareDispatch> | undefined;
          try {
            await blocker.query('BEGIN');
            await blocker.query(
              'SELECT revision FROM workbench.processing_policy_revisions WHERE firm_id=$1 FOR UPDATE',
              [g.f.principal.firmId],
            );
            revoked = g.revoke();
            await until(
              async () => (await waiting('FROM workbench.processing_policy_revisions')) > 0,
              'Revocation waits on held policy epoch',
            );
            prepared = g.store.prepareDispatch(lease, g.f.profile);
            await until(
              async () => (await waiting('lock_processing_policy')) > 0,
              'Dispatch waits behind queued revocation',
            );
            await blocker.query('COMMIT');
            await revoked;
            assert.equal(await prepared, null);
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.table_assistance_dispatches WHERE run_id=$1',
                  [g.command.runId],
                )
              ).rowCount,
              0,
            );
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.table_assistance_budget_holds WHERE firm_id=$1',
                  [g.f.principal.firmId],
                )
              ).rowCount,
              0,
            );
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled([revoked, prepared].filter((p) => p !== undefined));
          }
        },
      );
      await t.test(
        'dispatch current authority remains held through its budget wait and intent commit before later revocation',
        async () => {
          const g = await fixture();
          const lease = await g.store.claim('owned-authorized-dispatch', 60000, [g.f.profile]);
          assert.ok(lease);
          await owner!.query(
            'INSERT INTO workbench.model_review_budget_guards(firm_id,profile_id,currency) VALUES($1,$2,$3)',
            [g.f.principal.firmId, g.f.profile.id, 'EUR'],
          );
          const blocker = await owner!.connect();
          let revoked: ReturnType<typeof g.revoke> | undefined;
          let prepared: ReturnType<typeof g.store.prepareDispatch> | undefined;
          try {
            await blocker.query('BEGIN');
            await blocker.query(
              'SELECT currency FROM workbench.model_review_budget_guards WHERE firm_id=$1 AND profile_id=$2 FOR UPDATE',
              [g.f.principal.firmId, g.f.profile.id],
            );
            prepared = g.store.prepareDispatch(lease, g.f.profile);
            await until(
              async () => (await waiting('model_review_budget_guards')) > 0,
              'Dispatch waits at shared budget guard while holding policy',
            );
            revoked = g.revoke();
            await until(
              async () => (await waiting('FROM workbench.firms WHERE id=$1 FOR UPDATE')) > 0,
              'Revocation waits for dispatch authority commit',
            );
            await blocker.query('COMMIT');
            assert.ok(await prepared);
            await revoked;
            assert.equal(await g.store.heartbeat(lease, 60000, g.f.profile), false);
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.table_assistance_dispatches WHERE run_id=$1',
                  [g.command.runId],
                )
              ).rowCount,
              1,
            );
            await g.store.cancel(
              g.subject.actor,
              g.subject.matter,
              g.subject.table,
              g.command.runId,
              randomUUID(),
            );
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled([revoked, prepared].filter((p) => p !== undefined));
          }
        },
      );
      await t.test(
        'publication keeps current authority through execution-row waits before a queued policy revocation',
        async () => {
          const g = await fixture();
          const lease = await g.store.claim('owned-publication-dispatch', 60000, [g.f.profile]);
          assert.ok(lease);
          const prepared = await g.store.prepareDispatch(lease, g.f.profile);
          assert.ok(prepared);
          await g.store.storeReceipt(lease, receipt(prepared));
          await g.store.parkResponse(lease);
          const validationLease = await g.store.claimValidation(
            'owned-publication-validator',
            60000,
            [g.f.profile],
          );
          assert.ok(validationLease);
          const validation = await g.store.loadValidation(validationLease, g.f.profile);
          assert.ok(validation);
          const blocker = await owner!.connect();
          let revoked: ReturnType<typeof g.revoke> | undefined;
          let published: ReturnType<typeof g.store.publish> | undefined;
          try {
            await blocker.query('BEGIN');
            await blocker.query('SELECT id FROM workbench.execution_runs WHERE id=$1 FOR UPDATE', [
              g.command.runId,
            ]);
            published = g.store.publish(validationLease, g.f.profile, decoder(validation));
            await until(
              async () => (await waiting('FOR UPDATE OF j,e')) > 0,
              'Publication waits at execution row while holding current authority',
            );
            revoked = g.revoke();
            await until(
              async () => (await waiting('FROM workbench.firms WHERE id=$1 FOR UPDATE')) > 0,
              'Revocation waits for publication commit',
            );
            await blocker.query('COMMIT');
            assert.ok(await published);
            await revoked;
            assert.equal((await g.current())?.status, 'completed');
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled([revoked, published].filter((p) => p !== undefined));
          }
        },
      );
      await t.test(
        'a policy revocation committed before publication prevents a machine result',
        async () => {
          const g = await fixture();
          const lease = await g.store.claim('owned-revoked-publication', 60000, [g.f.profile]);
          assert.ok(lease);
          const prepared = await g.store.prepareDispatch(lease, g.f.profile);
          assert.ok(prepared);
          await g.store.storeReceipt(lease, receipt(prepared));
          await g.store.parkResponse(lease);
          const validationLease = await g.store.claimValidation('owned-revoked-validator', 60000, [
            g.f.profile,
          ]);
          assert.ok(validationLease);
          const validation = await g.store.loadValidation(validationLease, g.f.profile);
          assert.ok(validation);
          await g.revoke();
          assert.equal(
            await g.store.publish(validationLease, g.f.profile, decoder(validation)),
            null,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_results WHERE run_id=$1',
                [g.command.runId],
              )
            ).rowCount,
            0,
          );
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
