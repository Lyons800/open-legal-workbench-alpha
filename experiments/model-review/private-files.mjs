import { lstat, open, realpath, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MAX_JSON_BYTES, assertPrivateInput, readBoundedJson } from './harness.mjs';

const invalid = () => {
  throw new Error('PRIVATE_ARTIFACT_IO_INVALID');
};

export async function privateParent(path) {
  if (typeof path !== 'string' || !path.trim() || path.length > 4096) invalid();
  assertPrivateInput(path);
  const parent = dirname(resolve(path));
  const stat = await lstat(parent);
  if (
    !stat.isDirectory() ||
    (await realpath(parent)) !== parent ||
    (stat.mode & 0o077) !== 0 ||
    (typeof process.getuid === 'function' && stat.uid !== process.getuid())
  )
    invalid();
}

export async function privateJson(path, maximum = MAX_JSON_BYTES) {
  await privateParent(path);
  return readBoundedJson(path, maximum);
}

export async function privateInput(path, maximum = MAX_JSON_BYTES) {
  return (await privateJson(path, maximum)).value;
}

export async function writePrivateArtifact(path, artifact) {
  await privateParent(path);
  const bytes = `${JSON.stringify(artifact, null, 2)}\n`;
  if (Buffer.byteLength(bytes) > MAX_JSON_BYTES) invalid();
  await writeFile(resolve(path), bytes, { flag: 'wx', mode: 0o600 });
}

/** Bounded immutable snapshot of an existing private regular file, with no decoding. */
export async function privateBytes(path, maximum) {
  await privateParent(path);
  const absolute = resolve(path);
  const stat = await lstat(absolute);
  if (
    !stat.isFile() ||
    stat.size > maximum ||
    (await realpath(absolute)) !== absolute ||
    (stat.mode & 0o077) !== 0 ||
    (typeof process.getuid === 'function' && stat.uid !== process.getuid())
  )
    invalid();
  const handle = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const current = await handle.stat();
    if (
      !current.isFile() ||
      current.size > maximum ||
      current.ino !== stat.ino ||
      current.dev !== stat.dev ||
      (current.mode & 0o077) !== 0 ||
      (typeof process.getuid === 'function' && current.uid !== process.getuid())
    )
      invalid();
    const buffer = Buffer.alloc(maximum + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      length += bytesRead;
      if (length > maximum) invalid();
      if (!bytesRead) break;
    }
    return Buffer.from(buffer.subarray(0, length));
  } finally {
    await handle.close();
  }
}

export async function newPrivateOutput(path) {
  await privateParent(path);
  try {
    await lstat(resolve(path));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  invalid();
}
