import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  chmod,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createRequire, isBuiltin } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  contained,
  inventoryFiles,
  inventoryPath,
  RELEASE_ENTRYPOINTS,
  releaseModuleRoots,
  PDF_INGESTION_MODULE_ROOTS,
  PDF_INGESTION_ASSET_ROOTS,
  verifyPdfIngestionRelease,
  verifyRelease,
} from '../ops/self-host/verify-release.mjs';

export { verifyRelease };
const repository = resolve(import.meta.dirname, '..');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const refused = () => new Error('Release assembly refused.');
const entrypoints = RELEASE_ENTRYPOINTS;
const pythonFiles = [
  'services/documents/extract.py',
  'services/documents/inspect_binding.py',
  'services/documents/isolated_bootstrap.py',
];
const rightsFile = /^(?:licen[cs]e|copying|notice|copyright)(?:[._-].*)?$/iu;
const permittedLicenses = new Set(['Apache-2.0', 'MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC']);
// These exact published versions carry their complete MIT text/copyright in README, not LICENSE.
// The reviewed installed bytes match the version's npm gitHead in the official upstream repository.
const readmeNotices = Object.freeze({
  'pg-types@2.2.0': {
    sha256: 'ecda9bca71d3f0cee4e600d1dd2bef336213f39ef2e8fca6a1a1c1c8723f643a',
    source:
      'https://github.com/brianc/node-pg-types/blob/d9d9dfb87eb50914043cbc178c301b7dd3b0c50d/README.md',
  },
  'pgpass@1.0.5': {
    sha256: '62549909404b5a0dcb2b4b74c9a930baf8095dbcfa1543c4ffc79378acd22b57',
    source:
      'https://github.com/hoegaarden/pgpass/blob/4230ed5e417ba6044ea7eb80b7c33db9ec301398/README.md',
  },
});
const excludedComponent =
  /^(?:node_modules|tests?|__tests__|fixtures?|testing|development|test-support|\.git|\.github|\.local|\.artifacts|\.data|experiments)$/u;
const excludedFile =
  /(?:\.test[-.]|^test[-.]|^\.travis\.yml$|^Makefile$|^tsconfig.*\.json$|\.map$|\.d\.ts$|\.tsbuildinfo$|\.log$|^\.env(?:\.|$)|^\.npmrc$|\.(?:pem|key)$)/u;

function allowedOwnedPath(path) {
  return (
    inventoryPath(path) &&
    !path.split('/').some((part) => excludedComponent.test(part)) &&
    !excludedFile.test(path.split('/').at(-1))
  );
}

/** Reject computed loading instead of guessing a future runtime dependency. */
export function runtimeImports(source, filename = 'runtime.js') {
  const tree = ts.createSourceFile(
    filename,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  if (tree.parseDiagnostics.length) throw refused();
  const imports = [];
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) {
        if (!ts.isStringLiteral(node.moduleSpecifier)) throw refused();
        imports.push(node.moduleSpecifier.text);
      }
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    )
      throw refused();
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return imports;
}

async function json(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function packageAt(consumer, name) {
  const require = createRequire(consumer);
  for (const lookup of require.resolve.paths(name) ?? []) {
    const candidate = join(lookup, name, 'package.json');
    try {
      await lstat(candidate);
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') continue;
      throw refused();
    }
    const path = await realpath(candidate);
    const manifest = await json(path);
    if (manifest.name !== name) throw refused();
    return { path, directory: dirname(path), manifest };
  }
  throw Object.assign(refused(), { code: 'DEPENDENCY_UNAVAILABLE' });
}

function dependencyNames(manifest) {
  const dependencies = new Map(
    Object.keys(manifest.dependencies ?? {}).map((name) => [name, true]),
  );
  for (const name of Object.keys(manifest.optionalDependencies ?? {}))
    if (!dependencies.has(name)) dependencies.set(name, false);
  for (const name of Object.keys(manifest.peerDependencies ?? {}))
    if (!dependencies.has(name))
      dependencies.set(name, manifest.peerDependenciesMeta?.[name]?.optional !== true);
  return [...dependencies].sort(([left], [right]) => left.localeCompare(right, 'en'));
}

/** Explicit build tool. Does not install packages, launch services or read private configuration. */
export async function assembleRelease({ output, repositoryRoot = repository }) {
  const root = await realpath(repositoryRoot);
  if (process.platform !== 'linux' || process.arch !== 'x64') throw refused();
  if (typeof output !== 'string' || !isAbsolute(output) || output !== resolve(output))
    throw refused();
  const parent = dirname(output);
  if ((await realpath(parent)) !== parent || (await stat(parent)).uid !== process.getuid())
    throw refused();
  try {
    await lstat(output);
    throw refused();
  } catch (error) {
    if (error?.code !== 'ENOENT') throw refused();
  }
  const expectedNode = (await readFile(join(root, '.node-version'), 'utf8')).trim();
  if (process.versions.node !== expectedNode) throw refused();
  const project = await json(join(root, 'package.json'));
  if (project.license !== 'Apache-2.0' || project.packageManager !== 'pnpm@10.20.0')
    throw refused();
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  const commit = git('rev-parse', 'HEAD').trim();
  if (!/^[a-f0-9]{40}$/u.test(commit)) throw refused();
  const workspaceDirty = git('status', '--porcelain', '--untracked-files=normal').length > 0;
  const sourceDiffSha256 = hash(git('diff', 'HEAD', '--binary'));
  const migrationModule = await import(
    pathToFileURL(join(root, 'apps/server/dist/infrastructure/postgres/migrate.js')).href
  );
  const migrationManifest = migrationModule.MIGRATION_MANIFEST;
  if (
    !Array.isArray(migrationManifest) ||
    migrationManifest.length !== 27 ||
    migrationManifest.some(
      (item, index) =>
        item.version !== index + 1 ||
        typeof item.name !== 'string' ||
        !/^[a-f0-9]{64}$/u.test(item.sha256),
    )
  )
    throw refused();
  await mkdir(output, { mode: 0o700 });
  const copied = new Set();
  async function copyOwned(location) {
    if (!allowedOwnedPath(location)) throw refused();
    const input = join(root, location);
    if ((await realpath(input)) !== input || !(await lstat(input)).isFile()) throw refused();
    await write(location, await readFile(input));
  }
  async function write(location, bytes) {
    if (!inventoryPath(location)) throw refused();
    if (copied.has(location)) return;
    const destination = join(output, location);
    await mkdir(dirname(destination), { recursive: true, mode: 0o755 });
    await writeFile(destination, bytes, { flag: 'wx', mode: 0o444 });
    await chmod(destination, 0o444);
    copied.add(location);
  }
  async function link(location, target) {
    if (!inventoryPath(location) || !contained(output, target)) throw refused();
    const destination = join(output, location);
    await mkdir(dirname(destination), { recursive: true, mode: 0o755 });
    const value = relative(dirname(destination), target);
    try {
      await symlink(value, destination);
    } catch (error) {
      if (error?.code !== 'EEXIST' || (await realpath(destination)) !== target) throw refused();
    }
  }
  const packages = new Map();
  const omittedOptionalDependencies = [];
  async function installPackage(consumer, name) {
    if (!/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/u.test(name)) throw refused();
    const dependency = await packageAt(consumer, name);
    if (!contained(root, dependency.directory)) throw refused();
    if (packages.has(dependency.path)) return packages.get(dependency.path).destination;
    const { manifest, directory } = dependency;
    if (
      !permittedLicenses.has(manifest.license) ||
      !/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+].*)?$/u.test(manifest.version)
    )
      throw refused();
    const workspace = !relative(root, directory).split(sep).includes('node_modules');
    if (
      workspace &&
      (name !== '@open-legal-workbench/contracts' || directory !== join(root, 'packages/contracts'))
    )
      throw refused();
    const identity = hash(relative(root, directory)).slice(0, 16);
    const location = workspace ? 'packages/contracts' : `node_modules/.release/${identity}/package`;
    const destination = join(output, location);
    const notices = (await readdir(directory)).filter((item) => rightsFile.test(item)).sort();
    let noticeSource;
    if (
      !workspace &&
      !notices.some((item) => /^(?:licen[cs]e|copying)(?:[._-].*)?$/iu.test(item))
    ) {
      const reviewed = readmeNotices[`${name}@${manifest.version}`];
      if (!reviewed || hash(await readFile(join(directory, 'README.md'))) !== reviewed.sha256)
        throw refused();
      notices.push('README.md');
      noticeSource = reviewed.source;
    }
    for (const notice of notices) {
      const noticePath = join(directory, notice);
      if (!(await lstat(noticePath)).isFile() || !(await readFile(noticePath, 'utf8')).trim())
        throw refused();
    }
    const record = {
      name,
      version: manifest.version,
      license: manifest.license,
      location,
      packageJsonSha256: hash(await readFile(dependency.path)),
      notices: workspace ? ['LICENSE', 'NOTICE'] : notices.map((item) => `${location}/${item}`),
      ...(noticeSource ? { noticeSource } : {}),
      destination,
    };
    packages.set(dependency.path, record);
    if (workspace) {
      await copyOwned('packages/contracts/package.json');
      await moduleClosure('packages/contracts/dist/index.js');
      await moduleClosure('packages/contracts/dist/browser.js');
    } else {
      async function copyPackage(path, prefix) {
        for (const item of (await readdir(path)).sort()) {
          if (excludedComponent.test(item) || excludedFile.test(item)) continue;
          const source = join(path, item);
          const metadata = await lstat(source);
          if (metadata.isSymbolicLink()) throw refused();
          if (metadata.isDirectory()) await copyPackage(source, `${prefix}/${item}`);
          else if (metadata.isFile()) await write(`${prefix}/${item}`, await readFile(source));
          else throw refused();
        }
      }
      await copyPackage(directory, location);
    }
    for (const [child, required] of dependencyNames(manifest)) {
      let target;
      try {
        target = await installPackage(dependency.path, child);
      } catch (error) {
        // Optional means absent is acceptable, never that an invalid installed package is safe.
        if (required || error?.code !== 'DEPENDENCY_UNAVAILABLE') throw error;
        omittedOptionalDependencies.push({ consumer: `${name}@${manifest.version}`, name: child });
        continue;
      }
      const dependencyDirectory = workspace
        ? `${location}/node_modules/${child}`
        : `${dirname(location)}/node_modules/${child}`;
      await link(dependencyDirectory, target);
    }
    return destination;
  }
  const traversed = new Set();
  async function moduleClosure(location) {
    if (traversed.has(location)) return;
    if (!allowedOwnedPath(location) || !location.endsWith('.js')) throw refused();
    traversed.add(location);
    await copyOwned(location);
    const source = await readFile(join(root, location), 'utf8');
    for (const specifier of runtimeImports(source, location)) {
      if (isBuiltin(specifier)) continue;
      if (specifier.startsWith('.')) {
        const imported = relative(root, resolve(root, dirname(location), specifier))
          .split(sep)
          .join('/');
        if (
          !imported.startsWith('apps/server/dist/') &&
          !imported.startsWith('packages/contracts/dist/')
        )
          throw refused();
        await moduleClosure(imported);
      } else {
        if (specifier.startsWith('/') || specifier.includes(':')) throw refused();
        const name = specifier.startsWith('@')
          ? specifier.split('/').slice(0, 2).join('/')
          : specifier.split('/')[0];
        const target = await installPackage(join(root, location), name);
        const consumer = location.startsWith('apps/server/') ? 'apps/server' : 'packages/contracts';
        await link(`${consumer}/node_modules/${name}`, target);
      }
    }
  }
  await write(
    'package.json',
    `${JSON.stringify({ name: project.name, version: project.version, private: true, type: 'module', license: project.license }, null, 2)}\n`,
  );
  for (const location of [
    ...Object.values(entrypoints),
    ...releaseModuleRoots(migrationManifest.length),
    ...PDF_INGESTION_MODULE_ROOTS,
  ])
    await moduleClosure(location);
  await copyOwned('apps/server/package.json');
  for (const location of [...pythonFiles, ...PDF_INGESTION_ASSET_ROOTS]) await copyOwned(location);
  for (const location of [
    'LICENSE',
    'NOTICE',
    '.node-version',
    'pnpm-lock.yaml',
    'patches/openid-client@6.8.8.patch',
    'ops/self-host/verify-release.mjs',
    'ops/self-host/run.mjs',
    'ops/self-host/bundle.md',
  ])
    await copyOwned(location);
  async function web(path) {
    for (const item of (await readdir(join(root, path))).sort()) {
      if (item.endsWith('.map')) continue;
      const location = `${path}/${item}`;
      const metadata = await lstat(join(root, location));
      if (metadata.isDirectory()) await web(location);
      else await copyOwned(location);
    }
  }
  await web('apps/web/dist');
  for (const required of ['apps/web/dist/index.html', 'apps/web/dist/THIRD_PARTY_NOTICES.txt'])
    if (!copied.has(required)) throw refused();
  const manifest = {
    schemaVersion: 1,
    profile: 'native-linux-x64-manual-v1',
    source: { commit, workspaceDirty, sourceDiffSha256 },
    runtime: {
      node: expectedNode,
      packageManager: project.packageManager,
      platform: 'linux',
      arch: 'x64',
      python: '3.12 or 3.13; host supplied',
      operatingSystem: 'host supplied; not bundled',
    },
    entrypoints,
    migrationManifest,
    lockfileSha256: hash(await readFile(join(root, 'pnpm-lock.yaml'))),
    patches: [
      {
        path: 'patches/openid-client@6.8.8.patch',
        sha256: hash(await readFile(join(root, 'patches/openid-client@6.8.8.patch'))),
      },
    ],
    packages: [...packages.values()]
      .map((item) => ({
        name: item.name,
        version: item.version,
        license: item.license,
        location: item.location,
        packageJsonSha256: item.packageJsonSha256,
        notices: item.notices,
        ...(item.noticeSource ? { noticeSource: item.noticeSource } : {}),
      }))
      .sort((left, right) => left.location.localeCompare(right.location, 'en')),
    omittedOptionalDependencies: omittedOptionalDependencies.sort((left, right) =>
      `${left.consumer}/${left.name}`.localeCompare(`${right.consumer}/${right.name}`, 'en'),
    ),
    limitations: [
      'Native artifact integrity only; no OCI image, OS SBOM, signature or clean-host support assertion.',
      'Host Node, Python, Bubblewrap, util-linux and PostgreSQL are separate prerequisites.',
      'Development bootstrap, model workers and experimental candidate workers are excluded.',
    ],
    files: await inventoryFiles(output),
  };
  const bytes = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(output, 'release-manifest.json'), bytes, { flag: 'wx', mode: 0o444 });
  await writeFile(join(output, 'release-manifest.sha256'), `${hash(bytes)}\n`, {
    flag: 'wx',
    mode: 0o444,
  });
  return verifyPdfIngestionRelease({ directory: output });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [command, flag, path, ...extra] = process.argv.slice(2);
    if (extra.length || !path) throw refused();
    const manifest =
      command === 'assemble' && flag === '--output'
        ? await assembleRelease({ output: path })
        : command === 'verify' && flag === '--directory'
          ? await verifyRelease({ directory: path })
          : (() => {
              throw refused();
            })();
    console.log(
      JSON.stringify({
        status: command === 'assemble' ? 'assembled' : 'verified',
        profile: manifest.profile,
        files: manifest.files.length,
      }),
    );
  } catch {
    console.error('Release assembly or verification refused.');
    process.exitCode = 1;
  }
}
