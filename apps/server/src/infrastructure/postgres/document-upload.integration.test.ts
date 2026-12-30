import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import pg from 'pg';
import { ownPdfIntakeRuntime } from '../../application/pdf-ingestion-policy.js';
import { canonicalPdfParserConfiguration } from '../../modules/evidence/index.js';
import { authoredPdfIngestion, pdfTestHash as hash } from '../../test-support/pdf-ingestion.js';
import { syntheticPdfParserConfiguration } from '../../test-support/pdf-parser-configuration.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { assertApplicationRoleReady, prepareApplicationRole } from './application-role.js';
import {
  DocumentUploadOperationRepository,
  DocumentUploadUnavailable,
  type PdfUploadCapability,
} from './document-upload-repository.js';
import { PdfIngestionRepository } from './pdf-ingestion-repository.js';
import { IngestionRepository } from './ingestion-repository.js';
import { migrate } from './migrate.js';
import { RepositoryAccessDenied, RepositoryConflict, WorkbenchRepository } from './repository.js';

// Authored metadata/bytes test operation mechanics. No actual parser or physical probe is claimed.
function request(fixture = authoredPdfIngestion()) {
  return {
    operationId: randomUUID(),
    originalBytes: fixture.originalBytes,
    arguments: {
      schemaVersion: 2 as const,
      profile: 'mixed-docx-txt-pdf-v1' as const,
      intakeProfile: 'native-pdf-intake-v1' as const,
      filename: fixture.staging.filename,
      mediaType: 'application/pdf',
      contentSha256: hash(fixture.originalBytes),
      byteLength: fixture.originalBytes.length,
      configurationSha256: fixture.result.configurationSha256,
    },
  };
}
function capability(
  configuration = authoredPdfIngestion().result.configuration,
  available = () => true,
): PdfUploadCapability {
  return {
    configurationCanonicalJson: configuration.canonicalJson,
    runtime: ownPdfIntakeRuntime({
      configurationSha256: configuration.sha256,
      isAvailable: available,
      withdraw: () => {},
      quarantine: () => {},
      extract: () => Promise.reject(new Error('No parser in operation mechanics')),
    }),
  };
}

test(
  'schema26 upload operations retain exact scoped intent and reconcile uncertain responses',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use an owned isolated PostgreSQL controller');
    const admin = new pg.Pool({ connectionString });
    const address = new URL(connectionString);
    const databaseName = 'legal_upload_ops_' + randomUUID().replaceAll('-', '');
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
      app = new pg.Pool({ connectionString: appAddress.toString(), max: 2 });
      await assertApplicationRoleReady(app);
      const sql = owner,
        application = app;
      const workbench = new WorkbenchRepository(sql);
      const actor = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Owned upload recovery tester',
      };
      await workbench.bootstrapDevelopmentIdentity(actor);
      const matter = await workbench.createMatter(actor.id, {
        id: randomUUID(),
        reference: randomUUID(),
        title: 'Owned upload recovery',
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
      const counts = async () =>
        (
          await sql.query(`SELECT
        (SELECT count(*)::int FROM workbench.document_upload_operations) AS operations,
        (SELECT count(*)::int FROM workbench.ingestion_jobs) AS jobs,
        (SELECT count(*)::int FROM workbench.execution_runs) AS runs,
        (SELECT count(*)::int FROM workbench.pdf_parser_configurations) AS configurations,
        (SELECT count(*)::int FROM workbench.document_versions) AS documents,
        (SELECT count(*)::int FROM workbench.outbox) AS events`)
        ).rows[0] as Record<string, number>;
      const fixture = authoredPdfIngestion();
      const input = request(fixture);
      const cap = capability(fixture.result.configuration);
      let capabilityReads = 0;
      const repo = new DocumentUploadOperationRepository(application, () => {
        capabilityReads++;
        return cap;
      });
      let jobId = '';
      let unmappedLegacyId = '';

      await t.test(
        'concurrent exact retries commit one mapping/job/run/outbox and one retained identity',
        async () => {
          const before = await counts();
          const receipts = await Promise.all(
            Array.from({ length: 5 }, () => repo.submit(actor.id, matter.id, input)),
          );
          assert.equal(new Set(receipts.map((r) => r.jobId)).size, 1);
          assert.equal(receipts.filter((r) => !r.replay).length, 1);
          assert.equal(capabilityReads, 1);
          jobId = receipts[0]!.jobId;
          assert.ok(receipts.every(Object.isFrozen));
          const after = await counts();
          for (const field of ['operations', 'jobs', 'runs', 'configurations', 'events'])
            assert.equal(after[field], before[field]! + 1);
          assert.equal(after.documents, before.documents);
        },
      );

      await t.test(
        'lost-response replay and no-bytes reconciliation do not inspect present capability',
        async () => {
          const before = await counts();
          const unavailable = new DocumentUploadOperationRepository(application, () => {
            throw new Error('Must not inspect current runtime');
          });
          assert.deepEqual(await unavailable.submit(actor.id, matter.id, input), {
            operationId: input.operationId,
            jobId,
            replay: true,
          });
          assert.deepEqual(await unavailable.reconcile(actor.id, matter.id, input.operationId), {
            operationId: input.operationId,
            jobId,
            replay: true,
          });
          assert.equal(await unavailable.reconcile(actor.id, matter.id, randomUUID()), null);
          assert.deepEqual(await counts(), before);
        },
      );

      await t.test(
        'changed filename, bytes, requested configuration or profile conflicts before runtime inspection',
        async () => {
          const before = await counts();
          const unavailable = new DocumentUploadOperationRepository(application, () => {
            throw new Error('Must not inspect current runtime');
          });
          const otherBytes = Buffer.from('Different owned original');
          for (const change of [
            { ...input, arguments: { ...input.arguments, filename: 'changed.pdf' } },
            {
              ...input,
              originalBytes: otherBytes,
              arguments: {
                ...input.arguments,
                contentSha256: hash(otherBytes),
                byteLength: otherBytes.length,
              },
            },
            { ...input, arguments: { ...input.arguments, configurationSha256: 'b'.repeat(64) } },
            {
              ...input,
              arguments: {
                ...input.arguments,
                intakeProfile: 'docx-txt-intake-v1' as const,
                mediaType: 'text/plain',
                configurationSha256: null,
              },
            },
          ])
            await assert.rejects(
              unavailable.submit(actor.id, matter.id, change),
              RepositoryConflict,
            );
          assert.deepEqual(await counts(), before);
        },
      );

      await t.test(
        'completed replay reauthorizes current document access before conflict or receipt disclosure',
        async () => {
          const store = new PdfIngestionRepository(application, cap.runtime);
          const lease = await store.claim('owned-upload-completion', 20000);
          assert.ok(lease);
          assert.equal(lease.jobId, jobId);
          await store.complete(lease, {
            intakeProfile: 'native-pdf-intake-v1',
            extraction: fixture.result,
          });
          assert.equal((await repo.submit(actor.id, matter.id, input)).jobId, jobId);
          const id = (
            await sql.query<{ document_version_id: string }>(
              'SELECT document_version_id FROM workbench.ingestion_jobs WHERE id=$1',
              [jobId],
            )
          ).rows[0]!.document_version_id;
          await sql.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [id, actor.id],
          );
          await assert.rejects(
            repo.reconcile(actor.id, matter.id, input.operationId),
            RepositoryAccessDenied,
          );
          await assert.rejects(repo.submit(actor.id, matter.id, input), RepositoryAccessDenied);
          await assert.rejects(
            repo.submit(actor.id, matter.id, {
              ...input,
              arguments: { ...input.arguments, filename: 'changed.pdf' },
            }),
            RepositoryAccessDenied,
          );
          await sql.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [id, actor.id],
          );
          assert.equal((await repo.submit(actor.id, matter.id, input)).jobId, jobId);
        },
      );

      await t.test(
        'same operation UUID is scoped to creator and matter without hash deduplication',
        async () => {
          assert.equal(await repo.reconcile(peer, matter.id, input.operationId), null);
          const peerReceipt = await repo.submit(peer, matter.id, input);
          assert.notEqual(peerReceipt.jobId, jobId);
          const other = await workbench.createMatter(actor.id, {
            id: randomUUID(),
            reference: randomUUID(),
            title: 'Owned second matter',
            jurisdiction: 'ireland',
          });
          assert.equal(await repo.reconcile(actor.id, other.id, input.operationId), null);
          const otherReceipt = await repo.submit(actor.id, other.id, input);
          assert.notEqual(otherReceipt.jobId, jobId);
          assert.notEqual(otherReceipt.jobId, peerReceipt.jobId);
        },
      );

      await t.test(
        'missing or mismatched runtime leaves a new operation and all retained state unstaged',
        async () => {
          const before = await counts();
          const absent = new DocumentUploadOperationRepository(application);
          await assert.rejects(
            absent.submit(actor.id, matter.id, { ...input, operationId: randomUUID() }),
            DocumentUploadUnavailable,
          );
          await assert.rejects(
            repo.submit(actor.id, matter.id, {
              ...input,
              operationId: randomUUID(),
              arguments: { ...input.arguments, configurationSha256: 'b'.repeat(64) },
            }),
            DocumentUploadUnavailable,
          );
          const unavailable = new DocumentUploadOperationRepository(application, () =>
            capability(fixture.result.configuration, () => false),
          );
          await assert.rejects(
            unavailable.submit(actor.id, matter.id, { ...input, operationId: randomUUID() }),
            DocumentUploadUnavailable,
          );
          assert.deepEqual(await counts(), before);
        },
      );

      await t.test(
        'revoked or foreign matter authority discloses no receipt or runtime capability',
        async () => {
          const inaccessible = new DocumentUploadOperationRepository(application, () => {
            throw new Error('Must not inspect capability');
          });
          const before = await counts();
          await assert.rejects(
            inaccessible.submit(randomUUID(), matter.id, input),
            RepositoryAccessDenied,
          );
          await assert.rejects(
            inaccessible.reconcile(actor.id, randomUUID(), input.operationId),
            RepositoryAccessDenied,
          );
          await sql.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [matter.id, actor.id],
          );
          await assert.rejects(
            inaccessible.reconcile(actor.id, matter.id, input.operationId),
            RepositoryAccessDenied,
          );
          await assert.rejects(
            inaccessible.submit(actor.id, matter.id, input),
            RepositoryAccessDenied,
          );
          await sql.query(
            'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
            [matter.id, actor.id],
          );
          assert.deepEqual(await counts(), before);
        },
      );

      await t.test(
        'mapping failure rolls back newly staged configuration, original, job, run and outbox',
        async () => {
          const declared = syntheticPdfParserConfiguration();
          const configuration = canonicalPdfParserConfiguration(
            {
              ...declared,
              closure: declared.closure.map((leaf, index) =>
                index === 0 ? { ...leaf, bytes: leaf.bytes + 1 } : leaf,
              ),
            },
            hash,
          );
          const failing = new DocumentUploadOperationRepository(application, () =>
            capability(configuration),
          );
          const before = await counts();
          await sql.query(`CREATE FUNCTION workbench.fail_owned_upload_mapping() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'owned mapping fault'; END; $$;
          CREATE TRIGGER owned_upload_mapping_failure BEFORE INSERT ON workbench.document_upload_operations FOR EACH ROW EXECUTE FUNCTION workbench.fail_owned_upload_mapping()`);
          try {
            await assert.rejects(
              failing.submit(actor.id, matter.id, {
                ...input,
                operationId: randomUUID(),
                arguments: { ...input.arguments, configurationSha256: configuration.sha256 },
              }),
              /owned mapping fault/,
            );
          } finally {
            await sql.query(
              'DROP TRIGGER owned_upload_mapping_failure ON workbench.document_upload_operations; DROP FUNCTION workbench.fail_owned_upload_mapping()',
            );
          }
          assert.deepEqual(await counts(), before);
          assert.equal(
            (
              await sql.query('SELECT 1 FROM workbench.pdf_parser_configurations WHERE sha256=$1', [
                configuration.sha256,
              ])
            ).rowCount,
            0,
          );
        },
      );

      await t.test(
        'original bytes and nested scalar intent are owned before a held pool acquisition',
        async () => {
          const mutable = request();
          const expected = Buffer.from(mutable.originalBytes);
          const expectedName = mutable.arguments.filename;
          const held = await Promise.all([application.connect(), application.connect()]);
          let pending: ReturnType<typeof repo.submit> | undefined;
          try {
            pending = repo.submit(actor.id, matter.id, mutable);
            for (let i = 0; i < 200 && application.waitingCount === 0; i++) await delay(5);
            assert.equal(application.waitingCount, 1);
            mutable.arguments.filename = 'mutated.pdf';
            mutable.arguments.configurationSha256 = 'f'.repeat(64);
            mutable.originalBytes.fill(0);
          } finally {
            for (const client of held) client.release();
          }
          const receipt = await pending;
          assert.ok(receipt);
          const row = (
            await sql.query<{ filename: string; original_bytes: Buffer }>(
              'SELECT filename,original_bytes FROM workbench.ingestion_jobs WHERE id=$1',
              [receipt.jobId],
            )
          ).rows[0]!;
          assert.equal(row.filename, expectedName);
          assert.deepEqual(row.original_bytes, expected);
        },
      );

      await t.test(
        'database enforces one-to-one owner binding, closed profile/hash and immutable receipts',
        async () => {
          await assert.rejects(
            application.query(
              'UPDATE workbench.document_upload_operations SET arguments_sha256=$1 WHERE ingestion_job_id=$2',
              ['c'.repeat(64), jobId],
            ),
            { code: '42501' },
          );
          await assert.rejects(
            application.query(
              'DELETE FROM workbench.document_upload_operations WHERE ingestion_job_id=$1',
              [jobId],
            ),
            { code: '42501' },
          );
          await assert.rejects(
            sql.query(
              'UPDATE workbench.document_upload_operations SET arguments_sha256=$1 WHERE ingestion_job_id=$2',
              ['c'.repeat(64), jobId],
            ),
            { code: '55000' },
          );
          await assert.rejects(
            sql.query(
              'DELETE FROM workbench.document_upload_operations WHERE ingestion_job_id=$1',
              [jobId],
            ),
            { code: '55000' },
          );
          const insert = `INSERT INTO workbench.document_upload_operations(firm_id,subject_id,matter_id,operation_id,ingestion_job_id,profile,arguments_sha256) VALUES($1,$2,$3,$4,$5,$6,$7)`;
          const values = [
            actor.firmId,
            actor.id,
            matter.id,
            randomUUID(),
            jobId,
            'mixed-document-upload-v2',
            'a'.repeat(64),
          ];
          await assert.rejects(application.query(insert, values), { code: '23505' });
          await assert.rejects(
            application.query(insert, [...values.slice(0, 5), 'unknown', values[6]]),
            { code: '23514' },
          );
          await assert.rejects(application.query(insert, [...values.slice(0, 6), 'invalid']), {
            code: '23514',
          });
          // An existing unmapped legacy job isolates the composite FK from the one-to-one constraint.
          const legacy = await new IngestionRepository(application).submit(actor.id, matter.id, {
            filename: 'unmapped.txt',
            mediaType: 'text/plain',
            bytes: Buffer.from('Owned unmapped'),
          });
          unmappedLegacyId = legacy.id;
          await assert.rejects(
            application.query(insert, [
              actor.firmId,
              peer,
              matter.id,
              randomUUID(),
              legacy.id,
              'mixed-document-upload-v2',
              'a'.repeat(64),
            ]),
            { code: '23503' },
          );
        },
      );

      await t.test(
        'active foreign-firm principals cannot inspect or reuse another namespace',
        async () => {
          const foreign = {
            id: randomUUID(),
            firmId: randomUUID(),
            displayName: 'Owned foreign firm tester',
          };
          await sql.query('INSERT INTO workbench.firms(id) VALUES($1)', [foreign.firmId]);
          await sql.query(
            'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
            [foreign.id, foreign.firmId, foreign.displayName],
          );
          const ownMatter = await workbench.createMatter(foreign.id, {
            id: randomUUID(),
            reference: randomUUID(),
            title: 'Owned foreign matter',
            jurisdiction: 'ireland',
          });
          const beforeReads = capabilityReads;
          await assert.rejects(
            repo.reconcile(foreign.id, matter.id, input.operationId),
            RepositoryAccessDenied,
          );
          await assert.rejects(repo.submit(foreign.id, matter.id, input), RepositoryAccessDenied);
          await assert.rejects(
            repo.reconcile(actor.id, ownMatter.id, input.operationId),
            RepositoryAccessDenied,
          );
          assert.equal(capabilityReads, beforeReads);
          assert.equal(await repo.reconcile(foreign.id, ownMatter.id, input.operationId), null);
          assert.notEqual((await repo.submit(foreign.id, ownMatter.id, input)).jobId, jobId);
        },
      );

      await t.test(
        'authority revoked during held acquisition is checked before capability or staging',
        async () => {
          const candidate = request();
          const before = await counts();
          const beforeReads = capabilityReads;
          const held = await Promise.all([application.connect(), application.connect()]);
          let pending: ReturnType<typeof repo.submit> | undefined;
          try {
            pending = repo.submit(actor.id, matter.id, candidate);
            for (let i = 0; i < 200 && application.waitingCount === 0; i++) await delay(5);
            assert.equal(application.waitingCount, 1);
            await sql.query(
              'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
              [matter.id, actor.id],
            );
          } finally {
            for (const client of held) client.release();
          }
          try {
            assert.ok(pending);
            await assert.rejects(pending, RepositoryAccessDenied);
          } finally {
            await sql.query(
              'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
              [matter.id, actor.id],
            );
          }
          assert.equal(capabilityReads, beforeReads);
          assert.deepEqual(await counts(), before);
        },
      );

      await t.test(
        'runtime withdrawal during actual staging await rolls back all retained state',
        async () => {
          let available = true;
          const withdrawing = new DocumentUploadOperationRepository(application, () =>
            capability(fixture.result.configuration, () => available),
          );
          const candidate = {
            ...input,
            operationId: randomUUID(),
            arguments: { ...input.arguments, filename: 'withdrawn.pdf' },
          };
          const before = await counts();
          const control = await sql.connect();
          let pending: ReturnType<typeof repo.submit> | undefined;
          await control.query('SELECT pg_advisory_lock(472031,263)');
          await sql.query(`CREATE FUNCTION workbench.hold_owned_upload_stage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.filename='withdrawn.pdf' THEN PERFORM pg_advisory_xact_lock(472031,263); END IF; RETURN NEW; END; $$;
          CREATE TRIGGER owned_upload_stage_hold BEFORE INSERT ON workbench.ingestion_jobs FOR EACH ROW EXECUTE FUNCTION workbench.hold_owned_upload_stage()`);
          try {
            pending = withdrawing.submit(actor.id, matter.id, candidate);
            let observed = false;
            for (let i = 0; i < 200; i++) {
              const waiting = await sql.query(
                "SELECT 1 FROM pg_locks WHERE locktype='advisory' AND classid=472031 AND objid=263 AND NOT granted",
              );
              if (waiting.rowCount) {
                observed = true;
                break;
              }
              await delay(5);
            }
            assert.ok(observed, 'Actual ingestion INSERT must be waiting at the owned trigger');
            available = false;
          } finally {
            await control.query('SELECT pg_advisory_unlock(472031,263)');
            control.release();
          }
          try {
            assert.ok(pending);
            await assert.rejects(pending, DocumentUploadUnavailable);
          } finally {
            await sql.query(
              'DROP TRIGGER owned_upload_stage_hold ON workbench.ingestion_jobs; DROP FUNCTION workbench.hold_owned_upload_stage()',
            );
          }
          assert.deepEqual(await counts(), before);
          assert.equal(
            await withdrawing.reconcile(actor.id, matter.id, candidate.operationId),
            null,
          );
        },
      );

      await t.test(
        'request accessors are refused without getter invocation or database side effects',
        async () => {
          const before = await counts();
          let reads = 0;
          for (const key of ['operationId', 'arguments', 'originalBytes'] as const) {
            const getter = { ...input };
            Object.defineProperty(getter, key, {
              enumerable: true,
              get() {
                reads++;
                return input[key];
              },
            });
            await assert.rejects(repo.submit(actor.id, matter.id, getter), TypeError);
          }
          assert.equal(reads, 0);
          assert.deepEqual(await counts(), before);
        },
      );

      await t.test(
        'legacy v2 upload keeps the existing queue digest and schema1 completion receipt',
        async () => {
          const bytes = Buffer.from('Owned legacy upload');
          const legacyInput = {
            operationId: randomUUID(),
            originalBytes: bytes,
            arguments: {
              schemaVersion: 2 as const,
              profile: 'mixed-docx-txt-pdf-v1' as const,
              intakeProfile: 'docx-txt-intake-v1' as const,
              filename: 'owned.txt',
              mediaType: 'text/plain',
              contentSha256: hash(bytes),
              byteLength: bytes.length,
              configurationSha256: null,
            },
          };
          const receipt = await repo.submit(actor.id, matter.id, legacyInput);
          const row = (
            await sql.query('SELECT * FROM workbench.ingestion_jobs WHERE id=$1', [receipt.jobId])
          ).rows[0] as {
            input_sha256: string;
            document_version_id: string;
            extraction_version_id: string;
          };
          assert.equal(
            row.input_sha256,
            hash(
              JSON.stringify({
                schemaVersion: 1,
                principalId: actor.id,
                matterId: matter.id,
                filename: 'owned.txt',
                mediaType: 'text/plain',
                documentId: row.document_version_id,
                extractionId: row.extraction_version_id,
                contentSha256: hash(bytes),
                byteLength: bytes.length,
              }),
            ),
          );
          assert.deepEqual(await repo.submit(actor.id, matter.id, legacyInput), {
            operationId: legacyInput.operationId,
            jobId: receipt.jobId,
            replay: true,
          });
          const legacy = new IngestionRepository(application);
          assert.ok(await legacy.cancel(actor.id, matter.id, unmappedLegacyId));
          const pdfOnly = new PdfIngestionRepository(
            application,
            ownPdfIntakeRuntime({
              configurationSha256: 'b'.repeat(64),
              isAvailable: () => true,
              withdraw: () => {},
              quarantine: () => {},
              extract: () => Promise.reject(new Error('Owned PDF-only scheduling test')),
            }),
            'pdf-only',
          );
          assert.equal(await pdfOnly.claim('owned-pdf-only', 20000), null);
          const lease = await legacy.claim('owned-operation-legacy', 20000);
          assert.ok(lease);
          assert.equal(lease.jobId, receipt.jobId);
          await legacy.complete(lease, {
            normalizedText: bytes.toString('utf8'),
            warnings: [],
            extractorId: 'owned',
            extractorVersion: '1',
          });
          const saved = (
            await sql.query<{
              snapshot: { commit: { argumentsSha256: string; artifactVersionId: string } };
            }>('SELECT snapshot FROM workbench.execution_runs WHERE id=$1', [receipt.jobId])
          ).rows[0]!.snapshot;
          assert.equal(
            saved.commit.argumentsSha256,
            hash(
              JSON.stringify({
                inputSha256: row.input_sha256,
                textSha256: hash(bytes),
                extractorId: 'owned',
                extractorVersion: '1',
                warnings: [],
              }),
            ),
          );
          assert.equal(saved.commit.artifactVersionId, row.document_version_id);
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
