import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  ModelReviewExecutionError,
  type ModelReviewResponseMetadata,
} from '../../application/model-reviewports.js';
import {
  createModelReviewFixture,
  type ModelReviewFixture,
} from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import {
  parseProcessingConfiguration,
  type ConfiguredProcessor,
  type ReviewBudget,
} from '../../processing-configuration.js';
import { prepareApplicationRole } from './application-role.js';
import { CURRENT_SCHEMA_VERSION, migrate } from './migrate.js';
import { ModelReviewRepository } from './model-review-repository.js';
import { ReviewRepository } from './review-repository.js';

const errorCode = (code: ModelReviewExecutionError['code']) => (error: unknown) =>
  error instanceof ModelReviewExecutionError && error.code === code;
const sqlCode = (code: string) => (error: unknown) =>
  error !== null && typeof error === 'object' && 'code' in error && error.code === code;
function changedProfile(profile: ConfiguredProcessor, budget: ReviewBudget): ConfiguredProcessor {
  const { configurationSha256: discarded, ...descriptor } = profile;
  void discarded;
  return parseProcessingConfiguration({
    schemaVersion: 1,
    profiles: [{ ...descriptor, reviewBudget: budget }],
  })[0]!;
}

test(
  'model-review journal owns atomic queue, one dispatch, durable receipts, budget and current authority',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the isolated PostgreSQL runner');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_model_review_${randomUUID().replaceAll('-', '')}`;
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
      const repository = new ModelReviewRepository(application);
      const fixture = () => createModelReviewFixture(owner!, application!);
      const submit = (f: ModelReviewFixture) =>
        repository.submit(f.principal.id, f.matter.id, f.review.id, f.input, f.profile);
      const get = (f: ModelReviewFixture, id: string) =>
        repository.get(f.principal.id, f.matter.id, f.review.id, id);
      const cancel = (f: ModelReviewFixture, id: string) =>
        repository.cancel(f.principal.id, f.matter.id, f.review.id, id);
      const claim = async (f: ModelReviewFixture, leaseMs = 30000) => {
        const lease = await repository.claim(`owned-${randomUUID()}`, leaseMs, [f.profile]);
        assert.ok(lease);
        return lease;
      };
      const approve = async (f: ModelReviewFixture, profile: ConfiguredProcessor) => {
        const scope = {
          firmId: f.principal.firmId,
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
          active: true,
        };
        let expectedRevision = await f.operator.getRevision(f.principal.firmId);
        ({ revision: expectedRevision } = await f.operator.setProfile(
          { ...scope, expectedRevision },
          'Owned model fixture',
        ));
        ({ revision: expectedRevision } = await f.operator.setMatter(
          { ...scope, matterId: f.matter.id, principalId: f.principal.id, expectedRevision },
          'Owned model fixture',
        ));
        for (const source of f.sources)
          ({ revision: expectedRevision } = await f.operator.setSource(
            {
              ...scope,
              matterId: f.matter.id,
              documentVersionId: source.documentVersionId,
              expectedRevision,
            },
            'Owned model fixture',
          ));
      };
      const expired = async (id: string) => {
        for (let count = 0; count < 100; count++) {
          const result = await owner!.query<{ expired: boolean }>(
            "SELECT (snapshot->'lease'->>'expiresAtMs')::bigint<=floor(extract(epoch FROM clock_timestamp())*1000) AS expired FROM workbench.execution_runs WHERE id=$1",
            [id],
          );
          if (result.rows[0]?.expired) return;
          await delay(10);
        }
        assert.fail('Owned model lease did not expire');
      };

      await t.test(
        'enqueue/outbox rolls back together and exact current-authorized retries retain one immutable manifest',
        async () => {
          const f = await fixture();
          await owner!
            .query(`CREATE FUNCTION workbench.fail_model_queue_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='model-review.queued' THEN RAISE EXCEPTION 'Owned queue failure'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER fail_model_queue_fixture BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.fail_model_queue_fixture()`);
          try {
            await assert.rejects(submit(f), /Owned queue failure/);
          } finally {
            await owner!.query(
              'DROP TRIGGER fail_model_queue_fixture ON workbench.outbox; DROP FUNCTION workbench.fail_model_queue_fixture()',
            );
          }
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.model_review_runs WHERE subject_id=$1', [
                f.principal.id,
              ])
            ).rowCount,
            0,
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.execution_runs WHERE subject_id=$1', [
                f.principal.id,
              ])
            ).rowCount,
            0,
          );
          const first = await submit(f);
          assert.ok(first);
          assert.equal(first.status, 'queued');
          assert.equal(first.phase, 'not-dispatched');
          assert.deepEqual(await submit(f), first);
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.model_invocations WHERE run_id=$1', [
                first.id,
              ])
            ).rowCount,
            1,
          );
          assert.equal(
            (
              await owner!.query(
                "SELECT 1 FROM workbench.outbox WHERE aggregate_id=$1 AND event_type='model-review.queued'",
                [first.id],
              )
            ).rowCount,
            1,
          );
          await assert.rejects(
            repository.submit(
              f.principal.id,
              f.matter.id,
              f.review.id,
              { ...f.input, criteria: [{ id: 'changed', text: 'Changed request' }] },
              f.profile,
            ),
            errorCode('RUN_CONFLICT'),
          );
          await assert.rejects(
            owner!.query(
              "UPDATE workbench.model_review_runs SET manifest=jsonb_set(manifest,'{promptVersion}','\"changed\"') WHERE id=$1",
              [first.id],
            ),
            sqlCode('55000'),
          );
          await assert.rejects(
            owner!.query('UPDATE workbench.model_review_runs SET active=false WHERE id=$1', [
              first.id,
            ]),
            sqlCode('23514'),
          );
          await cancel(f, first.id);
        },
      );

      await t.test(
        'competing starts allow one active case and do not create duplicate invocation or outbox rows',
        async () => {
          const f = await fixture();
          const results = await Promise.allSettled([
            submit(f),
            repository.submit(
              f.principal.id,
              f.matter.id,
              f.review.id,
              { ...f.input, idempotencyKey: randomUUID() },
              f.profile,
            ),
          ]);
          assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
          const rejected = results.find((result) => result.status === 'rejected');
          assert.ok(
            rejected &&
              rejected.status === 'rejected' &&
              errorCode('RUN_CONFLICT')(rejected.reason),
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.model_review_runs WHERE review_id=$1', [
                f.review.id,
              ])
            ).rowCount,
            1,
          );
          const winner = results.find((result) => result.status === 'fulfilled');
          assert.ok(winner && winner.status === 'fulfilled' && winner.value);
          await cancel(f, winner.value.id);
        },
      );

      await t.test(
        'missing processing, stale revision, missing source roles and input limits cannot create queued work',
        async () => {
          const f = await fixture();
          await assert.rejects(
            repository.submit(
              f.principal.id,
              f.matter.id,
              f.review.id,
              { ...f.input, expectedReviewRevision: f.review.revision + 1 },
              f.profile,
            ),
            errorCode('REVISION_CONFLICT'),
          );
          await assert.rejects(
            repository.submit(
              f.principal.id,
              f.matter.id,
              f.review.id,
              { ...f.input, inputs: [f.input.inputs[0]] },
              f.profile,
            ),
            errorCode('INVALID_INPUT'),
          );
          const expectedRevision = await f.operator.getRevision(f.principal.firmId);
          await f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: f.matter.id,
              documentVersionId: f.sources[1].documentVersionId,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision,
            },
            'Owned revoke',
          );
          await assert.rejects(submit(f), errorCode('PROCESSING_DENIED'));
          await approve(f, f.profile);
          const { configurationSha256: discarded, ...descriptor } = f.profile;
          void discarded;
          const tiny = parseProcessingConfiguration({
            schemaVersion: 1,
            profiles: [{ ...descriptor, limits: { ...f.profile.limits, maxInputBytes: 1 } }],
          })[0]!;
          await approve(f, tiny);
          await assert.rejects(
            repository.submit(f.principal.id, f.matter.id, f.review.id, f.input, tiny),
            errorCode('INPUT_LIMIT'),
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.model_review_runs WHERE review_id=$1', [
                f.review.id,
              ])
            ).rowCount,
            0,
          );
        },
      );

      await t.test(
        'only the first committed dispatch preparation returns send work and ambiguous recovery never resubmits',
        async () => {
          const f = await fixture();
          const queued = await submit(f);
          assert.ok(queued);
          const lease = await claim(f, 500);
          const prepared = await repository.prepareDispatch(lease, f.profile);
          assert.ok(prepared);
          assert.equal(prepared.manifest.id, queued.id);
          assert.match(prepared.body, /Synthetic contract/);
          assert.equal(await repository.prepareDispatch(lease, f.profile), null);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_review_budget_reservations WHERE invocation_id=$1',
                [prepared.invocationId],
              )
            ).rowCount,
            1,
          );
          await expired(queued.id);
          assert.equal(await repository.claim('owned-recovery', 30000, [f.profile]), null);
          const uncertain = await get(f, queued.id);
          assert.equal(uncertain?.status, 'failed');
          assert.equal(uncertain.phase, 'unknown');
          assert.equal(uncertain.errorCode, 'DISPATCH_OUTCOME_UNKNOWN');
          assert.equal(await repository.storeReceipt(lease, { bytes: Buffer.from('late') }), false);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_review_budget_reservations WHERE invocation_id=$1',
                [prepared.invocationId],
              )
            ).rowCount,
            1,
          );
        },
      );

      await t.test(
        'receipt, journal and outbox are atomic; immutable exact receipts recover and park under a new fence',
        async () => {
          const f = await fixture();
          const queued = await submit(f);
          assert.ok(queued);
          const lease = await claim(f, 1000);
          const prepared = await repository.prepareDispatch(lease, f.profile);
          assert.ok(prepared);
          const receipt = {
            bytes: Buffer.from('{"owned":"unvalidated response 😀"}'),
            providerRequestId: 'owned-response',
            usage: { inputTokens: 21, outputTokens: 9 },
          };
          await assert.rejects(
            repository.storeReceipt(lease, { bytes: new Uint8Array() }),
            errorCode('INVALID_INPUT'),
          );
          await owner!
            .query(`CREATE FUNCTION workbench.fail_model_receipt_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='model-review.response-recorded' THEN RAISE EXCEPTION 'Owned receipt failure'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER fail_model_receipt_fixture BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.fail_model_receipt_fixture()`);
          try {
            await assert.rejects(repository.storeReceipt(lease, receipt), /Owned receipt failure/);
          } finally {
            await owner!.query(
              'DROP TRIGGER fail_model_receipt_fixture ON workbench.outbox; DROP FUNCTION workbench.fail_model_receipt_fixture()',
            );
          }
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_invocation_receipts WHERE invocation_id=$1',
                [prepared.invocationId],
              )
            ).rowCount,
            0,
          );
          assert.equal((await get(f, queued.id))?.phase, 'dispatching');
          assert.equal(await repository.storeReceipt(lease, receipt), true);
          assert.equal(
            await repository.storeReceipt(lease, {
              ...receipt,
              usage: { outputTokens: 9, inputTokens: 21 },
            }),
            true,
          );
          await assert.rejects(
            repository.storeReceipt(lease, { ...receipt, bytes: Buffer.from('different') }),
            errorCode('RUN_CONFLICT'),
          );
          await assert.rejects(
            owner!.query(
              "UPDATE workbench.model_invocation_receipts SET response_bytes='changed'::bytea WHERE invocation_id=$1",
              [prepared.invocationId],
            ),
            sqlCode('55000'),
          );
          await expired(queued.id);
          const replacement = await claim(f);
          assert.equal(replacement.hasReceipt, true);
          assert.ok(replacement.fence > lease.fence);
          assert.equal(await repository.parkResponse(lease), false);
          assert.equal(await repository.parkResponse(replacement), true);
          const parked = await get(f, queued.id);
          assert.equal(parked?.status, 'queued');
          assert.equal(parked.phase, 'response-recorded');
          assert.equal(parked.attempt, 2);
          assert.equal(await repository.claim('owned-parked', 30000, [f.profile]), null);
          assert.equal(
            (
              await owner!.query<{ status: string }>(
                "SELECT snapshot->>'status' AS status FROM workbench.execution_runs WHERE id=$1",
                [queued.id],
              )
            ).rows[0]?.status,
            'queued',
          );
          assert.equal(
            (
              await owner!.query<{ response_bytes: Buffer }>(
                'SELECT response_bytes FROM workbench.model_invocation_receipts WHERE invocation_id=$1',
                [prepared.invocationId],
              )
            ).rows[0]?.response_bytes.equals(receipt.bytes),
            true,
          );
          await cancel(f, queued.id);
          assert.equal((await get(f, queued.id))?.phase, 'response-recorded');
        },
      );

      await t.test(
        'current complete source access controls metadata/cancellation and worker revocation commits a stop',
        async () => {
          const f = await fixture();
          const queued = await submit(f);
          assert.ok(queued);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          assert.equal(await get(f, queued.id), null);
          assert.deepEqual(await repository.list(f.principal.id, f.matter.id, f.review.id), []);
          assert.equal(await cancel(f, queued.id), null);
          assert.equal(await repository.claim('owned-revoked', 30000, [f.profile]), null);
          assert.equal(
            (
              await owner!.query<{ status: string }>(
                "SELECT snapshot->>'status' AS status FROM workbench.execution_runs WHERE id=$1",
                [queued.id],
              )
            ).rows[0]?.status,
            'cancelled',
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          assert.equal((await get(f, queued.id))?.errorCode, 'ACCESS_REVOKED');
          const fresh = await repository.submit(
            f.principal.id,
            f.matter.id,
            f.review.id,
            { ...f.input, idempotencyKey: randomUUID() },
            f.profile,
          );
          assert.ok(fresh);
          const lease = await claim(f);
          assert.ok(await repository.prepareDispatch(lease, f.profile));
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
            'Owned revoke',
          );
          assert.equal(await repository.heartbeat(lease, 30000, f.profile), false);
          const stopped = await get(f, fresh.id);
          assert.equal(stopped?.status, 'cancelled');
          assert.equal(stopped.phase, 'unknown');
          assert.equal(stopped.errorCode, 'PROCESSING_DENIED');
          assert.equal(await repository.storeReceipt(lease, { bytes: Buffer.from('late') }), false);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_review_budget_reservations WHERE firm_id=$1',
                [f.principal.firmId],
              )
            ).rowCount,
            1,
          );
        },
      );

      await t.test(
        'catalog removal or changed identity stops pending work while current read still permits cancellation',
        async () => {
          const f = await fixture();
          const queued = await submit(f);
          assert.ok(queued);
          assert.equal(await repository.claim('owned-no-catalog', 30000, []), null);
          assert.equal((await get(f, queued.id))?.errorCode, 'PROCESSOR_UNAVAILABLE');
          const next = await repository.submit(
            f.principal.id,
            f.matter.id,
            f.review.id,
            { ...f.input, idempotencyKey: randomUUID() },
            f.profile,
          );
          assert.ok(next);
          const changed = changedProfile(f.profile, {
            ...f.profile.reviewBudget!,
            reservationMicros: 100001,
          });
          assert.equal(await repository.claim('owned-changed', 30000, [changed]), null);
          assert.equal((await get(f, next.id))?.errorCode, 'PROCESSOR_UNAVAILABLE');
          const third = await repository.submit(
            f.principal.id,
            f.matter.id,
            f.review.id,
            { ...f.input, idempotencyKey: randomUUID() },
            f.profile,
          );
          assert.ok(third);
          await f.operator.setProfile(
            {
              firmId: f.principal.firmId,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned profile revoke',
          );
          assert.equal((await cancel(f, third.id))?.status, 'cancelled');
        },
      );

      await t.test(
        'dispatch budget serializes concurrent cases and retains holds across fingerprints and currency changes',
        async () => {
          const f = await fixture();
          const capped = changedProfile(f.profile, {
            currency: 'EUR',
            reservationMicros: 100000,
            maxOutstandingMicros: 150000,
            maxConcurrentInvocations: 1,
          });
          await approve(f, capped);
          const otherReview = (
            await new ReviewRepository(application!).create(f.principal.id, f.matter.id, {
              title: 'Owned second budget case',
              documentIds: f.sources.map((source) => source.documentVersionId),
              ...(f.review.playbookText === undefined
                ? {}
                : { playbookText: f.review.playbookText }),
            })
          ).review;
          const first = await repository.submit(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.input,
            capped,
          );
          const second = await repository.submit(
            f.principal.id,
            f.matter.id,
            otherReview.id,
            {
              ...f.input,
              idempotencyKey: randomUUID(),
              expectedReviewRevision: otherReview.revision,
            },
            capped,
          );
          assert.ok(first && second);
          const leases = await Promise.all([
            repository.claim('owned-budget-a', 30000, [capped]),
            repository.claim('owned-budget-b', 30000, [capped]),
          ]);
          assert.ok(leases[0] && leases[1]);
          const dispatches = await Promise.all(
            leases.map((lease) => repository.prepareDispatch(lease!, capped)),
          );
          assert.equal(dispatches.filter(Boolean).length, 1);
          const held = await owner!.query<{ amount: string }>(
            'SELECT sum(amount_micros)::text AS amount FROM workbench.model_review_budget_reservations WHERE firm_id=$1',
            [f.principal.firmId],
          );
          assert.equal(held.rows[0]?.amount, '100000');
          await cancel(f, first.id);
          await repository.cancel(f.principal.id, f.matter.id, otherReview.id, second.id);
          const revised = changedProfile(capped, {
            currency: 'EUR',
            reservationMicros: 100000,
            maxOutstandingMicros: 150000,
            maxConcurrentInvocations: 2,
          });
          await approve(f, revised);
          const retry = await repository.submit(
            f.principal.id,
            f.matter.id,
            f.review.id,
            { ...f.input, idempotencyKey: randomUUID() },
            revised,
          );
          assert.ok(retry);
          const retryLease = await repository.claim('owned-revised', 30000, [revised]);
          assert.ok(retryLease);
          assert.equal(await repository.prepareDispatch(retryLease, revised), null);
          assert.equal((await get(f, retry.id))?.errorCode, 'BUDGET_UNAVAILABLE');
          const pounds = changedProfile(revised, {
            currency: 'GBP',
            reservationMicros: 1,
            maxOutstandingMicros: 999999,
            maxConcurrentInvocations: 2,
          });
          await approve(f, pounds);
          const currencyRun = await repository.submit(
            f.principal.id,
            f.matter.id,
            f.review.id,
            { ...f.input, idempotencyKey: randomUUID() },
            pounds,
          );
          assert.ok(currencyRun);
          const currencyLease = await repository.claim('owned-currency', 30000, [pounds]);
          assert.ok(currencyLease);
          assert.equal(await repository.prepareDispatch(currencyLease, pounds), null);
          assert.equal((await get(f, currencyRun.id))?.errorCode, 'BUDGET_UNAVAILABLE');
          assert.equal(
            (
              await owner!.query<{ currency: string }>(
                'SELECT currency FROM workbench.model_review_budget_guards WHERE firm_id=$1',
                [f.principal.firmId],
              )
            ).rows[0]?.currency,
            'EUR',
          );
        },
      );

      await t.test(
        'a budget-lock wait cannot turn an expired lease into dispatch authority',
        async () => {
          const f = await fixture();
          const queued = await submit(f);
          assert.ok(queued);
          const lease = await claim(f, 500);
          await owner!.query(
            'INSERT INTO workbench.model_review_budget_guards(firm_id,profile_id,currency) VALUES($1,$2,$3)',
            [f.principal.firmId, f.profile.id, 'EUR'],
          );
          const blocker = await owner!.connect();
          let blocking = false;
          let pending: ReturnType<ModelReviewRepository['prepareDispatch']> | undefined;
          try {
            await blocker.query('BEGIN');
            blocking = true;
            await blocker.query(
              'SELECT currency FROM workbench.model_review_budget_guards WHERE firm_id=$1 AND profile_id=$2 FOR UPDATE',
              [f.principal.firmId, f.profile.id],
            );
            pending = repository.prepareDispatch(lease, f.profile);
            void pending.catch(() => undefined);
            let waiting = false;
            for (let count = 0; count < 100; count++) {
              const waits = await owner!.query<{ count: number }>(
                "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%model_review_budget_guards%'",
              );
              if (waits.rows[0]?.count) {
                waiting = true;
                break;
              }
              await delay(10);
            }
            assert.ok(waiting, 'Owned preparation must reach its budget lock');
            await expired(queued.id);
            await blocker.query('COMMIT');
            blocking = false;
            assert.equal(await pending, null);
            assert.equal((await get(f, queued.id))?.phase, 'not-dispatched');
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.model_review_budget_reservations WHERE firm_id=$1',
                  [f.principal.firmId],
                )
              ).rowCount,
              0,
            );
            const replacement = await claim(f);
            assert.ok(replacement.fence > lease.fence);
            await cancel(f, queued.id);
          } finally {
            if (blocking) await blocker.query('ROLLBACK');
            blocker.release();
            if (pending) await pending;
          }
        },
      );

      await t.test(
        'an exhausted dispatched recovery remains unknown without another send',
        async () => {
          const f = await fixture();
          const queued = await submit(f);
          assert.ok(queued);
          const lease = await claim(f, 500);
          assert.ok(await repository.prepareDispatch(lease, f.profile));
          await owner!.query(
            "UPDATE workbench.execution_runs SET snapshot=jsonb_set(snapshot,'{attempt}','100'::jsonb) WHERE id=$1",
            [queued.id],
          );
          await expired(queued.id);
          assert.equal(await repository.claim('owned-final-recovery', 30000, [f.profile]), null);
          const stopped = await get(f, queued.id);
          assert.equal(stopped?.status, 'failed');
          assert.equal(stopped.phase, 'unknown');
          assert.equal(stopped.errorCode, 'DISPATCH_OUTCOME_UNKNOWN');
        },
      );

      await t.test(
        'capture failure retains bounded known response metadata once without a response receipt or disclosure',
        async () => {
          const f = await fixture();
          const queued = await submit(f);
          assert.ok(queued);
          const lease = await claim(f);
          const prepared = await repository.prepareDispatch(lease, f.profile);
          assert.ok(prepared);
          const invalid: ModelReviewResponseMetadata[] = [
            { providerRequestId: 'x'.repeat(181) },
            { providerRequestId: 'owned\nresponse' },
            { providerRequestId: 'owned\u0085response' },
            { usage: { inputTokens: -1, outputTokens: 2 } },
            { usage: { inputTokens: Number.MAX_SAFE_INTEGER + 1, outputTokens: 2 } },
          ];
          for (const metadata of invalid)
            await assert.rejects(
              repository.fail(lease, 'RESPONSE_LIMIT', metadata),
              errorCode('INVALID_INPUT'),
            );
          assert.equal((await get(f, queued.id))?.phase, 'dispatching');
          const known = {
            providerRequestId: 'owned-failed-response',
            usage: { inputTokens: 23, outputTokens: 11 },
          };
          const failing = repository.fail(lease, 'RESPONSE_LIMIT', known);
          known.usage.inputTokens = 999;
          assert.equal(await failing, true);
          const journal = await owner!.query<{
            snapshot: {
              state: string;
              providerRequestId?: string;
              usage?: { inputTokens: number; outputTokens: number };
            };
          }>('SELECT snapshot FROM workbench.model_invocations WHERE id=$1', [
            prepared.invocationId,
          ]);
          assert.equal(journal.rows[0]?.snapshot.state, 'unknown');
          assert.equal(journal.rows[0]?.snapshot.providerRequestId, 'owned-failed-response');
          assert.deepEqual(journal.rows[0]?.snapshot.usage, { inputTokens: 23, outputTokens: 11 });
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_invocation_receipts WHERE invocation_id=$1',
                [prepared.invocationId],
              )
            ).rowCount,
            0,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_review_budget_reservations WHERE invocation_id=$1',
                [prepared.invocationId],
              )
            ).rowCount,
            1,
          );
          const visible = await get(f, queued.id);
          assert.equal(visible?.status, 'failed');
          assert.equal(visible.phase, 'unknown');
          assert.equal(visible.errorCode, 'RESPONSE_LIMIT');
          assert.equal(JSON.stringify(visible).includes('owned-failed-response'), false);
          assert.equal(
            await repository.fail(lease, 'RESPONSE_INVALID', {
              providerRequestId: 'replacement',
              usage: { inputTokens: 0, outputTokens: 0 },
            }),
            false,
          );
          await assert.rejects(
            owner!.query(
              "UPDATE workbench.model_invocations SET snapshot=jsonb_set(snapshot,'{providerRequestId}','\"replacement\"') WHERE id=$1",
              [prepared.invocationId],
            ),
            sqlCode('55000'),
          );
          const retained = await owner!.query<{ snapshot: unknown }>(
            'SELECT snapshot FROM workbench.model_invocations WHERE id=$1',
            [prepared.invocationId],
          );
          assert.deepEqual(retained.rows[0]?.snapshot, journal.rows[0]?.snapshot);
        },
      );

      await t.test(
        'application privileges cannot replace manifests, receipts or holds; drift is refused',
        async () => {
          for (const [table, column] of [
            ['model_review_runs', 'manifest'],
            ['model_invocation_receipts', 'response_bytes'],
            ['model_review_budget_reservations', 'amount_micros'],
          ] as const) {
            await owner!.query(
              `GRANT UPDATE(${column}) ON workbench.${table} TO legal_workbench_app`,
            );
            try {
              await assert.rejects(prepareApplicationRole(owner!), /mutation privileges/);
            } finally {
              await owner!.query(
                `REVOKE UPDATE(${column}) ON workbench.${table} FROM legal_workbench_app`,
              );
            }
          }
          await prepareApplicationRole(owner!);
          assert.equal(
            (
              await owner!.query<{ version: number }>(
                'SELECT version FROM workbench.schema_migrations ORDER BY version DESC LIMIT 1',
              )
            ).rows[0]?.version,
            CURRENT_SCHEMA_VERSION,
          );
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
    }
  },
);
