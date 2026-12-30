import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { contained, verifyRelease } from '../ops/self-host/verify-release.mjs';
import { verifyContainerTransfer } from './container-transfer.mjs';
import { CONTAINER_ASSETS } from '../ops/self-host/container/run.mjs';

const repository = resolve(import.meta.dirname, '..');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const refused = () => new Error('Administrator package assembly refused.');
export const COMPOSE_ASSETS = Object.freeze({
  LICENSE: 'LICENSE',
  NOTICE: 'NOTICE',
  'README.md': 'ops/self-host/compose/README.md',
  'acceptance.md': 'ops/self-host/compose/acceptance.md',
  'acceptance.py': 'ops/self-host/compose/acceptance.py',
  'acceptance_protocol.py': 'ops/self-host/compose/acceptance_protocol.py',
  'admin.py': 'ops/self-host/compose/admin.py',
  'custody-tools.json': 'ops/self-host/compose/custody-tools.json',
  'custody.md': 'ops/self-host/compose/custody.md',
  'custody.py': 'ops/self-host/compose/custody.py',
  'firm-identity.md': 'ops/self-host/compose/firm-identity.md',
  'host-tools.json': 'ops/self-host/compose/host-tools.json',
  'package.py': 'ops/self-host/compose/package.py',
  'runtime-lock.json': 'ops/self-host/container/runtime-lock.json',
  'upgrade.md': 'ops/self-host/compose/upgrade.md',
  'security/LICENSE': 'ops/self-host/container/security/LICENSE',
  'security/NOTICE': 'ops/self-host/container/security/NOTICE',
  'security/apparmor.profile': 'ops/self-host/container/security/apparmor.profile',
  'security/policy.json': 'ops/self-host/container/security/policy.json',
  'security/seccomp-baseline.json': 'ops/self-host/container/security/seccomp-baseline.json',
  'security/seccomp.json': 'ops/self-host/container/security/seccomp.json',
});

/** Build-time only: fixed administrator tools accompany the already verified image transfer. */
export async function assembleComposePackage({
  bundle,
  transfer,
  output,
  repositoryRoot = repository,
}) {
  if (![bundle, transfer, output].every((value) => isAbsolute(value) && resolve(value) === value))
    throw refused();
  const parent = await realpath(dirname(output));
  const parentInfo = await lstat(parent);
  if (
    parent !== dirname(output) ||
    (await realpath(bundle)) !== bundle ||
    !parentInfo.isDirectory() ||
    parentInfo.uid !== process.geteuid() ||
    [bundle, transfer].some((source) => contained(source, output) || contained(output, source))
  )
    throw refused();
  const native = await verifyRelease({ directory: bundle });
  if (native.source.workspaceDirty !== false || native.source.sourceDiffSha256 !== hash(''))
    throw refused();
  const git = (...args) =>
    execFileSync('git', ['-C', repositoryRoot, ...args], { encoding: 'utf8' });
  const packageSourceCommit = git('rev-parse', 'HEAD').trim();
  if (
    !/^[a-f0-9]{40}$/u.test(packageSourceCommit) ||
    git('status', '--porcelain', '--untracked-files=normal').length
  )
    throw refused();
  if (packageSourceCommit !== native.source.commit) {
    for (const path of CONTAINER_ASSETS) {
      const relative = `ops/self-host/container/${path}`;
      const previous = execFileSync('git', [
        '-C',
        repositoryRoot,
        'show',
        `${native.source.commit}:${relative}`,
      ]);
      if (!previous.equals(await readFile(join(repositoryRoot, relative)))) throw refused();
    }
  }
  const { MIGRATION_MANIFEST } = await import(
    pathToFileURL(join(repositoryRoot, 'apps/server/dist/infrastructure/postgres/migrate.js')).href
  );
  // Separately verified historical schema13–24 images require the exact unchanged prefix
  // of the current migration ledger and identical container security assets. This wrapper
  // compatibility does not authorize skipped upgrade transitions.
  const schema = native.migrationManifest.length;
  if (
    MIGRATION_MANIFEST.length !== 27 ||
    ![13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27].includes(schema) ||
    JSON.stringify(MIGRATION_MANIFEST.slice(0, schema)) !== JSON.stringify(native.migrationManifest)
  )
    throw refused();
  if (
    native.migrationManifest.some(
      (item) =>
        Object.keys(item).sort().join(',') !== 'name,sha256,version' ||
        typeof item.name !== 'string' ||
        !/^[a-z][a-z-]{0,63}$/u.test(item.name),
    )
  )
    throw refused();
  const identity = await verifyContainerTransfer({
    directory: transfer,
    sourceCommit: native.source.commit,
  });
  const assets = new Map();
  for (const [destination, source] of Object.entries(COMPOSE_ASSETS)) {
    const location = join(repositoryRoot, source);
    const info = await lstat(location);
    if (!info.isFile() || info.nlink !== 1 || (await realpath(location)) !== location)
      throw refused();
    let bytes = await readFile(location);
    if (!bytes.length || bytes.length > 2_097_152) throw refused();
    if (destination.endsWith('.md'))
      bytes = Buffer.from(
        bytes.toString('utf8').replace(/\[([^\]]+)\]\((\.\.\/[^)\s]+)\)/gu, (_, label, target) => {
          const [path, fragment] = target.split('#');
          const absolute = resolve(dirname(location), path);
          if (!contained(repositoryRoot, absolute)) throw refused();
          const linkedPath = relative(repositoryRoot, absolute)
            .split('/')
            .map(encodeURIComponent)
            .join('/');
          // Refer to the exact source even if this package comes from a private fork.
          const sourceReference = linkedPath + (fragment ? '#' + fragment : '');
          return label + ' (source `' + sourceReference + '` at `' + packageSourceCommit + '`)';
        }),
      );
    assets.set(destination, bytes);
  }
  const lock = JSON.parse(assets.get('runtime-lock.json').toString('utf8'));
  await mkdir(output, { mode: 0o700 });
  await mkdir(join(output, 'security'), { mode: 0o755 });
  for (const [destination, bytes] of assets)
    await writeFile(join(output, destination), bytes, { flag: 'wx', mode: 0o444 });
  for (const name of ['image.tar', 'transfer.json']) {
    await copyFile(join(transfer, name), join(output, name), constants.COPYFILE_EXCL);
    await chmod(join(output, name), name === 'image.tar' ? 0o400 : 0o444);
  }
  // Rehash the copied archive, not the source alone. Source/archive identity is custody evidence,
  // not a signature and not a substitute for validating the actually loaded image.
  await verifyContainerTransfer({ directory: output, sourceCommit: native.source.commit });
  if (
    git('rev-parse', 'HEAD').trim() !== packageSourceCommit ||
    git('status', '--porcelain', '--untracked-files=normal').length
  )
    throw refused();
  const files = [];
  for (const path of [...assets.keys(), 'image.tar', 'transfer.json'].sort()) {
    if (path === 'image.tar') {
      files.push({ path, bytes: identity.archiveBytes, sha256: identity.archiveSha256 });
      continue;
    }
    const bytes = await readFile(join(output, path));
    files.push({ path, bytes: bytes.length, sha256: hash(bytes) });
  }
  const manifest = {
    schemaVersion: 1,
    profile: 'compose-linux-x64-manual-v1',
    sourceCommit: native.source.commit,
    packageSourceCommit,
    imageId: identity.imageId,
    imageArchive: { bytes: identity.archiveBytes, sha256: identity.archiveSha256 },
    postgresImage: lock.images.postgres,
    schemaVersionExpected: schema,
    migrationManifest: native.migrationManifest,
    files,
  };
  const encoded = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(output, 'release-manifest.json'), encoded, { flag: 'wx', mode: 0o444 });
  await writeFile(join(output, 'release-manifest.sha256'), `${hash(encoded)}\n`, {
    flag: 'wx',
    mode: 0o444,
  });
  return {
    status: 'assembled',
    sourceCommit: manifest.sourceCommit,
    packageSourceCommit,
    imageId: manifest.imageId,
    manifestSha256: hash(encoded),
    files: files.length,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (
      args.length !== 7 ||
      args[0] !== 'assemble' ||
      args[1] !== '--bundle' ||
      args[3] !== '--transfer' ||
      args[5] !== '--output'
    )
      throw refused();
    console.log(
      JSON.stringify(
        await assembleComposePackage({ bundle: args[2], transfer: args[4], output: args[6] }),
      ),
    );
  } catch {
    console.error('Administrator package assembly refused.');
    process.exitCode = 1;
  }
}
