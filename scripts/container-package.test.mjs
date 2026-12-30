import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import {
  CONTAINER_ASSETS,
  containerEnvironment,
  verifyContainerAssets,
} from '../ops/self-host/container/run.mjs';
import { checkReadiness } from '../ops/self-host/container/healthcheck.mjs';
import {
  inventoryFiles,
  RELEASE_ENTRYPOINTS,
  verifyRelease,
} from '../ops/self-host/verify-release.mjs';
import { stageContainer } from './container-package.mjs';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const repository = resolve(import.meta.dirname, '..');

async function fixture(t) {
  const parent = await mkdtemp(join(tmpdir(), 'legal-container-package-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const bundle = join(parent, 'bundle');
  await mkdir(bundle);
  const files = [
    ...Object.values(RELEASE_ENTRYPOINTS),
    'apps/server/dist/infrastructure/postgres/migrate.js',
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
  for (const path of files) {
    await mkdir(dirname(join(bundle, path)), { recursive: true });
    await writeFile(join(bundle, path), 'Owned synthetic staging fixture.\n');
  }
  await symlink('NOTICE', join(bundle, 'runtime-license-alias'));
  const manifest = {
    schemaVersion: 1,
    profile: 'native-linux-x64-manual-v1',
    source: { commit: '1'.repeat(40), workspaceDirty: false, sourceDiffSha256: hash('') },
    runtime: { node: '24.22.1' },
    entrypoints: RELEASE_ENTRYPOINTS,
    migrationManifest: Array.from({ length: 13 }, (_, index) => ({
      version: index + 1,
      sha256: 'a'.repeat(64),
    })),
    files: await inventoryFiles(bundle),
  };
  const bytes = `${JSON.stringify(manifest)}\n`;
  await writeFile(join(bundle, 'release-manifest.json'), bytes);
  await writeFile(join(bundle, 'release-manifest.sha256'), `${hash(bytes)}\n`);
  await verifyRelease({ directory: bundle });
  return { parent, bundle, output: join(parent, 'staged') };
}

test('container staging copies only fixed assets and a verified independent bundle', async (t) => {
  const { bundle, output } = await fixture(t);
  const result = await stageContainer({ bundle, output });
  assert.equal(result.status, 'staged');
  assert.equal(result.source.commit, '1'.repeat(40));
  const metadata = JSON.parse(
    await readFile(join(output, 'context/container-metadata.json'), 'utf8'),
  );
  assert.deepEqual(
    metadata.files.map((item) => item.path),
    CONTAINER_ASSETS,
  );
  assert.deepEqual((await readdir(output)).sort(), ['bundle', 'context']);
  assert.equal(
    await readFile(join(bundle, 'release-manifest.json'), 'utf8'),
    await readFile(join(output, 'bundle/release-manifest.json'), 'utf8'),
  );
  const dockerfile = await readFile(join(output, 'context/Dockerfile'), 'utf8');
  assert.ok(dockerfile.includes(`org.opencontainers.image.revision="${'1'.repeat(40)}"`));
  assert.ok(dockerfile.includes(result.bundleManifestSha256));
  assert.equal(dockerfile.includes('@@'), false);
  for (const item of metadata.files)
    assert.equal(hash(await readFile(join(output, 'context', item.path))), item.sha256);
  // The image-only inventory must be produced by the actual OS build, never forged by staging.
  await assert.rejects(readFile(join(output, 'context/os-inventory.json')), { code: 'ENOENT' });
});

test('container staging refuses tampering, overlapping output and existing owned material', async (t) => {
  const { bundle, parent, output } = await fixture(t);
  await assert.rejects(stageContainer({ bundle, output: join(bundle, 'nested') }), /refused/u);
  await mkdir(output);
  await writeFile(join(output, 'keep'), 'owned');
  await assert.rejects(stageContainer({ bundle, output }), { code: 'EEXIST' });
  assert.equal(await readFile(join(output, 'keep'), 'utf8'), 'owned');
  await writeFile(join(bundle, 'private-extra'), 'synthetic forbidden additional state');
  await assert.rejects(stageContainer({ bundle, output: join(parent, 'other') }), /refused/u);
});

test('container staging refuses a source asset symlink before creating any output', async (t) => {
  const { bundle, parent, output } = await fixture(t);
  const root = join(parent, 'repository');
  await mkdir(join(root, 'ops/self-host'), { recursive: true });
  await cp(join(repository, 'ops/self-host/container'), join(root, 'ops/self-host/container'), {
    recursive: true,
  });
  const asset = join(root, 'ops/self-host/container/healthcheck.mjs');
  await rm(asset);
  await symlink(join(repository, 'ops/self-host/container/healthcheck.mjs'), asset);
  await assert.rejects(stageContainer({ bundle, output, repositoryRoot: root }), /refused/u);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

test('container composition selection preserves scope and refuses native/development fallback', () => {
  for (const command of ['api', 'ingestion', 'parserVerify']) {
    const source = { OWNED: 'retain' };
    assert.deepEqual(containerEnvironment(command, source), {
      OWNED: 'retain',
      LEGAL_RELEASE_PROFILE: 'container-manual-v1',
      LEGAL_PARSER_PROFILE: 'linux-container-bubblewrap-v1',
    });
    assert.deepEqual(source, { OWNED: 'retain' });
    for (const bad of [
      { LEGAL_PARSER_PROFILE: 'linux-bubblewrap-v1' },
      { LEGAL_RELEASE_PROFILE: 'native-manual-v1' },
    ])
      assert.throws(() => containerEnvironment(command, bad), /refused/u);
  }
  for (const command of ['identity', 'migrate', 'preflight'])
    assert.deepEqual(containerEnvironment(command, { OWNED: 'retain' }), { OWNED: 'retain' });
  for (const command of ['candidate', 'assessment', '../main.js', undefined, ''])
    assert.throws(() => containerEnvironment(command, {}), /refused/u);
});

test('container metadata refuses missing, altered and extra context files before selecting runtime', async (t) => {
  const { bundle, output } = await fixture(t);
  await stageContainer({ bundle, output });
  const directory = join(output, 'context');
  await chmod(join(directory, 'healthcheck.mjs'), 0o600);
  await writeFile(join(directory, 'healthcheck.mjs'), '// altered');
  await assert.rejects(
    verifyContainerAssets({ directory, bundleDirectory: bundle, verifyRelease }),
    /refused/u,
  );
});

test('container readiness checks the fixed loopback endpoint and refuses failed status', async (t) => {
  let status = 200;
  const server = createServer((request, response) => {
    assert.equal(request.url, '/readyz');
    response.writeHead(status).end('{"status":"ready"}');
  });
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  t.after(() => new Promise((resolveClose) => server.close(resolveClose)));
  const port = String(server.address().port);
  assert.equal(await checkReadiness(port), true);
  status = 503;
  assert.equal(await checkReadiness(port), false);
  for (const bad of ['0', '65536', '4310/path', 'localhost', '01'])
    assert.equal(await checkReadiness(bad), false);
});

test('operating-system inventory refuses absent, altered and escaping notices and missing pinned components', () => {
  execFileSync(
    '/usr/bin/python3',
    ['-I', '-B', '-m', 'unittest', 'discover', '-s', 'ops/self-host/container', '-p', 'test_*.py'],
    {
      cwd: repository,
      stdio: 'pipe',
    },
  );
});
