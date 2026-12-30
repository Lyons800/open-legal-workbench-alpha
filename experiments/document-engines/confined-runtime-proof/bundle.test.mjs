// These are staging/prerequisite refusals, not claims that an untrusted payload ran and was denied.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBundle, verifyBundle } from './bundle.mjs';
import { ConfinedRuntimeError, runConfined } from './linux.mjs';
import { sha256 } from './protocol.mjs';
import { buildCandidateBundle } from '../confined-candidate-proof/bundle.mjs';

let directory;
let bundle;
let candidateBundle;
before(async () => {
  const output = new URL('../../../.artifacts/docx-confined-runtime-proof/', import.meta.url);
  await mkdir(output, { recursive: true });
  directory = await mkdtemp(fileURLToPath(new URL('staging-test-', output)));
  bundle = await buildBundle({ outputDirectory: join(directory, 'bundle') });
  candidateBundle = await buildCandidateBundle({
    outputDirectory: join(directory, 'candidate-bundle'),
  });
});
after(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

test('complete staging pins all 227 engine payloads, the Node binary and fixed host/helper assets', async () => {
  const observed = await verifyBundle(bundle.bundleDirectory);
  assert.equal(observed.manifestSha256, bundle.manifestSha256);
  assert.equal(observed.manifest.entries.length, 241);
  assert.equal(observed.manifest.schemaVersion, 1);
  assert.equal(Object.hasOwn(observed.manifest, 'capability'), false);
  assert.equal(
    observed.manifest.entries.filter((entry) => entry.path.startsWith('runtime/')).length,
    227,
  );
  assert.equal(observed.manifest.node.version, process.version);
  assert.equal(observed.manifest.node.sha256, sha256(await readFile(process.execPath)));
  for (const path of ['node/bin/node', 'bootstrap', 'lib64/ld-linux-x86-64.so.2'])
    assert.equal((await stat(join(bundle.bundleDirectory, path))).mode & 0o777, 0o555);
});

test('candidate staging explicitly adds exactly five fixed assets without changing the engine profile', async () => {
  const observed = await verifyBundle(candidateBundle.bundleDirectory);
  assert.equal(observed.manifest.schemaVersion, 2);
  assert.equal(observed.manifest.capability, 'literal-candidate-v1');
  assert.equal(observed.manifest.entries.length, 246);
  assert.equal(observed.manifest.profileId, bundle.manifest.profileId);
  assert.deepEqual(observed.engineIdentity, bundle.engineIdentity);
  const originals = new Map(bundle.manifest.entries.map((entry) => [entry.path, entry.sha256]));
  for (const entry of observed.manifest.entries.filter((entry) => originals.has(entry.path)))
    assert.equal(entry.sha256, originals.get(entry.path));
  assert.deepEqual(
    observed.manifest.entries
      .filter((entry) => !originals.has(entry.path))
      .map((entry) => entry.path)
      .sort(),
    [
      'candidate.mjs',
      'candidate-protocol.mjs',
      'literal-engine.mjs',
      'live-session-proof/bindings.mjs',
      'live-session-proof/controls.mjs',
    ].sort(),
  );
  await assert.rejects(
    buildBundle({ outputDirectory: join(directory, 'unsupported'), capability: 'arbitrary-code' }),
    /confined_bundle_invalid/,
  );
});

test('candidate helper replacement cannot be authorized by a self-consistent rewritten inventory', async () => {
  const manifestPath = join(candidateBundle.bundleDirectory, 'manifest.json');
  const originalManifest = await readFile(manifestPath);
  for (const asset of [
    'candidate.mjs',
    'candidate-protocol.mjs',
    'literal-engine.mjs',
    'live-session-proof/bindings.mjs',
    'live-session-proof/controls.mjs',
  ]) {
    const path = join(candidateBundle.bundleDirectory, asset);
    const original = await readFile(path);
    try {
      await unlink(path);
      await assert.rejects(
        verifyBundle(candidateBundle.bundleDirectory),
        /confined_bundle_invalid/,
      );
      const modified = JSON.parse(originalManifest);
      const changed = Buffer.from('/* Owned altered candidate helper */');
      await writeFile(path, changed, { mode: 0o444 });
      modified.entries.find((entry) => entry.path === asset).sha256 = sha256(changed);
      await chmod(manifestPath, 0o600);
      await writeFile(manifestPath, JSON.stringify(modified) + '\n');
      await chmod(manifestPath, 0o444);
      await assert.rejects(
        verifyBundle(candidateBundle.bundleDirectory),
        /confined_bundle_invalid/,
      );
    } finally {
      await chmod(path, 0o600);
      await writeFile(path, original);
      await chmod(path, 0o444);
      await chmod(manifestPath, 0o600);
      await writeFile(manifestPath, originalManifest);
      await chmod(manifestPath, 0o444);
    }
  }
  const unlisted = join(candidateBundle.bundleDirectory, 'candidate-extra.mjs');
  try {
    await writeFile(unlisted, '/* Owned unlisted candidate helper */', { mode: 0o444 });
    await assert.rejects(verifyBundle(candidateBundle.bundleDirectory), /confined_bundle_invalid/);
  } finally {
    await unlink(unlisted);
  }
  assert.equal(
    (await verifyBundle(candidateBundle.bundleDirectory)).manifestSha256,
    candidateBundle.manifestSha256,
  );
});

test(
  'candidate and read-only programs refuse a bundle for the other capability before job creation',
  { timeout: 30_000 },
  async () => {
    for (const [staged, program] of [
      [bundle, 'candidate'],
      [candidateBundle, 'project'],
      [candidateBundle, 'probe'],
    ])
      await assert.rejects(
        runConfined({
          bundleDirectory: staged.bundleDirectory,
          manifestSha256: staged.manifestSha256,
          program,
          input: Buffer.from('{}\n'),
        }),
        (error) => {
          assert.ok(error instanceof ConfinedRuntimeError);
          assert.equal(error.resourceObservation, undefined, 'Refused before payload/job creation');
          return true;
        },
      );
  },
);

test('an unlisted asset, missing declaration file, changed script and symlink cannot become a verified bundle', async () => {
  const extra = join(bundle.bundleDirectory, 'runtime/owned-unlisted');
  await writeFile(extra, 'Owned unexpected payload', { mode: 0o400 });
  try {
    await assert.rejects(verifyBundle(bundle.bundleDirectory), /confined_bundle_invalid/);
  } finally {
    await unlink(extra);
  }
  const asset = bundle.manifest.entries.find(
    (entry) => entry.path.startsWith('runtime/') && entry.path.endsWith('.d.ts'),
  );
  assert.ok(asset);
  const path = join(bundle.bundleDirectory, asset.path);
  const original = await readFile(path);
  try {
    await unlink(path);
    await assert.rejects(verifyBundle(bundle.bundleDirectory), /confined_bundle_invalid/);
    await symlink('/etc/hostname', path);
    await assert.rejects(verifyBundle(bundle.bundleDirectory), /confined_bundle_invalid/);
  } finally {
    await rm(path, { force: true });
    await writeFile(path, original, { mode: 0o444 });
  }
  const script = join(bundle.bundleDirectory, 'project.mjs');
  const bytes = await readFile(script);
  try {
    await chmod(script, 0o600);
    await writeFile(script, '/* Owned tampered script */');
    await chmod(script, 0o444);
    await assert.rejects(verifyBundle(bundle.bundleDirectory), /confined_bundle_invalid/);
  } finally {
    await chmod(script, 0o600);
    await writeFile(script, bytes);
    await chmod(script, 0o444);
  }
  assert.equal((await verifyBundle(bundle.bundleDirectory)).manifestSha256, bundle.manifestSha256);
});

test(
  'a self-consistent rewritten manifest cannot override the owner-pinned staging identity',
  { timeout: 30_000 },
  async () => {
    const path = join(bundle.bundleDirectory, 'manifest.json');
    const original = await readFile(path);
    const modified = JSON.parse(original);
    modified.build.compiler = 'Owned changed declaration';
    await chmod(path, 0o600);
    await writeFile(path, JSON.stringify(modified) + '\n');
    await chmod(path, 0o444);
    try {
      await assert.rejects(
        runConfined({
          bundleDirectory: bundle.bundleDirectory,
          manifestSha256: bundle.manifestSha256,
          program: 'project',
          input: Buffer.from('{}\n'),
        }),
        (error) => {
          assert.ok(error instanceof ConfinedRuntimeError);
          assert.equal(error.message, 'DOCX_RUNTIME_UNAVAILABLE');
          assert.equal(error.resourceObservation, undefined, 'Refused before payload/job creation');
          return true;
        },
      );
    } finally {
      await chmod(path, 0o600);
      await writeFile(path, original);
      await chmod(path, 0o444);
    }
  },
);

test('missing staging pin and caller-selected commands or descriptors refuse without a fallback', async () => {
  for (const options of [
    { program: 'project', manifestSha256: undefined },
    { program: '/bin/sh', manifestSha256: bundle.manifestSha256 },
    {
      program: 'project',
      manifestSha256: bundle.manifestSha256,
      inheritedDescriptors: [{ kind: 'file', descriptor: 31 }],
    },
  ])
    await assert.rejects(
      runConfined({
        bundleDirectory: bundle.bundleDirectory,
        input: Buffer.from('{}\n'),
        ...options,
      }),
      ConfinedRuntimeError,
    );
});
