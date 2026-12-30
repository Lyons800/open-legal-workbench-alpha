import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { IngestionWorker } from '../../application/ingestion-worker.js';
import {
  DOCX_MEDIA_TYPE,
  DocumentExtractionError,
  extractDocument,
} from '../documents/extractor.js';
import { RunConflict } from '../../modules/execution/domain.js';
import { IngestionRepository } from './ingestion-repository.js';
import { migrate } from './migrate.js';
import { WorkbenchRepository } from './repository.js';

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const text = '\ufeffÉire e\u0301 ≠ é 😀\r\nOwned synthetic notice: 30 days.';
const normalized = text.replaceAll('\r\n', '\n');

function processFor(script: string, args: readonly string[], connectionString: string) {
  const child = spawn(process.execPath, [script, ...args], {
    env: {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      LANG: 'C.UTF-8',
      LEGAL_DATABASE_URL: connectionString,
      LEGAL_WORKER_MODE: '1',
      LEGAL_PARSER_PROFILE: 'linux-bubblewrap-v1',
      LEGAL_INGESTION_LEASE_MS: '500',
      LEGAL_INGESTION_POLL_MS: '50',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Test processes never print worker output, database URLs or document contents.
  child.stdout.resume();
  child.stderr.resume();
  const timeout = setTimeout(() => child.kill('SIGKILL'), 15_000);
  timeout.unref();
  const done = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve, reject) => {
      child.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      child.once('exit', (code, signal) => {
        clearTimeout(timeout);
        resolve({ code, signal });
      });
    },
  );
  return { child, done };
}

test(
  'durable ingestion queue, fenced extraction worker and atomic publication',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(
      connectionString,
      'Use the isolated PostgreSQL runner; no default database is permitted',
    );
    const address = new URL(connectionString);
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname));
    const suffix = randomUUID().replaceAll('-', '');
    const databaseName = `legal_ingestion_${suffix}`;
    const roleName = `legal_worker_${suffix}`;
    const admin = new pg.Pool({ connectionString });
    let owner: pg.Pool | undefined;
    let app: pg.Pool | undefined;
    let created = false;
    let roleCreated = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      const principal = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Synthetic worker solicitor',
      };
      await new WorkbenchRepository(owner).bootstrapDevelopmentIdentity(principal);
      await admin.query(
        `CREATE ROLE ${roleName} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`,
      );
      roleCreated = true;
      await owner.query(`GRANT USAGE ON SCHEMA workbench TO ${roleName};
      GRANT SELECT ON ALL TABLES IN SCHEMA workbench TO ${roleName};
      GRANT INSERT ON workbench.matters, workbench.matter_memberships, workbench.document_versions,
        workbench.extraction_versions, workbench.document_access, workbench.evidence_spans,
        workbench.execution_runs, workbench.outbox, workbench.ingestion_jobs TO ${roleName};
      GRANT INSERT,DELETE ON workbench.source_search_projections,workbench.source_search_passages TO ${roleName};
      GRANT UPDATE(snapshot, revision) ON workbench.execution_runs TO ${roleName};
      GRANT UPDATE(updated_at, available_at, error_code) ON workbench.ingestion_jobs TO ${roleName};
      GRANT EXECUTE ON FUNCTION workbench.lock_active_principal(uuid),
        workbench.lock_authorized_matter(uuid, uuid), workbench.lock_authorized_document(uuid, uuid, uuid) TO ${roleName}`);
      const appAddress = new URL(address);
      appAddress.username = roleName;
      const appConnection = appAddress.toString();
      app = new pg.Pool({ connectionString: appConnection, max: 6 });
      const repository = new IngestionRepository(app);
      const documents = new WorkbenchRepository(app);
      const worker = () =>
        new IngestionWorker({
          store: repository,
          extract: extractDocument,
          workerId: randomUUID(),
        });
      const newMatter = () =>
        documents.createMatter(principal.id, {
          id: randomUUID(),
          reference: randomUUID(),
          title: 'Owned synthetic worker matter',
          jurisdiction: 'ireland',
        });
      const submit = async (content = text, mediaType = 'text/plain') => {
        const matter = await newMatter();
        const job = await repository.submit(principal.id, matter.id, {
          filename: 'owned.txt',
          mediaType,
          bytes: Buffer.from(content),
        });
        return { matter, job };
      };

      await t.test(
        'submission atomically stages immutable bytes and a run/outbox without a document',
        async () => {
          const matter = await newMatter();
          const bytes = Buffer.from(text);
          const unicodeFilename = '😀'.repeat(128) + '.txt';
          const pending = repository.submit(principal.id, matter.id, {
            filename: unicodeFilename,
            mediaType: 'text/plain',
            bytes,
          });
          bytes.fill(0);
          const job = await pending;
          assert.equal(job.filename, unicodeFilename);
          assert.equal(job.status, 'queued');
          assert.equal(job.attempt, 0);
          assert.equal(job.maxAttempts, 3);
          assert.ok(
            !('bytes' in job) && !('lease' in job) && !('fence' in job) && !('documentId' in job),
          );
          const staged = await owner!.query<{ original_bytes: Buffer; content_sha256: string }>(
            'SELECT original_bytes,content_sha256 FROM workbench.ingestion_jobs WHERE id=$1',
            [job.id],
          );
          assert.equal(digest(staged.rows[0]!.original_bytes), digest(Buffer.from(text)));
          assert.equal(staged.rows[0]!.content_sha256, digest(Buffer.from(text)));
          assert.deepEqual(await documents.listDocuments(principal.id, matter.id), []);
          const event = await owner!.query(
            "SELECT 1 FROM workbench.outbox WHERE aggregate_id=$1 AND event_type='ingestion.queued'",
            [job.id],
          );
          assert.equal(event.rowCount, 1);
          await assert.rejects(
            app!.query('UPDATE workbench.ingestion_jobs SET original_bytes=$2 WHERE id=$1', [
              job.id,
              Buffer.from('changed'),
            ]),
            /permission denied/,
          );
          await assert.rejects(
            owner!.query("UPDATE workbench.ingestion_jobs SET filename='changed' WHERE id=$1", [
              job.id,
            ]),
            /Immutable ingestion/,
          );
          await assert.rejects(
            owner!.query('DELETE FROM workbench.ingestion_jobs WHERE id=$1', [job.id]),
            /Immutable ingestion/,
          );
          const colleague = randomUUID();
          await owner!.query(
            'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
            [colleague, principal.firmId, 'Synthetic colleague'],
          );
          await owner!.query(
            'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
            [matter.id, colleague, principal.firmId],
          );
          assert.equal(await repository.get(colleague, matter.id, job.id), null);
          assert.deepEqual(await repository.list(colleague, matter.id), []);
          assert.equal(await repository.cancel(colleague, matter.id, job.id), null);
          assert.equal(await worker().tick(), true);
          const finished = await repository.get(principal.id, matter.id, job.id);
          assert.equal(finished?.status, 'succeeded');
          assert.ok(finished?.documentId);
          const stored = await documents.getDocument(principal.id, matter.id, finished.documentId);
          assert.equal(stored?.extractionVersion.normalizedText, normalized);
          assert.equal(stored?.documentVersion.contentSha256, digest(Buffer.from(text)));
          assert.equal(
            await documents.getDocument(colleague, matter.id, finished.documentId),
            null,
          );
        },
      );

      await t.test(
        'real DOCX extraction publishes fixed versions, explicit source grant and one receipt',
        async () => {
          const matter = await newMatter();
          const original = execFileSync(
            '/usr/bin/python3',
            [
              '-I',
              '-B',
              fileURLToPath(
                new URL('../../../../../scripts/create-synthetic-docx.py', import.meta.url),
              ),
            ],
            { env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, maxBuffer: 64 * 1024 },
          );
          const job = await repository.submit(principal.id, matter.id, {
            filename: 'owned.docx',
            mediaType: DOCX_MEDIA_TYPE,
            bytes: original,
          });
          const claims = await Promise.all([
            repository.claim('worker-one', 5000),
            repository.claim('worker-two', 5000),
          ]);
          assert.equal(claims.filter(Boolean).length, 1);
          const lease = claims.find((claim) => claim !== null)!;
          const payload = await repository.loadPayload(lease);
          assert.ok(payload);
          const extracted = await extractDocument(payload.bytes, payload.mediaType);
          assert.equal(await repository.complete(lease, extracted), true);
          assert.equal(await repository.complete(lease, extracted), true);
          await assert.rejects(
            repository.complete(lease, { ...extracted, normalizedText: 'Changed result' }),
            RunConflict,
          );
          const finished = await repository.get(principal.id, matter.id, job.id);
          assert.ok(finished?.documentId);
          const stored = await documents.getDocument(principal.id, matter.id, finished.documentId);
          assert.ok(stored);
          assert.ok(
            stored.extractionVersion.normalizedText.includes(
              'Éire Example Ltd requires 30 days’ notice. 😀',
            ),
          );
          assert.ok(stored.warnings.includes('TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'));
          assert.deepEqual(
            await documents.getOriginalBytes(principal.id, matter.id, finished.documentId),
            new Uint8Array(original),
          );
          const grants = await owner!.query(
            'SELECT principal_id FROM workbench.document_access WHERE document_version_id=$1',
            [finished.documentId],
          );
          assert.deepEqual(grants.rows, [{ principal_id: principal.id }]);
          const events = await owner!.query(
            "SELECT 1 FROM workbench.outbox WHERE (aggregate_id=$1 AND event_type='ingestion.succeeded') OR (aggregate_id=$2 AND event_type='document.stored')",
            [job.id, finished.documentId],
          );
          assert.equal(events.rowCount, 2);
        },
      );

      await t.test(
        'completed job metadata inherits source revocation while pending jobs remain subject scoped',
        async () => {
          const { matter, job } = await submit();
          await worker().tick();
          const completed = await repository.get(principal.id, matter.id, job.id);
          assert.ok(completed?.documentId);
          const pending = await repository.submit(principal.id, matter.id, {
            filename: 'pending.txt',
            mediaType: 'text/plain',
            bytes: Buffer.from(text),
          });
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [completed.documentId, principal.id],
          );
          assert.equal(await repository.get(principal.id, matter.id, job.id), null);
          assert.equal(await repository.cancel(principal.id, matter.id, job.id), null);
          assert.deepEqual(
            (await repository.list(principal.id, matter.id)).map((item) => item.id),
            [pending.id],
          );
          assert.equal(
            await documents.getDocument(principal.id, matter.id, completed.documentId),
            null,
          );
          assert.equal(
            (await repository.get(principal.id, matter.id, pending.id))?.status,
            'queued',
          );
          await repository.cancel(principal.id, matter.id, pending.id);
        },
      );

      await t.test(
        'queued and running cancellation prevent acquisition and late publication',
        async () => {
          const first = await submit();
          assert.equal(
            (await repository.cancel(principal.id, first.matter.id, first.job.id))?.status,
            'cancelled',
          );
          assert.equal(
            (await repository.cancel(principal.id, first.matter.id, first.job.id))?.status,
            'cancelled',
          );
          assert.equal(await repository.claim('cancelled-worker', 1000), null);
          const second = await submit();
          const lease = await repository.claim('late-worker', 5000);
          assert.ok(lease);
          const payload = await repository.loadPayload(lease);
          assert.ok(payload);
          const extracted = await extractDocument(payload.bytes, payload.mediaType);
          await repository.cancel(principal.id, second.matter.id, second.job.id);
          assert.equal(await repository.complete(lease, extracted), false);
          assert.equal(await repository.heartbeat(lease, 5000), false);
          assert.deepEqual(await documents.listDocuments(principal.id, second.matter.id), []);
        },
      );

      await t.test(
        'current principal/matter authority is checked before parsing and again at commit',
        async () => {
          const before = await submit();
          let calls = 0;
          await owner!.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [before.matter.id, principal.id],
          );
          const denied = new IngestionWorker({
            store: repository,
            workerId: 'revoked-before',
            extract: async (bytes, mediaType) => {
              calls++;
              return extractDocument(bytes, mediaType);
            },
          });
          await denied.tick();
          assert.equal(calls, 0);
          assert.equal(await repository.get(principal.id, before.matter.id, before.job.id), null);
          const state = await owner!.query<{ error_code: string }>(
            'SELECT error_code FROM workbench.ingestion_jobs WHERE id=$1',
            [before.job.id],
          );
          assert.equal(state.rows[0]?.error_code, 'ACCESS_REVOKED');
          await owner!.query(
            'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
            [before.matter.id, principal.id],
          );
          const during = await submit();
          const revokedDuring = new IngestionWorker({
            store: repository,
            workerId: 'revoked-during',
            extract: async (bytes, mediaType) => {
              const result = await extractDocument(bytes, mediaType);
              await owner!.query('UPDATE workbench.principals SET active=false WHERE id=$1', [
                principal.id,
              ]);
              return result;
            },
          });
          await revokedDuring.tick();
          await owner!.query('UPDATE workbench.principals SET active=true WHERE id=$1', [
            principal.id,
          ]);
          assert.equal(
            (await repository.get(principal.id, during.matter.id, during.job.id))?.status,
            'cancelled',
          );
          assert.deepEqual(await documents.listDocuments(principal.id, during.matter.id), []);
        },
      );

      await t.test(
        'heartbeats keep an active parser lease and one process refuses concurrent ticks',
        async () => {
          const { matter, job } = await submit();
          let enter!: () => void;
          const entered = new Promise<void>((resolve) => {
            enter = resolve;
          });
          const slow = new IngestionWorker({
            store: repository,
            workerId: 'heartbeat-worker',
            leaseMs: 250,
            heartbeatMs: 50,
            extract: async (bytes, mediaType) => {
              enter();
              await delay(400);
              return extractDocument(bytes, mediaType);
            },
          });
          const pending = slow.tick();
          await entered;
          await assert.rejects(slow.tick(), /already has an active/);
          await delay(300);
          assert.equal(await repository.claim('competing-worker', 1000), null);
          await pending;
          const finished = await repository.get(principal.id, matter.id, job.id);
          assert.equal(finished?.status, 'succeeded');
          assert.equal(finished?.attempt, 1);
        },
      );

      await t.test(
        'only explicit transient parser failures retry, with backoff and a three-attempt ceiling',
        async () => {
          const { matter, job } = await submit();
          const unavailable = new IngestionWorker({
            store: repository,
            workerId: 'unavailable',
            extract: () => Promise.reject(new DocumentExtractionError('PARSER_UNAVAILABLE')),
          });
          for (let attempt = 1; attempt <= 3; attempt++) {
            assert.equal(await unavailable.tick(), true);
            const progress = await repository.get(principal.id, matter.id, job.id);
            assert.equal(progress?.attempt, attempt);
            assert.equal(progress?.status, attempt < 3 ? 'queued' : 'failed');
            if (attempt < 3) {
              assert.equal(await repository.claim('backoff-bypass', 1000), null);
              await owner!.query(
                'UPDATE workbench.ingestion_jobs SET available_at=clock_timestamp() WHERE id=$1',
                [job.id],
              );
            }
          }
          assert.equal(
            (await repository.get(principal.id, matter.id, job.id))?.errorCode,
            'ATTEMPTS_EXHAUSTED',
          );
          assert.deepEqual(await documents.listDocuments(principal.id, matter.id), []);
          const invalid = await submit('Not a DOCX', DOCX_MEDIA_TYPE);
          await worker().tick();
          const failure = await repository.get(principal.id, invalid.matter.id, invalid.job.id);
          assert.equal(failure?.status, 'failed');
          assert.equal(failure?.attempt, 1);
          assert.equal(failure?.errorCode, 'INVALID_DOCUMENT');
          const sandbox = await submit();
          const refusedSandbox = new IngestionWorker({
            store: repository,
            workerId: 'sandbox-refused',
            extract: () =>
              Promise.reject(new DocumentExtractionError('PARSER_SANDBOX_UNAVAILABLE')),
          });
          await refusedSandbox.tick();
          const refused = await repository.get(principal.id, sandbox.matter.id, sandbox.job.id);
          assert.equal(refused?.status, 'failed');
          assert.equal(refused?.attempt, 1);
          assert.equal(refused?.errorCode, 'EXTRACTION_UNAVAILABLE');
          assert.equal(await refusedSandbox.tick(), false);
          assert.deepEqual(await documents.listDocuments(principal.id, sandbox.matter.id), []);
        },
      );

      await t.test(
        'expired owners cannot heartbeat, fail or commit after a fresh fenced claim',
        async () => {
          const { matter, job } = await submit();
          const stale = await repository.claim('same-worker', 100);
          assert.ok(stale);
          const payload = await repository.loadPayload(stale);
          assert.ok(payload);
          const result = await extractDocument(payload.bytes, payload.mediaType);
          await delay(125);
          const current = await repository.claim('same-worker', 5000);
          assert.ok(current);
          assert.equal(current.fence, stale.fence + 1);
          assert.equal(await repository.heartbeat(stale, 5000), false);
          assert.equal(await repository.fail(stale, 'INTERNAL_ERROR', false), false);
          assert.equal(await repository.complete(stale, result), false);
          assert.equal(await repository.complete(current, result), true);
          assert.equal((await repository.get(principal.id, matter.id, job.id))?.attempt, 2);
        },
      );

      await t.test(
        'a crashed third attempt becomes terminal after expiry instead of a fourth claim',
        async () => {
          const { matter, job } = await submit();
          for (let attempt = 1; attempt <= 3; attempt++) {
            const lease = await repository.claim(`crashed-${attempt}`, 100);
            assert.ok(lease);
            await delay(125);
          }
          assert.equal(await repository.claim('must-not-run-fourth', 1000), null);
          const progress = await repository.get(principal.id, matter.id, job.id);
          assert.equal(progress?.status, 'failed');
          assert.equal(progress?.errorCode, 'ATTEMPTS_EXHAUSTED');
          assert.equal(progress?.attempt, 3);
        },
      );

      await t.test(
        'a late receipt failure rolls back output, source grant, run and job together',
        async () => {
          const { matter, job } = await submit();
          const lease = await repository.claim('atomic-worker', 10_000);
          assert.ok(lease);
          const payload = await repository.loadPayload(lease);
          assert.ok(payload);
          const result = await extractDocument(payload.bytes, payload.mediaType);
          await owner!
            .query(`CREATE FUNCTION workbench.fail_ingestion_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.event_type='ingestion.succeeded' THEN RAISE EXCEPTION 'Owned synthetic receipt failure'; END IF; RETURN NEW; END; $$;
        CREATE TRIGGER fail_receipt BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.fail_ingestion_receipt()`);
          try {
            await assert.rejects(
              repository.complete(lease, result),
              /Owned synthetic receipt failure/,
            );
            assert.deepEqual(await documents.listDocuments(principal.id, matter.id), []);
            assert.equal(
              (await repository.get(principal.id, matter.id, job.id))?.status,
              'running',
            );
            const events = await owner!.query(
              "SELECT 1 FROM workbench.outbox WHERE aggregate_id=$1 AND event_type='ingestion.succeeded'",
              [job.id],
            );
            assert.equal(events.rowCount, 0);
          } finally {
            await owner!.query(
              'DROP TRIGGER fail_receipt ON workbench.outbox; DROP FUNCTION workbench.fail_ingestion_receipt()',
            );
          }
          assert.equal(await repository.complete(lease, result), true);
        },
      );

      await t.test(
        'killing a worker process after claim permits a fresh real worker process to reclaim and parse',
        async () => {
          const { matter, job } = await submit();
          const fixture = `import {createRequire} from 'node:module';
        import {IngestionWorker} from ${JSON.stringify(new URL('../../application/ingestion-worker.js', import.meta.url).href)};
        import {IngestionRepository} from ${JSON.stringify(new URL('./ingestion-repository.js', import.meta.url).href)};
        const {Pool}=createRequire(${JSON.stringify(new URL('../../../package.json', import.meta.url).href)})('pg');
        const pool=new Pool({connectionString:process.env.LEGAL_DATABASE_URL});
        const worker=new IngestionWorker({store:new IngestionRepository(pool),workerId:'killed-fixture',leaseMs:500,
          extract:async()=>{await new Promise(()=>{}); throw new Error('unreachable');}});
        await worker.tick();`;
          const first = processFor('--input-type=module', ['-e', fixture], appConnection);
          try {
            let running = false;
            for (let attempt = 0; attempt < 100; attempt++) {
              if ((await repository.get(principal.id, matter.id, job.id))?.status === 'running') {
                running = true;
                break;
              }
              await delay(20);
            }
            assert.ok(running, 'Fixture worker must durably claim before being killed');
            first.child.kill('SIGKILL');
            assert.equal((await first.done).signal, 'SIGKILL');
          } finally {
            if (first.child.exitCode === null && first.child.signalCode === null) {
              first.child.kill('SIGKILL');
              await first.done;
            }
          }
          assert.equal((await repository.get(principal.id, matter.id, job.id))?.status, 'running');
          await delay(650);
          const restarted = processFor(
            fileURLToPath(new URL('../../worker.js', import.meta.url)),
            ['--once'],
            appConnection,
          );
          const outcome = await restarted.done;
          assert.equal(outcome.code, 0);
          const finished = await repository.get(principal.id, matter.id, job.id);
          assert.equal(finished?.status, 'succeeded');
          assert.equal(finished?.attempt, 2);
          assert.ok(finished?.documentId);
          assert.equal(
            (await documents.getDocument(principal.id, matter.id, finished.documentId))
              ?.extractionVersion.normalizedText,
            normalized,
          );
          assert.equal((await documents.listDocuments(principal.id, matter.id)).length, 1);
          // A failed projection publication must not undo the recovered extraction.
          await owner!.query('DELETE FROM workbench.source_search_projections');
          await owner!.query(
            `REVOKE INSERT ON workbench.source_search_projections FROM ${roleName}`,
          );
          try {
            const indexFailure = processFor(
              fileURLToPath(new URL('../../worker.js', import.meta.url)),
              ['--once'],
              appConnection,
            );
            assert.equal((await indexFailure.done).code, 1);
            assert.equal(
              (await repository.get(principal.id, matter.id, job.id))?.status,
              'succeeded',
            );
            assert.equal(
              (await documents.getDocument(principal.id, matter.id, finished.documentId))
                ?.extractionVersion.normalizedText,
              normalized,
            );
          } finally {
            await owner!.query(
              `GRANT INSERT ON workbench.source_search_projections TO ${roleName}`,
            );
          }
        },
      );
    } finally {
      await cleanupTestDatabase({
        admin,
        databaseName,
        created,
        pools: [app, owner],
        afterDrop: async () => {
          if (roleCreated) await admin.query(`DROP ROLE ${roleName}`);
        },
      });
    }
  },
);
