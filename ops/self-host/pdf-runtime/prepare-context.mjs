import { PDF_OVERLAY_PATHS, PDF_OVERLAY_FILE_MODE, pdfOverlayPartition } from './overlay-paths.mjs';
import { execFileSync } from 'node:child_process';
import { chmod, cp, lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleRelease, verifyRelease } from '../../../scripts/release-assembly.mjs';
import {
  contextInventory,
  contextHash,
  verifyPdfProductContext,
  verifyPdfBuildContext,
} from './verify-context.mjs';

const repo = resolve(import.meta.dirname, '../../..');
const paths = PDF_OVERLAY_PATHS;
const refused = () => new Error('PDF product context refused.');
async function freeze(root) {
  for (const name of await readdir(root)) {
    const path = join(root, name),
      info = await lstat(path);
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) await freeze(path);
    else if (info.isFile()) await chmod(path, 0o444);
    else throw refused();
  }
  await chmod(root, 0o555);
}
/** Read-only equality check. Never overwrite an inherited base file or follow an alias. */
export async function verifyInheritedPdfOverlay(target, sourceBytes, record) {
  const info = await lstat(target);
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    (await realpath(target)) !== target ||
    (info.mode & 0o7777) !== PDF_OVERLAY_FILE_MODE ||
    record.mode !== PDF_OVERLAY_FILE_MODE ||
    info.size !== record.bytes ||
    sourceBytes.length !== record.bytes ||
    contextHash(sourceBytes) !== record.sha256 ||
    !(await readFile(target)).equals(sourceBytes)
  )
    throw refused();
}
export async function preparePdfProductContext({ output, wheel }) {
  if (
    !isAbsolute(output) ||
    resolve(output) !== output ||
    (await realpath(dirname(output))) !== dirname(output)
  )
    throw refused();
  try {
    await lstat(output);
    throw refused();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repo,
    encoding: 'utf8',
  }).trim();
  if (
    !/^[a-f0-9]{40}$/.test(sourceCommit) ||
    execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' })
  )
    throw refused();
  const wheelInfo = await lstat(wheel);
  if (!wheelInfo.isFile() || wheelInfo.isSymbolicLink() || wheelInfo.size !== 441183)
    throw refused();
  const wheelBytes = await readFile(wheel);
  if (
    contextHash(wheelBytes) !== '50c057d2928b337757944aff50d9da4f72666381f9f94f3684f490f1380bd3f7'
  )
    throw refused();
  await mkdir(output, { mode: 0o700 });
  const base = join(output, 'base-release');
  await assembleRelease({ output: base });
  await verifyRelease({ directory: base });
  const baseManifest = await readFile(join(base, 'release-manifest.json'));
  const product = join(output, 'product');
  await cp(base, product, {
    recursive: true,
    dereference: false,
    verbatimSymlinks: true,
    errorOnExist: true,
    force: false,
  });
  const overlay = [];
  const partition = pdfOverlayPartition(JSON.parse(baseManifest).files);
  const inherited = new Map(partition.inherited.map((row) => [row.path, row]));
  for (const path of paths) {
    const source = join(repo, path);
    if ((await realpath(source)) !== source || !(await lstat(source)).isFile()) throw refused();
    const bytes = await readFile(source),
      target = join(product, path);
    if (inherited.has(path)) {
      await verifyInheritedPdfOverlay(target, bytes, inherited.get(path));
      continue;
    }
    try {
      await lstat(target);
      throw refused();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await mkdir(dirname(target), { recursive: true, mode: 0o755 });
    await writeFile(target, bytes, { flag: 'wx', mode: 0o444 });
    overlay.push({ path, bytes: bytes.length, sha256: contextHash(bytes) });
  }
  await freeze(product);
  const manifest = {
    schemaVersion: 1,
    kind: 'pdf-product-runtime-context',
    sourceCommit,
    sourceDirty: false,
    baseReleaseManifestSha256: contextHash(baseManifest),
    baseReleaseScope:
      'Unmodified base release manifest covers inherited files; this separate context covers the exact remaining fixed overlay.',
    overlay,
    files: await contextInventory(product),
  };
  await chmod(product, 0o755);
  const body = JSON.stringify(manifest, null, 2) + '\n';
  await writeFile(join(product, 'pdf-runtime-context.json'), body, { flag: 'wx', mode: 0o444 });
  await writeFile(join(product, 'pdf-runtime-context.sha256'), contextHash(body) + '\n', {
    flag: 'wx',
    mode: 0o444,
  });
  await chmod(product, 0o555);
  await verifyPdfProductContext(product);
  await mkdir(join(output, 'input'));
  await writeFile(join(output, 'input/pypdf.whl'), wheelBytes, { flag: 'wx', mode: 0o444 });
  await writeFile(
    join(output, 'Dockerfile'),
    await readFile(join(repo, 'ops/self-host/pdf-runtime/Dockerfile')),
    { flag: 'wx', mode: 0o444 },
  );
  // The unmodified base copy is retained for standalone release verification during transport.
  await freeze(base);
  await freeze(join(output, 'input'));
  const transport = {
    schemaVersion: 1,
    kind: 'pdf-product-container-build-context',
    sourceCommit,
    productManifestSha256: contextHash(body),
    files: await contextInventory(output),
  };
  const transportBody = JSON.stringify(transport, null, 2) + '\n';
  await writeFile(join(output, 'transport-manifest.json'), transportBody, {
    flag: 'wx',
    mode: 0o444,
  });
  await writeFile(join(output, 'transport-manifest.sha256'), contextHash(transportBody) + '\n', {
    flag: 'wx',
    mode: 0o444,
  });
  await freeze(output);
  await verifyPdfBuildContext(output, sourceCommit);
  return {
    sourceCommit,
    productManifestSha256: contextHash(body),
    transportManifestSha256: contextHash(transportBody),
    overlayFiles: overlay.length,
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 4 || args[0] !== '--output' || args[2] !== '--wheel') throw refused();
    console.log(
      JSON.stringify(await preparePdfProductContext({ output: args[1], wheel: args[3] })),
    );
  } catch {
    console.error('PDF product context refused.');
    process.exitCode = 1;
  }
}
