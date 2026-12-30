// Original Apache-2.0 staging boundary. This does not import or initialize the engine.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextDecoder } from 'node:util';
import { verifyBuiltArtifacts } from '../live-session-proof/runtime.mjs';

export const PROFILE_ID = 'linux-docx-node-wasm-v1';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const here = fileURLToPath(new URL('./', import.meta.url));
const prefix = '.artifacts/docx-engine-source/npm/dist/';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const refuse = () => {
  throw new Error('confined_bundle_invalid');
};
const keys = (value, expected) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join('|') === [...expected].sort().join('|');
const libraries = [
  'lib/x86_64-linux-gnu/libdl.so.2',
  'lib/x86_64-linux-gnu/libstdc++.so.6',
  'lib/x86_64-linux-gnu/libm.so.6',
  'lib/x86_64-linux-gnu/libgcc_s.so.1',
  'lib/x86_64-linux-gnu/libpthread.so.0',
  'lib/x86_64-linux-gnu/libc.so.6',
  'lib64/ld-linux-x86-64.so.2',
];
const environment = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
const candidateCapability = 'literal-candidate-v1';
const candidateSources = [
  ['../confined-candidate-proof/worker.mjs', 'candidate.mjs'],
  ['../confined-candidate-proof/protocol.mjs', 'candidate-protocol.mjs'],
  ['../saved-candidate-proof/engine.mjs', 'literal-engine.mjs'],
  ['../live-session-proof/bindings.mjs', 'live-session-proof/bindings.mjs'],
  ['../live-session-proof/controls.mjs', 'live-session-proof/controls.mjs'],
].map(([source, target]) => [fileURLToPath(new URL(source, import.meta.url)), target]);

async function inventory(directory, relative = '') {
  const files = [];
  for (const name of (await readdir(directory)).sort()) {
    const path = relative ? `${relative}/${name}` : name;
    const info = await lstat(join(directory, name));
    if (info.isSymbolicLink() || info.mode & 0o022) refuse();
    if (info.isDirectory()) files.push(...(await inventory(join(directory, name), path)));
    else {
      if (!info.isFile() || info.nlink !== 1 || info.size > 150 * 1024 * 1024) refuse();
      files.push({ path, sha256: hash(await readFile(join(directory, name))) });
    }
    if (files.length > 1024) refuse();
  }
  return files;
}

export async function verifyBundle(bundleDirectory) {
  const directory = resolve(bundleDirectory);
  const directoryInfo = await lstat(directory);
  if (
    (await realpath(directory)) !== directory ||
    !directoryInfo.isDirectory() ||
    directoryInfo.mode & 0o022
  )
    refuse();
  const manifestPath = join(directory, 'manifest.json');
  const info = await lstat(manifestPath);
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.nlink !== 1 ||
    info.mode & 0o022 ||
    info.size > 1_048_576
  )
    refuse();
  const bytes = await readFile(manifestPath);
  const manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const candidate = manifest.schemaVersion === 2 && manifest.capability === candidateCapability;
  if (
    !keys(manifest, [
      'schemaVersion',
      'profileId',
      'node',
      'build',
      'engineIdentity',
      'entries',
      ...(candidate ? ['capability'] : []),
    ]) ||
    (!candidate && manifest.schemaVersion !== 1) ||
    manifest.profileId !== PROFILE_ID ||
    manifest.node?.version !== 'v24.22.1' ||
    !keys(manifest.node, ['version', 'sha256']) ||
    !keys(manifest.build, ['compiler', 'bootstrapSourceSha256']) ||
    !Array.isArray(manifest.entries) ||
    manifest.entries.length !== (candidate ? 246 : 241)
  )
    refuse();
  const actual = (await inventory(directory)).filter((entry) => entry.path !== 'manifest.json');
  if (JSON.stringify(actual) !== JSON.stringify(manifest.entries)) refuse();
  if (actual.find((entry) => entry.path === 'node/bin/node')?.sha256 !== manifest.node.sha256)
    refuse();
  const lock = JSON.parse(
    await readFile(
      new URL(
        'experiments/document-engines/live-session-proof/toolchain-lock.json',
        `file://${root}/`,
      ),
      'utf8',
    ),
  );
  const receipt = JSON.parse(
    await readFile(join(root, '.artifacts/docx-live-session-proof/build-receipt.json'), 'utf8'),
  );
  const identity = manifest.engineIdentity;
  if (
    !keys(identity, [
      'sourceCommit',
      'sourceArchiveSha256',
      'patchSha256',
      'profile',
      'sdkVersion',
      'workloadSet',
      'artifactCount',
      'artifactManifestSha256',
    ]) ||
    identity.sourceCommit !== lock.source.commit ||
    identity.sourceArchiveSha256 !== lock.source.archiveSha256 ||
    identity.patchSha256 !== lock.source.patchSha256 ||
    identity.profile !== lock.profile ||
    identity.sdkVersion !== lock.sdk.version ||
    identity.workloadSet !== lock.workload.setVersion ||
    identity.artifactCount !== 227 ||
    !/^[a-f0-9]{64}$/.test(identity.artifactManifestSha256)
  )
    refuse();
  const runtime = actual
    .filter((entry) => entry.path.startsWith('runtime/'))
    .map((entry) => ({ path: prefix + entry.path.slice('runtime/'.length), sha256: entry.sha256 }))
    .sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const expected = [...receipt.artifacts].sort((a, b) => a.path.localeCompare(b.path, 'en'));
  if (
    runtime.length !== 227 ||
    JSON.stringify(runtime) !== JSON.stringify(expected) ||
    hash(JSON.stringify(runtime)) !== identity.artifactManifestSha256 ||
    manifest.node.sha256 !== hash(await readFile(process.execPath)) ||
    manifest.build.bootstrapSourceSha256 !== hash(await readFile(join(here, 'bootstrap.c')))
  )
    refuse();
  for (const [source, target] of [
    [join(here, 'worker.mjs'), 'project.mjs'],
    [join(here, 'probe.mjs'), 'probe.mjs'],
    [join(here, 'protocol.mjs'), 'protocol.mjs'],
    [fileURLToPath(new URL('../live-session-proof/bindings.mjs', import.meta.url)), 'bindings.mjs'],
    ...(candidate ? candidateSources : []),
  ])
    if (actual.find((entry) => entry.path === target)?.sha256 !== hash(await readFile(source)))
      refuse();
  return {
    bundleDirectory: directory,
    manifest,
    manifestSha256: hash(bytes),
    engineIdentity: manifest.engineIdentity,
  };
}

/** Fresh private staging from the verified build and current pinned host toolchain; no overwrites. */
export async function buildBundle({ outputDirectory, capability }) {
  if (capability !== undefined && capability !== candidateCapability) refuse();
  if (process.platform !== 'linux' || process.arch !== 'x64' || process.version !== 'v24.22.1')
    refuse();
  const lock = JSON.parse(
    await readFile(
      new URL(
        'experiments/document-engines/live-session-proof/toolchain-lock.json',
        `file://${root}/`,
      ),
      'utf8',
    ),
  );
  const receipt = JSON.parse(
    await readFile(join(root, '.artifacts/docx-live-session-proof/build-receipt.json'), 'utf8'),
  );
  const engineIdentity = await verifyBuiltArtifacts({
    repositoryRoot: root,
    lock,
    receipt,
    patchBytes: await readFile(
      new URL(
        'experiments/document-engines/live-session-proof/structural-api.patch',
        `file://${root}/`,
      ),
    ),
  });
  if (engineIdentity.artifactCount !== 227) refuse();
  const directory = resolve(outputDirectory);
  await mkdir(dirname(directory), { recursive: true, mode: 0o700 });
  await mkdir(directory, { mode: 0o700 });
  const copy = async (source, target, executable = false) => {
    const destination = join(directory, target);
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    await copyFile(source, destination);
    await chmod(destination, executable ? 0o555 : 0o444);
  };
  for (const asset of receipt.artifacts) {
    if (!asset.path.startsWith(prefix)) refuse();
    await copy(join(root, asset.path), `runtime/${asset.path.slice(prefix.length)}`);
  }
  await copy(await realpath(process.execPath), 'node/bin/node', true);
  // Never turn ldd output into arbitrary mounts. This fixed profile requires exactly these ELF deps.
  const dynamic = execFileSync('/usr/bin/ldd', [process.execPath], {
    env: environment,
    encoding: 'utf8',
    timeout: 5000,
  });
  const discovered = [...dynamic.matchAll(/(?:=>\s*)?(\/[^\s()]+)\s*\(/g)]
    .map((match) => match[1].slice(1))
    .sort();
  if (JSON.stringify(discovered) !== JSON.stringify([...libraries].sort())) refuse();
  for (const library of libraries)
    await copy(await realpath(`/${library}`), library, library === 'lib64/ld-linux-x86-64.so.2');
  for (const [source, target] of [
    [join(here, 'worker.mjs'), 'project.mjs'],
    [join(here, 'probe.mjs'), 'probe.mjs'],
    [join(here, 'protocol.mjs'), 'protocol.mjs'],
    [fileURLToPath(new URL('../live-session-proof/bindings.mjs', import.meta.url)), 'bindings.mjs'],
    ...(capability === candidateCapability ? candidateSources : []),
  ])
    await copy(source, target);
  await writeFile(join(directory, 'package.json'), '{"type":"module"}\n', { mode: 0o444 });
  const compiler = execFileSync('/usr/bin/cc', ['--version'], {
    env: environment,
    encoding: 'utf8',
    timeout: 5000,
  }).split('\n')[0];
  execFileSync(
    '/usr/bin/cc',
    [
      '-std=c11',
      '-D_GNU_SOURCE',
      '-D_FORTIFY_SOURCE=3',
      '-Wall',
      '-Wextra',
      '-Werror',
      '-O2',
      '-fstack-protector-strong',
      '-fPIE',
      '-pie',
      '-Wl,-z,relro,-z,now',
      join(here, 'bootstrap.c'),
      '-o',
      join(directory, 'bootstrap'),
    ],
    { env: environment, stdio: 'pipe', timeout: 15_000 },
  );
  await chmod(join(directory, 'bootstrap'), 0o555);
  const entries = await inventory(directory);
  const node = entries.find((entry) => entry.path === 'node/bin/node');
  const manifest = {
    schemaVersion: capability === candidateCapability ? 2 : 1,
    ...(capability === candidateCapability ? { capability } : {}),
    profileId: PROFILE_ID,
    engineIdentity,
    node: { version: process.version, sha256: node.sha256 },
    build: { compiler, bootstrapSourceSha256: hash(await readFile(join(here, 'bootstrap.c'))) },
    entries,
  };
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest) + '\n', {
    mode: 0o444,
  });
  return verifyBundle(directory);
}
