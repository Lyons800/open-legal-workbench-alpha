import assert from 'node:assert/strict';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PDF_OVERLAY_PATHS, pdfOverlayPartition } from './overlay-paths.mjs';
import { verifyInheritedPdfOverlay } from './prepare-context.mjs';
import { contextHash, contextInventory, verifyPdfProductContext } from './verify-context.mjs';

// Physical context controls only: no valid release, package candidate or runtime capability.
async function freezeChildren(root) {
  for (const name of await readdir(root)) {
    const path = join(root, name),
      info = await lstat(path);
    if (info.isDirectory()) {
      await freezeChildren(path);
      await chmod(path, 0o555);
    } else if (info.isFile()) await chmod(path, 0o444);
  }
}
async function fixture(inheritedPaths = []) {
  const root = await mkdtemp(join(tmpdir(), 'owned-pdf-context-')),
    sourceCommit = 'a'.repeat(40);
  await mkdir(join(root, 'base-owned'));
  await writeFile(join(root, 'base-owned/owned.js'), 'owned original base bytes', { mode: 0o444 });
  await symlink('base-owned', join(root, 'owned-alias'));
  for (const path of inheritedPaths) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), 'owned synthetic overlay metadata control: ' + path, {
      mode: 0o444,
    });
  }
  const baseFiles = (await contextInventory(root)).map((row) =>
    row.kind === 'directory'
      ? { path: row.path, type: 'directory' }
      : row.kind === 'symlink'
        ? { path: row.path, type: 'symlink', target: row.target }
        : { path: row.path, type: 'file', bytes: row.bytes, sha256: row.sha256, mode: row.mode },
  );
  const base = JSON.stringify({
    source: { commit: sourceCommit, workspaceDirty: false },
    files: baseFiles,
  });
  await writeFile(join(root, 'release-manifest.json'), base, { mode: 0o444 });
  await writeFile(join(root, 'release-manifest.sha256'), contextHash(base) + '\n', { mode: 0o444 });
  const overlay = [];
  for (const path of PDF_OVERLAY_PATHS) {
    if (inheritedPaths.includes(path)) continue;
    const bytes = Buffer.from('owned synthetic overlay metadata control: ' + path);
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), bytes, { mode: 0o444 });
    overlay.push({ path, bytes: bytes.length, sha256: contextHash(bytes) });
  }
  await freezeChildren(root);
  const manifest = {
    schemaVersion: 1,
    kind: 'pdf-product-runtime-context',
    sourceCommit,
    sourceDirty: false,
    baseReleaseManifestSha256: contextHash(base),
    overlay,
    files: await contextInventory(root),
  };
  await seal(root, manifest);
  return root;
}
async function seal(root, manifest) {
  for (const path of ['pdf-runtime-context.json', 'pdf-runtime-context.sha256'])
    await chmod(join(root, path), 0o644).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  manifest.files = (await contextInventory(root)).filter(
    (row) => !['pdf-runtime-context.json', 'pdf-runtime-context.sha256'].includes(row.path),
  );
  const body = JSON.stringify(manifest) + '\n';
  await writeFile(join(root, 'pdf-runtime-context.json'), body, { mode: 0o444 });
  await writeFile(join(root, 'pdf-runtime-context.sha256'), contextHash(body) + '\n', {
    mode: 0o444,
  });
  await chmod(join(root, 'pdf-runtime-context.json'), 0o444);
  await chmod(join(root, 'pdf-runtime-context.sha256'), 0o444);
}
async function cleanup(root) {
  for (const name of await readdir(root)) {
    const path = join(root, name),
      info = await lstat(path);
    if (info.isDirectory()) {
      await chmod(path, 0o755);
      await cleanup(path);
    }
  }
  await rm(root, { recursive: true, force: true });
}
test('exact original base plus the complete fixed overlay and contained package alias verify', async () => {
  const root = await fixture();
  try {
    assert.equal((await verifyPdfProductContext(root)).sourceCommit, 'a'.repeat(40));
  } finally {
    await cleanup(root);
  }
});
for (const tamper of [
  'changed-bytes',
  'new-directory',
  'nested-manifest-name',
  'new-symlink',
  'mode',
  'changed-base-identity',
  'resealed-changed-base',
  'resealed-deleted-base',
  'resealed-unlisted-overlay',
]) {
  test('product context rejects ' + tamper, async () => {
    const root = await fixture();
    try {
      if (['changed-bytes', 'resealed-changed-base'].includes(tamper)) {
        await chmod(join(root, 'base-owned/owned.js'), 0o644);
        await writeFile(join(root, 'base-owned/owned.js'), 'different');
        await chmod(join(root, 'base-owned/owned.js'), 0o444);
      }
      if (tamper === 'new-directory') await mkdir(join(root, 'undeclared-empty'));
      if (tamper === 'nested-manifest-name') {
        await chmod(join(root, 'base-owned'), 0o755);
        await writeFile(join(root, 'base-owned/pdf-runtime-context.json'), '{}');
        await chmod(join(root, 'base-owned'), 0o555);
      }
      if (tamper === 'new-symlink') await symlink('/etc', join(root, 'escape'));
      if (tamper === 'mode') await chmod(join(root, 'base-owned/owned.js'), 0o644);
      const manifest = JSON.parse(await readFile(join(root, 'pdf-runtime-context.json'), 'utf8'));
      if (tamper === 'changed-base-identity') manifest.baseReleaseManifestSha256 = 'b'.repeat(64);
      if (tamper === 'resealed-deleted-base') {
        await chmod(join(root, 'base-owned'), 0o755);
        await unlink(join(root, 'base-owned/owned.js'));
        await chmod(join(root, 'base-owned'), 0o555);
      }
      if (tamper === 'resealed-unlisted-overlay') {
        const bytes = Buffer.from('owned unlisted payload');
        await writeFile(join(root, 'unlisted.js'), bytes, { mode: 0o444 });
        manifest.overlay.push({
          path: 'unlisted.js',
          bytes: bytes.length,
          sha256: contextHash(bytes),
        });
      }
      if (tamper.startsWith('resealed-') || tamper === 'changed-base-identity')
        await seal(root, manifest);
      await assert.rejects(verifyPdfProductContext(root), /PDF context refused/);
    } finally {
      await cleanup(root);
    }
  });
}
test('a chained relative directory alias cannot resolve to an owned sibling outside the context', async () => {
  const root = await fixture(),
    outside = join(root, '..', 'outside-' + root.split('/').at(-1));
  try {
    await mkdir(outside);
    await symlink('.', join(root, 'b'));
    await symlink('b/../' + outside.split('/').at(-1), join(root, 'a'));
    await assert.rejects(contextInventory(root), /PDF context refused/);
  } finally {
    await cleanup(root);
    await rm(outside, { recursive: true, force: true });
  }
});
test('a self-consistent context cannot claim a different trusted checkout identity', async () => {
  const root = await fixture();
  try {
    await assert.rejects(verifyPdfProductContext(root, 'b'.repeat(40)), /PDF context refused/);
  } finally {
    await cleanup(root);
  }
});

test('verified regular base inheritance plus remaining overlay still covers exact32 without overwrite', async () => {
  const inherited = PDF_OVERLAY_PATHS.slice(0, 3),
    root = await fixture(inherited);
  try {
    const manifest = await verifyPdfProductContext(root);
    assert.equal(manifest.overlay.length, PDF_OVERLAY_PATHS.length - inherited.length);
    const base = JSON.parse(await readFile(join(root, 'release-manifest.json'), 'utf8'));
    const partition = pdfOverlayPartition(base.files);
    assert.deepEqual(partition.inherited.map((row) => row.path).sort(), [...inherited].sort());
    assert.equal(partition.remaining.length + partition.inherited.length, 32);
    assert.ok(manifest.overlay.every((row) => !inherited.includes(row.path)));
  } finally {
    await cleanup(root);
  }
});
for (const tamper of ['duplicate-inherited', 'omitted-remaining', 'wrong-mode', 'symlink'])
  test('inherited PDF union rejects ' + tamper, async () => {
    const inherited = PDF_OVERLAY_PATHS[0],
      root = await fixture([inherited]);
    try {
      const manifest = JSON.parse(await readFile(join(root, 'pdf-runtime-context.json'), 'utf8'));
      const base = JSON.parse(await readFile(join(root, 'release-manifest.json'), 'utf8'));
      const row = base.files.find((row) => row.path === inherited);
      if (tamper === 'duplicate-inherited')
        manifest.overlay.push({ path: row.path, bytes: row.bytes, sha256: row.sha256 });
      if (tamper === 'omitted-remaining') {
        const omitted = manifest.overlay.pop();
        await chmod(join(root, omitted.path, '..'), 0o755);
        await unlink(join(root, omitted.path));
        await chmod(join(root, omitted.path, '..'), 0o555);
      }
      if (tamper === 'wrong-mode' || tamper === 'symlink') {
        if (tamper === 'wrong-mode') {
          await chmod(join(root, inherited), 0o644);
          row.mode = 0o644;
        } else {
          await chmod(join(root, inherited, '..'), 0o755);
          await unlink(join(root, inherited));
          await symlink('../../../../../base-owned', join(root, inherited));
          await chmod(join(root, inherited, '..'), 0o555);
          delete row.bytes;
          delete row.sha256;
          delete row.mode;
          row.type = 'symlink';
          row.target = '../../../../../base-owned';
        }
        for (const name of ['release-manifest.json', 'release-manifest.sha256'])
          await chmod(join(root, name), 0o644);
        const bytes = JSON.stringify(base);
        await writeFile(join(root, 'release-manifest.json'), bytes);
        await writeFile(join(root, 'release-manifest.sha256'), contextHash(bytes) + '\n');
        for (const name of ['release-manifest.json', 'release-manifest.sha256'])
          await chmod(join(root, name), 0o444);
        manifest.baseReleaseManifestSha256 = contextHash(bytes);
      }
      await seal(root, manifest);
      await assert.rejects(verifyPdfProductContext(root), /PDF context refused/);
    } finally {
      await cleanup(root);
    }
  });
test('inherited equality check refuses source-byte mismatch, noncanonical mode and aliases without modifying base', async () => {
  const root = await mkdtemp(join(tmpdir(), 'owned-pdf-inherited-'));
  const target = join(root, 'owned.js'),
    bytes = Buffer.from('owned exact base');
  await writeFile(target, bytes, { mode: 0o444 });
  const record = { path: 'owned.js', bytes: bytes.length, sha256: contextHash(bytes), mode: 0o444 };
  try {
    await verifyInheritedPdfOverlay(target, bytes, record);
    await assert.rejects(
      verifyInheritedPdfOverlay(target, Buffer.from('different bytes'), record),
      /refused/,
    );
    assert.deepEqual(await readFile(target), bytes);
    await chmod(target, 0o644);
    await assert.rejects(verifyInheritedPdfOverlay(target, bytes, record), /refused/);
    await chmod(target, 0o444);
    const alias = join(root, 'alias.js');
    await symlink('owned.js', alias);
    await assert.rejects(verifyInheritedPdfOverlay(alias, bytes, record), /refused/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
