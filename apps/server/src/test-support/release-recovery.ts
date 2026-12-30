/** Synthetic recovery proof only. This module is never imported by an operator or service. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, symlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { Pool } from 'pg';
import type { ModelReviewRepository as HistoricalModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import type { AssessmentRepository as HistoricalAssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { assertIsolatedTestAdmin } from './postgres.js';

const execute = promisify(execFile);

const genuineSchema25 = 'cacfaa349416149fbfc4e9763e38a2f9f868cb17';

export async function buildGenuineSchema25Package(root: string, privateDirectory: string) {
  return buildHistoricalPackage(root, privateDirectory, 25, genuineSchema25);
}

export async function buildGenuineSchema26Package(root: string, privateDirectory: string) {
  return buildHistoricalPackage(
    root,
    privateDirectory,
    26,
    '8a1f775fd78ed5f0b253833193f32e09f92ff460',
  );
}

async function buildHistoricalPackage(
  root: string,
  privateDirectory: string,
  schema: 25 | 26,
  commit: string,
) {
  const source = join(privateDirectory, `genuine-schema${schema}-source`);
  const packageRoot = join(privateDirectory, `genuine-schema${schema}-package`);
  const installed = await readFile(join(root, 'node_modules', '.modules.yaml'), 'utf8');
  const store = /^storeDir: ([^\r\n]+)$/mu.exec(installed)?.[1];
  assert.ok(
    store && resolve(store) === store,
    'An installed pnpm store is required for the historical build',
  );
  const options = { cwd: root, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 };
  await execute('git', ['merge-base', '--is-ancestor', commit, 'HEAD'], options);
  await execute('git', ['worktree', 'add', '--detach', source, commit], options);
  try {
    const historical = { ...options, cwd: source };
    assert.equal((await execute('git', ['rev-parse', 'HEAD'], historical)).stdout.trim(), commit);
    await execute(
      'pnpm',
      ['install', '--frozen-lockfile', '--ignore-scripts', '--offline', '--store-dir', store],
      historical,
    );
    await execute('pnpm', ['build'], historical);
    await execute(
      process.execPath,
      ['scripts/release-assembly.mjs', 'assemble', '--output', packageRoot],
      historical,
    );
  } finally {
    await execute('git', ['worktree', 'remove', '--force', source], options);
  }
  const manifest = await readFile(join(packageRoot, 'release-manifest.json'));
  return {
    directory: packageRoot,
    sourceCommit: commit,
    manifestSha256: createHash('sha256').update(manifest).digest('hex'),
  };
}

export const sha256 = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
const identifier = /^legal_recovery_[a-f0-9]{32}$/;
export const projectRoot = resolve(import.meta.dirname, '../../../../');
export interface RecoveryDatabase {
  readonly name: string;
  readonly owner: Pool;
  readonly application: Pool;
  readonly address: URL;
}
export interface RecoveryFingerprint {
  readonly sha256: string;
  readonly counts: Readonly<Record<string, number>>;
}

/** Generated names are capabilities only after the caller's successful CREATE DATABASE. */
export function recoveryDatabaseName(): string {
  return `legal_recovery_${randomUUID().replaceAll('-', '')}`;
}

export async function assertOwnedTarget(admin: Pool, target: RecoveryDatabase): Promise<void> {
  await assertIsolatedTestAdmin(admin);
  assert.match(target.name, identifier);
  const expected = new URL(process.env.LEGAL_TEST_DATABASE_URL!);
  assert.equal(target.address.hostname, expected.hostname);
  assert.equal(target.address.port, expected.port);
  assert.equal(target.address.pathname, `/${target.name}`);
  assert.equal(target.owner.options.connectionString, target.address.toString());
  const row = await target.owner.query<{ database: string; directory: string }>(
    "SELECT current_database() AS database, current_setting('data_directory') AS directory",
  );
  assert.equal(row.rows[0]?.database, target.name);
  assert.equal(row.rows[0]?.directory, process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY);
}

export async function assertEmptyTarget(admin: Pool, target: RecoveryDatabase): Promise<void> {
  await assertOwnedTarget(admin, target);
  const existing = await target.owner.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM pg_namespace
     WHERE nspname NOT IN ('public','information_schema') AND nspname NOT LIKE 'pg_%'`,
  );
  assert.equal(existing.rows[0]?.count, 0, 'Restore target must contain no application schema');
  const objects = await target.owner.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public'`,
  );
  assert.equal(objects.rows[0]?.count, 0, 'Restore target must contain no public objects');
}

interface BaselineManifest {
  readonly commit: string;
  readonly schema: number;
  readonly files: Readonly<Record<string, string>>;
}
/** Execute the pinned historical implementation, not a separately reimplemented migration loop. */
export async function baselineArtifact(
  privateDirectory: string,
  schema: 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 = 12,
): Promise<{
  readonly migrate: (pool: Pool) => Promise<void>;
  readonly prepareApplicationRole: (pool: Pool) => Promise<void>;
  readonly inspectDatabasePreflight: ((pool: Pool) => Promise<{ status: string }>) | null;
  readonly commit: string;
}> {
  const manifest = JSON.parse(
    await readFile(
      join(
        projectRoot,
        schema === 12
          ? 'scripts/self-host-recovery-baseline.json'
          : `scripts/self-host-recovery-schema${schema}-baseline.json`,
      ),
      'utf8',
    ),
  ) as BaselineManifest;
  assert.equal(
    manifest.commit,
    schema === 12
      ? '4ded49068225cd2ead0d440fc75a9acb59ba5608'
      : schema === 13
        ? '703bceaf12c10305cd859faedbad2134df88f376'
        : schema === 14
          ? 'edb4714b11308d409680b5392e907daaeb8b1908'
          : schema === 15
            ? '6b9b4d78416e4b48b0e38be8a2d3d2360d4b6437'
            : schema === 16
              ? '147abe28b328460f18d6143c8f03bd98cbdcd8f6'
              : schema === 17
                ? 'c05e0a6b76c1ad70a9781641e60961b26ec718c2'
                : schema === 18
                  ? '318f2b8d4e1efc2c9183505c085ec6b1feb7942c'
                  : schema === 19
                    ? 'eedc9bc909ad6b153871a1e05710a1097ebf43e5'
                    : schema === 20
                      ? '4439f26e15a4a3d835ae330d0c8489d132d0e964'
                      : schema === 21
                        ? 'cc1894ab6cac21705265661a4200ed8819091ae4'
                        : schema === 22
                          ? '5b2abf71beda6c45a2312001ca83cd874ad4065e'
                          : schema === 23
                            ? 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f'
                            : '88fc41c65252be0115edf61d4fb6790c650d0603',
  );
  assert.equal(manifest.schema, schema);
  assert.equal(Object.keys(manifest.files).length, schema === 12 ? 14 : schema + 3);
  const root = join(privateDirectory, `baseline-${schema}`);
  await mkdir(root, { mode: 0o700 });
  await writeFile(join(root, 'package.json'), '{"type":"module"}\n', { mode: 0o600 });
  for (const [name, digest] of Object.entries(manifest.files)) {
    assert.match(name, /^(?:migrate|application-role|preflight|migrations\/\d{4}-[a-z-]+)\.ts$/);
    const sourcePath = `apps/server/src/infrastructure/postgres/${name}`;
    const historical: { stdout: string; stderr: string } = await execute(
      'git',
      ['show', `${manifest.commit}:${sourcePath}`],
      {
        cwd: projectRoot,
        maxBuffer: 2 * 1024 * 1024,
        timeout: 10_000,
      },
    );
    const source: string = historical.stdout;
    assert.equal(
      sha256(source),
      digest,
      'Pinned historical source differs from committed manifest',
    );
    if (name.startsWith('migrations/'))
      assert.equal(source, await readFile(join(projectRoot, sourcePath), 'utf8'));
    const destination = join(root, name.replace(/\.ts$/, '.js'));
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    const compiled = transpileModule(source, {
      compilerOptions: { target: ScriptTarget.ES2024, module: ModuleKind.ESNext },
      reportDiagnostics: true,
    });
    assert.equal(compiled.diagnostics?.length ?? 0, 0);
    await writeFile(destination, compiled.outputText, { mode: 0o600 });
  }
  const migration = (await import(pathToFileURL(join(root, 'migrate.js')).href)) as {
    migrate: (pool: Pool) => Promise<void>;
  };
  const role = (await import(pathToFileURL(join(root, 'application-role.js')).href)) as {
    prepareApplicationRole: (pool: Pool) => Promise<void>;
  };
  return {
    migrate: migration.migrate,
    prepareApplicationRole: role.prepareApplicationRole,
    inspectDatabasePreflight:
      schema >= 13
        ? (
            (await import(pathToFileURL(join(root, 'preflight.js')).href)) as {
              inspectDatabasePreflight: (pool: Pool) => Promise<{ status: string }>;
            }
          ).inspectDatabasePreflight
        : null,
    commit: manifest.commit,
  };
}

/** Historical fixture execution must not query schema-15 budget relations on an older ledger.
 * Materialize the exact original own-module closure privately; never relax current production SQL.
 * Bare runtime dependencies and unchanged legacy named contracts use the locked current install. */
export async function baselineReviewRepositories(privateDirectory: string): Promise<{
  ModelReviewRepository: typeof HistoricalModelReviewRepository;
  AssessmentRepository: typeof HistoricalAssessmentRepository;
}> {
  const manifest = JSON.parse(
    await readFile(join(projectRoot, 'scripts/self-host-recovery-schema14-baseline.json'), 'utf8'),
  ) as BaselineManifest & { runtimeFiles: Readonly<Record<string, string>> };
  assert.equal(manifest.commit, 'edb4714b11308d409680b5392e907daaeb8b1908');
  assert.equal(Object.keys(manifest.runtimeFiles).length, 24);
  const root = join(privateDirectory, 'schema14-review-fixture-runtime');
  await mkdir(root, { mode: 0o700 });
  await writeFile(join(root, 'package.json'), '{"type":"module"}\n', { mode: 0o600 });
  await symlink(join(projectRoot, 'node_modules'), join(root, 'node_modules'), 'dir');
  for (const [name, digest] of Object.entries(manifest.runtimeFiles)) {
    assert.match(name, /^apps\/server\/src\/[a-z][a-z/-]*\.ts$/);
    const source: string = (
      await execute('git', ['show', `${manifest.commit}:${name}`], {
        cwd: projectRoot,
        maxBuffer: 2 * 1024 * 1024,
        timeout: 10_000,
      })
    ).stdout;
    assert.equal(sha256(source), digest, 'Pinned original review runtime source differs');
    const destination = join(root, name.replace('/src/', '/dist/').replace(/\.ts$/, '.js'));
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    const compiled = transpileModule(source, {
      compilerOptions: { target: ScriptTarget.ES2024, module: ModuleKind.ESNext },
      reportDiagnostics: true,
    });
    assert.equal(compiled.diagnostics?.length ?? 0, 0);
    await writeFile(destination, compiled.outputText, { mode: 0o600 });
  }
  const models = (await import(
    pathToFileURL(join(root, 'apps/server/dist/infrastructure/postgres/model-review-repository.js'))
      .href
  )) as { ModelReviewRepository: typeof HistoricalModelReviewRepository };
  const assessments = (await import(
    pathToFileURL(join(root, 'apps/server/dist/infrastructure/postgres/assessment-repository.js'))
      .href
  )) as { AssessmentRepository: typeof HistoricalAssessmentRepository };
  return {
    ModelReviewRepository: models.ModelReviewRepository,
    AssessmentRepository: assessments.AssessmentRepository,
  };
}

export async function databaseFingerprint(
  pool: Pool,
  tables?: readonly string[],
): Promise<RecoveryFingerprint> {
  const names =
    tables ??
    (
      await pool.query<{ name: string }>(
        `SELECT tablename AS name FROM pg_tables WHERE schemaname='workbench' ORDER BY tablename`,
      )
    ).rows.map((row) => row.name);
  const counts: Record<string, number> = {};
  const state: { table: string; rows: string[] }[] = [];
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    for (const name of names) {
      assert.match(name, /^[a-z_]+$/);
      const rows = await client.query<{ row: string }>(
        `SELECT to_jsonb(t)::text AS row FROM workbench.${name} t ORDER BY to_jsonb(t)::text COLLATE "C"`,
      );
      counts[name] = rows.rows.length;
      state.push({ table: name, rows: rows.rows.map((row) => row.row) });
    }
    await client.query('ROLLBACK');
  } finally {
    client.release();
  }
  return { sha256: sha256(JSON.stringify(state)), counts };
}

/** Ownership, ACLs and role attributes are checked independently of row content. */
export async function privilegeFingerprint(pool: Pool): Promise<string> {
  const result = await pool.query<{ row: string }>(
    `SELECT item::text AS row FROM (
       SELECT jsonb_build_array('schema',nspname,pg_get_userbyid(nspowner),nspacl::text) AS item
       FROM pg_namespace WHERE nspname='workbench'
       UNION ALL
       SELECT jsonb_build_array('relation',c.relname,pg_get_userbyid(c.relowner),c.relacl::text)
       FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='workbench'
       UNION ALL
       SELECT jsonb_build_array('column',c.relname,a.attname,a.attacl::text)
       FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='workbench' AND a.attnum>0 AND NOT a.attisdropped
       UNION ALL
       SELECT jsonb_build_array('function',p.proname,pg_get_function_identity_arguments(p.oid),pg_get_userbyid(p.proowner),p.proacl::text)
       FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='workbench'
       UNION ALL
       SELECT jsonb_build_array('role',rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls)
       FROM pg_roles WHERE rolname='legal_workbench_app'
       UNION ALL
       SELECT jsonb_build_array('membership',pg_get_userbyid(roleid),pg_get_userbyid(member),admin_option)
       FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='legal_workbench_app')
     ) rows ORDER BY item::text COLLATE "C"`,
  );
  return sha256(JSON.stringify(result.rows.map((row) => row.row)));
}

export interface RecoveryTools {
  readonly pgDump: string;
  readonly pgRestore: string;
  readonly version: string;
}
export async function recoveryTools(pool: Pool): Promise<RecoveryTools> {
  const resolver = (await import(
    pathToFileURL(join(projectRoot, 'scripts/postgres-binaries.mjs')).href
  )) as {
    resolvePostgresBinaries: () => Promise<{ binDirectory: string; majorVersion: number }>;
  };
  const selected = await resolver.resolvePostgresBinaries();
  const directory = selected.binDirectory;
  const pgDump = join(directory, 'pg_dump');
  const pgRestore = join(directory, 'pg_restore');
  const server = await pool.query<{ version: number }>(
    "SELECT current_setting('server_version_num')::int AS version",
  );
  const majorVersion = Math.floor((server.rows[0]?.version ?? 0) / 10_000);
  assert.ok([16, 17].includes(majorVersion), 'Recovery proof requires PostgreSQL16 or17');
  assert.equal(selected.majorVersion, majorVersion, 'Controller and recovery toolchain differ');
  const dump = await execute(pgDump, ['--version'], { timeout: 5000 });
  const restore = await execute(pgRestore, ['--version'], { timeout: 5000 });
  const majorPattern = new RegExp(`\\(PostgreSQL\\) ${majorVersion}\\.`);
  assert.match(dump.stdout, majorPattern);
  assert.match(restore.stdout, majorPattern);
  assert.equal(dump.stdout.replace('pg_dump', ''), restore.stdout.replace('pg_restore', ''));
  return { pgDump, pgRestore, version: dump.stdout.trim() };
}

/** Pass separate loopback connection fields, never a password-bearing URL or inherited libpq config. */
function pgArguments(target: RecoveryDatabase): string[] {
  return [
    '--host',
    target.address.hostname,
    '--port',
    target.address.port,
    '--username',
    decodeURIComponent(target.address.username),
    '--dbname',
    target.name,
    '--no-password',
  ];
}
const pgEnvironment = () => ({ PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8' });
export async function dumpDatabase(
  admin: Pool,
  target: RecoveryDatabase,
  tools: RecoveryTools,
  archive: string,
): Promise<{ readonly sha256: string; readonly bytes: number; readonly milliseconds: number }> {
  await assertOwnedTarget(admin, target);
  const start = performance.now();
  await execute(tools.pgDump, [...pgArguments(target), '--format=custom', '--file', archive], {
    env: pgEnvironment(),
    timeout: 60_000,
    maxBuffer: 1024 * 1024,
  });
  const bytes = await readFile(archive);
  return { sha256: sha256(bytes), bytes: bytes.length, milliseconds: performance.now() - start };
}
export async function restoreDatabase(
  admin: Pool,
  target: RecoveryDatabase,
  tools: RecoveryTools,
  archive: string,
  expectedSha256: string,
): Promise<number> {
  assert.match(expectedSha256, /^[a-f0-9]{64}$/);
  assert.equal(sha256(await readFile(archive)), expectedSha256, 'Archive integrity mismatch');
  await assertEmptyTarget(admin, target);
  const start = performance.now();
  await execute(
    tools.pgRestore,
    [...pgArguments(target), '--single-transaction', '--exit-on-error', archive],
    { env: pgEnvironment(), timeout: 60_000, maxBuffer: 1024 * 1024 },
  );
  return performance.now() - start;
}
