import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { CONTAINER_ASSETS } from '../ops/self-host/container/run.mjs';
import { inventoryFiles, RELEASE_ENTRYPOINTS } from '../ops/self-host/verify-release.mjs';
import { assembleComposePackage, COMPOSE_ASSETS } from './compose-package.mjs';
import { recordContainerTransfer } from './container-transfer.mjs';

const repository = resolve(import.meta.dirname, '..');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const git = (directory, ...args) =>
  execFileSync('git', ['-C', directory, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const commit = (directory) => {
  git(directory, 'add', '.');
  git(directory, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Synthetic package source fixture');
  return git(directory, 'rev-parse', 'HEAD');
};

async function fixture(t) {
  const parent = await mkdtemp(join(tmpdir(), 'legal-compose-build-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, 'repository');
  await mkdir(root);
  for (const source of new Set([
    ...Object.values(COMPOSE_ASSETS),
    ...CONTAINER_ASSETS.map((path) => `ops/self-host/container/${path}`),
  ])) {
    const location = join(root, source);
    await mkdir(dirname(location), { recursive: true });
    try {
      await cp(join(repository, source), location, { errorOnExist: true, force: false });
    } catch (error) {
      if (
        error.code !== 'ENOENT' ||
        !['ops/self-host/compose/admin.py', 'ops/self-host/compose/README.md'].includes(source)
      )
        throw error;
      await writeFile(location, 'Synthetic administrator package source fixture.\n');
    }
  }
  git(root, 'init', '-q');
  git(root, 'config', 'user.name', 'Synthetic package fixture');
  git(root, 'config', 'user.email', 'synthetic@example.invalid');
  const bundle = join(parent, 'native');
  await mkdir(bundle);
  const paths = [
    ...Object.values(RELEASE_ENTRYPOINTS),
    'apps/server/dist/infrastructure/postgres/migrate.js',
    'apps/server/dist/infrastructure/postgres/pdf-page-evidence-repository.js',
    'apps/server/dist/application/pdf-ingestion-input.js',
    'apps/server/dist/infrastructure/postgres/document-upload-repository.js',
    'apps/server/dist/application/document-upload-identity.js',
    'apps/server/package.json',
    'packages/contracts/package.json',
    'packages/contracts/dist/index.js',
    'packages/contracts/dist/browser.js',
    'services/documents/extract.py',
    'services/documents/inspect_binding.py',
    'services/documents/isolated_bootstrap.py',
    'apps/web/dist/index.html',
    'apps/web/dist/THIRD_PARTY_NOTICES.txt',
    'ops/self-host/run.mjs',
    'ops/self-host/verify-release.mjs',
    'ops/self-host/bundle.md',
    'package.json',
    '.node-version',
    'pnpm-lock.yaml',
    'patches/openid-client@6.8.8.patch',
    'LICENSE',
    'NOTICE',
  ];
  for (const path of paths) {
    await mkdir(dirname(join(bundle, path)), { recursive: true });
    await writeFile(join(bundle, path), 'Synthetic owned runtime.\n');
  }
  const migrations = Array.from({ length: 27 }, (_, index) => ({
    version: index + 1,
    name: 'owned-migration',
    sha256: 'a'.repeat(64),
  }));
  await writeFile(join(root, 'package.json'), '{"type":"module"}\n');
  await mkdir(join(root, 'apps/server/dist/infrastructure/postgres'), { recursive: true });
  await writeFile(
    join(root, 'apps/server/dist/infrastructure/postgres/migrate.js'),
    `export const MIGRATION_MANIFEST = ${JSON.stringify(migrations)};\n`,
  );
  const sourceCommit = commit(root);
  const manifest = {
    schemaVersion: 1,
    profile: 'native-linux-x64-manual-v1',
    source: { commit: sourceCommit, workspaceDirty: false, sourceDiffSha256: hash('') },
    runtime: { node: '24.22.1' },
    entrypoints: RELEASE_ENTRYPOINTS,
    migrationManifest: migrations,
    files: await inventoryFiles(bundle),
  };
  const saveManifest = async () => {
    const bytes = `${JSON.stringify(manifest)}\n`;
    await writeFile(join(bundle, 'release-manifest.json'), bytes);
    await writeFile(join(bundle, 'release-manifest.sha256'), `${hash(bytes)}\n`);
  };
  await saveManifest();
  const transfer = join(parent, 'transfer');
  await mkdir(transfer);
  await writeFile(join(transfer, 'image.tar'), Buffer.from([0, 1, 0xff, 0xfe, 0x80]));
  await recordContainerTransfer({
    directory: transfer,
    sourceCommit,
    imageId: `sha256:${'b'.repeat(64)}`,
  });
  return {
    parent,
    root,
    bundle,
    transfer,
    sourceCommit,
    manifest,
    saveManifest,
    output: join(parent, 'package'),
  };
}

test('administrator package ships only fixed verified assets and binary image, usable without host Node', async (t) => {
  const f = await fixture(t);
  const result = await assembleComposePackage({ ...f, repositoryRoot: f.root });
  assert.equal(result.status, 'assembled');
  assert.equal(result.sourceCommit, f.sourceCommit);
  assert.equal(result.packageSourceCommit, f.sourceCommit);
  const guide = await readFile(join(f.output, 'README.md'), 'utf8');
  assert.ok(guide.includes('docs/decisions/0050-compose-administration.md'));
  assert.ok(guide.includes(f.sourceCommit));
  assert.ok(!guide.includes('github.com/'));
  assert.deepEqual(
    await readFile(join(f.output, 'image.tar')),
    await readFile(join(f.transfer, 'image.tar')),
  );
  const report = JSON.parse(
    execFileSync(
      'python3',
      [
        '-B',
        '-c',
        'import json,sys; sys.path.insert(0,sys.argv[1]); from package import verify_package; print(json.dumps(verify_package(sys.argv[1])))',
        f.output,
      ],
      { encoding: 'utf8' },
    ),
  );
  assert.equal(report.imageId, `sha256:${'b'.repeat(64)}`);
  assert.deepEqual(report.migrationManifest, f.manifest.migrationManifest);
  assert.equal(
    report.files.some((item) => /node_modules|apps\/|\.env|fixture/u.test(item.path)),
    false,
  );
});

test('current administrator adapter can bind a previous same-policy image with both source identities', async (t) => {
  const f = await fixture(t);
  await writeFile(
    join(f.root, 'ops/self-host/compose/admin.py'),
    '# Current adapter wrapping previous runtime.\n',
  );
  const packageSourceCommit = commit(f.root);
  assert.notEqual(packageSourceCommit, f.sourceCommit);
  const result = await assembleComposePackage({ ...f, repositoryRoot: f.root });
  assert.equal(result.sourceCommit, f.sourceCommit);
  assert.equal(result.packageSourceCommit, packageSourceCommit);
});

test('historical schema13 image requires the complete unchanged prefix of the current ledger', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 13);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 13);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[12].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema14 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 14);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 14);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[13].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema15 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 15);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 15);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[14].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema16 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 16);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 16);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[15].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema17 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 17);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 17);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[16].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema18 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 18);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 18);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[17].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema19 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 19);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 19);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[18].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema20 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 20);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 20);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[19].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema21 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 21);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 21);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[20].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema22 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 22);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 22);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[21].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema23 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 23);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 23);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[22].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('historical schema24 image keeps exact ledger identity when wrapped by current tools', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, 24);
  await f.saveManifest();
  await assembleComposePackage({ ...f, repositoryRoot: f.root });
  const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
  assert.equal(shipped.schemaVersionExpected, 24);
  assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
  await rm(f.output, { recursive: true });
  f.manifest.migrationManifest[23].sha256 = 'f'.repeat(64);
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

for (const schema of [25, 26]) {
  test(`historical schema${schema} image retains its exact ledger under current tools`, async (t) => {
    const f = await fixture(t);
    f.manifest.migrationManifest = f.manifest.migrationManifest.slice(0, schema);
    await f.saveManifest();
    await assembleComposePackage({ ...f, repositoryRoot: f.root });
    const shipped = JSON.parse(await readFile(join(f.output, 'release-manifest.json'), 'utf8'));
    assert.equal(shipped.schemaVersionExpected, schema);
    assert.deepEqual(shipped.migrationManifest, f.manifest.migrationManifest);
    await rm(f.output, { recursive: true });
    f.manifest.migrationManifest[schema - 1].sha256 = 'f'.repeat(64);
    await f.saveManifest();
    await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
    await assert.rejects(readFile(f.output), { code: 'ENOENT' });
  });
}

test('unrecognized schema28 is refused before administrator output', async (t) => {
  const f = await fixture(t);
  f.manifest.migrationManifest.push({
    version: 28,
    name: 'unsupported-profile',
    sha256: 'a'.repeat(64),
  });
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('older runtime is refused when current container assets no longer exactly match its Git source', async (t) => {
  const f = await fixture(t);
  await writeFile(
    join(f.root, 'ops/self-host/container/security/seccomp.json'),
    '{"changed":true}\n',
  );
  commit(f.root);
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('dirty administrator source, dirty native source and changed archive are refused before output', async (t) => {
  const f = await fixture(t);
  await writeFile(join(f.root, 'private-untracked'), 'Synthetic forbidden unstaged state.');
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await rm(join(f.root, 'private-untracked'));
  f.manifest.source.workspaceDirty = true;
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  f.manifest.source.workspaceDirty = false;
  await f.saveManifest();
  await writeFile(join(f.transfer, 'image.tar'), 'Changed archive');
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('package assembly refuses existing destinations, source symlinks and lost migration names', async (t) => {
  const f = await fixture(t);
  await mkdir(f.output);
  await writeFile(join(f.output, 'keep'), 'Retain existing material.');
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), {
    code: 'EEXIST',
  });
  assert.equal(await readFile(join(f.output, 'keep'), 'utf8'), 'Retain existing material.');
  await rm(f.output, { recursive: true });
  delete f.manifest.migrationManifest[0].name;
  await f.saveManifest();
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
  f.manifest.migrationManifest[0].name = 'owned-migration';
  await f.saveManifest();
  const tool = join(f.root, 'ops/self-host/compose/package.py');
  await rm(tool);
  await symlink(join(repository, 'ops/self-host/compose/package.py'), tool);
  commit(f.root);
  await assert.rejects(assembleComposePackage({ ...f, repositoryRoot: f.root }), /refused/u);
});

test('administrator package Python refusal and service-boundary suite runs without optional packages', () => {
  const result = execFileSync(
    'python3',
    ['-B', '-m', 'unittest', 'discover', '-s', 'ops/self-host/compose', '-p', 'test_package.py'],
    {
      cwd: repository,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    },
  );
  assert.equal(result, '');
});
