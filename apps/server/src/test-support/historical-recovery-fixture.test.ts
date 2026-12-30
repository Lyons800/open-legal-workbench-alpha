import assert from 'node:assert/strict';
import { access, mkdtemp, realpath, rm } from 'node:fs/promises';
import type { Pool } from 'pg';
import type { PdfRecoveryRuntime } from './pdf-page-evidence-recovery.js';
import { sha256 } from './release-recovery.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { baselineArtifact } from './release-recovery.js';
import { baselineFixtureRuntime, deriveHistoricalFixture } from './historical-recovery-fixture.js';

const fixturePath = 'apps/server/src/infrastructure/postgres/release-recovery.integration.test.ts';
test('historical fixture derivation selects explicit declarations and excludes old test registration', () => {
  const source = `import {test} from 'node:test';
  const operator='owned'; const issuer='https://owned.invalid';
  async function fixture(){return {operator,issuer};}
  async function verifyFixture(){return true;}
  test('must never execute',()=>{throw new Error('historical test registered');});`;
  const derived = deriveHistoricalFixture(fixturePath, source);
  assert.ok(derived.includes('export { fixture, verifyFixture }'));
  assert.ok(!derived.includes('must never execute'));
  assert.throws(() =>
    deriveHistoricalFixture(
      fixturePath,
      source.replace('async function fixture', 'async function unexpected'),
    ),
  );
  assert.throws(() =>
    deriveHistoricalFixture(
      fixturePath,
      source.replace("const operator='owned'", 'const operator=untrusted()'),
    ),
  );
  assert.throws(() =>
    deriveHistoricalFixture(
      fixturePath,
      source.replace('async function verifyFixture', 'async function fixture'),
    ),
  );
});
test('all nine original immutable fixture closures load privately without executing historical tests', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-historical-fixture-'));
  try {
    for (const schema of [14, 15, 16, 17, 18, 19, 20, 21, 22] as const) {
      const runtime = await baselineFixtureRuntime(directory, schema);
      assert.deepEqual(Object.keys(runtime.fixtures).sort(), ['fixture', 'verifyFixture']);
      assert.equal(typeof runtime.fixtures.fixture, 'function');
      assert.equal(typeof runtime.fixtures.verifyFixture, 'function');
      assert.equal(typeof runtime.library.createGovernedLibraryRecovery, 'function');
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('genuine schema23 owns its migration and private contract/runtime closure without later PDF owners', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-schema23-fixture-'));
  try {
    const baseline = await baselineArtifact(directory, 23);
    assert.equal(baseline.commit, 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f');
    assert.equal(typeof baseline.migrate, 'function');
    assert.equal(typeof baseline.prepareApplicationRole, 'function');
    assert.equal(typeof baseline.inspectDatabasePreflight, 'function');
    const runtime = await baselineFixtureRuntime(directory, 23);
    assert.deepEqual(Object.keys(runtime.fixtures).sort(), ['fixture', 'verifyFixture']);
    assert.equal(
      await realpath(join(runtime.directory, 'node_modules/@open-legal-workbench/contracts')),
      await realpath(join(runtime.directory, 'packages/contracts')),
    );
    const contracts = (await import(
      pathToFileURL(join(runtime.directory, 'packages/contracts/dist/index.js')).href
    )) as Record<string, unknown>;
    assert.equal(typeof contracts.assertContract, 'function');
    assert.equal(Object.hasOwn(contracts, 'PdfPageMapSchema'), false);
    const evidence = (await import(
      pathToFileURL(join(runtime.directory, 'apps/server/dist/modules/evidence/index.js')).href
    )) as Record<string, unknown>;
    assert.equal(typeof evidence.createSourceSpan, 'function');
    assert.equal(Object.hasOwn(evidence, 'validatePdfPageMap'), false);
    assert.equal(Object.hasOwn(evidence, 'parsePdfParserConfigurationBytes'), false);
    const notes = (await import(
      pathToFileURL(
        join(runtime.directory, 'apps/server/dist/application/matter-conversation-notes.js'),
      ).href
    )) as Record<string, unknown>;
    assert.equal(typeof notes.MatterConversationNotes, 'function');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('genuine schema24 privately loads its exact map/config storage owners and excludes later parser/intake code', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-schema24-fixture-'));
  try {
    const baseline = await baselineArtifact(directory, 24);
    assert.equal(baseline.commit, '88fc41c65252be0115edf61d4fb6790c650d0603');
    assert.equal(typeof baseline.migrate, 'function');
    assert.equal(typeof baseline.prepareApplicationRole, 'function');
    assert.equal(typeof baseline.inspectDatabasePreflight, 'function');
    const migration = (await import(
      pathToFileURL(join(directory, 'baseline-24/migrate.js')).href
    )) as {
      MIGRATION_MANIFEST: readonly { version: number }[];
      CURRENT_SCHEMA_VERSION: number;
    };
    assert.equal(migration.CURRENT_SCHEMA_VERSION, 24);
    assert.equal(migration.MIGRATION_MANIFEST.length, 24);
    const runtime = await baselineFixtureRuntime(directory, 24);
    assert.deepEqual(Object.keys(runtime.fixtures).sort(), ['fixture', 'verifyFixture']);
    assert.equal(
      await realpath(join(runtime.directory, 'node_modules/@open-legal-workbench/contracts')),
      await realpath(join(runtime.directory, 'packages/contracts')),
    );
    const contracts = (await import(
      pathToFileURL(join(runtime.directory, 'packages/contracts/dist/index.js')).href
    )) as Record<string, unknown>;
    assert.equal(typeof contracts.assertContract, 'function');
    assert.equal(typeof contracts.PdfPageMapSchema, 'object');
    const evidence = (await import(
      pathToFileURL(join(runtime.directory, 'apps/server/dist/modules/evidence/index.js')).href
    )) as {
      validatePdfPageMap: unknown;
      canonicalPdfParserConfiguration: (
        raw: unknown,
        sha: typeof sha256,
      ) => { canonicalJson: string; sha256: string };
    };
    assert.equal(typeof evidence.validatePdfPageMap, 'function');
    const config = (await import(
      pathToFileURL(
        join(runtime.directory, 'apps/server/dist/test-support/pdf-parser-configuration.js'),
      ).href
    )) as {
      syntheticPdfParserConfiguration: () => unknown;
    };
    const originalConfiguration = evidence.canonicalPdfParserConfiguration(
      config.syntheticPdfParserConfiguration(),
      sha256,
    );
    assert.equal(sha256(originalConfiguration.canonicalJson), originalConfiguration.sha256);
    const driver = (await import(
      pathToFileURL(join(runtime.directory, 'scripts/self-host-pdf-page-evidence.mjs')).href
    )) as {
      packagedPdfRecoveryConfiguration: () => Promise<string>;
      packagedPdfPageEvidenceRuntime: (
        directory: string,
        pool: Pool,
      ) => Promise<PdfRecoveryRuntime>;
    };
    assert.equal(
      await driver.packagedPdfRecoveryConfiguration(),
      originalConfiguration.canonicalJson,
    );
    // Constructors only: no fake database behavior, query, parser import or extraction is executed.
    const owners = await driver.packagedPdfPageEvidenceRuntime(runtime.directory, {} as Pool);
    const storage = (await import(
      pathToFileURL(
        join(
          runtime.directory,
          'apps/server/dist/infrastructure/postgres/pdf-page-evidence-repository.js',
        ),
      ).href
    )) as {
      PdfPageEvidenceRepository: { prototype: object };
    };
    assert.equal(Object.getPrototypeOf(owners.pdf), storage.PdfPageEvidenceRepository.prototype);
    for (const path of [
      'apps/server/dist/infrastructure/documents/pdf-extractor.js',
      'apps/server/dist/application/pdf-ingestion-input.js',
      'apps/server/dist/application/pdf-ingestion-artifacts.js',
    ])
      await assert.rejects(access(join(runtime.directory, path)), { code: 'ENOENT' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
