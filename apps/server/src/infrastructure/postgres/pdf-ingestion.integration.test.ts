import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import pg from 'pg';
import { canonicalPdfParserConfiguration } from '../../modules/evidence/index.js';
import { IngestionWorker } from '../../application/ingestion-worker.js';
import {
  createProfiledIngestionPolicy,
  pdfFailureForCode,
  LEGACY_INTAKE_PROFILE,
  PDF_INTAKE_PROFILE,
} from '../../application/pdf-ingestion-policy.js';
import { authoredPdfIngestion, pdfTestHash as hash } from '../../test-support/pdf-ingestion.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { prepareApplicationRole, assertApplicationRoleReady } from './application-role.js';
import { migrate } from './migrate.js';
import { IngestionRepository } from './ingestion-repository.js';
import {
  PdfIngestionRepository,
  stagePdfIngestionInTransaction,
} from './pdf-ingestion-repository.js';
import { PdfPageEvidenceRepository } from './pdf-page-evidence-repository.js';
import {
  RepositoryAccessDenied,
  RepositoryConflict,
  transaction,
  WorkbenchRepository,
} from './repository.js';

test(
  'internal schema25 profiled queue/store: synthetic mechanics, NOT parser/admission acceptance',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use a fresh owned PostgreSQL controller');
    const admin = new pg.Pool({ connectionString });
    const address = new URL(connectionString);
    const databaseName = 'legal_pdf_store_' + randomUUID().replaceAll('-', '');
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query('CREATE DATABASE ' + databaseName);
      created = true;
      address.pathname = '/' + databaseName;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: appAddress.toString(), max: 1 });
      await assertApplicationRoleReady(app);
      const sql = owner,
        application = app;
      const workbench = new WorkbenchRepository(sql);
      const actor = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Owned PDF store tester',
      };
      await workbench.bootstrapDevelopmentIdentity(actor);
      const matter = await workbench.createMatter(actor.id, {
        id: randomUUID(),
        reference: randomUUID(),
        title: 'Owned PDF mechanics',
        jurisdiction: 'ireland',
      });
      const peer = randomUUID();
      await sql.query(
        'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
        [peer, actor.firmId, 'Owned peer'],
      );
      await sql.query(
        'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
        [matter.id, peer, actor.firmId],
      );
      const legacy = new IngestionRepository(application);
      const current = async (id: string) =>
        (
          await sql.query(
            'SELECT j.*,r.snapshot FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r ON r.id=j.id WHERE j.id=$1',
            [id],
          )
        ).rows[0] as {
          snapshot: { status: string; attempt: number; commit?: { argumentsSha256: string } };
          pdf_error_code: string | null;
          error_code: string | null;
        };
      const counts = async () =>
        (
          await sql.query(`SELECT
      (SELECT count(*)::int FROM workbench.document_versions) AS documents,
      (SELECT count(*)::int FROM workbench.extraction_versions) AS extractions,
      (SELECT count(*)::int FROM workbench.pdf_page_maps) AS maps,
      (SELECT count(*)::int FROM workbench.document_access) AS grants,
      (SELECT count(*)::int FROM workbench.outbox) AS events`)
        ).rows[0] as Record<string, number>;
      const stage = async (fixture = authoredPdfIngestion()) => {
        await transaction(application, (c) =>
          stagePdfIngestionInTransaction(c, actor.id, matter.id, fixture.staging),
        );
        return fixture;
      };
      const policyFor = (
        fixture: ReturnType<typeof authoredPdfIngestion>,
        available = () => true,
      ) =>
        createProfiledIngestionPolicy({
          legacyExtract: () =>
            Promise.resolve({
              normalizedText: 'Owned legacy',
              warnings: [],
              extractorId: 'owned',
              extractorVersion: '1',
            }),
          pdfRuntime: {
            configurationSha256: fixture.result.configurationSha256,
            isAvailable: available,
            extract: () => Promise.resolve(fixture.result),
            withdraw: () => {},
            quarantine: () => {},
          },
        });
      async function leaseFor(
        fixture: ReturnType<typeof authoredPdfIngestion>,
        milliseconds = 20000,
      ) {
        const policy = policyFor(fixture),
          store = new PdfIngestionRepository(application, policy.runtime);
        const lease = await store.claim('owned-pdf', milliseconds);
        assert.ok(lease);
        assert.equal(lease.jobId, fixture.staging.id);
        return { policy, store, lease };
      }
      await t.test(
        'caller transaction staging is authorized and rolls back configuration/job/run/outbox together',
        async () => {
          const fixture = authoredPdfIngestion();
          const before = await counts();
          await assert.rejects(
            transaction(application, async (c) => {
              await stagePdfIngestionInTransaction(c, actor.id, matter.id, fixture.staging);
              throw new Error('owned caller abort');
            }),
            /owned caller abort/,
          );
          assert.equal(
            (
              await sql.query<{ count: number }>(
                'SELECT count(*)::int AS count FROM workbench.ingestion_jobs WHERE id=$1',
                [fixture.staging.id],
              )
            ).rows[0]?.count,
            0,
          );
          assert.equal(
            (
              await sql.query<{ count: number }>(
                'SELECT count(*)::int AS count FROM workbench.pdf_parser_configurations',
              )
            ).rows[0]?.count,
            0,
          );
          assert.deepEqual(await counts(), before);
          await assert.rejects(
            transaction(application, (c) =>
              stagePdfIngestionInTransaction(c, randomUUID(), matter.id, fixture.staging),
            ),
            RepositoryAccessDenied,
          );
          assert.deepEqual(await counts(), before);
        },
      );
      await t.test('staging owns bytes/scalars before waiting for current authority', async () => {
        const fixture = authoredPdfIngestion(),
          expected = Buffer.from(fixture.originalBytes);
        const client = await application.connect();
        const blocker = await sql.connect();
        try {
          await blocker.query('BEGIN');
          await blocker.query(
            'SELECT * FROM workbench.matter_memberships WHERE principal_id=$1 AND matter_id=$2 FOR UPDATE',
            [actor.id, matter.id],
          );
          await client.query('BEGIN');
          const staging = stagePdfIngestionInTransaction(
            client,
            actor.id,
            matter.id,
            fixture.staging,
          );
          fixture.staging.originalBytes.fill(0);
          fixture.staging.filename = 'mutated.pdf';
          await blocker.query('COMMIT');
          await staging;
          await client.query('COMMIT');
        } finally {
          await blocker.query('ROLLBACK');
          blocker.release();
          await client.query('ROLLBACK');
          client.release();
        }
        const staged = (
          await sql.query<{ original_bytes: Buffer; filename: string }>(
            'SELECT original_bytes,filename FROM workbench.ingestion_jobs WHERE id=$1',
            [fixture.staging.id],
          )
        ).rows[0];
        assert.ok(staged);
        assert.deepEqual(staged.original_bytes, expected);
        assert.equal(staged.filename, 'Owned PDF.pdf');
        assert.equal(await legacy.get(peer, matter.id, fixture.staging.id), null);
        assert.equal((await legacy.list(peer, matter.id)).length, 0);
        await legacy.cancel(actor.id, matter.id, fixture.staging.id);
      });
      await t.test(
        'absent/mismatched/withdrawn capability and default legacy owner skip PDF without attempts',
        async () => {
          const fixture = await stage(),
            before = await counts();
          assert.equal(await legacy.claim('owned-legacy', 20000), null);
          assert.equal(
            await new PdfIngestionRepository(application).claim('owned-none', 20000),
            null,
          );
          const mismatch = policyFor(fixture);
          const wrong = { ...mismatch.runtime!, configurationSha256: 'f'.repeat(64) };
          assert.equal(
            await new PdfIngestionRepository(application, wrong).claim('owned-wrong', 20000),
            null,
          );
          mismatch.runtime!.quarantine();
          assert.equal(
            await new PdfIngestionRepository(application, mismatch.runtime).claim(
              'owned-blocked',
              20000,
            ),
            null,
          );
          assert.equal((await current(fixture.staging.id)).snapshot.attempt, 0);
          assert.deepEqual(await counts(), before);
          await legacy.cancel(actor.id, matter.id, fixture.staging.id);
        },
      );
      await t.test(
        'an unavailable owner cannot later claim when its raw callback changes back to true',
        async () => {
          const fixture = await stage();
          let available = false;
          const policy = policyFor(fixture, () => available),
            store = new PdfIngestionRepository(application, policy.runtime);
          const before = await counts();
          try {
            assert.equal(await store.claim('owned-unavailable', 20000), null);
            available = true;
            assert.equal(await store.claim('owned-unavailable', 20000), null);
            assert.equal((await current(fixture.staging.id)).snapshot.attempt, 0);
            assert.deepEqual(await counts(), before);
          } finally {
            await legacy.cancel(actor.id, matter.id, fixture.staging.id);
          }
        },
      );
      await t.test(
        'withdrawal after claim records retry without disclosing bytes or stale PDF detail',
        async () => {
          const fixture = await stage(),
            { store, policy, lease } = await leaseFor(fixture);
          policy.runtime!.withdraw();
          assert.equal(await store.loadPayload(lease), null);
          const row = await current(fixture.staging.id);
          assert.equal(row.snapshot.status, 'queued');
          assert.equal(row.snapshot.attempt, 1);
          assert.equal(row.pdf_error_code, null);
          assert.equal(row.error_code, 'EXTRACTION_UNAVAILABLE');
          assert.equal(await store.claim('owned-blocked', 20000), null);
          await legacy.cancel(actor.id, matter.id, fixture.staging.id);
        },
      );
      await t.test(
        'current revocation cancels before payload and completion, with no artifacts',
        async () => {
          const fixture = await stage(),
            { store, lease } = await leaseFor(fixture),
            before = await counts();
          await sql.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE principal_id=$1 AND matter_id=$2',
            [actor.id, matter.id],
          );
          try {
            assert.equal(await store.loadPayload(lease), null);
            assert.equal(
              await store.complete(lease, {
                intakeProfile: PDF_INTAKE_PROFILE,
                extraction: fixture.result,
              }),
              false,
            );
            assert.equal((await current(fixture.staging.id)).snapshot.status, 'cancelled');
            const after = await counts();
            for (const key of ['documents', 'extractions', 'maps', 'grants'])
              assert.equal(after[key], before[key]);
          } finally {
            await sql.query(
              'UPDATE workbench.matter_memberships SET active=true WHERE principal_id=$1 AND matter_id=$2',
              [actor.id, matter.id],
            );
          }
        },
      );
      await t.test(
        'publication rolls back artifact/map/grant/run/receipt when final outbox write fails',
        async () => {
          const fixture = await stage(),
            { store, lease } = await leaseFor(fixture),
            before = await counts();
          await sql.query(`CREATE FUNCTION workbench.owned_abort_pdf_success() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.event_type='ingestion.succeeded' THEN RAISE EXCEPTION 'owned success abort'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER owned_abort_pdf_success BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.owned_abort_pdf_success()`);
          try {
            await assert.rejects(
              store.complete(lease, {
                intakeProfile: PDF_INTAKE_PROFILE,
                extraction: fixture.result,
              }),
              /owned success abort/,
            );
            assert.deepEqual(await counts(), before);
            assert.equal((await current(fixture.staging.id)).snapshot.status, 'running');
          } finally {
            await sql.query(
              'DROP TRIGGER owned_abort_pdf_success ON workbench.outbox;DROP FUNCTION workbench.owned_abort_pdf_success()',
            );
          }
          assert.equal(
            await store.complete(lease, {
              intakeProfile: PDF_INTAKE_PROFILE,
              extraction: fixture.result,
            }),
            true,
          );
        },
      );
      await t.test(
        'completion owns nested result before pool await and exact replay retains all IDs/times',
        async () => {
          const fixture = await stage(),
            { store, lease } = await leaseFor(fixture);
          const raw = structuredClone(fixture.result),
            expected = structuredClone(fixture.result);
          const hold = await application.connect();
          const completing = store.complete(lease, {
            intakeProfile: PDF_INTAKE_PROFILE,
            extraction: raw,
          });
          // Caller mutations to text/page metadata cannot affect the already-owned publication.
          Object.assign(raw, { normalizedText: 'mutated', textSha256: hash('mutated') });
          Object.assign(raw.pages[0]!, { textSha256: hash('mutated') });
          hold.release();
          assert.equal(await completing, true);
          const evidence = new PdfPageEvidenceRepository(application);
          const first = await evidence.get(
            actor.id,
            matter.id,
            fixture.staging.documentVersionId,
            fixture.staging.extractionVersionId,
          );
          assert.ok(first);
          assert.equal(first.pageMap.id, fixture.staging.pageMapId);
          const stored = (
            await sql.query<{
              document: unknown;
              extraction: { normalizedText: string };
              map: unknown;
            }>(
              'SELECT d.metadata AS document,e.metadata AS extraction,m.metadata AS map FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.document_version_id=d.id JOIN workbench.pdf_page_maps m ON m.document_version_id=d.id WHERE d.id=$1',
              [fixture.staging.documentVersionId],
            )
          ).rows[0];
          assert.ok(stored);
          assert.equal(stored.extraction.normalizedText, expected.normalizedText);
          const before = await counts(),
            receipt = (await current(fixture.staging.id)).snapshot.commit;
          await delay(5);
          assert.equal(
            await store.complete(lease, {
              intakeProfile: PDF_INTAKE_PROFILE,
              extraction: expected,
            }),
            true,
          );
          assert.deepEqual(await counts(), before);
          assert.deepEqual((await current(fixture.staging.id)).snapshot.commit, receipt);
          assert.deepEqual(
            await evidence.get(
              actor.id,
              matter.id,
              fixture.staging.documentVersionId,
              fixture.staging.extractionVersionId,
            ),
            first,
          );
          const changed = { ...expected, warnings: ['ANNOTATION_CONTENT_NOT_IN_TEXT'] };
          await assert.rejects(
            store.complete(lease, { intakeProfile: PDF_INTAKE_PROFILE, extraction: changed }),
            RepositoryConflict,
          );
          await sql.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [fixture.staging.documentVersionId, actor.id],
          );
          assert.equal(
            await store.complete(lease, {
              intakeProfile: PDF_INTAKE_PROFILE,
              extraction: expected,
            }),
            false,
          );
          assert.equal(
            await evidence.get(
              actor.id,
              matter.id,
              fixture.staging.documentVersionId,
              fixture.staging.extractionVersionId,
            ),
            null,
          );
        },
      );
      await t.test(
        'wrong profile/input/config/page coverage rejects before publication and preserves active run',
        async () => {
          const fixture = await stage(),
            { store, lease } = await leaseFor(fixture),
            before = await counts();
          await assert.rejects(
            store.complete(lease, {
              intakeProfile: LEGACY_INTAKE_PROFILE,
              extraction: {
                normalizedText: 'wrong',
                warnings: [],
                extractorId: 'owned',
                extractorVersion: '1',
              },
            }),
            RepositoryConflict,
          );
          await assert.rejects(
            store.complete(lease, {
              intakeProfile: PDF_INTAKE_PROFILE,
              extraction: {
                ...fixture.result,
                inputSha256: 'f'.repeat(64),
              },
            }),
            RepositoryConflict,
          );
          const other = canonicalPdfParserConfiguration(
            {
              ...fixture.result.configuration.configuration,
              python: { ...fixture.result.configuration.configuration.python, version: '3.13.6' },
            },
            hash,
          );
          await assert.rejects(
            store.complete(lease, {
              intakeProfile: PDF_INTAKE_PROFILE,
              extraction: {
                ...fixture.result,
                configuration: other,
                configurationSha256: other.sha256,
              },
            }),
            RepositoryConflict,
          );
          const bad = structuredClone(fixture.result);
          Object.assign(bad.pages[0]!, { endByte: 1 });
          await assert.rejects(
            store.complete(lease, { intakeProfile: PDF_INTAKE_PROFILE, extraction: bad }),
          );
          assert.deepEqual(await counts(), before);
          assert.equal((await current(fixture.staging.id)).snapshot.status, 'running');
          await legacy.cancel(actor.id, matter.id, fixture.staging.id);
        },
      );
      await t.test(
        'expired old fence cannot publish/fail/heartbeat after another exact worker reclaims',
        async () => {
          const fixture = await stage(),
            { store, lease } = await leaseFor(fixture, 100);
          await delay(130);
          assert.equal(
            await store.complete(lease, {
              intakeProfile: PDF_INTAKE_PROFILE,
              extraction: fixture.result,
            }),
            false,
          );
          const next = await store.claim('owned-next', 20000);
          assert.ok(next);
          assert.equal(next.jobId, lease.jobId);
          assert.ok(next.fence > lease.fence);
          assert.equal(await store.heartbeat(lease, 20000), false);
          const failure = pdfFailureForCode('PDF_ENCRYPTED');
          assert.equal(await store.fail(lease, failure.code, failure.retryable), false);
          assert.equal(
            await store.complete(next, {
              intakeProfile: PDF_INTAKE_PROFILE,
              extraction: fixture.result,
            }),
            true,
          );
        },
      );
      await t.test(
        'lease expiry during an actually blocked configuration read discloses no payload',
        async () => {
          const fixture = await stage(),
            { store, lease } = await leaseFor(fixture, 100);
          const blocker = await sql.connect();
          try {
            await blocker.query('BEGIN');
            await blocker.query(
              'LOCK TABLE workbench.pdf_parser_configurations IN ACCESS EXCLUSIVE MODE',
            );
            const reading = store.loadPayload(lease);
            try {
              const deadline = Date.now() + 2000;
              let waiting = false;
              while (Date.now() < deadline) {
                const r = await sql.query<{
                  waiting: boolean;
                }>(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity
                WHERE datname=current_database() AND usename='legal_workbench_app' AND wait_event_type='Lock'
                AND query LIKE 'SELECT canonical_bytes FROM workbench.pdf_parser_configurations%') AS waiting`);
                if (r.rows[0]?.waiting) {
                  waiting = true;
                  break;
                }
                await delay(5);
              }
              assert.equal(waiting, true, 'the actual configuration SELECT must be blocked');
              await delay(130);
            } finally {
              await blocker.query('COMMIT');
            }
            assert.equal(await reading, null);
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
          }
          await legacy.cancel(actor.id, matter.id, fixture.staging.id);
        },
      );
      await t.test(
        'safe terminal PDF failure records closed detail; claim/retry/cancel/success clear it',
        async () => {
          const fixture = await stage(),
            { store, lease } = await leaseFor(fixture);
          const failure = pdfFailureForCode('PDF_ENCRYPTED');
          assert.equal(await store.fail(lease, failure.code, failure.retryable), true);
          const row = await current(fixture.staging.id);
          assert.equal(row.snapshot.status, 'failed');
          assert.equal(row.error_code, 'INVALID_DOCUMENT');
          assert.equal(row.pdf_error_code, 'PDF_ENCRYPTED');
          const retry = await stage(),
            active = await leaseFor(retry);
          const timeout = pdfFailureForCode('PDF_TIMEOUT');
          assert.equal(
            await active.store.fail(active.lease, timeout.code, timeout.retryable),
            true,
          );
          assert.equal((await current(retry.staging.id)).pdf_error_code, null);
          await legacy.cancel(actor.id, matter.id, retry.staging.id);
          assert.equal((await current(retry.staging.id)).pdf_error_code, null);
        },
      );
      await t.test(
        'profiled worker uses same single loop, exact PDF publication, and exact legacy receipt bytes',
        async () => {
          const fixture = await stage(),
            policy = policyFor(fixture),
            store = new PdfIngestionRepository(application, policy.runtime);
          const worker = new IngestionWorker({
            store,
            workerId: 'owned-loop',
            leaseMs: 20000,
            heartbeatMs: 100,
            extract: policy.extract,
            hooks: policy.hooks,
          });
          await worker.tick();
          assert.equal((await current(fixture.staging.id)).snapshot.status, 'completed');
          const legacyJob = await legacy.submit(actor.id, matter.id, {
            filename: 'Owned legacy.txt',
            mediaType: 'text/plain',
            bytes: Buffer.from('Owned legacy'),
          });
          await worker.tick();
          const row = (
            await sql.query<{
              input_sha256: string;
              snapshot: { commit: { argumentsSha256: string } };
            }>(
              'SELECT j.input_sha256,r.snapshot FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r ON r.id=j.id WHERE j.id=$1',
              [legacyJob.id],
            )
          ).rows[0];
          assert.ok(row);
          const expected = hash(
            JSON.stringify({
              inputSha256: row.input_sha256,
              textSha256: hash('Owned legacy'),
              extractorId: 'owned',
              extractorVersion: '1',
              warnings: [],
            }),
          );
          assert.equal(row.snapshot.commit.argumentsSha256, expected);
          assert.equal((await current(legacyJob.id)).pdf_error_code, null);
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
