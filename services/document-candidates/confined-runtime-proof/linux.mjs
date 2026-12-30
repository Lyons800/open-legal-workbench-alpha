// Original Apache-2.0 experiment. A fixed OS adapter, never a product command or fallback.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { TextDecoder } from 'node:util';
import { failureIdentity, validateFailureDiagnostic, parseProjectRequest } from './protocol.mjs';
import { parseCandidateRequest } from '../confined-candidate-proof/protocol.mjs';

const supervisor = fileURLToPath(new URL('./supervisor.py', import.meta.url));
const MAX_INPUT = 12 * 1024 * 1024;
const MAX_CONTROL_OUTPUT = 2 * 1024 * 1024;
const MAX_CONTROL_ERROR = 4096;
const controllerEnvironment = () => ({
  PATH: '/usr/bin:/bin',
  LANG: 'C.UTF-8',
  LC_ALL: 'C.UTF-8',
  XDG_RUNTIME_DIR: `/run/user/${process.getuid()}`,
  DBUS_SESSION_BUS_ADDRESS: `unix:path=/run/user/${process.getuid()}/bus`,
});

export class ConfinedRuntimeError extends Error {
  constructor(resourceObservation, failureDiagnostic) {
    super('DOCX_RUNTIME_UNAVAILABLE');
    this.name = 'ConfinedRuntimeError';
    if (resourceObservation !== undefined) this.resourceObservation = resourceObservation;
    // Operator diagnostics are intentionally absent from ordinary Error serialization.
    if (failureDiagnostic !== undefined)
      Object.defineProperty(this, 'failureDiagnostic', { value: failureDiagnostic });
  }
}

/** Host verification is independent of the supervisor and cannot turn failure into success. */
export function verifyFailureObservation(result, expected, exit, observed) {
  if (result.failureDiagnostic === undefined) return undefined;
  if (
    !expected ||
    result.schemaVersion !== 1 ||
    result.status !== 'unavailable' ||
    result.stdoutBase64 !== '' ||
    !Array.isArray(result.inheritedDescriptorReceipts) ||
    result.inheritedDescriptorReceipts.length !== 0 ||
    exit !== 1 ||
    !observed?.started ||
    !observed.empty ||
    !observed.reaped ||
    !observed.scopeStopped ||
    observed.exitCode !== 1 ||
    observed.signal !== null ||
    observed.timedOut ||
    observed.outputLimit ||
    observed.manifestSha256 !== expected.runtimeManifestSha256 ||
    observed.probeStarted ||
    observed.candidateStarted !== (expected.program === 'candidate') ||
    observed.memoryEvents?.oom !== 0 ||
    observed.memoryEvents?.oom_kill !== 0 ||
    observed.pidsEvents?.max !== 0 ||
    !Object.values(observed.memoryEvents).every((value) => value === 0) ||
    !Object.values(observed.pidsEvents).every((value) => value === 0)
  )
    throw new ConfinedRuntimeError();
  try {
    return validateFailureDiagnostic(result.failureDiagnostic, expected);
  } catch {
    throw new ConfinedRuntimeError();
  }
}

function observation(value) {
  if (
    !value ||
    value.profileId !== 'linux-docx-node-wasm-v1' ||
    !/^[a-f0-9]{64}$/.test(value.manifestSha256) ||
    value.scopeMemoryMax !== 1_610_612_736 ||
    value.scopeTasksMax !== 96 ||
    value.jobMemoryMax !== 1_073_741_824 ||
    value.jobTasksMax !== 64 ||
    value.cpuMax !== '100000 100000' ||
    value.memorySwapMax !== 0 ||
    value.wallSeconds !== 20 ||
    !Number.isSafeInteger(value.cpuUsageUsec) ||
    value.cpuUsageUsec < 0 ||
    ![
      'started',
      'probeStarted',
      'candidateStarted',
      'timedOut',
      'outputLimit',
      'empty',
      'reaped',
    ].every((name) => typeof value[name] === 'boolean') ||
    ![value.exitCode, value.signal].every(
      (number) => number === null || (Number.isSafeInteger(number) && number >= 0 && number <= 255),
    ) ||
    !value.memoryEvents ||
    !value.pidsEvents ||
    !Object.entries(value.memoryEvents).every(
      ([name, count]) =>
        ['low', 'high', 'max', 'oom', 'oom_kill', 'oom_group_kill', 'sock_throttled'].includes(
          name,
        ) &&
        Number.isSafeInteger(count) &&
        count >= 0,
    ) ||
    !Object.entries(value.pidsEvents).every(
      ([name, count]) => name === 'max' && Number.isSafeInteger(count) && count >= 0,
    )
  )
    throw new ConfinedRuntimeError();
  return value;
}

function receipts(value) {
  if (
    !Array.isArray(value) ||
    value.length > 2 ||
    !value.every(
      (row) =>
        row &&
        ['file', 'directory', 'pipe', 'socket'].includes(row.kind) &&
        [31, 511].includes(row.descriptor) &&
        /^[0-9]{1,30}$/.test(row.dev) &&
        /^[0-9]{1,30}$/.test(row.ino),
    )
  )
    throw new ConfinedRuntimeError();
  return value;
}

async function unitAction(unit, args) {
  return await new Promise((resolve) => {
    const child = spawn('/usr/bin/systemctl', ['--user', ...args, unit], {
      env: controllerEnvironment(),
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const chunks = [];
    let size = 0;
    let failed = false;
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024) {
        failed = true;
        child.kill('SIGKILL');
      } else chunks.push(chunk);
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.once('error', () => {
      clearTimeout(timer);
      resolve({ code: null, stdout: '' });
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      resolve({ code: failed ? null : code, stdout: Buffer.concat(chunks).toString('utf8') });
    });
  });
}

/** No arbitrary commands, mounts, environment, limits or system configuration are accepted. */
export async function runConfined({
  bundleDirectory,
  manifestSha256,
  input,
  program,
  inheritedDescriptors = [],
  signal,
  onProbeStarted,
}) {
  if (
    process.platform !== 'linux' ||
    process.arch !== 'x64' ||
    typeof process.getuid !== 'function' ||
    process.getuid() === 0 ||
    typeof bundleDirectory !== 'string' ||
    typeof manifestSha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(manifestSha256) ||
    !(input instanceof Uint8Array) ||
    input.byteLength < 1 ||
    input.byteLength > MAX_INPUT ||
    !['project', 'probe', 'candidate'].includes(program) ||
    (onProbeStarted !== undefined &&
      (program !== 'probe' || typeof onProbeStarted !== 'function')) ||
    !Array.isArray(inheritedDescriptors) ||
    inheritedDescriptors.length > 2 ||
    (program !== 'probe' && inheritedDescriptors.length !== 0) ||
    !inheritedDescriptors.every(
      (row) =>
        row &&
        Object.keys(row).sort().join(',') === 'descriptor,kind' &&
        ['file', 'directory', 'pipe', 'socket'].includes(row.kind) &&
        [31, 511].includes(row.descriptor),
    ) ||
    new Set(inheritedDescriptors.map((row) => row.descriptor)).size !== inheritedDescriptors.length
  )
    throw new ConfinedRuntimeError();
  // Capture before any asynchronous process startup; later caller mutation is irrelevant.
  const wire = Buffer.from(
    JSON.stringify({
      inputBase64: Buffer.from(input).toString('base64'),
      inheritedDescriptors: inheritedDescriptors.map((row) => ({ ...row })),
    }) + '\n',
  );
  let expectedDiagnostic;
  if (program !== 'probe') {
    try {
      const bytes = new Uint8Array(Buffer.from(JSON.parse(wire).inputBase64, 'base64'));
      const { request } = (program === 'candidate' ? parseCandidateRequest : parseProjectRequest)(
        bytes,
        manifestSha256,
      );
      expectedDiagnostic = failureIdentity(bytes, manifestSha256, program, request.inputSha256);
    } catch {
      // Prevalidation and malformed identity never gain diagnostic authority.
    }
  }
  let directory;
  try {
    directory = await realpath(bundleDirectory);
    if (directory !== bundleDirectory) throw new ConfinedRuntimeError();
  } catch {
    throw new ConfinedRuntimeError();
  }
  if (signal?.aborted) throw new ConfinedRuntimeError();
  const unit = `legal-docx-proof-${randomUUID().replaceAll('-', '')}.scope`;
  const chunks = [];
  let outputSize = 0;
  let errorSize = 0;
  let controlFailed = false;
  let killing;
  const child = spawn(
    '/usr/bin/systemd-run',
    [
      '--user',
      '--scope',
      '--collect',
      '--quiet',
      `--unit=${unit}`,
      '--property=Delegate=yes',
      '--property=MemoryMax=1610612736',
      '--property=TasksMax=96',
      '--property=CPUQuota=100%',
      '/usr/bin/python3',
      '-I',
      '-B',
      supervisor,
      directory,
      program,
      manifestSha256,
    ],
    { env: controllerEnvironment(), cwd: '/', stdio: ['pipe', 'pipe', 'pipe'], detached: true },
  );
  const fail = () => {
    if (controlFailed) return;
    controlFailed = true;
    killing = (async () => {
      await unitAction(unit, ['kill', '--kill-whom=all', '--signal=SIGKILL']);
      try {
        if (child.pid && child.exitCode === null && child.signalCode === null)
          process.kill(-child.pid, 'SIGKILL');
      } catch {
        // A naturally closed owned process group is already reaped by close below.
      }
    })();
  };
  const cancel = () => {
    child.stdin.write('CANCEL\n');
  };
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  let probeAnnounced = false;
  let controllerDiagnostics = Buffer.alloc(0);
  const timer = setTimeout(fail, 30_000);
  let exit;
  let scopeStopped;
  try {
    exit = await new Promise((resolve) => {
      child.on('error', fail);
      child.stdout.on('data', (chunk) => {
        outputSize += chunk.length;
        if (outputSize > MAX_CONTROL_OUTPUT) fail();
        else if (!controlFailed) chunks.push(chunk);
      });
      child.stderr.on('data', (chunk) => {
        errorSize += chunk.length;
        controllerDiagnostics = Buffer.concat([controllerDiagnostics, chunk]).subarray(
          0,
          MAX_CONTROL_ERROR,
        );
        if (
          !probeAnnounced &&
          controllerDiagnostics.includes(Buffer.from('DOCX_CONFINED_PROBE_STARTED\n'))
        ) {
          probeAnnounced = true;
          try {
            onProbeStarted?.();
          } catch {
            fail();
          }
        }
        if (errorSize > MAX_CONTROL_ERROR) fail();
        // Never disclose raw system-manager, Python, Bubblewrap or child diagnostics.
      });
      child.stdin.on('error', () => {
        // Setup refusals can close input; close supplies the fixed failure.
      });
      child.on('close', resolve);
      child.stdin.write(wire);
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    child.stdin.end();
    await killing;
    await unitAction(unit, ['stop']);
    await unitAction(unit, ['reset-failed']);
    const state = await unitAction(unit, [
      'show',
      '--property=ActiveState',
      '--property=LoadState',
    ]);
    const fields = Object.fromEntries(
      state.stdout
        .trim()
        .split('\n')
        .map((line) => line.split('=')),
    );
    scopeStopped =
      state.code === 0 && (fields.LoadState === 'not-found' || fields.ActiveState === 'inactive');
  }
  if (controlFailed || !scopeStopped || ![0, 1].includes(exit)) throw new ConfinedRuntimeError();
  let result;
  try {
    result = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new ConfinedRuntimeError();
  }
  if (result?.schemaVersion !== 1 || !['completed', 'unavailable'].includes(result.status))
    throw new ConfinedRuntimeError();
  const observed =
    result.resourceObservation === undefined ? undefined : observation(result.resourceObservation);
  if (observed) observed.scopeStopped = true;
  if (signal?.aborted) throw new ConfinedRuntimeError(observed);
  const diagnostic = verifyFailureObservation(result, expectedDiagnostic, exit, observed);
  if (exit !== 0 || result.status !== 'completed')
    throw new ConfinedRuntimeError(observed, diagnostic);
  if (
    !observed?.started ||
    !observed.empty ||
    !observed.reaped ||
    (program === 'candidate' && !observed.candidateStarted)
  )
    throw new ConfinedRuntimeError(observed);
  if (
    typeof result.stdoutBase64 !== 'string' ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(result.stdoutBase64)
  )
    throw new ConfinedRuntimeError(observed);
  const stdout = Buffer.from(result.stdoutBase64, 'base64');
  if (stdout.length > 1024 * 1024) throw new ConfinedRuntimeError(observed);
  return {
    stdout: new Uint8Array(stdout),
    resourceObservation: observed,
    inheritedDescriptorReceipts: receipts(result.inheritedDescriptorReceipts),
  };
}
