import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { release, arch } from 'node:os';

async function executableIdentity(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await file.stat();
    if (!before.isFile()) throw new Error('Outer executable inventory refused.');
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let bytes = 0;
    for (;;) {
      const result = await file.read(buffer, 0, buffer.length, null);
      if (result.bytesRead === 0) break;
      bytes += result.bytesRead;
      if (bytes > before.size) throw new Error('Outer executable inventory changed.');
      hash.update(buffer.subarray(0, result.bytesRead));
    }
    const after = await file.stat();
    if (
      bytes !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs
    )
      throw new Error('Outer executable inventory changed.');
    return { bytes, sha256: hash.digest('hex') };
  } finally {
    await file.close();
  }
}
export async function pdfOuterInventory() {
  const executables = [];
  for (const [name, path, args] of [
    ['node', process.execPath, ['--version']],
    ['bubblewrap', '/usr/bin/bwrap', ['--version']],
    ['prlimit', '/usr/bin/prlimit', ['--version']],
  ]) {
    const actual = await realpath(path),
      identity = await executableIdentity(actual);
    const version = execFileSync(actual, args, {
      encoding: 'utf8',
      maxBuffer: 4096,
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    executables.push({ name, version, bytes: identity.bytes, sha256: identity.sha256 });
  }
  return {
    scope: 'trusted outer executor inventory; not part of mounted-parser configuration',
    platform: process.platform,
    architecture: arch(),
    kernelRelease: release(),
    executables,
  };
}
