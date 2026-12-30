import {
  packagedPdfPageEvidenceContainerProgram,
  packagedPdfRecoveryConfiguration,
} from './self-host-pdf-page-evidence.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { packagedPdfIntakeContainerProgram } from './self-host-pdf-intake.mjs';
import { pdfPageEvidenceMigration } from '../apps/server/dist/infrastructure/postgres/migrations/0024-pdf-page-evidence.js';
import { MIGRATION_MANIFEST } from '../apps/server/dist/infrastructure/postgres/migrate.js';
import {
  administratorFailureSummary,
  assertComposeUpgradeTransition,
  assertComposePdfUpgradeTransition,
  assertComposePdfIntakeUpgradeTransition,
  assertComposePdfUploadUpgradeTransition,
  assertComposePdfReaderUpgradeTransition,
  assertComposePdfIntakePreparation,
  composeProofArguments,
  composeFreshRestoreArguments,
  composeBrowserNoteVersions,
  historicalSchema24AcceptancePolicy,
  historicalSchema24AcceptanceProgram,
} from './compose-clean-host.mjs';

test('administrator diagnostics project only fixed reasons, phases, pending operations and resource counts', () => {
  const secret = 'PRIVATE-URL-TOKEN-SOURCE';
  assert.deepEqual(
    administratorFailureSummary(
      'Administrator operation refused or unavailable; reason=plugin-shadowed; services are not automatically resumed.\n',
      { phase: 'initialized', pending: null, receipts: {}, secret },
    ),
    {
      reason: 'plugin-shadowed',
      phase: 'initialized',
      pending: 'none',
      receipts: { container: 0, network: 0, volume: 0 },
    },
  );
  assert.deepEqual(
    administratorFailureSummary('', {
      phase: 'installing',
      pending: { operation: 'create-postgres', private: secret },
      receipts: { [secret]: { kind: 'network', identifier: secret } },
    }),
    {
      reason: 'unavailable',
      phase: 'installing',
      pending: 'create-postgres',
      receipts: { container: 0, network: 1, volume: 0 },
    },
  );
  for (const reason of [
    'owned-config-mac-address',
    'postgres-start-readonly',
    'postgres-exit-137',
    'owned-host-ulimits-null-to-list',
    'owned-host-ulimits',
    'owned-host-oom-kill-disable',
  ]) {
    assert.equal(
      administratorFailureSummary(
        `Administrator operation refused or unavailable; reason=${reason}; services are not automatically resumed.\n`,
        {},
      ).reason,
      reason,
    );
  }
  for (const stderr of [
    secret,
    `${secret}\n`,
    `Administrator operation refused or unavailable; reason=${secret}; services are not automatically resumed.`,
    'x'.repeat(65537),
  ]) {
    const result = administratorFailureSummary(stderr, {
      phase: secret,
      pending: { operation: secret },
      receipts: { [secret]: { kind: secret } },
    });
    assert.deepEqual(result, {
      reason: 'unavailable',
      phase: 'unknown',
      pending: 'unknown',
      receipts: { container: 0, network: 0, volume: 0 },
    });
    assert.equal(JSON.stringify(result).includes(secret), false);
  }
});

test('Compose acceptance accepts two distinct canonical package paths and a new report path', () => {
  assert.deepEqual(
    composeProofArguments([
      '--baseline-package',
      '/owned/baseline',
      '--candidate-package',
      '/owned/candidate',
      '--report',
      '/owned/report.json',
    ]),
    {
      baselinePackage: '/owned/baseline',
      candidatePackage: '/owned/candidate',
      report: '/owned/report.json',
    },
  );
  for (const args of [
    [],
    [
      '--baseline-package',
      'relative',
      '--candidate-package',
      '/owned/candidate',
      '--report',
      '/owned/report.json',
    ],
    [
      '--baseline-package',
      '/owned/baseline',
      '--candidate-package',
      '/owned/baseline',
      '--report',
      '/owned/report.json',
    ],
    [
      '--baseline-package',
      '/owned/baseline',
      '--candidate-package',
      '/owned/../candidate',
      '--report',
      '/owned/report.json',
    ],
    [
      '--baseline-package',
      '/owned/baseline',
      '--candidate-package',
      '/owned/candidate',
      '--report',
      '/owned/report.json',
      '--database',
      'postgresql://existing',
    ],
  ])
    assert.throws(() => composeProofArguments(args), /refused/);
});

test('Compose upgrade accepts the genuine schema22 pin and refuses relabelled, skipped or changed package ancestry before Docker', async () => {
  const historical = JSON.parse(
    await readFile(new URL('./self-host-recovery-schema22-baseline.json', import.meta.url), 'utf8'),
  );
  assert.equal(historical.schema, 22);
  assert.equal(MIGRATION_MANIFEST[22].version, 23);
  const files = [
    { path: 'upgrade.md' },
    ...Array.from({ length: 22 }, (_, i) => ({ path: `owned-${i}` })),
  ];
  const baseline = {
    imageId: `sha256:${'1'.repeat(64)}`,
    sourceCommit: historical.commit,
    packageSourceCommit: historical.commit,
    schemaVersionExpected: historical.schema,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, historical.schema)),
    files,
  };
  const candidate = {
    imageId: `sha256:${'2'.repeat(64)}`,
    sourceCommit: 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f',
    packageSourceCommit: 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f',
    schemaVersionExpected: 23,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 23)),
    files,
  };
  assert.doesNotThrow(() => assertComposeUpgradeTransition(baseline, candidate));
  const mutations = [
    (old) => {
      old.sourceCommit = '4439f26e15a4a3d835ae330d0c8489d132d0e964';
      old.packageSourceCommit = old.sourceCommit;
    },
    (old) => {
      old.schemaVersionExpected = 20;
    },
    (_old, next) => {
      next.schemaVersionExpected = 24;
    },
    (_old, next) => {
      next.migrationManifest[0].sha256 = '0'.repeat(64);
    },
    (_old, next) => {
      next.migrationManifest.splice(20, 1);
    },
    (old) => {
      old.packageSourceCommit = '3'.repeat(40);
    },
    (_old, next) => {
      next.packageSourceCommit = '3'.repeat(40);
    },
    (old, next) => {
      next.imageId = old.imageId;
    },
    (old, next) => {
      next.sourceCommit = old.sourceCommit;
      next.packageSourceCommit = old.packageSourceCommit;
    },
    (old) => {
      old.files = old.files.filter((file) => file.path !== 'upgrade.md');
    },
    (_old, next) => {
      next.files[0].path = 'unsupported.md';
    },
  ];
  for (const mutate of mutations) {
    const old = globalThis.structuredClone(baseline),
      next = globalThis.structuredClone(candidate);
    mutate(old, next);
    assert.throws(() => assertComposeUpgradeTransition(old, next));
  }
});

test('PDF Compose lane accepts only genuine23 to distinct24 and never weakens historical22 to23', async () => {
  const historical = JSON.parse(
    await readFile(new URL('./self-host-recovery-schema23-baseline.json', import.meta.url), 'utf8'),
  );
  const files = [
    { path: 'upgrade.md' },
    ...Array.from({ length: 22 }, (_, i) => ({ path: `owned-${i}` })),
  ];
  const baseline = {
    imageId: `sha256:${'1'.repeat(64)}`,
    sourceCommit: historical.commit,
    packageSourceCommit: historical.commit,
    schemaVersionExpected: 23,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 23)),
    files,
  };
  const candidate = {
    imageId: `sha256:${'2'.repeat(64)}`,
    sourceCommit: '88fc41c65252be0115edf61d4fb6790c650d0603',
    packageSourceCommit: '88fc41c65252be0115edf61d4fb6790c650d0603',
    schemaVersionExpected: 24,
    migrationManifest: [
      ...globalThis.structuredClone(baseline.migrationManifest),
      {
        version: 24,
        name: 'pdf-page-evidence',
        sha256: createHash('sha256').update(pdfPageEvidenceMigration).digest('hex'),
      },
    ],
    files,
  };
  assert.doesNotThrow(() => assertComposePdfUpgradeTransition(baseline, candidate));
  assert.throws(() => assertComposeUpgradeTransition(baseline, candidate));
  for (const mutate of [
    (_old, next) => {
      next.sourceCommit = '2'.repeat(40);
      next.packageSourceCommit = next.sourceCommit;
    },
    (old) => {
      old.sourceCommit = '5b2abf71beda6c45a2312001ca83cd874ad4065e';
      old.packageSourceCommit = old.sourceCommit;
    },
    (old) => {
      old.schemaVersionExpected = 22;
    },
    (_old, next) => {
      next.schemaVersionExpected = 25;
    },
    (_old, next) => {
      next.migrationManifest[22].sha256 = '0'.repeat(64);
    },
    (_old, next) => {
      next.migrationManifest.splice(22, 1);
    },
    (old) => {
      old.packageSourceCommit = '3'.repeat(40);
    },
    (_old, next) => {
      next.packageSourceCommit = '3'.repeat(40);
    },
    (old, next) => {
      next.imageId = old.imageId;
    },
    (old, next) => {
      next.sourceCommit = old.sourceCommit;
      next.packageSourceCommit = old.packageSourceCommit;
    },
    (old) => {
      old.files = old.files.filter((row) => row.path !== 'upgrade.md');
    },
  ]) {
    const old = globalThis.structuredClone(baseline),
      next = globalThis.structuredClone(candidate);
    mutate(old, next);
    assert.throws(() => assertComposePdfUpgradeTransition(old, next));
  }
  const args = [
    '--baseline-package',
    '/owned/23',
    '--candidate-package',
    '/owned/24',
    '--report',
    '/owned/report.json',
  ];
  assert.deepEqual(composeProofArguments([...args, '--transition', 'schema23-to24']), {
    baselinePackage: '/owned/23',
    candidatePackage: '/owned/24',
    report: '/owned/report.json',
    transition: 'schema23-to24',
  });
  for (const transition of ['schema22-to24', 'schema22-to23', 'unknown'])
    assert.throws(() => composeProofArguments([...args, '--transition', transition]));
});

test('PDF intake Compose lane binds genuine88fc24 to separate25 and rejects skipped or relabelled profiles', async () => {
  const historical = JSON.parse(
    await readFile(new URL('./self-host-recovery-schema24-baseline.json', import.meta.url), 'utf8'),
  );
  const files = [
    { path: 'upgrade.md' },
    ...Array.from({ length: 22 }, (_, i) => ({ path: 'owned-' + i })),
  ];
  const baseline = {
    imageId: 'sha256:' + '1'.repeat(64),
    sourceCommit: historical.commit,
    packageSourceCommit: historical.commit,
    schemaVersionExpected: 24,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 24)),
    files,
  };
  const candidate = {
    imageId: 'sha256:' + '2'.repeat(64),
    sourceCommit: 'cacfaa349416149fbfc4e9763e38a2f9f868cb17',
    packageSourceCommit: 'cacfaa349416149fbfc4e9763e38a2f9f868cb17',
    schemaVersionExpected: 25,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 25)),
    files,
  };
  assert.doesNotThrow(() => assertComposePdfIntakeUpgradeTransition(baseline, candidate));
  assert.throws(() => assertComposePdfUpgradeTransition(baseline, candidate));
  assert.throws(() => assertComposeUpgradeTransition(baseline, candidate));
  for (const mutate of [
    (old) => {
      old.sourceCommit = 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f';
      old.packageSourceCommit = old.sourceCommit;
    },
    (old) => {
      old.schemaVersionExpected = 23;
      old.migrationManifest.pop();
    },
    (_old, next) => {
      next.schemaVersionExpected = 26;
      next.migrationManifest.push({ version: 26, name: 'unsupported', sha256: 'a'.repeat(64) });
    },
    (_old, next) => {
      next.schemaVersionExpected = 24;
      next.migrationManifest.pop();
    },
    (_old, next) => {
      next.migrationManifest[23].sha256 = '0'.repeat(64);
    },
    (_old, next) => {
      next.migrationManifest.splice(23, 1);
    },
    (old) => {
      old.packageSourceCommit = '4'.repeat(40);
    },
    (_old, next) => {
      next.packageSourceCommit = '4'.repeat(40);
    },
    (old, next) => {
      next.imageId = old.imageId;
    },
    (old, next) => {
      next.sourceCommit = old.sourceCommit;
      next.packageSourceCommit = old.packageSourceCommit;
    },
    (old) => {
      old.files = old.files.filter((row) => row.path !== 'upgrade.md');
    },
  ]) {
    const old = globalThis.structuredClone(baseline),
      next = globalThis.structuredClone(candidate);
    mutate(old, next);
    assert.throws(() => assertComposePdfIntakeUpgradeTransition(old, next));
  }
  const args = [
    '--baseline-package',
    '/owned/24',
    '--candidate-package',
    '/owned/25',
    '--report',
    '/owned/report.json',
  ];
  assert.throws(() => composeProofArguments([...args, '--transition', 'schema24-to25']));
  assert.deepEqual(
    composeProofArguments([
      ...args,
      '--transition',
      'schema24-to25',
      '--schema23-seed-package',
      '/owned/23',
    ]),
    {
      baselinePackage: '/owned/24',
      candidatePackage: '/owned/25',
      report: '/owned/report.json',
      transition: 'schema24-to25',
      schema23SeedPackage: '/owned/23',
    },
  );
  for (const seed of ['/owned/24', '/owned/25', '/owned/report.json', 'relative', '/owned/../23'])
    assert.throws(() =>
      composeProofArguments([
        ...args,
        '--transition',
        'schema24-to25',
        '--schema23-seed-package',
        seed,
      ]),
    );
  for (const transition of ['schema23-to24', 'unknown'])
    assert.throws(() =>
      composeProofArguments([
        ...args,
        '--transition',
        transition,
        '--schema23-seed-package',
        '/owned/23',
      ]),
    );
  for (const transition of ['schema23-to25', 'schema24-to26', 'schema25-to24'])
    assert.throws(() => composeProofArguments([...args, '--transition', transition]));
});

test('owned intake container programs serialize full dependencies but execute only real image owners when explicitly invoked', async () => {
  for (const operation of ['legacy-stage', 'legacy-verify', 'pdf-stage', 'pdf-verify']) {
    const program = await packagedPdfIntakeContainerProgram({
      operation,
      subject: { actorId: 'owned', matterId: 'owned', noGrantActorId: 'owned' },
      proof: {},
      configurationSha256: 'a'.repeat(64),
    });
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: program,
      encoding: 'utf8',
    });
    assert.equal(parsed.status, 0, parsed.stderr);
    assert.ok(program.includes("createDocumentExtractor('linux-container-bubblewrap-v1')"));
    assert.ok(
      program.includes(
        '/opt/workbench/apps/server/dist/infrastructure/postgres/ingestion-repository.js',
      ),
    );
    assert.ok(
      program.includes('/opt/workbench/apps/server/dist/application/pdf-ingestion-input.js'),
    );
    assert.ok(program.includes('const retainedState='));
    assert.ok(program.includes('await pool.end()'));
    assert.equal(program.includes('LEGAL_ADMIN_DATABASE_URL'), false);
    assert.equal(program.includes('postgres://'), false);
    assert.equal(program.includes('file://'), false);
  }
  await assert.rejects(packagedPdfIntakeContainerProgram({ operation: 'unsupported' }));
});

test('each genuine historical UI revision wire is retained before and after its adjacent upgrade', () => {
  const schema22 = composeBrowserNoteVersions(undefined);
  assert.deepEqual(schema22, { noteRevisionVersion: 2, restartedNoteRevisionVersion: 3 });
  assert.equal(Object.isFrozen(schema22), true);
  for (const transition of ['schema23-to24', 'schema24-to25']) {
    const versions = composeBrowserNoteVersions(transition);
    assert.deepEqual(versions, { noteRevisionVersion: 3, restartedNoteRevisionVersion: 3 });
    assert.equal(Object.isFrozen(versions), true);
  }
  for (const transition of ['schema22-to25', 'schema23-to25', 'schema25-to24', 'unknown', null])
    assert.throws(() => composeBrowserNoteVersions(transition));
});

test('historical unmapped preparation binds real23 then frozen24 before the distinct25 baseline proof', () => {
  const files = [
    { path: 'upgrade.md' },
    ...Array.from({ length: 22 }, (_, i) => ({ path: 'owned-' + i })),
  ];
  const seed = {
    imageId: 'sha256:' + '1'.repeat(64),
    sourceCommit: 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f',
    packageSourceCommit: 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f',
    schemaVersionExpected: 23,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 23)),
    files,
  };
  const baseline = {
    imageId: 'sha256:' + '2'.repeat(64),
    sourceCommit: '88fc41c65252be0115edf61d4fb6790c650d0603',
    packageSourceCommit: '88fc41c65252be0115edf61d4fb6790c650d0603',
    schemaVersionExpected: 24,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 24)),
    files,
  };
  const candidate = {
    imageId: 'sha256:' + '3'.repeat(64),
    sourceCommit: 'cacfaa349416149fbfc4e9763e38a2f9f868cb17',
    packageSourceCommit: 'cacfaa349416149fbfc4e9763e38a2f9f868cb17',
    schemaVersionExpected: 25,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 25)),
    files,
  };
  assert.doesNotThrow(() => assertComposePdfIntakePreparation(seed, baseline, candidate));
  for (const mutate of [
    (old) => {
      old.sourceCommit = '5b2abf71beda6c45a2312001ca83cd874ad4065e';
      old.packageSourceCommit = old.sourceCommit;
    },
    (old) => {
      old.schemaVersionExpected = 22;
      old.migrationManifest.pop();
    },
    (_old, mid) => {
      mid.sourceCommit = '5'.repeat(40);
      mid.packageSourceCommit = mid.sourceCommit;
    },
    (old, _mid, next) => {
      next.sourceCommit = old.sourceCommit;
      next.packageSourceCommit = old.packageSourceCommit;
    },
    (old, _mid, next) => {
      next.imageId = old.imageId;
    },
    (old) => {
      old.migrationManifest[22].sha256 = 'a'.repeat(64);
    },
    (_old, mid) => {
      mid.migrationManifest[23].sha256 = 'a'.repeat(64);
    },
    (_old, _mid, next) => {
      next.schemaVersionExpected = 26;
    },
  ]) {
    const a = globalThis.structuredClone(seed),
      b = globalThis.structuredClone(baseline),
      c = globalThis.structuredClone(candidate);
    mutate(a, b, c);
    assert.throws(() => assertComposePdfIntakePreparation(a, b, c));
  }
  assert.throws(() => assertComposePdfIntakePreparation(undefined, baseline, candidate));
});

test('only the exact genuine historical24 offline kit may report its explicit unsupported packet', () => {
  const release = {
    sourceCommit: '88fc41c65252be0115edf61d4fb6790c650d0603',
    packageSourceCommit: '88fc41c65252be0115edf61d4fb6790c650d0603',
    schemaVersionExpected: 24,
  };
  const digest = '979aff776f7796e6953ac3cfae53f0910078e5e00c48a9bd253ae37fee43c1b7';
  const expected = historicalSchema24AcceptancePolicy(release, digest);
  assert.equal(expected.offlineAcceptancePrepared, false);
  assert.equal(expected.collectionStatus, 'known-unsupported-historical-schema');
  assert.equal(expected.productionApproved, false);
  assert.equal(expected.confidentialUseApproved, false);
  for (const [value, hash] of [
    [{ ...release, sourceCommit: 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f' }, digest],
    [{ ...release, packageSourceCommit: '0'.repeat(40) }, digest],
    [{ ...release, schemaVersionExpected: 25 }, digest],
    [release, '0'.repeat(64)],
  ])
    assert.throws(() => historicalSchema24AcceptancePolicy(value, hash));
  const source = historicalSchema24AcceptanceProgram(expected);
  const syntax = spawnSync(
    '/usr/bin/python3',
    ['-I', '-S', '-B', '-c', 'import ast,sys; ast.parse(sys.stdin.read())'],
    { input: source, encoding: 'utf8' },
  );
  assert.equal(syntax.status, 0, syntax.stderr);
  assert.match(source, /validate_package_binding.__code__/);
  assert.match(source, /trace.tb_lineno==102/);
  assert.match(source, /acceptance.prepare/);
  assert.match(source, /assert not output.exists/);
});

test('fresh clone restore supplies the actual shipped CLI initialization contract without a preceding init', () => {
  const fields = {
    backup: '/owned/stopped24-backup',
    packageRoot: '/owned/genuine24-package',
    configPath: '/owned/config.json',
    secretPath: '/owned/oidc-secret',
    certificatePath: '/owned/oidc-ca',
  };
  const program = [
    'import json,sys',
    'sys.path.insert(0,"ops/self-host/compose")',
    'from admin import arguments',
    'value=arguments(json.loads(sys.stdin.read()))',
    'print(json.dumps(vars(value),sort_keys=True))',
  ].join('\n');
  const parse = (command) =>
    spawnSync('/usr/bin/python3', ['-I', '-S', '-B', '-c', program], {
      input: JSON.stringify(['--installation', '/owned/ABSENT-clone', ...command]),
      encoding: 'utf8',
    });
  const command = composeFreshRestoreArguments(fields);
  const result = parse(command);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    installation: '/owned/ABSENT-clone',
    command: 'restore',
    backup: fields.backup,
    package: fields.packageRoot,
    config: fields.configPath,
    oidc_secret: fields.secretPath,
    oidc_ca: fields.certificatePath,
  });
  // This is the exact old controller call; the shipped parser refuses before any Docker action.
  const old = parse(['restore', '--backup', fields.backup]);
  assert.equal(old.status, 1);
  assert.equal(old.stdout, '');
  for (const flag of ['--backup', '--package', '--config', '--oidc-secret']) {
    const omitted = command.slice(),
      index = omitted.indexOf(flag);
    omitted.splice(index, 2);
    const refused = parse(omitted);
    assert.equal(refused.status, 1);
    assert.equal(refused.stdout, '');
  }
});

test('schema25-to26 Compose proof accepts only the exact adjacent manifests and has no older seed', () => {
  const baseline = {
    imageId: 'sha256:' + '1'.repeat(64),
    sourceCommit: 'cacfaa349416149fbfc4e9763e38a2f9f868cb17',
    packageSourceCommit: 'cacfaa349416149fbfc4e9763e38a2f9f868cb17',
    schemaVersionExpected: 25,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 25)),
    files: [{ path: 'upgrade.md' }, ...Array.from({ length: 22 }, (_, i) => ({ path: String(i) }))],
  };
  const candidate = {
    ...baseline,
    imageId: 'sha256:' + '2'.repeat(64),
    sourceCommit: '8a1f775fd78ed5f0b253833193f32e09f92ff460',
    packageSourceCommit: '8a1f775fd78ed5f0b253833193f32e09f92ff460',
    schemaVersionExpected: 26,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 26)),
  };
  assert.doesNotThrow(() => assertComposePdfUploadUpgradeTransition(baseline, candidate));
  assert.throws(() => assertComposePdfUploadUpgradeTransition(candidate, baseline));
  assert.throws(() =>
    assertComposePdfUploadUpgradeTransition(
      {
        ...baseline,
        sourceCommit: '3'.repeat(40),
        packageSourceCommit: '3'.repeat(40),
      },
      candidate,
    ),
  );
  assert.throws(() =>
    assertComposePdfUploadUpgradeTransition(baseline, {
      ...candidate,
      migrationManifest: candidate.migrationManifest.slice(1),
    }),
  );
  assert.throws(() =>
    assertComposePdfUploadUpgradeTransition(baseline, {
      ...candidate,
      imageId: baseline.imageId,
    }),
  );
  const args = [
    '--baseline-package',
    '/proof/baseline',
    '--candidate-package',
    '/proof/candidate',
    '--report',
    '/proof/report.json',
    '--transition',
    'schema25-to26',
  ];
  assert.equal(composeProofArguments(args).transition, 'schema25-to26');
  assert.throws(() => composeProofArguments([...args, '--schema23-seed-package', '/proof/seed']));
});

test('schema26-to27 Compose proof accepts only the exact adjacent manifests and has no older seed', () => {
  const baseline = {
    imageId: 'sha256:' + '1'.repeat(64),
    sourceCommit: '8a1f775fd78ed5f0b253833193f32e09f92ff460',
    packageSourceCommit: '8a1f775fd78ed5f0b253833193f32e09f92ff460',
    schemaVersionExpected: 26,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST.slice(0, 26)),
    files: [{ path: 'upgrade.md' }, ...Array.from({ length: 22 }, (_, i) => ({ path: String(i) }))],
  };
  const candidate = {
    ...baseline,
    imageId: 'sha256:' + '2'.repeat(64),
    sourceCommit: '2'.repeat(40),
    packageSourceCommit: '2'.repeat(40),
    schemaVersionExpected: 27,
    migrationManifest: globalThis.structuredClone(MIGRATION_MANIFEST),
  };
  assert.doesNotThrow(() => assertComposePdfReaderUpgradeTransition(baseline, candidate));
  assert.throws(() => assertComposePdfReaderUpgradeTransition(candidate, baseline));
  assert.throws(() =>
    assertComposePdfReaderUpgradeTransition(
      {
        ...baseline,
        sourceCommit: '3'.repeat(40),
        packageSourceCommit: '3'.repeat(40),
      },
      candidate,
    ),
  );
  assert.throws(() =>
    assertComposePdfReaderUpgradeTransition(baseline, {
      ...candidate,
      migrationManifest: candidate.migrationManifest.slice(1),
    }),
  );
  assert.throws(() =>
    assertComposePdfReaderUpgradeTransition(baseline, {
      ...candidate,
      imageId: baseline.imageId,
    }),
  );
  const args = [
    '--baseline-package',
    '/proof/baseline',
    '--candidate-package',
    '/proof/candidate',
    '--report',
    '/proof/report.json',
    '--transition',
    'schema26-to27',
  ];
  assert.deepEqual(composeBrowserNoteVersions('schema26-to27'), {
    noteRevisionVersion: 3,
    restartedNoteRevisionVersion: 3,
  });
  assert.equal(composeProofArguments(args).transition, 'schema26-to27');
  assert.throws(() => composeProofArguments([...args, '--schema23-seed-package', '/proof/seed']));
});

test('historical Compose images only receive configurations accepted by their shipped reader', async () => {
  const subject = { actorId: 'owned', matterId: 'owned', noGrantActorId: 'owned' };
  const existing = await packagedPdfRecoveryConfiguration('historical');
  const current = await packagedPdfRecoveryConfiguration();
  assert.equal(JSON.parse(existing).extractorVersion, '6.21.4');
  assert.equal(JSON.parse(current).extractorVersion, '7.4.2');
  for (const options of [{ mappedOnly: true }, { legacy: {} }]) {
    const program = await packagedPdfPageEvidenceContainerProgram({ subject, ...options });
    assert.ok(program.includes(JSON.stringify(existing)));
    assert.ok(!program.includes(JSON.stringify(current)));
    const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: program,
      encoding: 'utf8',
    });
    assert.equal(parsed.status, 0, parsed.stderr);
  }
});
