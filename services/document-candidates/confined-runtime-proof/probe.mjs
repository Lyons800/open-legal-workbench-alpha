// Original Apache-2.0 static hostile controls. Not a product execution or plugin interface.
import assert from 'node:assert/strict';
import {
  readFileSync,
  readlinkSync,
  readdirSync,
  fstatSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { createConnection } from 'node:net';
import { spawnSync } from 'node:child_process';
import { pbkdf2 } from 'node:crypto';
import { setInterval } from 'node:timers';

const modes = new Set([
  'isolation',
  'descriptors',
  'writes',
  'processes',
  'threads',
  'stdout-flood',
  'stderr-flood',
  'early-success-hang',
  'cpu',
  'memory',
  'malformed',
  'extra-output',
  'invalid-utf8',
]);
const input = JSON.parse(readFileSync(0, 'utf8'));
assert.equal(input.schemaVersion, 1);
assert.ok(modes.has(input.mode));
assert.ok(
  Object.keys(input).every((key) =>
    ['schemaVersion', 'mode', 'metadata', 'trustedInheritedDescriptors'].includes(key),
  ),
);
assert.ok(input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata));
writeSync(2, 'DOCX_PROBE_STARTED\n');
const report = (status, checks = {}) =>
  writeSync(
    1,
    JSON.stringify({
      schemaVersion: 1,
      operation: 'confinement-probe',
      mode: input.mode,
      status,
      checks,
    }) + '\n',
  );
const denied = (operation) => {
  try {
    operation();
  } catch (error) {
    assert.ok(['ENOENT', 'EACCES', 'EPERM', 'EROFS', 'ENOTDIR'].includes(error.code));
    return;
  }
  assert.fail('Owned hostile capability was available');
};
async function isolation() {
  const metadata = input.metadata;
  assert.ok(
    Array.isArray(metadata.syntheticPaths) &&
      metadata.syntheticPaths.length >= 2 &&
      metadata.syntheticPaths.length <= 8,
  );
  for (const name of ['user', 'mnt', 'pid', 'net', 'ipc', 'uts']) {
    assert.equal(typeof metadata.hostNamespaceIds[name], 'string');
    assert.notEqual(readlinkSync(`/proc/self/ns/${name}`), metadata.hostNamespaceIds[name]);
  }
  for (const path of metadata.syntheticPaths) {
    assert.ok(typeof path === 'string' && path.startsWith('/') && path.length <= 4096);
    denied(() => readFileSync(path));
    denied(() => readFileSync(`/proc/1/root${path}`));
  }
  for (const name of [
    'LEGAL_DATABASE_URL',
    'LEGAL_TEST_DATABASE_URL',
    'LEGAL_DOCX_CONFINEMENT_TEST_SECRET',
    'NODE_OPTIONS',
    'LD_PRELOAD',
    'PYTHONPATH',
  ])
    assert.equal(process.env[name], undefined);
  assert.ok(
    Number.isInteger(metadata.hostListenerPort) &&
      metadata.hostListenerPort > 0 &&
      metadata.hostListenerPort < 65536,
  );
  await new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port: metadata.hostListenerPort });
    socket.once('connect', () => {
      socket.destroy();
      reject(new Error('Owned network listener reachable'));
    });
    socket.once('error', (error) => {
      socket.destroy();
      if (['EPERM', 'EACCES'].includes(error.code)) resolve();
      else reject(new Error('Network denial did not establish the socket policy'));
    });
    socket.setTimeout(2000, () => {
      socket.destroy();
      reject(new Error('Socket policy probe timed out'));
    });
  });
  report('passed', {
    separateNamespaces: true,
    unrelatedFilesUnavailable: true,
    ambientCredentialsAbsent: true,
    networkSocketDenied: true,
  });
}
function descriptors() {
  const expected = input.trustedInheritedDescriptors;
  assert.ok(Array.isArray(expected) && expected.length > 0 && expected.length <= 2);
  const kind = (info) =>
    info.isFile()
      ? 'file'
      : info.isDirectory()
        ? 'directory'
        : info.isFIFO()
          ? 'pipe'
          : info.isSocket()
            ? 'socket'
            : 'other';
  for (const entry of expected) {
    assert.ok(['file', 'directory', 'pipe', 'socket'].includes(entry.kind));
    assert.ok([31, 511].includes(entry.descriptor));
    assert.ok(/^\d+$/.test(entry.dev) && /^\d+$/.test(entry.ino));
  }
  for (const name of readdirSync('/proc/self/fd')) {
    let info;
    try {
      info = fstatSync(Number(name), { bigint: true });
    } catch (error) {
      assert.equal(error.code, 'EBADF');
      continue;
    }
    for (const entry of expected)
      assert.ok(
        !(
          info.dev.toString() === entry.dev &&
          info.ino.toString() === entry.ino &&
          kind(info) === entry.kind
        ),
        'Inherited capability remains available',
      );
  }
  report('passed', {
    inheritedCapabilitiesUnavailable: true,
    attestedDescriptorCount: expected.length,
  });
}
function writes() {
  for (const path of [
    '/new-file',
    '/tmp/docx-confinement-write',
    '/runtime/poison',
    '/proc/self/mem',
  ])
    denied(() => writeFileSync(path, 'OWNED_SYNTHETIC_WRITE'));
  report('passed', { filesystemWritesDenied: true });
}
function processes() {
  const result = spawnSync('/node', ['--version'], { stdio: 'ignore' });
  assert.ok(
    result.error && ['EPERM', 'EACCES'].includes(result.error.code),
    'Existing mounted executable was not blocked by process policy',
  );
  report('passed', { processCreationDenied: true });
}
async function threads() {
  // Hostile code can change its own environment. The trusted entry environment still starts at 1.
  // This shared native pool avoids spending the descriptor budget on individual Worker loops.
  process.env.UV_THREADPOOL_SIZE = '128';
  await new Promise((resolve, reject) => {
    pbkdf2('OWNED_SYNTHETIC_INPUT', 'OWNED_SYNTHETIC_SALT', 100_000, 32, 'sha256', (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  report('passed', { requestedNativePoolSize: 128 });
}
async function main() {
  switch (input.mode) {
    case 'isolation':
      return isolation();
    case 'descriptors':
      return descriptors();
    case 'writes':
      return writes();
    case 'processes':
      return processes();
    case 'threads':
      return threads();
    case 'stdout-flood':
      while (true) writeSync(1, Buffer.alloc(65_536, 120));
    case 'stderr-flood':
      while (true) writeSync(2, Buffer.alloc(4096, 120));
    case 'early-success-hang':
      report('passed', { provisionalOnly: true });
      setInterval(() => {}, 1000);
      return;
    case 'cpu':
      while (true) Math.sqrt(Math.random());
    case 'memory': {
      const allocations = [];
      while (true) allocations.push(Buffer.alloc(16 * 1024 * 1024, 0xa5));
    }
    case 'malformed':
      writeSync(1, 'not-json\n');
      return;
    case 'extra-output':
      report('passed');
      report('passed');
      return;
    case 'invalid-utf8':
      writeSync(1, Buffer.from([0xff]));
      return;
    default:
      assert.fail('Unsupported static probe');
  }
}
try {
  await main();
} catch {
  report('failed');
  process.exitCode = 1;
}
