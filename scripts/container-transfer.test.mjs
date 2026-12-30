import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { recordContainerTransfer, verifyContainerTransfer } from './container-transfer.mjs';

const sourceCommit = 'a'.repeat(40);
const imageId = `sha256:${'b'.repeat(64)}`;
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'legal-container-transfer-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'image.tar'), 'Owned synthetic archive identity fixture.');
  return { directory, sourceCommit, imageId };
}

test('transfer binds exact source, immutable image and archive bytes without overwriting a record', async (t) => {
  const config = await fixture(t);
  const report = await recordContainerTransfer(config);
  assert.deepEqual(await verifyContainerTransfer(config), report);
  await assert.rejects(recordContainerTransfer(config), { code: 'EEXIST' });
  assert.deepEqual(JSON.parse(await readFile(join(config.directory, 'transfer.json'))), report);
  await assert.rejects(verifyContainerTransfer({ ...config, sourceCommit: 'c'.repeat(40) }));
  await writeFile(join(config.directory, 'image.tar'), 'Substituted archive.');
  await assert.rejects(verifyContainerTransfer(config));
});

test('transfer rejects injected image arguments, mutable references and unexpected descriptor authority', async (t) => {
  const config = await fixture(t);
  for (const invalid of [
    'latest',
    '--privileged',
    `${imageId} --network host`,
    `${imageId}\n`,
    'sha256:1',
  ])
    await assert.rejects(recordContainerTransfer({ ...config, imageId: invalid }));
  await recordContainerTransfer(config);
  const path = join(config.directory, 'transfer.json');
  const report = JSON.parse(await readFile(path));
  for (const mutation of [
    { ...report, archive: '/unowned/other.tar' },
    { ...report, schemaVersion: 2 },
    { ...report, archiveBytes: 1 },
    { ...report, archiveSha256: '0'.repeat(64) },
    { ...report, imageId: 'latest' },
  ]) {
    await writeFile(path, JSON.stringify(mutation));
    await assert.rejects(verifyContainerTransfer(config));
  }
});

test('transfer refuses symlinked or empty archives and noncanonical input paths', async (t) => {
  const config = await fixture(t);
  const path = join(config.directory, 'image.tar');
  await rm(path);
  const elsewhere = join(config.directory, 'other.tar');
  await writeFile(elsewhere, 'Owned bytes outside the fixed archive leaf.');
  await symlink(elsewhere, path);
  await assert.rejects(recordContainerTransfer(config));
  await rm(path);
  await writeFile(path, '');
  await assert.rejects(recordContainerTransfer(config));
  await assert.rejects(
    recordContainerTransfer({ ...config, directory: `${config.directory}/../other` }),
  );
});
