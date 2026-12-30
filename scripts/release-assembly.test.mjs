import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { assembleRelease, runtimeImports, verifyRelease } from './release-assembly.mjs';
import {
  RELEASE_ENTRYPOINTS,
  inventoryFiles,
  PDF_INGESTION_MODULE_ROOTS,
  PDF_INGESTION_ASSET_ROOTS,
  verifyPdfIngestionRelease,
} from '../ops/self-host/verify-release.mjs';
import { runRelease } from '../ops/self-host/run.mjs';

async function fixture(t) {
  const parent = await mkdtemp(join(tmpdir(), 'legal-release-unit-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, 'repository');
  async function put(location, contents) {
    await mkdir(dirname(join(root, location)), { recursive: true });
    await writeFile(join(root, location), contents);
  }
  await put(
    'package.json',
    JSON.stringify({
      name: 'owned-fixture',
      type: 'module',
      license: 'Apache-2.0',
      packageManager: 'pnpm@10.20.0',
    }),
  );
  await put('.node-version', `${process.versions.node}\n`);
  await put('apps/server/package.json', JSON.stringify({ name: 'owned-server', type: 'module' }));
  await put(
    'packages/contracts/package.json',
    JSON.stringify({
      name: '@open-legal-workbench/contracts',
      version: '0.0.0',
      license: 'Apache-2.0',
      type: 'module',
      exports: { '.': './dist/index.js', './browser': './dist/browser.js' },
    }),
  );
  await put('packages/contracts/dist/index.js', 'export const value = 1;\n');
  await put('packages/contracts/dist/browser.js', 'export const browser = 1;\n');
  await mkdir(join(root, 'apps/server/node_modules/@open-legal-workbench'), { recursive: true });
  await symlink(
    '../../../../packages/contracts',
    join(root, 'apps/server/node_modules/@open-legal-workbench/contracts'),
  );
  await put(
    'apps/server/dist/application/document-upload-identity.js',
    'export const uploadIdentity = true;',
  );
  await put(
    'apps/server/dist/infrastructure/postgres/document-upload-repository.js',
    "export { uploadIdentity } from '../../application/document-upload-identity.js';",
  );
  await put(
    'apps/server/dist/application/pdf-ingestion-input.js',
    "export const identityMarker='owned-input';\n",
  );
  for (const path of Object.values(RELEASE_ENTRYPOINTS))
    await put(path, 'export const fixture = true;\n');
  await put(
    'apps/server/dist/infrastructure/postgres/pdf-page-evidence-repository.js',
    "export {storageMarker} from './pdf-storage-values.js';\n",
  );
  await put(
    'apps/server/dist/infrastructure/postgres/pdf-storage-values.js',
    "export const storageMarker='owned-storage';\n",
  );

  await put(
    'apps/server/dist/infrastructure/postgres/pdf-ingestion-repository.js',
    "export {ingestionMarker} from './pdf-ingestion-values.js';\n",
  );
  await put(
    'apps/server/dist/infrastructure/postgres/pdf-ingestion-values.js',
    "export const ingestionMarker='owned-ingestion';\n",
  );
  await put(
    'apps/server/dist/infrastructure/documents/pdf-capability.js',
    "export {nativeMarker} from './pdf-native-values.js';\n",
  );
  await put(
    'apps/server/dist/infrastructure/documents/pdf-native-values.js',
    "export const nativeMarker='owned-native';\n",
  );
  for (const path of PDF_INGESTION_ASSET_ROOTS)
    await put(path, 'Owned synthetic asset inventory only: ' + path + '\n');

  await put(
    'apps/server/dist/main.js',
    "import '@open-legal-workbench/contracts';\nimport 'owned-runtime';\nexport const fixture = true;\n",
  );
  await put(
    'apps/server/node_modules/owned-runtime/package.json',
    JSON.stringify({
      name: 'owned-runtime',
      version: '1.0.0',
      license: 'MIT',
      main: 'index.cjs',
      optionalDependencies: { 'absent-optional': '1.0.0' },
    }),
  );
  await put('apps/server/node_modules/owned-runtime/index.cjs', 'module.exports = 1;\n');
  await put('apps/server/node_modules/owned-runtime/LICENSE', 'Owned synthetic licence fixture.\n');
  await put(
    'apps/server/node_modules/owned-runtime/test/private-fixture.js',
    'Synthetic omitted dependency test material.\n',
  );
  await put('apps/server/node_modules/owned-runtime/test.js', 'Synthetic omitted test.\n');
  await put(
    'apps/server/node_modules/owned-runtime/index.test-d.ts',
    'Synthetic omitted type test.\n',
  );
  const migrationManifest = Array.from({ length: 27 }, (_, index) => ({
    version: index + 1,
    name: `owned-${index + 1}`,
    sha256: 'a'.repeat(64),
  }));
  await put(
    'apps/server/dist/infrastructure/postgres/migrate.js',
    `export const MIGRATION_MANIFEST = ${JSON.stringify(migrationManifest)};\n`,
  );
  await put(
    'apps/server/dist/commands/migrate.js',
    "export { MIGRATION_MANIFEST } from '../infrastructure/postgres/migrate.js';\n",
  );
  for (const path of [
    'services/documents/extract.py',
    'services/documents/inspect_binding.py',
    'services/documents/isolated_bootstrap.py',
  ])
    await put(path, '# Owned synthetic runtime fixture.\n');
  for (const path of ['LICENSE', 'NOTICE', 'pnpm-lock.yaml', 'patches/openid-client@6.8.8.patch'])
    await put(path, 'Owned synthetic release material.\n');
  for (const path of [
    'ops/self-host/verify-release.mjs',
    'ops/self-host/run.mjs',
    'ops/self-host/bundle.md',
  ])
    await put(path, await readFile(resolve(import.meta.dirname, '..', path)));
  await put('apps/web/dist/index.html', '<!doctype html><title>Owned synthetic fixture</title>\n');
  await put('apps/web/dist/assets/index.js.map', '{"synthetic":"omitted source map"}\n');
  await put('apps/web/dist/THIRD_PARTY_NOTICES.txt', 'Owned browser notice fixture.\n');
  await put('.local/not-for-release', 'Synthetic excluded state.\n');
  await put('experiments/model-review/private-case.json', '{"synthetic":true}\n');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', '.']);
  execFileSync('git', [
    '-C',
    root,
    '-c',
    'user.name=Owned fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'Owned synthetic fixture',
  ]);
  return { parent, root, put, output: join(parent, 'release') };
}

test('assembly copies executable closure, notices and internal dependency links deterministically', async (t) => {
  const { root, parent, output } = await fixture(t);
  const first = await assembleRelease({ output, repositoryRoot: root });
  const second = await assembleRelease({ output: join(parent, 'second'), repositoryRoot: root });
  assert.deepEqual(first, second);
  assert.equal(first.source.workspaceDirty, false);
  assert.equal(first.migrationManifest.length, 27);
  assert.ok(
    first.files.some(
      (entry) => entry.path === 'apps/server/dist/application/document-upload-identity.js',
    ),
  );
  assert.ok(
    first.files.some(
      (entry) =>
        entry.path === 'apps/server/dist/infrastructure/postgres/document-upload-repository.js',
    ),
  );
  assert.equal(first.packages.length, 2);
  assert.deepEqual(first.omittedOptionalDependencies, [
    { consumer: 'owned-runtime@1.0.0', name: 'absent-optional' },
  ]);
  assert.ok(first.files.some((entry) => entry.path === 'packages/contracts/dist/index.js'));
  assert.ok(first.files.some((entry) => entry.type === 'symlink'));
  assert.equal(
    first.files.some((entry) => /\.test[-.]|\/test[-.]/u.test(entry.path)),
    false,
  );
  assert.equal(
    first.files.some((entry) =>
      /(?:private-case|not-for-release|private-fixture)/u.test(entry.path),
    ),
    false,
  );
  execFileSync(process.execPath, [join(output, 'apps/server/dist/main.js')]);
  execFileSync(process.execPath, [join(output, 'ops/self-host/verify-release.mjs'), output]);
  assert.deepEqual(await verifyRelease({ directory: output }), first);
});

test('assembly refuses existing output and does not overwrite its material', async (t) => {
  const { root, output } = await fixture(t);
  await mkdir(output);
  await writeFile(join(output, 'owned'), 'retain');
  await assert.rejects(assembleRelease({ output, repositoryRoot: root }), /refused/u);
  assert.equal(await readFile(join(output, 'owned'), 'utf8'), 'retain');
});

test('owned runtime refuses development imports, computed imports and outside source symlinks', async (t) => {
  for (const source of [
    "import './development/setup.js';\n",
    'import(process.env.PRIVATE_PATH);\n',
    "export * from '/outside.js';\n",
  ]) {
    const { root, output, put } = await fixture(t);
    await put('apps/server/dist/main.js', source);
    await assert.rejects(assembleRelease({ output, repositoryRoot: root }), /refused/u);
  }
  const { root, output, parent } = await fixture(t);
  await writeFile(join(parent, 'outside.py'), '# Synthetic private outside marker.');
  await rm(join(root, 'services/documents/extract.py'));
  await symlink(join(parent, 'outside.py'), join(root, 'services/documents/extract.py'));
  await assert.rejects(assembleRelease({ output, repositoryRoot: root }), /refused/u);
});

test('installed optional dependencies with unapproved rights fail closed', async (t) => {
  const { root, output, put } = await fixture(t);
  await put(
    'apps/server/node_modules/owned-runtime/node_modules/absent-optional/package.json',
    JSON.stringify({ name: 'absent-optional', version: '1.0.0', license: 'Unreviewed-terms' }),
  );
  await assert.rejects(assembleRelease({ output, repositoryRoot: root }), /refused/u);
});

test('a recognised README notice package refuses changed, unreviewed licence bytes', async (t) => {
  const { root, output, put } = await fixture(t);
  await put('apps/server/dist/main.js', "import 'pgpass';\n");
  await put(
    'apps/server/node_modules/pgpass/package.json',
    JSON.stringify({ name: 'pgpass', version: '1.0.5', license: 'MIT', main: 'index.cjs' }),
  );
  await put(
    'apps/server/node_modules/pgpass/README.md',
    'Synthetic unreviewed replacement for required upstream notice.\n',
  );
  await put('apps/server/node_modules/pgpass/index.cjs', 'module.exports = 1;\n');
  await assert.rejects(assembleRelease({ output, repositoryRoot: root }), /refused/u);
});

test('self-consistent empty or incomplete inventory cannot satisfy the release profile', async (t) => {
  for (const empty of [true, false]) {
    const { root, output } = await fixture(t);
    const manifest = await assembleRelease({ output, repositoryRoot: root });
    if (empty) {
      await rm(output, { recursive: true });
      await mkdir(output);
      manifest.files = [];
    } else {
      await rm(join(output, RELEASE_ENTRYPOINTS.preflight));
      manifest.files = manifest.files.filter(
        (entry) => entry.path !== RELEASE_ENTRYPOINTS.preflight,
      );
      for (const name of ['release-manifest.json', 'release-manifest.sha256'])
        await chmod(join(output, name), 0o600);
    }
    const bytes = `${JSON.stringify(manifest, null, 2)}\n`;
    await writeFile(join(output, 'release-manifest.json'), bytes);
    await writeFile(
      join(output, 'release-manifest.sha256'),
      `${createHash('sha256').update(bytes).digest('hex')}\n`,
    );
    await assert.rejects(verifyRelease({ directory: output }), /refused/u);
  }
});

test('inactive storage owner and its dependency are importable from the assembled schema25 artifact', async (t) => {
  const { root, output } = await fixture(t);
  const manifest = await assembleRelease({ output, repositoryRoot: root });
  assert.deepEqual(manifest.entrypoints, RELEASE_ENTRYPOINTS);
  const storage = await import(
    pathToFileURL(
      join(output, 'apps/server/dist/infrastructure/postgres/pdf-page-evidence-repository.js'),
    ).href
  );
  assert.equal(storage.storageMarker, 'owned-storage');
  const input = await import(
    pathToFileURL(join(output, 'apps/server/dist/application/pdf-ingestion-input.js')).href
  );
  assert.equal(input.identityMarker, 'owned-input');

  assert.ok(
    manifest.files.some(
      (file) => file.path === 'apps/server/dist/infrastructure/postgres/pdf-storage-values.js',
    ),
  );
});

test('schema24 and25 refuse a self-consistent inventory missing their storage owner without extending older profile requirements', async (t) => {
  const { root, output } = await fixture(t);
  const manifest = await assembleRelease({ output, repositoryRoot: root });
  await rm(
    join(output, 'apps/server/dist/infrastructure/postgres/pdf-page-evidence-repository.js'),
    { force: true },
  );
  await rm(join(output, 'apps/server/dist/infrastructure/postgres/pdf-storage-values.js'), {
    force: true,
  });
  async function save() {
    manifest.files = await inventoryFiles(output);
    const bytes = JSON.stringify(manifest, null, 2) + '\n';
    for (const name of ['release-manifest.json', 'release-manifest.sha256'])
      await chmod(join(output, name), 0o600);
    await writeFile(join(output, 'release-manifest.json'), bytes);
    await writeFile(
      join(output, 'release-manifest.sha256'),
      createHash('sha256').update(bytes).digest('hex') + '\n',
    );
  }
  await save();
  await assert.rejects(verifyRelease({ directory: output }), /refused/u);
  // Both profiles retain the storage-owner requirement. Neither may be relabelled to omit it.
  manifest.migrationManifest = manifest.migrationManifest.slice(0, 24);
  await save();
  await assert.rejects(verifyRelease({ directory: output }), /refused/u);
  // Synthetic verifier-only old profile; genuine historical execution is tested by native recovery.
  manifest.migrationManifest = manifest.migrationManifest.slice(0, 23);
  await save();
  assert.equal((await verifyRelease({ directory: output })).migrationManifest.length, 23);
});

test('schema25 requires its input identity owner while schema24 retains its prior closure', async (t) => {
  const { root, output } = await fixture(t);
  const manifest = await assembleRelease({ output, repositoryRoot: root });
  await rm(join(output, 'apps/server/dist/application/pdf-ingestion-input.js'));
  async function save() {
    manifest.files = await inventoryFiles(output);
    const bytes = JSON.stringify(manifest, null, 2) + '\n';
    for (const name of ['release-manifest.json', 'release-manifest.sha256'])
      await chmod(join(output, name), 0o600);
    await writeFile(join(output, 'release-manifest.json'), bytes);
    await writeFile(
      join(output, 'release-manifest.sha256'),
      createHash('sha256').update(bytes).digest('hex') + '\n',
    );
  }
  await save();
  await assert.rejects(verifyRelease({ directory: output }), /refused/u);
  manifest.migrationManifest = manifest.migrationManifest.slice(0, 24);
  await save();
  assert.equal((await verifyRelease({ directory: output })).migrationManifest.length, 24);
});

test('launcher runs only an allowlisted exact-runtime composition after inventory verification', async (t) => {
  const { root, output } = await fixture(t);
  await assembleRelease({ output, repositoryRoot: root });
  assert.equal(await runRelease({ directory: output, command: 'preflight' }), 0);
  await assert.rejects(runRelease({ directory: output, command: 'candidate' }), /refused/u);
  await writeFile(join(output, 'unexpected'), 'Synthetic extra artifact.\n');
  await assert.rejects(runRelease({ directory: output, command: 'preflight' }), /refused/u);
});

test('runtime import parsing handles reexports and rejects every runtime loader call', () => {
  assert.deepEqual(runtimeImports("import 'node:fs'; export * from './owned.js';"), [
    'node:fs',
    './owned.js',
  ]);
  for (const source of ["import('./owned.js')", "require('owned')", 'import('])
    assert.throws(() => runtimeImports(source), /refused/u);
});

test('verification detects changed and extra files, manifest tampering and escaping links', async (t) => {
  for (const change of ['modified', 'extra', 'manifest', 'escape', 'entrypoint']) {
    const { root, output, parent } = await fixture(t);
    await assembleRelease({ output, repositoryRoot: root });
    if (change === 'modified') {
      const path = join(output, 'apps/web/dist/index.html');
      await chmod(path, 0o600);
      await writeFile(path, 'changed');
    } else if (change === 'extra') await writeFile(join(output, 'extra'), 'unexpected');
    else if (change === 'manifest') {
      await chmod(join(output, 'release-manifest.json'), 0o600);
      await writeFile(join(output, 'release-manifest.json'), '{}');
    } else if (change === 'escape') {
      await writeFile(join(parent, 'outside'), 'synthetic outside');
      await symlink('../outside', join(output, 'escape'));
    } else {
      const path = join(output, 'release-manifest.json');
      const manifest = JSON.parse(await readFile(path, 'utf8'));
      manifest.entrypoints.api = '../outside.js';
      const bytes = `${JSON.stringify(manifest, null, 2)}\n`;
      for (const name of ['release-manifest.json', 'release-manifest.sha256'])
        await chmod(join(output, name), 0o600);
      await writeFile(path, bytes);
      await writeFile(
        join(output, 'release-manifest.sha256'),
        `${createHash('sha256').update(bytes).digest('hex')}\n`,
      );
    }
    await assert.rejects(verifyRelease({ directory: output }));
  }
});

test('current assembly includes inactive PDF owners/assets and static transitive leaves without activating entrypoints', async (t) => {
  const { root, output } = await fixture(t);
  const manifest = await assembleRelease({ output, repositoryRoot: root });
  assert.deepEqual(manifest.entrypoints, RELEASE_ENTRYPOINTS);
  for (const path of [
    ...PDF_INGESTION_MODULE_ROOTS,
    ...PDF_INGESTION_ASSET_ROOTS,
    'apps/server/dist/infrastructure/postgres/pdf-ingestion-values.js',
    'apps/server/dist/infrastructure/documents/pdf-native-values.js',
  ])
    assert.ok(manifest.files.some((file) => file.path === path && file.type === 'file'));
  await verifyPdfIngestionRelease({ directory: output });
  await rm(root, { recursive: true, force: true });
  const store = await import(pathToFileURL(join(output, PDF_INGESTION_MODULE_ROOTS[0])).href);
  const native = await import(pathToFileURL(join(output, PDF_INGESTION_MODULE_ROOTS[1])).href);
  assert.equal(store.ingestionMarker, 'owned-ingestion');
  assert.equal(native.nativeMarker, 'owned-native');
});
test('synthetic earlier schema25 minimum remains ordinary-valid while explicit PDF inventory refuses missing owners/assets', async (t) => {
  const { root, output } = await fixture(t);
  const current = await assembleRelease({ output, repositoryRoot: root });
  const manifest = { ...current, migrationManifest: current.migrationManifest.slice(0, 25) };
  for (const path of [
    ...PDF_INGESTION_MODULE_ROOTS,
    ...PDF_INGESTION_ASSET_ROOTS,
    'apps/server/dist/infrastructure/postgres/document-upload-repository.js',
    'apps/server/dist/application/document-upload-identity.js',
  ])
    await rm(join(output, path));
  manifest.files = await inventoryFiles(output);
  const bytes = JSON.stringify(manifest, null, 2) + '\n';
  for (const name of ['release-manifest.json', 'release-manifest.sha256'])
    await chmod(join(output, name), 0o600);
  await writeFile(join(output, 'release-manifest.json'), bytes);
  await writeFile(
    join(output, 'release-manifest.sha256'),
    createHash('sha256').update(bytes).digest('hex') + '\n',
  );
  assert.equal((await verifyRelease({ directory: output })).migrationManifest.length, 25);
  await assert.rejects(verifyPdfIngestionRelease({ directory: output }), /PDF owner inventory/);
});
test('missing inactive PDF transitive input prevents a successful current assembly', async (t) => {
  const { root, output } = await fixture(t);
  await rm(join(root, 'apps/server/dist/infrastructure/documents/pdf-native-values.js'));
  await assert.rejects(assembleRelease({ output, repositoryRoot: root }));
});
test('tampering with a copied transitive PDF leaf refuses ordinary and explicit PDF inventories', async (t) => {
  const { root, output } = await fixture(t);
  await assembleRelease({ output, repositoryRoot: root });
  await rm(join(output, 'apps/server/dist/infrastructure/postgres/pdf-ingestion-values.js'));
  await assert.rejects(verifyRelease({ directory: output }), /refused/);
  await assert.rejects(verifyPdfIngestionRelease({ directory: output }), /refused/);
});

test('explicit PDF inventory requires canonical readonly owned modes even when ordinary legacy inventory is self-consistent', async (t) => {
  const { root, output } = await fixture(t);
  const manifest = await assembleRelease({ output, repositoryRoot: root });
  await chmod(join(output, PDF_INGESTION_ASSET_ROOTS[0]), 0o644);
  manifest.files = await inventoryFiles(output);
  const bytes = JSON.stringify(manifest, null, 2) + '\n';
  for (const name of ['release-manifest.json', 'release-manifest.sha256'])
    await chmod(join(output, name), 0o600);
  await writeFile(join(output, 'release-manifest.json'), bytes);
  await writeFile(
    join(output, 'release-manifest.sha256'),
    createHash('sha256').update(bytes).digest('hex') + '\n',
  );
  await verifyRelease({ directory: output });
  await assert.rejects(verifyPdfIngestionRelease({ directory: output }), /PDF owner inventory/);
});
