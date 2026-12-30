import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const canonical = (value) =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(([left], [right]) => left.localeCompare(right)),
        )
      : item,
  );
const refused = () => new Error('Container runtime refused.');
export const CONTAINER_ASSETS = Object.freeze([
  '.dockerignore',
  'Dockerfile',
  'healthcheck.mjs',
  'os-inventory.py',
  'parser-bootstrap.c',
  'run.mjs',
  'runtime-lock.json',
  'security/LICENSE',
  'security/NOTICE',
  'security/apparmor.profile',
  'security/policy.json',
  'security/seccomp-baseline.json',
  'security/seccomp.json',
]);

export function containerEnvironment(command, environment) {
  if (!['api', 'ingestion', 'identity', 'migrate', 'preflight', 'parserVerify'].includes(command))
    throw refused();
  const result = { ...environment };
  if (['api', 'ingestion', 'parserVerify'].includes(command)) {
    for (const [name, value] of [
      ['LEGAL_RELEASE_PROFILE', 'container-manual-v1'],
      ['LEGAL_PARSER_PROFILE', 'linux-container-bubblewrap-v1'],
    ]) {
      if (result[name] !== undefined && result[name] !== value) throw refused();
      result[name] = value;
    }
  }
  return result;
}

/** Image-owned metadata binds fixed assets and the separately verified runtime inventory. */
export async function verifyContainerAssets({ directory, bundleDirectory, verifyRelease }) {
  const metadata = JSON.parse(
    await readFile(resolve(directory, 'container-metadata.json'), 'utf8'),
  );
  if (
    metadata.schemaVersion !== 1 ||
    metadata.profile !== 'container-linux-x64-manual-v1' ||
    !Array.isArray(metadata.files) ||
    JSON.stringify(metadata.files.map((item) => item.path)) !== JSON.stringify(CONTAINER_ASSETS) ||
    metadata.files.some((item) => !/^[a-f0-9]{64}$/u.test(item.sha256))
  )
    throw refused();
  for (const item of metadata.files) {
    const path = resolve(directory, item.path);
    if (!(await lstat(path)).isFile() || digest(await readFile(path)) !== item.sha256)
      throw refused();
  }
  const actualFiles = [];
  for (const name of (await readdir(directory)).sort()) {
    if (name === 'security' || name === 'bin') {
      if (!(await lstat(resolve(directory, name))).isDirectory()) throw refused();
      for (const file of (await readdir(resolve(directory, name))).sort())
        actualFiles.push(`${name}/${file}`);
    } else actualFiles.push(name);
  }
  if (
    JSON.stringify(actualFiles.sort()) !==
    JSON.stringify(
      [
        ...CONTAINER_ASSETS,
        'container-metadata.json',
        'os-inventory.json',
        'parser-bootstrap-build.json',
        'bin/parser-bootstrap',
      ].sort(),
    )
  )
    throw refused();
  const lock = JSON.parse(await readFile(resolve(directory, 'runtime-lock.json'), 'utf8'));
  const manifest = await verifyRelease({ directory: bundleDirectory });
  if (
    lock.schemaVersion !== 1 ||
    lock.platform !== 'linux/amd64' ||
    lock.uid !== 10001 ||
    lock.gid !== 10001 ||
    lock.nodeVersion !== manifest.runtime.node ||
    metadata.bundleManifestSha256 !==
      digest(await readFile(resolve(bundleDirectory, 'release-manifest.json'))) ||
    JSON.stringify(metadata.source) !== JSON.stringify(manifest.source)
  )
    throw refused();
  const policy = JSON.parse(await readFile(resolve(directory, 'security/policy.json'), 'utf8'));
  if (
    policy.schemaVersion !== 1 ||
    policy.architecture !== 'linux/amd64' ||
    policy.parserProfile !== 'linux-container-bubblewrap-v1' ||
    policy.profile.file !== 'seccomp.json' ||
    policy.profile.sha256 !== digest(await readFile(resolve(directory, 'security/seccomp.json'))) ||
    policy.upstream.sha256 !==
      digest(await readFile(resolve(directory, 'security/seccomp-baseline.json'))) ||
    policy.apparmor.file !== 'apparmor.profile' ||
    policy.apparmor.name !== 'legal-workbench-container-v1' ||
    policy.apparmor.sha256 !==
      digest(await readFile(resolve(directory, 'security/apparmor.profile')))
  )
    throw refused();
  const inventory = JSON.parse(await readFile(resolve(directory, 'os-inventory.json'), 'utf8'));
  const bootstrap = JSON.parse(
    await readFile(resolve(directory, 'parser-bootstrap-build.json'), 'utf8'),
  );
  const binaryPath = resolve(directory, 'bin/parser-bootstrap');
  const binaryStat = await lstat(binaryPath);
  if (
    !binaryStat.isFile() ||
    (binaryStat.mode & 0o7777) !== 0o555 ||
    bootstrap.schemaVersion !== 1 ||
    bootstrap.kind !== 'owned-parser-bootstrap-build' ||
    bootstrap.binarySha256 !== digest(await readFile(binaryPath)) ||
    bootstrap.sourceSha256 !== digest(await readFile(resolve(directory, 'parser-bootstrap.c'))) ||
    bootstrap.runtimeLockSha256 !==
      digest(await readFile(resolve(directory, 'runtime-lock.json'))) ||
    bootstrap.baseImage !== lock.images.runtime ||
    canonical(bootstrap.buildConfiguration) !== canonical(lock.bootstrapBuild) ||
    JSON.stringify(bootstrap.neededLibraries) !==
      JSON.stringify(lock.bootstrapBuild.neededLibraries) ||
    bootstrap.interpreter !== lock.bootstrapBuild.interpreter ||
    inventory.parserBootstrap?.binarySha256 !== bootstrap.binarySha256 ||
    inventory.parserBootstrap?.sourceSha256 !== bootstrap.sourceSha256 ||
    inventory.parserBootstrap?.buildProvenanceSha256 !==
      digest(await readFile(resolve(directory, 'parser-bootstrap-build.json')))
  )
    throw refused();
  if (
    inventory.schemaVersion !== 1 ||
    inventory.kind !== 'installed-components-and-notices' ||
    inventory.runtimeLockSha256 !==
      digest(await readFile(resolve(directory, 'runtime-lock.json'))) ||
    inventory.node.version !== lock.nodeVersion ||
    inventory.node.binarySha256 !== digest(await readFile('/usr/local/bin/node')) ||
    inventory.node.licenseSha256 !== digest(await readFile('/usr/local/share/node/LICENSE')) ||
    !Array.isArray(inventory.packages) ||
    !inventory.packages.length ||
    !Array.isArray(inventory.commonLicenses) ||
    !inventory.commonLicenses.length
  )
    throw refused();
  for (const item of [...inventory.packages, ...inventory.commonLicenses]) {
    const path = item.copyrightPath ?? item.path;
    if (
      typeof path !== 'string' ||
      !/^\/usr\/share\/(?:doc|common-licenses)\//u.test(path) ||
      path.split('/').some((part) => part === '..' || part === '.') ||
      digest(await readFile(path)) !== (item.copyrightSha256 ?? item.sha256)
    )
      throw refused();
  }
  return { manifest, metadata, lock };
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const environment = containerEnvironment(command, process.env);
  const bundleDirectory = '/opt/workbench';
  const { verifyRelease } = await import(
    pathToFileURL(`${bundleDirectory}/ops/self-host/verify-release.mjs`).href
  );
  const { manifest, lock } = await verifyContainerAssets({
    directory: '/opt/container',
    bundleDirectory,
    verifyRelease,
  });
  if (
    process.platform !== 'linux' ||
    process.arch !== 'x64' ||
    process.versions.node !== lock.nodeVersion ||
    process.geteuid() !== lock.uid ||
    process.getegid() !== lock.gid ||
    args.length > 32 ||
    args.some((argument) => argument.length > 16_384)
  )
    throw refused();
  const child = spawn(
    process.execPath,
    [resolve(bundleDirectory, manifest.entrypoints[command]), ...args],
    {
      cwd: bundleDirectory,
      env: environment,
      stdio: 'inherit',
    },
  );
  const term = () => child.kill('SIGTERM');
  const interrupt = () => child.kill('SIGINT');
  process.on('SIGTERM', term);
  process.on('SIGINT', interrupt);
  try {
    process.exitCode = await new Promise((resolveExit, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolveExit(code ?? (signal === 'SIGINT' ? 130 : 143)));
    });
  } finally {
    process.removeListener('SIGTERM', term);
    process.removeListener('SIGINT', interrupt);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  try {
    await main();
  } catch {
    console.error('Container runtime refused or unavailable.');
    process.exitCode = 1;
  }
}
