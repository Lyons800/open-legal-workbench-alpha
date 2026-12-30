import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import pg from 'pg';
import { pdfIngestionInputIdentity } from '../../application/pdf-ingestion-input.js';
import { canonicalPdfParserConfiguration } from '../../modules/evidence/index.js';
import { createRun } from '../../modules/execution/domain.js';
import {
  baselineArtifact,
  buildGenuineSchema25Package,
} from '../../test-support/release-recovery.js';
import { syntheticPdfParserConfiguration } from '../../test-support/pdf-parser-configuration.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import type { migrate } from './migrate.js';
import { IngestionRepository } from './ingestion-repository.js';
import { WorkbenchRepository, transaction, RepositoryConflict } from './repository.js';
import type { assertApplicationRoleReady, prepareApplicationRole } from './application-role.js';

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const code = (expected: string) => (error: unknown) =>
  Boolean(error && typeof error === 'object' && 'code' in error && error.code === expected);

test(
  'genuine schema24 to25 preserves staged originals and freezes exact PDF queue identity',
  { timeout: 180_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the owned isolated PostgreSQL controller');
    const address = new URL(connectionString);
    const databaseName = 'legal_pdf_intake_' + randomUUID().replaceAll('-', '');
    const admin = new pg.Pool({ connectionString });
    let owner: pg.Pool | undefined, app: pg.Pool | undefined;
    let created = false;
    const privateDirectory = await mkdtemp(join(tmpdir(), 'legal-pdf-intake-schema24-'));
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query('CREATE DATABASE ' + databaseName);
      created = true;
      address.pathname = '/' + databaseName;
      owner = new pg.Pool({ connectionString: address.toString() });
      const schema25 = await buildGenuineSchema25Package(process.cwd(), privateDirectory);
      const schema25Owner = (name: string) =>
        pathToFileURL(join(schema25.directory, 'apps/server/dist/infrastructure/postgres', name))
          .href;
      const historicalMigrations = (await import(schema25Owner('migrate.js'))) as {
        migrate: typeof migrate;
      };
      const historicalRole = (await import(schema25Owner('application-role.js'))) as {
        prepareApplicationRole: typeof prepareApplicationRole;
        assertApplicationRoleReady: typeof assertApplicationRoleReady;
      };
      const baseline = await baselineArtifact(privateDirectory, 24);
      assert.equal(baseline.commit, '88fc41c65252be0115edf61d4fb6790c650d0603');
      await baseline.migrate(owner);
      await baseline.prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: appAddress.toString() });
      const repository = new WorkbenchRepository(owner);
      const principal = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Owned intake tester',
      };
      await repository.bootstrapDevelopmentIdentity(principal);
      const matter = await repository.createMatter(principal.id, {
        id: randomUUID(),
        reference: randomUUID(),
        title: 'Owned intake identity test',
        jurisdiction: 'ireland',
      });
      const legacyQueue = new IngestionRepository(app);
      const legacyJob = await legacyQueue.submit(principal.id, matter.id, {
        filename: 'Owned legacy.txt',
        mediaType: 'text/plain',
        bytes: Buffer.from('Owned retained original'),
      });
      const beforeJob = (
        await owner.query(
          'SELECT to_jsonb(j) AS value FROM workbench.ingestion_jobs j WHERE id=$1',
          [legacyJob.id],
        )
      ).rows;
      const beforeRuns = (
        await owner.query('SELECT to_jsonb(r) AS value FROM workbench.execution_runs r ORDER BY id')
      ).rows;
      const beforeOutbox = (
        await owner.query('SELECT to_jsonb(o) AS value FROM workbench.outbox o ORDER BY id')
      ).rows;
      const beforeLedger = (
        await owner.query(
          'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
        )
      ).rows;
      const migrationOwner = owner;
      await t.test(
        'mid-migration failure rolls back partial columns, constraints and the ledger',
        async () => {
          // Deliberate test-only duplicate: migration25 reaches ADD columns and DROP old MIME check first.
          await migrationOwner.query(
            'ALTER TABLE workbench.ingestion_jobs ADD CONSTRAINT ingestion_jobs_intake_profile_check CHECK (true)',
          );
          const columns = async () =>
            (
              await migrationOwner.query<{
                column_name: string;
                data_type: string;
                is_nullable: string;
                column_default: string | null;
              }>(
                "SELECT column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='workbench' AND table_name='ingestion_jobs' ORDER BY ordinal_position",
              )
            ).rows;
          const constraints = async () =>
            (
              await migrationOwner.query<{ conname: string; contype: string; definition: string }>(
                "SELECT conname,contype,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='workbench.ingestion_jobs'::regclass ORDER BY conname",
              )
            ).rows;
          const beforeColumns = await columns();
          const beforeConstraints = await constraints();
          try {
            await assert.rejects(historicalMigrations.migrate(migrationOwner), code('42710'));
            assert.deepEqual(await columns(), beforeColumns);
            assert.deepEqual(await constraints(), beforeConstraints);
            assert.deepEqual(
              (
                await migrationOwner.query(
                  'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
                )
              ).rows,
              beforeLedger,
            );
            assert.deepEqual(
              (
                await migrationOwner.query(
                  'SELECT to_jsonb(j) AS value FROM workbench.ingestion_jobs j WHERE id=$1',
                  [legacyJob.id],
                )
              ).rows,
              beforeJob,
            );
          } finally {
            await migrationOwner.query(
              'ALTER TABLE workbench.ingestion_jobs DROP CONSTRAINT ingestion_jobs_intake_profile_check',
            );
          }
        },
      );
      await historicalMigrations.migrate(owner);
      assert.deepEqual(
        (
          await owner.query(
            "SELECT to_jsonb(j)-ARRAY['intake_profile','pdf_page_map_id','pdf_configuration_sha256','pdf_error_code'] AS value FROM workbench.ingestion_jobs j WHERE id=$1",
            [legacyJob.id],
          )
        ).rows,
        beforeJob,
      );
      assert.deepEqual(
        (
          await owner.query(
            'SELECT to_jsonb(r) AS value FROM workbench.execution_runs r ORDER BY id',
          )
        ).rows,
        beforeRuns,
      );
      assert.deepEqual(
        (await owner.query('SELECT to_jsonb(o) AS value FROM workbench.outbox o ORDER BY id')).rows,
        beforeOutbox,
      );
      const afterLedger = (
        await owner.query(
          'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
        )
      ).rows;
      assert.deepEqual(afterLedger.slice(0, 24), beforeLedger);
      assert.equal(afterLedger.length, 25);
      await historicalMigrations.migrate(owner);
      assert.deepEqual(
        (
          await owner.query(
            'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
          )
        ).rows,
        afterLedger,
      );
      const owned = owner,
        operational = app;
      await t.test(
        'the actual operator adds only the new safe outcome update privilege',
        async () => {
          await assert.rejects(
            historicalRole.assertApplicationRoleReady(operational),
            /Required application privileges unavailable/u,
          );
          await historicalRole.prepareApplicationRole(owned);
          await historicalRole.assertApplicationRoleReady(operational);
          await historicalRole.prepareApplicationRole(owned);
          await historicalRole.assertApplicationRoleReady(operational);
          const privileges = await operational.query<{ name: string; mutable: boolean }>(
            `SELECT a.attname AS name,has_column_privilege(current_user,'workbench.ingestion_jobs',a.attname,'UPDATE') AS mutable
         FROM pg_attribute a WHERE a.attrelid='workbench.ingestion_jobs'::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attname`,
          );
          assert.deepEqual(
            privileges.rows.filter((row) => row.mutable).map((row) => row.name),
            ['available_at', 'error_code', 'pdf_error_code', 'updated_at'],
          );
          assert.equal(
            (
              await operational.query<{ value: boolean }>(
                "SELECT has_table_privilege(current_user,'workbench.ingestion_jobs','UPDATE') AS value",
              )
            ).rows[0]!.value,
            false,
          );
          assert.equal(
            (
              await operational.query<{ value: boolean }>(
                "SELECT has_table_privilege(current_user,'workbench.ingestion_jobs','DELETE') AS value",
              )
            ).rows[0]!.value,
            false,
          );
        },
      );
      // Authored configuration/identity fixture, not evidence that a PDF was parsed or admitted.
      const configuration = canonicalPdfParserConfiguration(
        syntheticPdfParserConfiguration('historical'),
        hash,
      );
      await operational.query(
        'INSERT INTO workbench.pdf_parser_configurations(sha256,canonical_bytes,metadata) VALUES($1,$2,$3::jsonb)',
        [
          configuration.sha256,
          Buffer.from(configuration.canonicalJson),
          configuration.canonicalJson,
        ],
      );
      const original = Buffer.from('Owned synthetic staged PDF identity, not parser truth');
      const reservedMapId = randomUUID();
      async function stage(
        overrides: {
          profile?: string;
          mediaType?: string;
          mapId?: string | null;
          configurationSha256?: string | null;
        } = {},
      ) {
        return transaction(operational, async (client) => {
          const id = randomUUID();
          const input = pdfIngestionInputIdentity({
            principalId: principal.id,
            matterId: matter.id,
            filename: 'Owned identity.pdf',
            documentId: randomUUID(),
            extractionId: randomUUID(),
            pageMapId: overrides.mapId ?? randomUUID(),
            contentSha256: hash(original),
            byteLength: original.length,
            configurationSha256: configuration.sha256,
          });
          const run = createRun({
            id,
            firmId: principal.firmId,
            matterId: matter.id,
            subjectId: principal.id,
            inputSha256: input.sha256,
          });
          await client.query(
            'INSERT INTO workbench.execution_runs(id,firm_id,matter_id,subject_id,revision,snapshot) VALUES($1,$2,$3,$4,0,$5::jsonb)',
            [id, principal.firmId, matter.id, principal.id, JSON.stringify(run)],
          );
          await client.query(
            `INSERT INTO workbench.ingestion_jobs(id,firm_id,matter_id,subject_id,document_version_id,extraction_version_id,filename,media_type,original_bytes,content_sha256,input_sha256,intake_profile,pdf_page_map_id,pdf_configuration_sha256)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [
              id,
              principal.firmId,
              matter.id,
              principal.id,
              input.input.documentId,
              input.input.extractionId,
              input.input.filename,
              overrides.mediaType ?? 'application/pdf',
              original,
              input.input.contentSha256,
              input.sha256,
              overrides.profile ?? 'native-pdf-intake-v1',
              Object.hasOwn(overrides, 'mapId') ? overrides.mapId : input.input.pageMapId,
              Object.hasOwn(overrides, 'configurationSha256')
                ? overrides.configurationSha256
                : configuration.sha256,
            ],
          );
          return id;
        });
      }
      const pdfJobId = await stage({ mapId: reservedMapId });
      await t.test(
        'profile, reserved map and exact configuration are independently immutable',
        async () => {
          for (const [column, value] of [
            ['intake_profile', 'docx-txt-intake-v1'],
            ['pdf_page_map_id', randomUUID()],
            ['pdf_configuration_sha256', '0'.repeat(64)],
          ] as const) {
            await assert.rejects(
              operational.query(`UPDATE workbench.ingestion_jobs SET ${column}=$2 WHERE id=$1`, [
                pdfJobId,
                value,
              ]),
              code('42501'),
            );
            await assert.rejects(
              owned.query(`UPDATE workbench.ingestion_jobs SET ${column}=$2 WHERE id=$1`, [
                pdfJobId,
                value,
              ]),
              code('55000'),
            );
          }
          await assert.rejects(
            owned.query('DELETE FROM workbench.ingestion_jobs WHERE id=$1', [pdfJobId]),
            code('55000'),
          );
        },
      );
      await t.test(
        'profile/MIME/map/config constraints refuse incomplete identities without orphan runs',
        async () => {
          const before = (
            await owned.query<{ n: number }>(
              'SELECT count(*)::int AS n FROM workbench.execution_runs',
            )
          ).rows[0]!.n;
          for (const overrides of [
            { profile: 'unknown-profile' },
            { profile: 'docx-txt-intake-v1' },
            { mediaType: 'text/plain' },
            { mapId: null },
            { configurationSha256: null },
          ])
            await assert.rejects(stage(overrides), code('23514'));
          await assert.rejects(stage({ configurationSha256: '0'.repeat(64) }), code('23503'));
          await assert.rejects(stage({ mapId: reservedMapId }), RepositoryConflict);
          assert.equal(
            (
              await owned.query<{ n: number }>(
                'SELECT count(*)::int AS n FROM workbench.execution_runs',
              )
            ).rows[0]!.n,
            before,
          );
        },
      );
      await t.test(
        'only closed PDF outcomes are mutable and legacy meaning remains intact',
        async () => {
          await operational.query(
            "UPDATE workbench.ingestion_jobs SET pdf_error_code='PDF_ENCRYPTED' WHERE id=$1",
            [pdfJobId],
          );
          await assert.rejects(
            operational.query(
              "UPDATE workbench.ingestion_jobs SET pdf_error_code='raw stderr' WHERE id=$1",
              [pdfJobId],
            ),
            code('23514'),
          );
          await assert.rejects(
            operational.query(
              "UPDATE workbench.ingestion_jobs SET error_code='PDF_ENCRYPTED' WHERE id=$1",
              [pdfJobId],
            ),
            code('23514'),
          );
          await assert.rejects(
            operational.query(
              "UPDATE workbench.ingestion_jobs SET pdf_error_code='PDF_ENCRYPTED' WHERE id=$1",
              [legacyJob.id],
            ),
            code('23514'),
          );
          await operational.query(
            'UPDATE workbench.ingestion_jobs SET pdf_error_code=NULL,available_at=clock_timestamp() WHERE id=$1',
            [pdfJobId],
          );
          assert.equal(
            (
              await operational.query<{ pdf_error_code: string | null }>(
                'SELECT pdf_error_code FROM workbench.ingestion_jobs WHERE id=$1',
                [pdfJobId],
              )
            ).rows[0]!.pdf_error_code,
            null,
          );
          const legacy = await legacyQueue.get(principal.id, matter.id, legacyJob.id);
          assert.equal(legacy?.mediaType, 'text/plain');
        },
      );
      await t.test('the legacy worker never claims a PDF or consumes its attempt', async () => {
        const before = (
          await owned.query(
            'SELECT to_jsonb(r) AS value FROM workbench.execution_runs r WHERE id=$1',
            [pdfJobId],
          )
        ).rows;
        const first = await legacyQueue.claim('owned-legacy-only', 300000);
        assert.equal(first?.jobId, legacyJob.id);
        assert.equal(await legacyQueue.claim('owned-legacy-only', 300000), null);
        assert.deepEqual(
          (
            await owned.query(
              'SELECT to_jsonb(r) AS value FROM workbench.execution_runs r WHERE id=$1',
              [pdfJobId],
            )
          ).rows,
          before,
        );
        assert.equal(
          (
            await owned.query<{ n: number }>(
              "SELECT count(*)::int AS n FROM workbench.outbox WHERE aggregate_id=$1 AND event_type<>'ingestion.queued'",
              [pdfJobId],
            )
          ).rows[0]!.n,
          0,
        );
      });
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [owner, app] });
      await rm(privateDirectory, { recursive: true, force: true });
    }
  },
);
