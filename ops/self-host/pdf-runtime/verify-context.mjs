import { PDF_OVERLAY_PATHS, PDF_OVERLAY_FILE_MODE, pdfOverlayPartition } from './overlay-paths.mjs';
import { verifyRelease } from '../verify-release.mjs';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, readlink, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

export const contextHash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export async function contextInventory(root) {
  const rows = [];
  async function visit(directory, prefix) {
    for (const name of (await readdir(directory)).sort()) {
      const path = join(directory, name),
        logical = prefix ? prefix + '/' + name : name;
      if (!/^[A-Za-z0-9_.@/+:-]+$/.test(logical)) throw new Error('PDF context refused.');
      const info = await lstat(path);
      if (info.isDirectory()) {
        rows.push({ path: logical, kind: 'directory', mode: info.mode & 0o7777 });
        await visit(path, logical);
      } else if (info.isSymbolicLink()) {
        const target = await readlink(path),
          actual = resolve(dirname(path), target),
          rel = relative(root, actual);
        if (isAbsolute(target) || rel === '..' || rel.startsWith('../'))
          throw new Error('PDF context refused.');
        const physical = await realpath(path),
          physicalRelative = relative(root, physical);
        if (
          physicalRelative === '..' ||
          physicalRelative.startsWith('../') ||
          isAbsolute(physicalRelative) ||
          !(await lstat(physical)).isDirectory()
        )
          throw new Error('PDF context refused.');
        rows.push({ path: logical, kind: 'symlink', target });
      } else if (info.isFile())
        rows.push({
          path: logical,
          kind: 'file',
          bytes: info.size,
          sha256: contextHash(await readFile(path)),
          mode: info.mode & 0o7777,
        });
      else throw new Error('PDF context refused.');
    }
  }
  await visit(root, '');
  return rows;
}
export async function verifyPdfProductContext(root, expectedSourceCommit) {
  if (!isAbsolute(root) || resolve(root) !== root || (await realpath(root)) !== root)
    throw new Error('PDF context refused.');
  const info = await lstat(join(root, 'pdf-runtime-context.json'));
  if (!info.isFile() || info.isSymbolicLink() || info.size > 4 * 1024 * 1024)
    throw new Error('PDF context refused.');
  const bytes = await readFile(join(root, 'pdf-runtime-context.json'));
  const digest = (await readFile(join(root, 'pdf-runtime-context.sha256'), 'utf8')).trim();
  if (!/^[a-f0-9]{64}$/.test(digest) || contextHash(bytes) !== digest)
    throw new Error('PDF context refused.');
  const manifest = JSON.parse(bytes);
  if (
    manifest.schemaVersion !== 1 ||
    manifest.kind !== 'pdf-product-runtime-context' ||
    !/^[a-f0-9]{40}$/.test(manifest.sourceCommit) ||
    manifest.sourceDirty !== false ||
    !Array.isArray(manifest.files)
  )
    throw new Error('PDF context refused.');
  if (
    expectedSourceCommit !== undefined &&
    (!/^[a-f0-9]{40}$/.test(expectedSourceCommit) || manifest.sourceCommit !== expectedSourceCommit)
  )
    throw new Error('PDF context refused.');
  const baseBytes = await readFile(join(root, 'release-manifest.json'));
  const base = JSON.parse(baseBytes);
  if (
    contextHash(baseBytes) !== manifest.baseReleaseManifestSha256 ||
    base.source?.commit !== manifest.sourceCommit ||
    base.source?.workspaceDirty !== false
  )
    throw new Error('PDF context refused.');
  const actual = (await contextInventory(root)).filter(
    (item) => !['pdf-runtime-context.json', 'pdf-runtime-context.sha256'].includes(item.path),
  );
  if (JSON.stringify(actual) !== JSON.stringify(manifest.files))
    throw new Error('PDF context refused.');
  validateProductUnion(
    manifest,
    base,
    baseBytes,
    actual,
    await readFile(join(root, 'release-manifest.sha256')),
  );
  return manifest;
}

export async function verifyPdfBuildContext(root, expectedSourceCommit) {
  if (!isAbsolute(root) || resolve(root) !== root || (await realpath(root)) !== root)
    throw new Error('PDF build context refused.');
  if (!/^[a-f0-9]{40}$/.test(expectedSourceCommit ?? ''))
    throw new Error('PDF build context refused.');
  const bytes = await readFile(join(root, 'transport-manifest.json'));
  const digest = (await readFile(join(root, 'transport-manifest.sha256'), 'utf8')).trim();
  const manifest = JSON.parse(bytes);
  if (
    contextHash(bytes) !== digest ||
    manifest.kind !== 'pdf-product-container-build-context' ||
    manifest.sourceCommit !== expectedSourceCommit ||
    contextHash(await readFile(join(root, 'Dockerfile'))) !==
      contextHash(await readFile(new URL('./Dockerfile', import.meta.url)))
  )
    throw new Error('PDF build context refused.');
  const actual = (await contextInventory(root)).filter(
    (item) => !['transport-manifest.json', 'transport-manifest.sha256'].includes(item.path),
  );
  if (JSON.stringify(actual) !== JSON.stringify(manifest.files))
    throw new Error('PDF build context refused.');
  await verifyRelease({ directory: join(root, 'base-release') });
  const retained = await readFile(join(root, 'base-release/release-manifest.json'));
  const product = await verifyPdfProductContext(join(root, 'product'), expectedSourceCommit);
  if (contextHash(retained) !== product.baseReleaseManifestSha256)
    throw new Error('PDF build context refused.');
  if (
    product.sourceCommit !== manifest.sourceCommit ||
    (await readFile(join(root, 'product/pdf-runtime-context.sha256'), 'utf8')).trim() !==
      manifest.productManifestSha256
  )
    throw new Error('PDF build context refused.');
  return manifest;
}

function validateProductUnion(manifest, base, baseBytes, actual, baseDigestBytes) {
  const refused = () => {
    throw new Error('PDF context refused.');
  };
  if (
    !Array.isArray(base.files) ||
    base.files.length > 16384 ||
    !Array.isArray(manifest.overlay) ||
    manifest.overlay.length > PDF_OVERLAY_PATHS.length
  )
    refused();
  const partition = pdfOverlayPartition(base.files);
  if (manifest.overlay.length !== partition.remaining.length) refused();
  const expected = new Map();
  const safe = (path) =>
    typeof path === 'string' &&
    path.length <= 512 &&
    /^[A-Za-z0-9_.@/+:-]+$/.test(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..');
  const insert = (row) => {
    if (!safe(row.path) || expected.has(row.path)) refused();
    expected.set(row.path, row);
  };
  for (const row of base.files) {
    if (row.type === 'directory') insert({ path: row.path, kind: 'directory', mode: 0o555 });
    else if (row.type === 'file') {
      if (
        !Number.isSafeInteger(row.bytes) ||
        row.bytes < 0 ||
        !Number.isSafeInteger(row.mode) ||
        !/^[a-f0-9]{64}$/.test(row.sha256)
      )
        refused();
      insert({
        path: row.path,
        kind: 'file',
        bytes: row.bytes,
        sha256: row.sha256,
        mode: row.mode,
      });
    } else if (row.type === 'symlink' && typeof row.target === 'string')
      insert({ path: row.path, kind: 'symlink', target: row.target });
    else refused();
  }
  if (baseDigestBytes.toString('utf8') !== contextHash(baseBytes) + '\n') refused();
  insert({
    path: 'release-manifest.json',
    kind: 'file',
    bytes: baseBytes.length,
    sha256: contextHash(baseBytes),
    mode: 0o444,
  });
  insert({
    path: 'release-manifest.sha256',
    kind: 'file',
    bytes: baseDigestBytes.length,
    sha256: contextHash(baseDigestBytes),
    mode: 0o444,
  });
  const overlay = new Set();
  for (const row of manifest.overlay) {
    if (
      !row ||
      Object.keys(row).sort().join(',') !== 'bytes,path,sha256' ||
      !partition.remaining.includes(row.path) ||
      overlay.has(row.path) ||
      !Number.isSafeInteger(row.bytes) ||
      row.bytes < 0 ||
      row.bytes > 64 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(row.sha256)
    )
      refused();
    overlay.add(row.path);
    insert({ path: row.path, kind: 'file', bytes: row.bytes, sha256: row.sha256, mode: 0o444 });
    const parts = row.path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join('/');
      if (expected.has(parent)) {
        if (expected.get(parent).kind !== 'directory') refused();
      } else expected.set(parent, { path: parent, kind: 'directory', mode: 0o555 });
    }
  }
  for (const path of PDF_OVERLAY_PATHS) {
    const row = expected.get(path);
    if (!row || row.kind !== 'file' || row.mode !== PDF_OVERLAY_FILE_MODE) refused();
  }
  if (actual.length !== expected.size) refused();
  for (const row of actual)
    if (JSON.stringify(row) !== JSON.stringify(expected.get(row.path))) refused();
}
