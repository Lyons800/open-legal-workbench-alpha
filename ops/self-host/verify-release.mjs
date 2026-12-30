import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, readlink, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const refuse = () => new Error('Release inventory verification refused.');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const inventoryName = 'release-manifest.json';
const inventoryDigestName = 'release-manifest.sha256';
export const RELEASE_ENTRYPOINTS = Object.freeze({
  api: 'apps/server/dist/main.js',
  ingestion: 'apps/server/dist/worker.js',
  identity: 'apps/server/dist/commands/identity.js',
  migrate: 'apps/server/dist/commands/migrate.js',
  preflight: 'apps/server/dist/commands/preflight.js',
  parserVerify: 'apps/server/dist/commands/parser-verify.js',
});
// Library owners may be required without becoming executable compositions.
const schema24ModuleRoots = Object.freeze([
  'apps/server/dist/infrastructure/postgres/pdf-page-evidence-repository.js',
]);
const schema25ModuleRoots = Object.freeze([
  ...schema24ModuleRoots,
  'apps/server/dist/application/pdf-ingestion-input.js',
]);
const schema26ModuleRoots = Object.freeze([
  ...schema25ModuleRoots,
  'apps/server/dist/infrastructure/postgres/document-upload-repository.js',
]);

export function releaseModuleRoots(schemaVersion) {
  if (schemaVersion >= 26) return schema26ModuleRoots;
  return schemaVersion >= 25 ? schema25ModuleRoots : schemaVersion >= 24 ? schema24ModuleRoots : [];
}

/** Current assembly includes these inactive libraries. Historical schema25 minimums above remain
 * unchanged; their ordinary inventory is not a declaration of PDF-owner availability. */
export const PDF_INGESTION_MODULE_ROOTS = Object.freeze([
  'apps/server/dist/infrastructure/postgres/pdf-ingestion-repository.js',
  'apps/server/dist/infrastructure/documents/pdf-capability.js',
]);
export const PDF_INGESTION_ASSET_ROOTS = Object.freeze([
  'services/documents/pdf/extract_pdf.py',
  'services/documents/pdf/native_bootstrap.py',
  'services/documents/pdf/profile.json',
  'services/documents/pdf/package-lock.json',
  'services/documents/pdf/self-test.json',
  'services/documents/pdf/notices/Apache-2.0.txt',
  'services/documents/pdf/notices/DejaVu-Bitstream-Vera.txt',
  'services/documents/pdf/notices/ReportLab-BSD.txt',
]);

const requiredFiles = Object.freeze([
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
]);

export function contained(root, path) {
  const value = relative(root, path);
  return value !== '..' && !value.startsWith(`..${sep}`) && !isAbsolute(value);
}

const unsafeCharacter = (value) =>
  [...value].some((character) => {
    const code = character.codePointAt(0);
    return character === '\\' || code < 32 || code === 127;
  });

/** Inventory paths are portable, relative and never interpreted as commands. */
export function inventoryPath(path) {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    path.length <= 4096 &&
    !unsafeCharacter(path) &&
    !isAbsolute(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}

export async function inventoryFiles(directory) {
  const root = await realpath(directory);
  const entries = [];
  async function visit(path) {
    for (const name of (await readdir(path)).sort()) {
      const file = join(path, name);
      const location = relative(root, file).split(sep).join('/');
      if (location === inventoryName || location === inventoryDigestName) continue;
      if (!inventoryPath(location)) throw refuse();
      const metadata = await lstat(file);
      if (metadata.isDirectory()) {
        entries.push({ path: location, type: 'directory' });
        await visit(file);
      } else if (metadata.isFile()) {
        entries.push({
          path: location,
          type: 'file',
          bytes: metadata.size,
          sha256: hash(await readFile(file)),
          mode: metadata.mode & 0o777,
        });
      } else if (metadata.isSymbolicLink()) {
        const target = await readlink(file);
        if (
          isAbsolute(target) ||
          unsafeCharacter(target) ||
          !contained(root, resolve(path, target)) ||
          !contained(root, await realpath(file))
        )
          throw refuse();
        entries.push({ path: location, type: 'symlink', target });
      } else throw refuse();
    }
  }
  await visit(root);
  return entries.sort((left, right) => left.path.localeCompare(right.path, 'en'));
}

/** Integrity and containment, not a signature, safe-code assertion or secret scan. */
export async function verifyRelease({ directory }) {
  const root = await realpath(directory);
  for (const name of [inventoryName, inventoryDigestName])
    if (!(await lstat(join(root, name))).isFile()) throw refuse();
  const bytes = await readFile(join(root, inventoryName));
  if (bytes.length > 32 * 1024 * 1024) throw refuse();
  const digest = await readFile(join(root, inventoryDigestName), 'utf8');
  if (digest !== `${hash(bytes)}\n`) throw refuse();
  const manifest = JSON.parse(bytes);
  if (
    manifest.schemaVersion !== 1 ||
    manifest.profile !== 'native-linux-x64-manual-v1' ||
    JSON.stringify(manifest.entrypoints) !== JSON.stringify(RELEASE_ENTRYPOINTS) ||
    !/^24\.[0-9]+\.[0-9]+$/u.test(manifest.runtime?.node) ||
    !Array.isArray(manifest.migrationManifest) ||
    ![13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27].includes(
      manifest.migrationManifest.length,
    ) ||
    manifest.migrationManifest.some(
      (item, index) => item.version !== index + 1 || !/^[a-f0-9]{64}$/u.test(item.sha256),
    ) ||
    !Array.isArray(manifest.files) ||
    manifest.files.length > 100_000 ||
    manifest.files.some((entry) => !inventoryPath(entry?.path)) ||
    [...requiredFiles, ...releaseModuleRoots(manifest.migrationManifest.length)].some(
      (path) => !manifest.files.some((entry) => entry.path === path && entry.type === 'file'),
    ) ||
    JSON.stringify(manifest.files) !== JSON.stringify(await inventoryFiles(root))
  )
    throw refuse();
  return manifest;
}

/** Required owned libraries/assets plus ordinary inventory integrity. This is neither source
 * authenticity, import/execution safety nor physical parser capability. The explicit packaged PDF
 * proof must also load the closed shipped dependency graph and perform its fixed native probe. */
export async function verifyPdfIngestionRelease({ directory }) {
  const manifest = await verifyRelease({ directory });
  if (
    manifest.migrationManifest.length < 25 ||
    [...PDF_INGESTION_MODULE_ROOTS, ...PDF_INGESTION_ASSET_ROOTS].some(
      (path) =>
        !manifest.files.some(
          (entry) => entry.path === path && entry.type === 'file' && entry.mode === 0o444,
        ),
    )
  )
    throw new Error('PDF owner inventory verification refused.');
  const root = await realpath(directory);
  for (const path of [...PDF_INGESTION_MODULE_ROOTS, ...PDF_INGESTION_ASSET_ROOTS]) {
    const target = join(root, path),
      info = await lstat(target);
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      (await realpath(target)) !== target ||
      (info.mode & 0o7777) !== 0o444
    )
      throw new Error('PDF owner inventory verification refused.');
  }
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw refuse();
    const manifest = await verifyRelease({ directory: process.argv[2] });
    console.log(JSON.stringify({ status: 'verified', profile: manifest.profile }));
  } catch {
    console.error('Release inventory verification refused.');
    process.exitCode = 1;
  }
}
