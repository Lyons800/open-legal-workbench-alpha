import { constants } from 'node:fs';
import { open, realpath, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const refused = () => new Error('Container transfer identity refused.');
const digest = /^[a-f0-9]{64}$/u;
const commit = /^[a-f0-9]{40}$/u;
const image = /^sha256:[a-f0-9]{64}$/u;
const validCommit = (value) =>
  typeof value === 'string' && value.length === 40 && commit.test(value);
const validImage = (value) => typeof value === 'string' && value.length === 71 && image.test(value);

async function canonical(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || resolve(path) !== path) throw refused();
  if ((await realpath(path)) !== path) throw refused();
}

async function readOwned(path, limit, hashOnly = false) {
  await canonical(path);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.size < 1 || stat.size > limit)
      throw refused();
    const sha = createHash('sha256');
    const chunks = [];
    const buffer = Buffer.alloc(65_536);
    let size = 0;
    for (;;) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > limit) throw refused();
      sha.update(buffer.subarray(0, bytesRead));
      if (!hashOnly) chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
    }
    if (size !== stat.size) throw refused();
    return {
      bytes: size,
      sha256: sha.digest('hex'),
      value: Buffer.concat(chunks).toString('utf8'),
    };
  } finally {
    await file.close();
  }
}

/** Integrity under the CI artifact channel's custody; this is not a signature. */
export async function recordContainerTransfer({ directory, imageId, sourceCommit }) {
  await canonical(directory);
  if (!validImage(imageId) || !validCommit(sourceCommit)) throw refused();
  const archive = await readOwned(join(directory, 'image.tar'), 2_147_483_648, true);
  const report = {
    schemaVersion: 1,
    sourceCommit,
    imageId,
    archiveBytes: archive.bytes,
    archiveSha256: archive.sha256,
  };
  await writeFile(join(directory, 'transfer.json'), `${JSON.stringify(report, null, 2)}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  return report;
}

/** Verify fixed archive bytes and expected source before a fresh runner calls Docker load. */
export async function verifyContainerTransfer({ directory, sourceCommit }) {
  await canonical(directory);
  if (!validCommit(sourceCommit)) throw refused();
  const encoded = await readOwned(join(directory, 'transfer.json'), 4096);
  const report = JSON.parse(encoded.value);
  if (
    !report ||
    Object.keys(report).sort().join(',') !==
      'archiveBytes,archiveSha256,imageId,schemaVersion,sourceCommit' ||
    report.schemaVersion !== 1 ||
    report.sourceCommit !== sourceCommit ||
    !validImage(report.imageId) ||
    !digest.test(report.archiveSha256) ||
    !Number.isSafeInteger(report.archiveBytes) ||
    report.archiveBytes < 1
  )
    throw refused();
  const archive = await readOwned(join(directory, 'image.tar'), 2_147_483_648, true);
  if (archive.bytes !== report.archiveBytes || archive.sha256 !== report.archiveSha256)
    throw refused();
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, directory, sourceCommit, imageId, ...extra] = process.argv.slice(2);
    if (extra.length || !['record', 'verify'].includes(mode) || (mode === 'verify' && imageId))
      throw refused();
    const report = await (mode === 'record' ? recordContainerTransfer : verifyContainerTransfer)({
      directory,
      sourceCommit,
      imageId,
    });
    console.log(JSON.stringify(report));
  } catch {
    console.error('Container transfer identity refused.');
    process.exitCode = 1;
  }
}
