import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { isIPv4 } from 'node:net';
import { isAbsolute, join, resolve, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  runReleaseBrowserWorkflow,
  browserRequestDiagnostic,
  initialBrowserFailureSummary,
} from './self-host-browser-workflow.mjs';
import { containerParserChecks, containerProbeFailureSummary } from './container-parser-probe.mjs';
import {
  packagedMatterProfile,
  packagedMatterPolicySql,
  packagedMatterContainerProgram,
} from './self-host-matter-assistant.mjs';

const project = resolve(import.meta.dirname, '..');
const executeFile = promisify(execFile);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const refused = () => new Error('Owned container verification refused or failed.');
const labelKey = 'org.openlegalworkbench.clean-host';
const purposeKey = 'org.openlegalworkbench.purpose';
const purpose = 'synthetic-clean-host-v1';
const ownership = new WeakMap();

export function cleanHostArguments(args) {
  if (
    args.length !== 4 ||
    args[0] !== '--image' ||
    typeof args[1] !== 'string' ||
    args[1].length !== 71 ||
    !/^sha256:[a-f0-9]{64}$/.test(args[1]) ||
    args[2] !== '--report' ||
    !isAbsolute(args[3]) ||
    resolve(args[3]) !== args[3]
  )
    throw refused();
  return { image: args[1], report: args[3] };
}

const imageOperators = new Set([
  'migrate',
  'identity-provision',
  'identity-link',
  'parserVerify',
  'preflight',
]);

// Fixed parserVerify diagnostic vocabulary. Never interpolate unvalidated child fields.
const parserOperations = new Set(['extraction', 'binding', 'result']);
const parserStages = new Set([
  'invocation',
  'launcher',
  'namespace',
  'identity-map',
  'network',
  'root-propagation',
  'tmpfs-mount',
  'proc-mount',
  'devpts-mount',
  'bind-mount',
  'remount',
  'oldroot-detach',
  'filesystem',
  'pivot-root',
  'seccomp',
  'execution',
  'bootstrap',
  'parser',
  'protocol',
  'unknown',
]);
const parserReasons = new Set([
  'permission-denied',
  'read-only',
  'not-found',
  'invalid-argument',
  'resource-limit',
  'timeout',
  'output-limit',
  'refused',
  'unknown',
]);

/** Project only fixed diagnostic categories; never return process text, paths or input values. */
export function imageOperatorFailureSummary(command, exit, streams = {}) {
  if (
    !imageOperators.has(command) ||
    typeof exit !== 'string' ||
    !/^(?:0|[1-9][0-9]{0,2})$/.test(exit) ||
    exit.length > 3 ||
    Number(exit) > 255
  )
    throw refused();
  const stdout =
    typeof streams.stdout === 'string' && streams.stdout.length <= 65536 ? streams.stdout : '';
  const stderr =
    typeof streams.stderr === 'string' && streams.stderr.length <= 65536 ? streams.stderr : '';
  let category = 'unclassified',
    diagnostic;
  const known = new Map([
    ['Container runtime refused or unavailable.', 'launcher-refused'],
    ['Migration refused or unavailable; database diagnostics were withheld.', 'migration-refused'],
    [
      'Explicit private migration operator configuration refused or unavailable.',
      'migration-configuration-refused',
    ],
    [
      'Identity operation refused or unavailable. No implicit remapping is performed.',
      'identity-refused',
    ],
    ['Identity operator input is invalid or unavailable.', 'identity-input-refused'],
  ]);
  for (const line of stderr.split('\n')) if (known.has(line)) category = known.get(line);
  try {
    if (command === 'parserVerify') {
      const value = JSON.parse(stderr);
      if (
        value.status === 'unavailable' &&
        [undefined, 'linux-bubblewrap-v1', 'linux-container-bubblewrap-v1'].includes(value.profile)
      )
        category = 'parser-unavailable';
      const details = value.diagnostic;
      if (
        category === 'parser-unavailable' &&
        Object.keys(value).every((key) => ['profile', 'status', 'diagnostic'].includes(key)) &&
        details &&
        typeof details === 'object' &&
        !Array.isArray(details) &&
        Object.keys(details).sort().join(',') === 'operation,reason,stage' &&
        parserOperations.has(details.operation) &&
        parserStages.has(details.stage) &&
        parserReasons.has(details.reason)
      ) {
        diagnostic = Object.freeze({
          operation: details.operation,
          stage: details.stage,
          reason: details.reason,
        });
      }
    } else if (command === 'preflight') {
      const value = JSON.parse(stdout);
      if (['unavailable', 'schema-incompatible', 'role-refused'].includes(value.status))
        category = `preflight-${value.status}`;
    }
  } catch {
    /* Unknown diagnostics stay private and unclassified. */
  }
  return Object.freeze({
    command,
    exit: Number(exit),
    category,
    ...(diagnostic ? { diagnostic } : {}),
  });
}
class ImageOperatorFailure extends Error {
  constructor(summary) {
    super(
      `Owned image operator ${summary.command} exited ${summary.exit} (${summary.category}${summary.diagnostic ? `; ${summary.diagnostic.operation}/${summary.diagnostic.stage}/${summary.diagnostic.reason}` : ''}).`,
    );
  }
}

class ImageProbeFailure extends Error {
  constructor(diagnostic, phase = 'probe') {
    super(
      `Owned image parser probe failed (${phase}; ${diagnostic?.stage ?? 'unknown'}/${diagnostic?.reason ?? 'unknown'}).`,
    );
  }
}

class BrowserWorkflowFailure extends Error {
  constructor(summary) {
    super(
      `Owned browser workflow failed (${summary.phase}; token-exchange-${summary.tokenExchange}; ${summary.event}).`,
    );
  }
}

const runtimeInvariants = new Set([
  'image',
  'user',
  'root-filesystem',
  'capabilities',
  'privileged',
  'init',
  'ipc',
  'cgroup',
  'pid',
  'memory',
  'swap',
  'cpu',
  'process-limit',
  'temporary-storage',
  'no-new-privileges',
  'apparmor',
  'seccomp',
  'network',
  'healthcheck',
  'secret-targets',
  'mount-kind',
  'mount-readonly',
  'mount-source',
  'admin-model-environment',
  'worker-identity-environment',
]);
class RuntimePolicyFailure extends Error {
  constructor(service, invariant) {
    super(`Owned container runtime policy refused (${service}; ${invariant}).`);
  }
}
export function requireRuntimeInvariant(service, invariant, operation) {
  if (!['api', 'ingestion'].includes(service) || !runtimeInvariants.has(invariant)) throw refused();
  try {
    operation();
  } catch {
    throw new RuntimePolicyFailure(service, invariant);
  }
}
class RuntimeServiceExit extends Error {
  constructor(service, exitCode) {
    super(`Owned container runtime stopped (${service}; exit ${exitCode}).`);
  }
}
export function requireRuntimeRunning(service, state) {
  if (!['api', 'ingestion'].includes(service)) throw refused();
  if (state?.Running !== true)
    throw new RuntimeServiceExit(
      service,
      Number.isInteger(state?.ExitCode) && state.ExitCode >= 0 && state.ExitCode <= 255
        ? state.ExitCode
        : 'unknown',
    );
}

export function containerHealthcheckState(info) {
  const test = info?.Config?.Healthcheck?.Test;
  if (test === undefined || test === null) return 'absent';
  if (JSON.stringify(test) === JSON.stringify(['NONE'])) return 'none';
  if (
    JSON.stringify(test) ===
    JSON.stringify(['CMD', '/usr/local/bin/node', '/opt/container/healthcheck.mjs'])
  )
    return 'api';
  return 'other';
}

/** Every cleanup capability is minted only after this controller's successful creation. */
export class OwnedDockerResources {
  constructor(execute, runId = randomUUID().replaceAll('-', '')) {
    if (typeof runId !== 'string' || runId.length !== 32 || !/^[a-f0-9]{32}$/.test(runId))
      throw refused();
    ownership.set(this, { execute, runId, records: [], identities: new Map(), counter: 0 });
  }
  async create(kind, args) {
    const state = ownership.get(this);
    if (!['container', 'network', 'volume'].includes(kind)) throw refused();
    const name = `legal-clean-${state.runId}-${++state.counter}`;
    const command = kind === 'container' ? ['create'] : [kind, 'create'];
    const output = (
      await state.execute([
        ...command,
        '--label',
        `${labelKey}=${state.runId}`,
        '--label',
        `${purposeKey}=${purpose}`,
        ...(kind === 'container' ? ['--name', name, ...args] : [...args, name]),
      ])
    ).trim();
    if (kind === 'volume' ? output !== name : !/^[a-f0-9]{64}$/.test(output)) throw refused();
    const record = Object.freeze({ kind, name, id: output });
    state.records.push(record);
    await this.inspect(record);
    return record;
  }
  ownedContainerIds() {
    return ownership
      .get(this)
      .records.filter((record) => record.kind === 'container')
      .map((record) => record.id);
  }
  async inspect(record) {
    const state = ownership.get(this);
    if (!state.records.includes(record)) throw refused();
    const value = JSON.parse(await state.execute([record.kind, 'inspect', record.id]));
    if (!Array.isArray(value) || value.length !== 1) throw refused();
    const item = value[0];
    const labels = record.kind === 'container' ? item.Config?.Labels : item.Labels;
    if (
      labels?.[labelKey] !== state.runId ||
      labels?.[purposeKey] !== purpose ||
      (record.kind === 'container'
        ? item.Name !== `/${record.name}` || item.Id !== record.id
        : record.kind === 'network'
          ? item.Name !== record.name || item.Id !== record.id
          : item.Name !== record.name)
    )
      throw refused();
    if (record.kind === 'volume') {
      if (typeof item.CreatedAt !== 'string' || !Number.isFinite(Date.parse(item.CreatedAt)))
        throw refused();
      const identity = state.identities.get(record);
      if (identity !== undefined && identity !== item.CreatedAt) throw refused();
      state.identities.set(record, item.CreatedAt);
    }
    return item;
  }
  async stop(record) {
    const item = await this.inspect(record);
    if (record.kind !== 'container') throw refused();
    if (item.State?.Running) await ownership.get(this).execute(['stop', '--time', '15', record.id]);
  }
  async cleanup() {
    const state = ownership.get(this);
    // Containers must be gone before their volumes/network. No adoption, prune or forced removal.
    for (const kind of ['container', 'volume', 'network'])
      for (const record of [...state.records].reverse().filter((record) => record.kind === kind)) {
        await this.inspect(record);
        if (kind === 'container') await this.stop(record);
        await state.execute([
          kind === 'container' ? 'rm' : kind,
          ...(kind === 'container' ? [] : ['rm']),
          record.id,
        ]);
        state.records.splice(state.records.indexOf(record), 1);
        state.identities.delete(record);
      }
  }
}

export function applicationContainerPolicy({ network, securityDirectory }) {
  if (
    typeof network !== 'string' ||
    network.length !== 64 ||
    !/^[a-f0-9]{64}$/.test(network) ||
    !isAbsolute(securityDirectory) ||
    resolve(securityDirectory) !== securityDirectory
  )
    throw refused();
  return [
    '--network',
    network,
    '--init',
    '--ipc',
    'private',
    '--cgroupns',
    'private',
    '--user',
    '10001:10001',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges:true',
    '--security-opt',
    `seccomp=${join(securityDirectory, 'seccomp.json')}`,
    '--security-opt',
    'apparmor=legal-workbench-container-v1',
    '--pids-limit',
    '128',
    '--memory',
    '512m',
    '--memory-swap',
    '512m',
    '--cpus',
    '1',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,nodev,size=16777216,mode=1777',
  ];
}

function ipv4Number(value) {
  if (typeof value !== 'string' || !isIPv4(value)) throw refused();
  return value.split('.').reduce((number, octet) => number * 256 + Number(octet), 0) >>> 0;
}
function privateIPv4(value) {
  const number = ipv4Number(value);
  if (!(
    number >>> 24 === 10 ||
    number >>> 20 === 0xac100000 >>> 20 ||
    number >>> 16 === 0xc0a80000 >>> 16
  ))
    throw refused();
  return number;
}
/** Select only the exact owned private bridge endpoint; internal networks never publish host ports. */
export function ownedApiEndpoint({ container, network, expected, ownedContainerIds }) {
  if (
    network.Id !== expected.id ||
    network.Name !== expected.name ||
    network.Internal !== true ||
    network.Driver !== 'bridge' ||
    network.Scope !== 'local' ||
    network.IPAM?.Config?.length !== 1
  )
    throw refused();
  const ipam = network.IPAM.Config[0];
  if (ipam.Subnet !== expected.subnet || ipam.Gateway !== expected.gateway) throw refused();
  const [baseText, prefixText, ...extra] = ipam.Subnet.split('/'),
    prefix = Number(prefixText),
    base = privateIPv4(baseText);
  if (
    extra.length ||
    !Number.isInteger(prefix) ||
    prefix < 1 ||
    prefix > 30 ||
    prefix < (base >>> 24 === 10 ? 8 : base >>> 20 === 0xac100000 >>> 20 ? 12 : 16) ||
    String(prefix) !== prefixText
  )
    throw refused();
  const mask = (0xffffffff << (32 - prefix)) >>> 0,
    broadcast = (base | (~mask >>> 0)) >>> 0;
  if ((base & mask) >>> 0 !== base) throw refused();
  const inside = (value) => {
    const address = privateIPv4(value);
    if ((address & mask) >>> 0 !== base || address === base || address === broadcast)
      throw refused();
    return address;
  };
  const gateway = inside(ipam.Gateway);
  if (
    container.HostConfig?.NetworkMode !== expected.id ||
    Object.keys(container.HostConfig?.PortBindings ?? {}).length !== 0 ||
    Object.values(container.NetworkSettings?.Ports ?? {}).some((value) => value !== null)
  )
    throw refused();
  const memberships = container.NetworkSettings?.Networks;
  if (
    !memberships ||
    Object.keys(memberships).length !== 1 ||
    !Object.hasOwn(memberships, expected.name)
  )
    throw refused();
  const endpoint = memberships[expected.name];
  if (
    endpoint.NetworkID !== expected.id ||
    !/^([a-f0-9]{64})$/.test(endpoint.EndpointID ?? '') ||
    endpoint.IPPrefixLen !== prefix ||
    endpoint.GlobalIPv6Address
  )
    throw refused();
  const address = inside(endpoint.IPAddress);
  if (address === gateway) throw refused();
  if (!ownedContainerIds.includes(container.Id)) throw refused();
  const members = network.Containers;
  if (!members || typeof members !== 'object' || !Object.hasOwn(members, container.Id))
    throw refused();
  const observed = new Set();
  for (const [id, member] of Object.entries(members)) {
    if (!ownedContainerIds.includes(id)) throw refused();
    if (!member.IPv4Address) continue;
    const [ip, memberPrefix, ...remaining] = member.IPv4Address.split('/');
    const number = inside(ip);
    if (
      remaining.length ||
      memberPrefix !== prefixText ||
      number === gateway ||
      observed.has(number) ||
      member.IPv6Address
    )
      throw refused();
    observed.add(number);
  }
  const own = members[container.Id];
  if (
    own.EndpointID !== endpoint.EndpointID ||
    own.IPv4Address !== `${endpoint.IPAddress}/${prefix}`
  )
    throw refused();
  return Object.freeze({ hostname: endpoint.IPAddress, port: 4310 });
}

/** Child exit precedes stream closure; only close proves the final bytes were drained. */
export function readDockerCommandResult(
  child,
  {
    maxBuffer = 1048576,
    requireEmptyStderr = false,
    captureStreams = false,
    binaryOutput = false,
  } = {},
) {
  return new Promise((accept, reject) => {
    const stdoutChunks = [],
      stderrChunks = [];
    let stdoutBytes = 0,
      stderrBytes = 0,
      overflow = binaryOutput && captureStreams;
    const append = (target, chunk) => {
      if (overflow) return;
      if (binaryOutput && !Buffer.isBuffer(chunk)) {
        overflow = true;
        child.kill('SIGTERM');
        return;
      }
      const bytes = Buffer.from(chunk),
        previousBytes = target === 'stdout' ? stdoutBytes : stderrBytes;
      if (bytes.byteLength > maxBuffer - previousBytes) {
        overflow = true;
        child.kill('SIGTERM');
        return;
      }
      if (target === 'stdout') {
        stdoutChunks.push(bytes);
        stdoutBytes += bytes.byteLength;
      } else {
        stderrChunks.push(bytes);
        stderrBytes += bytes.byteLength;
      }
    };
    child.stdout.on('data', (bytes) => append('stdout', bytes));
    child.stderr.on('data', (bytes) => append('stderr', bytes));
    child.once('error', () => reject(refused()));
    child.once('close', (code) => {
      if (code !== 0 || overflow || (requireEmptyStderr && stderrBytes !== 0))
        return reject(refused());
      const stdout = Buffer.concat(stdoutChunks, stdoutBytes);
      accept(
        binaryOutput
          ? stdout
          : captureStreams
            ? {
                stdout: stdout.toString(),
                stderr: Buffer.concat(stderrChunks, stderrBytes).toString(),
              }
            : stdout.toString(),
      );
    });
  });
}

/** Verify both the owned process outcome and its complete recorded report, independent of CLI status. */
export async function runOwnedParserProbe({ resources, record, bytes, execute = docker }) {
  try {
    await resources.inspect(record);
  } catch {
    throw new ImageProbeFailure(undefined, 'owned-state');
  }
  let attachFailed = false;
  try {
    await execute(['start', '--attach', '--interactive', record.id], {
      input: bytes,
      timeout: 45000,
    });
  } catch {
    attachFailed = true;
  }
  let info;
  try {
    info = await resources.inspect(record);
  } catch {
    throw new ImageProbeFailure(undefined, 'owned-state');
  }
  let streams;
  try {
    streams = await execute(['logs', record.id], { captureStreams: true });
  } catch {
    /* Only a fixed failure phase survives unavailable private logs. */
  }
  const diagnostic = containerProbeFailureSummary(streams?.stderr);
  if (attachFailed) throw new ImageProbeFailure(diagnostic, 'attach');
  if (info.State?.Running !== false || info.State?.ExitCode !== 0)
    throw new ImageProbeFailure(diagnostic, 'stopped-state');
  try {
    if (!streams || streams.stderr !== '') throw refused();
    const value = JSON.parse(streams.stdout);
    assert.deepEqual(value, {
      schemaVersion: 1,
      profile: 'linux-container-bubblewrap-v1',
      status: 'passed',
      checks: [...containerParserChecks],
    });
    return value;
  } catch {
    throw new ImageProbeFailure(diagnostic, 'report-validation');
  }
}

async function docker(
  args,
  {
    input,
    timeout = 60_000,
    maxBuffer = 1_048_576,
    requireEmptyStderr = false,
    captureStreams = false,
    binaryOutput = false,
  } = {},
) {
  try {
    const child = execFile('docker', args, {
      timeout,
      maxBuffer,
      encoding: 'buffer',
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        HOME: process.env.HOME ?? '',
        LANG: 'C.UTF-8',
      },
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
    return await readDockerCommandResult(child, {
      maxBuffer,
      requireEmptyStderr,
      captureStreams,
      binaryOutput,
    });
  } catch {
    throw refused();
  }
}
async function listen(server, host = '127.0.0.1') {
  await new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(0, host, accept);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw refused();
  return address.port;
}
async function close(server) {
  if (!server) return;
  await new Promise((accept, reject) => {
    server.close((error) => (error ? reject(refused()) : accept()));
    server.closeAllConnections();
  });
}
const mount = (source, target) => {
  if (![source, target].every((path) => isAbsolute(path) && !/[\r\n,]/.test(path))) throw refused();
  return ['--mount', `type=bind,source=${source},target=${target},readonly`];
};
const environment = (values) =>
  Object.entries(values).flatMap(([key, value]) => ['--env', `${key}=${value}`]);
async function waitFor(operation, milliseconds = 30_000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (
      await operation().catch((error) => {
        if (error instanceof RuntimeServiceExit) throw error;
        return false;
      })
    )
      return;
    await delay(100);
  }
  throw refused();
}
async function ready(target, path = '/readyz', status = 'ready') {
  if (!target) return false;
  return new Promise((accept) => {
    const request = httpRequest({ ...target, path, timeout: 1000 }, (response) => {
      let body = '';
      response.on('data', (chunk) => {
        body += String(chunk);
        if (body.length > 4096) request.destroy();
      });
      response.once('end', () =>
        accept(response.statusCode === 200 && body === JSON.stringify({ status })),
      );
    });
    request.once('error', () => accept(false));
    request.once('timeout', () => request.destroy());
    request.end();
  });
}

/** Test controller: Docker-created data only. Never accepts a database URL or existing resource. */
export async function verifyCleanHost({ image, report }) {
  cleanHostArguments(['--image', image, '--report', report]);
  if (process.platform !== 'linux' || process.arch !== 'x64') throw refused();
  if ((await realpath(dirname(report))) !== dirname(report)) throw refused();
  try {
    await lstat(report);
    throw refused();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  // The locked database image and scoped security files are trusted source, never caller-selected.
  const lock = JSON.parse(
    await readFile(join(project, 'ops/self-host/container/runtime-lock.json'), 'utf8'),
  );
  const postgresImage = lock.images.postgres;
  if (!/^postgres:17\.11-trixie@sha256:[a-f0-9]{64}$/.test(postgresImage)) throw refused();
  const appImage = JSON.parse(await docker(['image', 'inspect', image]));
  assert.equal(appImage[0]?.Id, image);
  assert.equal(appImage[0]?.Architecture, 'amd64');
  assert.equal(appImage[0]?.Os, 'linux');
  const sourceCommit = appImage[0]?.Config?.Labels?.['org.opencontainers.image.revision'];
  const bundleManifestSha256 =
    appImage[0]?.Config?.Labels?.['org.openlegalworkbench.bundle-manifest-sha256'];
  assert.equal(typeof sourceCommit, 'string');
  assert.equal(sourceCommit.length, 40);
  assert.match(sourceCommit, /^[a-f0-9]{40}$/);
  assert.equal(typeof bundleManifestSha256, 'string');
  assert.equal(bundleManifestSha256.length, 64);
  assert.match(bundleManifestSha256, /^[a-f0-9]{64}$/);
  assert.equal(appImage[0]?.Config?.User, '10001:10001');
  assert.deepEqual(appImage[0]?.Config?.Entrypoint, [
    '/usr/local/bin/node',
    '/opt/container/run.mjs',
  ]);
  const postgresMetadata = JSON.parse(await docker(['image', 'inspect', postgresImage]));
  assert.ok(
    postgresMetadata[0]?.RepoDigests?.includes(
      postgresImage.replace('postgres:17.11-trixie@', 'postgres@'),
    ),
  );
  const resources = new OwnedDockerResources(docker);
  let privateDirectory,
    issuer,
    proxy,
    browser,
    context,
    api,
    worker,
    currentPostgres,
    apiTarget,
    activeDatabase,
    lastBrowserDiagnostic;
  let stage = 'resource ownership',
    failure,
    result,
    interrupted = false;
  const check = () => {
    if (interrupted) throw refused();
  };
  const interrupt = () => {
    interrupted = true;
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    await mkdir(join(project, '.artifacts'), { recursive: true, mode: 0o700 });
    privateDirectory = await mkdtemp(join(project, '.artifacts/container-clean-'));
    await chmod(privateDirectory, 0o700);
    const secret = async (name, value, uid = 10001) => {
      const path = join(privateDirectory, name);
      await writeFile(path, value, { flag: 'wx', mode: 0o600 });
      await executeFile('sudo', ['-n', 'chown', `${uid}:${uid}`, '--', path], {
        timeout: 5000,
        maxBuffer: 4096,
      });
      return path;
    };
    const network = await resources.create('network', ['--internal']);
    const networkData = await resources.inspect(network);
    const gateway = networkData.IPAM?.Config?.[0]?.Gateway;
    if (
      !/^(?:172\.(?:1[6-9]|2[0-9]|3[01])|10\.[0-9]+|192\.168)\.[0-9]+\.[0-9]+$/.test(gateway ?? '')
    )
      throw refused();
    const expectedNetwork = Object.freeze({
      id: network.id,
      name: network.name,
      subnet: networkData.IPAM?.Config?.[0]?.Subnet,
      gateway,
    });
    const securityDirectory = join(project, 'ops/self-host/container/security');
    const policy = applicationContainerPolicy({ network: network.id, securityDirectory });
    const issuerHostname = `legal-issuer-${randomUUID().replaceAll('-', '')}.test`;
    const keyPath = join(privateDirectory, 'owned-tls.key'),
      certificatePath = join(privateDirectory, 'owned-tls.crt');
    await executeFile(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-keyout',
        keyPath,
        '-out',
        certificatePath,
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        `subjectAltName=IP:127.0.0.1,DNS:${issuerHostname}`,
      ],
      { timeout: 10_000, maxBuffer: 16_384 },
    );
    await chmod(keyPath, 0o600);
    const tls = { key: await readFile(keyPath), cert: await readFile(certificatePath) };
    const { startTestOidcIssuer } =
      await import('../apps/server/dist/infrastructure/identity/testing/oidc-issuer.js');
    issuer = await startTestOidcIssuer({
      tls,
      bindHost: gateway,
      advertisedHostname: issuerHostname,
    });
    let publicOrigin;
    proxy = createTlsServer(tls, (request, response) => {
      if (!apiTarget) {
        response.writeHead(503);
        response.end();
        return;
      }
      const upstream = httpRequest(
        {
          ...apiTarget,
          path: request.url,
          method: request.method,
          headers: { ...request.headers, host: new URL(publicOrigin).host },
        },
        (incoming) => {
          response.writeHead(incoming.statusCode ?? 502, incoming.headers);
          incoming.pipe(response);
        },
      );
      upstream.once('error', () => {
        if (!response.headersSent) response.writeHead(502);
        response.end();
      });
      request.once('aborted', () => upstream.destroy());
      request.pipe(upstream);
    });
    publicOrigin = `https://127.0.0.1:${await listen(proxy)}`;
    const adminPassword = randomUUID(),
      appPassword = randomUUID();
    const passwordFile = await secret('postgres-password', adminPassword, 999);
    const oidcSecretFile = await secret('api-oidc-secret', issuer.clientSecret);
    const startDatabase = async () => {
      const volume = await resources.create('volume', []);
      const database = await resources.create('container', [
        '--network',
        network.id,
        '--user',
        '999:999',
        '--read-only',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges:true',
        '--pids-limit',
        '128',
        '--memory',
        '512m',
        '--cpus',
        '1',
        '--tmpfs',
        '/tmp:rw,noexec,nosuid,nodev,size=67108864,mode=1777',
        '--tmpfs',
        '/var/run/postgresql:rw,noexec,nosuid,nodev,size=1048576,mode=1777',
        '--mount',
        `type=volume,source=${volume.name},target=/var/lib/postgresql/data`,
        ...mount(passwordFile, '/run/secrets/password'),
        ...environment({
          POSTGRES_PASSWORD_FILE: '/run/secrets/password',
          POSTGRES_DB: 'workbench',
          POSTGRES_INITDB_ARGS: '--auth-host=scram-sha-256',
        }),
        postgresImage,
      ]);
      await docker(['start', database.id]);
      await waitFor(async () => {
        await resources.inspect(database);
        return (
          await docker([
            'exec',
            database.id,
            'pg_isready',
            '--host',
            '127.0.0.1',
            '--username',
            'postgres',
            '--dbname',
            'workbench',
          ])
        ).includes('accepting connections');
      });
      return database;
    };
    const sql = async (database, text) => {
      await resources.inspect(database);
      return docker(
        [
          'exec',
          '--interactive',
          database.id,
          'psql',
          '--username',
          'postgres',
          '--dbname',
          'workbench',
          '--no-psqlrc',
          '--set',
          'ON_ERROR_STOP=1',
          '--quiet',
        ],
        { input: text },
      );
    };
    const assertExactApplicationRole = async (database) =>
      sql(
        database,
        "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='legal_workbench_app' AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit OR rolreplication OR rolbypassrls)) OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='legal_workbench_app')) THEN RAISE EXCEPTION 'Owned application role attributes refused'; END IF; END $$;\n",
      );
    const finite = async (command, mounts = [], values = {}, args = []) => {
      check();
      const container = await resources.create('container', [
        ...policy,
        '--no-healthcheck',
        ...mounts,
        ...environment(values),
        image,
        command,
        ...args,
      ]);
      assert.deepEqual((await resources.inspect(container)).Config.Healthcheck.Test, ['NONE']);
      await docker(['start', container.id]);
      const exit = (await docker(['wait', container.id], { timeout: 45_000 })).trim();
      const operation = command === 'identity' ? `identity-${args[0]}` : command;
      if (exit !== '0') {
        const streams = await docker(['logs', container.id], { captureStreams: true });
        throw new ImageOperatorFailure(imageOperatorFailureSummary(operation, exit, streams));
      }
      if (!imageOperators.has(operation)) throw refused();
      console.log(JSON.stringify({ operator: operation, status: 'completed' }));
      const output = await docker(['logs', container.id], { requireEmptyStderr: true });
      return output;
    };
    currentPostgres = await startDatabase();
    activeDatabase = currentPostgres;
    await sql(
      currentPostgres,
      "DO $$ BEGIN IF current_setting('server_version_num')::int <> 170011 THEN RAISE EXCEPTION 'Owned database version refused'; END IF; END $$;\n",
    );
    const postgresVersion = (
      await docker(['exec', currentPostgres.id, 'pg_dump', '--version'])
    ).trim();
    assert.match(postgresVersion, /^pg_dump \(PostgreSQL\) 17\.11(?: |$)/);
    assert.equal(
      (await docker(['exec', currentPostgres.id, 'pg_restore', '--version']))
        .trim()
        .replace('pg_restore', 'pg_dump'),
      postgresVersion,
    );
    let serviceFiles;
    const configureDatabase = async (database) => {
      const suffix = randomUUID().replaceAll('-', '');
      const adminFile = await secret(
        `operator-${suffix}`,
        `postgresql://postgres:${adminPassword}@${database.name}:5432/workbench`,
      );
      const apiFile = await secret(
        `api-${suffix}`,
        `postgresql://legal_workbench_app:${appPassword}@${database.name}:5432/workbench`,
      );
      const workerFile = await secret(
        `worker-${suffix}`,
        `postgresql://legal_workbench_app:${appPassword}@${database.name}:5432/workbench`,
      );
      return { adminFile, apiFile, workerFile };
    };
    serviceFiles = await configureDatabase(currentPostgres);
    stage = 'actual image migration';
    await finite('migrate', mount(serviceFiles.adminFile, '/run/secrets/database'), {
      LEGAL_ADMIN_DATABASE_URL_FILE: '/run/secrets/database',
    });
    stage = 'application role credential setup';
    await sql(currentPostgres, `ALTER ROLE legal_workbench_app PASSWORD '${appPassword}';\n`);
    const principalId = randomUUID(),
      firmId = randomUUID();
    for (const [command, value] of [
      [
        'provision',
        {
          operator: 'owned-container-acceptance',
          principalId,
          firmId,
          displayName: 'Synthetic container solicitor',
          createFirm: true,
        },
      ],
      [
        'link',
        {
          operator: 'owned-container-acceptance',
          issuer: issuer.issuer,
          subject: 'synthetic-solicitor',
          principalId,
          firmId,
        },
      ],
    ]) {
      stage =
        command === 'provision' ? 'actual image identity provision' : 'actual image identity link';
      const path = await secret(`identity-${command}`, JSON.stringify(value));
      await finite(
        'identity',
        [
          ...mount(serviceFiles.adminFile, '/run/secrets/database'),
          ...mount(path, '/run/secrets/identity'),
        ],
        { LEGAL_ADMIN_DATABASE_URL_FILE: '/run/secrets/database' },
        [command, '/run/secrets/identity'],
      );
    }
    stage = 'actual image parser verification';
    assert.deepEqual(JSON.parse(await finite('parserVerify')), {
      profile: 'linux-container-bubblewrap-v1',
      status: 'available',
    });
    const preflight = async (restored = false) => {
      stage = restored ? 'restored actual image preflight' : 'actual image preflight';
      const result = JSON.parse(
        await finite('preflight', mount(serviceFiles.apiFile, '/run/secrets/database'), {
          LEGAL_DATABASE_URL_FILE: '/run/secrets/database',
        }),
      );
      assert.equal(result.status, 'compatible');
      const { CURRENT_SCHEMA_VERSION } =
        await import('../apps/server/dist/infrastructure/postgres/migrate.js');
      assert.equal(result.expectedSchemaVersion, CURRENT_SCHEMA_VERSION);
      return result;
    };
    await preflight();
    stage = 'parser probe source';
    const probePath = join(project, 'scripts/container-parser-probe.mjs');
    const probeBytes = await readFile(probePath);
    stage = 'parser probe creation';
    const probeContainer = await resources.create('container', [
      ...policy,
      '--no-healthcheck',
      '--interactive',
      '--entrypoint',
      '/usr/local/bin/node',
      image,
      '--input-type=module',
    ]);
    stage = 'parser probe ownership';
    const probeInfo = await resources.inspect(probeContainer);
    stage = 'parser probe health configuration';
    const probeHealth = containerHealthcheckState(probeInfo);
    if (probeHealth !== 'none')
      throw new ImageProbeFailure(undefined, `healthcheck-${probeHealth}`);
    stage = 'parser probe execution';
    const probe = await runOwnedParserProbe({
      resources,
      record: probeContainer,
      bytes: probeBytes,
    });
    console.log(JSON.stringify({ checkpoint: 'parser-probe-completed' }));
    const assertRuntime = async (container, service) => {
      stage = service === 'api' ? 'API runtime ownership' : 'ingestion runtime ownership';
      const item = await resources.inspect(container);
      stage = service === 'api' ? 'API runtime policy' : 'ingestion runtime policy';
      const verify = (invariant, operation) =>
        requireRuntimeInvariant(service, invariant, operation);
      verify('image', () => assert.equal(item.Image, image));
      verify('user', () => assert.equal(item.Config.User, '10001:10001'));
      verify('root-filesystem', () => assert.equal(item.HostConfig.ReadonlyRootfs, true));
      verify('capabilities', () => assert.deepEqual(item.HostConfig.CapDrop, ['ALL']));
      verify('privileged', () => assert.equal(item.HostConfig.Privileged, false));
      verify('init', () => assert.equal(item.HostConfig.Init, true));
      verify('ipc', () => assert.equal(item.HostConfig.IpcMode, 'private'));
      verify('cgroup', () => assert.equal(item.HostConfig.CgroupnsMode, 'private'));
      verify('pid', () => assert.equal(item.HostConfig.PidMode, ''));
      verify('memory', () => assert.equal(item.HostConfig.Memory, 536870912));
      verify('swap', () => assert.equal(item.HostConfig.MemorySwap, 536870912));
      verify('cpu', () => assert.equal(item.HostConfig.NanoCpus, 1000000000));
      verify('process-limit', () => assert.equal(item.HostConfig.PidsLimit, 128));
      verify('temporary-storage', () =>
        assert.deepEqual(item.HostConfig.Tmpfs, {
          '/tmp': 'rw,noexec,nosuid,nodev,size=16777216,mode=1777',
        }),
      );
      verify('no-new-privileges', () =>
        assert.ok(item.HostConfig.SecurityOpt.includes('no-new-privileges:true')),
      );
      verify('apparmor', () =>
        assert.ok(item.HostConfig.SecurityOpt.includes('apparmor=legal-workbench-container-v1')),
      );
      verify('seccomp', () =>
        assert.ok(item.HostConfig.SecurityOpt.some((value) => value.startsWith('seccomp='))),
      );
      verify('network', () => assert.equal(item.HostConfig.NetworkMode, network.id));
      verify('healthcheck', () =>
        assert.deepEqual(
          item.Config.Healthcheck.Test,
          service === 'api'
            ? ['CMD', '/usr/local/bin/node', '/opt/container/healthcheck.mjs']
            : ['NONE'],
        ),
      );
      const allowed =
        service === 'api'
          ? ['/run/secrets/database', '/run/secrets/oidc', '/run/secrets/ca']
          : ['/run/secrets/database'];
      verify('secret-targets', () =>
        assert.deepEqual(
          item.Mounts.filter((value) => value.Type === 'bind')
            .map((value) => value.Destination)
            .sort(),
          allowed.sort(),
        ),
      );
      for (const value of item.Mounts) {
        verify('mount-kind', () => assert.equal(value.Type, 'bind'));
        verify('mount-readonly', () => assert.equal(value.RW, false));
        verify('mount-source', () => assert.equal(dirname(value.Source), privateDirectory));
      }
      verify('admin-model-environment', () =>
        assert.equal(
          item.Config.Env.some((value) => /^(?:LEGAL_ADMIN_|LEGAL_MODEL_)/.test(value)),
          false,
        ),
      );
      if (service === 'ingestion')
        verify('worker-identity-environment', () =>
          assert.equal(
            item.Config.Env.some((value) => /^LEGAL_OIDC_/.test(value)),
            false,
          ),
        );
    };
    const startRuntime = async () => {
      apiTarget = undefined;
      check();
      stage = 'API container creation';
      api = await resources.create('container', [
        ...policy,
        '--add-host',
        `${issuerHostname}:${gateway}`,
        ...mount(serviceFiles.apiFile, '/run/secrets/database'),
        ...mount(oidcSecretFile, '/run/secrets/oidc'),
        ...mount(certificatePath, '/run/secrets/ca'),
        ...environment({
          LEGAL_DATABASE_URL_FILE: '/run/secrets/database',
          LEGAL_PUBLIC_ORIGIN: publicOrigin,
          LEGAL_OIDC_ISSUER: issuer.issuer,
          LEGAL_OIDC_CLIENT_ID: issuer.clientId,
          LEGAL_OIDC_CLIENT_SECRET_FILE: '/run/secrets/oidc',
          LEGAL_BIND_HOST: '0.0.0.0',
          LEGAL_PORT: '4310',
          NODE_EXTRA_CA_CERTS: '/run/secrets/ca',
        }),
        image,
        'api',
      ]);
      stage = 'ingestion container creation';
      worker = await resources.create('container', [
        ...policy,
        '--no-healthcheck',
        ...mount(serviceFiles.workerFile, '/run/secrets/database'),
        ...environment({
          LEGAL_DATABASE_URL_FILE: '/run/secrets/database',
          LEGAL_WORKER_MODE: '1',
          LEGAL_INGESTION_POLL_MS: '50',
        }),
        image,
        'ingestion',
      ]);
      stage = 'API container start';
      await docker(['start', api.id]);
      stage = 'ingestion container start';
      await docker(['start', worker.id]);
      await assertRuntime(api, 'api');
      await assertRuntime(worker, 'ingestion');
      stage = 'API owned bridge endpoint';
      const info = await resources.inspect(api);
      apiTarget = ownedApiEndpoint({
        container: info,
        network: await resources.inspect(network),
        expected: expectedNetwork,
        ownedContainerIds: resources.ownedContainerIds(),
      });
      stage = 'API database readiness';
      await waitFor(async () => {
        check();
        const [a, w] = await Promise.all([resources.inspect(api), resources.inspect(worker)]);
        requireRuntimeRunning('api', a.State);
        requireRuntimeRunning('ingestion', w.State);
        return await ready(apiTarget);
      });
      assert.equal(await ready(apiTarget, '/healthz', 'alive'), true);
      stage = 'API container health';
      await waitFor(
        async () => (await resources.inspect(api)).State.Health?.Status === 'healthy',
        30_000,
      );
      stage = 'ingestion startup confirmation';
      await waitFor(async () =>
        (await docker(['logs', worker.id])).includes('Document extraction worker started.'),
      );
    };
    const stopRuntime = async () => {
      apiTarget = undefined;
      await resources.stop(api);
      await resources.stop(worker);
    };
    await startRuntime();
    let archiveDigest, archiveBytes, matterHistory, matterSubject;
    const matterProfile = await packagedMatterProfile();
    const matterAssistance = async (proof) => {
      const program = await packagedMatterContainerProgram({
        subject: matterSubject,
        profile: matterProfile,
        proof,
      });
      return JSON.parse(
        await docker(
          ['exec', '--interactive', api.id, '/usr/local/bin/node', '--input-type=module'],
          { input: program, timeout: 60000 },
        ),
      );
    };
    const browserResult = await runReleaseBrowserWorkflow({
      publicOrigin,
      issuerOrigin: issuer.issuer,
      principalId,
      tokenRequestCount: issuer.tokenRequestCount,
      onResources: (value) => {
        browser = value.browser;
        if (value.context) {
          context = value.context;
          const record = (data) => {
            const diagnostic = browserRequestDiagnostic({
              publicOrigin,
              issuerOrigin: issuer.issuer,
              ...data,
            });
            if (diagnostic) lastBrowserDiagnostic = diagnostic;
          };
          context.on('requestfailed', (request) =>
            record({ url: request.url(), errorText: request.failure()?.errorText ?? 'unknown' }),
          );
          context.on('response', (response) => {
            if (response.status() >= 400)
              record({ url: response.url(), status: response.status() });
          });
        }
      },
      onStage: (value) => {
        stage = value;
      },
      check,
      launchOptions: { args: [`--host-resolver-rules=MAP ${issuerHostname} ${gateway}`] },
      restartRuntime: async ({ matterId, documentId }) => {
        stage = 'actual image matter-question and versioned-note fixture';
        const response = await context.request.get(
          `${publicOrigin}/api/matters/${matterId}/assistant/inputs`,
        );
        try {
          assert.equal(response.status(), 200);
          const inputs = await response.json();
          assert.equal(inputs.matterId, matterId);
          const selected = inputs.items.find((item) => item.input.documentVersionId === documentId);
          assert.ok(selected);
          matterSubject = { actorId: principalId, matterId, sources: [selected.input] };
        } finally {
          await response.dispose();
        }
        await sql(
          currentPostgres,
          packagedMatterPolicySql(matterProfile, matterSubject, firmId, 0),
        );
        matterHistory = await matterAssistance();
        await stopRuntime();
        await resources.stop(currentPostgres);
        await docker(['start', currentPostgres.id]);
        await waitFor(async () =>
          (
            await docker([
              'exec',
              currentPostgres.id,
              'pg_isready',
              '--host',
              '127.0.0.1',
              '--username',
              'postgres',
              '--dbname',
              'workbench',
            ])
          ).includes('accepting connections'),
        );
        await startRuntime();
        assert.deepEqual(await matterAssistance(matterHistory), { status: 'passed' });
      },
      restoreRuntime: async () => {
        stage = 'restore stop application runtime';
        await stopRuntime();
        stage = 'restore verify original application role attributes';
        await assertExactApplicationRole(currentPostgres);
        const archive = join(privateDirectory, 'owned-backup.dump');
        stage = 'restore create custom PostgreSQL archive';
        await resources.inspect(currentPostgres);
        await docker([
          'exec',
          currentPostgres.id,
          'pg_dump',
          '--username',
          'postgres',
          '--dbname',
          'workbench',
          '--format=custom',
          '--file',
          '/tmp/owned-backup.dump',
        ]);
        stage = 'restore read owned PostgreSQL archive bytes';
        await resources.inspect(currentPostgres);
        const bytes = await docker(['exec', currentPostgres.id, 'cat', '/tmp/owned-backup.dump'], {
          binaryOutput: true,
          requireEmptyStderr: true,
          maxBuffer: 50 * 1024 * 1024 - 1,
        });
        stage = 'restore verify archive header and persist private bytes';
        assert.ok(Buffer.isBuffer(bytes) && bytes.length > 5 && bytes.length < 50 * 1024 * 1024);
        assert.ok(bytes.subarray(0, 5).equals(Buffer.from('PGDMP')));
        await writeFile(archive, bytes, { flag: 'wx', mode: 0o600 });
        archiveDigest = digest(bytes);
        archiveBytes = bytes.length;
        stage = 'restore stop original PostgreSQL container';
        await resources.stop(currentPostgres);
        stage = 'restore create fresh PostgreSQL volume and container';
        const restored = await startDatabase();
        stage = 'restore verify fresh PostgreSQL target';
        await sql(
          restored,
          "DO $$ BEGIN IF current_setting('server_version_num')::int <> 170011 OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='workbench') OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public') THEN RAISE EXCEPTION 'Owned restore target is not fresh'; END IF; END $$;\n",
        );
        stage = 'restore provision exact application role';
        await sql(
          restored,
          `CREATE ROLE legal_workbench_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '${appPassword}';\n`,
        );
        stage = 'restore verify retained archive digest';
        assert.equal(digest(await readFile(archive)), archiveDigest);
        stage = 'restore load custom PostgreSQL archive transaction';
        await docker(
          [
            'exec',
            '--interactive',
            restored.id,
            'pg_restore',
            '--username',
            'postgres',
            '--dbname',
            'workbench',
            '--single-transaction',
            '--exit-on-error',
          ],
          { input: bytes },
        );
        stage = 'restore verify retained application role attributes';
        await assertExactApplicationRole(restored);
        activeDatabase = restored;
        stage = 'restore configure separate application credentials';
        serviceFiles = await configureDatabase(restored);
        await preflight(true);
        stage = 'restore start application runtime';
        await startRuntime();
      },
    });
    check();
    assert.notEqual(activeDatabase.id, currentPostgres.id);
    assert.deepEqual(await matterAssistance(matterHistory), { status: 'passed' });
    result = {
      schemaVersion: 1,
      status: 'passed',
      profile: 'container-manual-v1',
      imageId: image,
      sourceCommit,
      bundleManifestSha256,
      postgresImage,
      postgresImageId: postgresMetadata[0].Id,
      postgresVersion,
      sourceFixtureSha256: browserResult.sourceFixtureSha256,
      parserProbeSha256: digest(probeBytes),
      parserProbeChecks: probe.checks,
      archiveSha256: archiveDigest,
      archiveBytes,
      matterAssistant: {
        runs: 4,
        validatedResults: 1,
        unknownOutcomes: 1,
        resultSha256: matterHistory.resultSha256,
        derivedNoteId: matterHistory.derivedNoteId,
        manualNoteId: matterHistory.manualNoteId,
        noteVersionDigests: matterHistory.noteVersionDigests,
        lostAcknowledgementReplay: 'passed',
      },
      checks: [
        'immutable-transferred-image',
        'no-runtime-source-or-dependency-mounts',
        'nonroot-readonly-capability-free-runtime',
        'scoped-outer-policy',
        'separate-private-service-inputs',
        'actual-image-migration-and-provisioning',
        'actual-nested-parser-and-adversarial-denials',
        'https-oidc-pkce-built-csp',
        'docx-evidence-review-task-table',
        'api-worker-postgres-restart',
        'preserved-original-and-session-and-history',
        'fresh-volume-custom-archive-restore',
        'restored-image-preflight-and-browser-history',
        'matter-question-citations-and-versioned-note-origins-survive-restart-and-fresh-restore',
      ],
      limitations: [
        'Synthetic clean GitHub runner proof, not independent firm administration or confidential-install acceptance.',
        'Host checkout, Node and Playwright are acceptance-controller prerequisites, never runtime mounts.',
        'No previous-image upgrade, PostgreSQL-major upgrade, encrypted backup/key-custody or firm-IdP acceptance.',
        'No provider dispatch, document engine mutation, native Word acceptance, artifact approval or export.',
      ],
    };
  } catch (error) {
    const browserFailure = initialBrowserFailureSummary(
      stage,
      lastBrowserDiagnostic,
      !!issuer && issuer.tokenRequestCount() > 0,
    );
    failure = browserFailure
      ? new BrowserWorkflowFailure(browserFailure)
      : error instanceof ImageOperatorFailure ||
          error instanceof ImageProbeFailure ||
          error instanceof RuntimePolicyFailure ||
          error instanceof RuntimeServiceExit
        ? error
        : new Error(`Owned container verification failed during ${stage}.`);
  } finally {
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);
    const cleanup = async (action) => {
      try {
        await action();
        return true;
      } catch {
        failure = new Error('Owned container cleanup incomplete; private resources retained.');
        return false;
      }
    };
    let closed = await cleanup(async () => {
      if (context) await context.close();
      if (browser) await browser.close();
    });
    closed = (await cleanup(() => close(proxy))) && closed;
    closed =
      (await cleanup(async () => {
        if (issuer) await issuer.close();
      })) && closed;
    closed = (await cleanup(() => resources.cleanup())) && closed;
    if (closed && privateDirectory)
      await cleanup(() => rm(privateDirectory, { recursive: true, force: true }));
  }
  if (failure || !result) throw failure ?? refused();
  await writeFile(report, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await verifyCleanHost(cleanHostArguments(process.argv.slice(2)));
    console.log(
      JSON.stringify({
        status: result.status,
        imageId: result.imageId,
        checks: result.checks.length,
      }),
    );
  } catch (error) {
    console.error(
      error instanceof BrowserWorkflowFailure ||
        error instanceof RuntimeServiceExit ||
        error instanceof RuntimePolicyFailure ||
        error instanceof ImageProbeFailure ||
        error instanceof ImageOperatorFailure ||
        (error instanceof Error &&
          /^Owned container (?:verification failed during [a-zA-Z -]+|cleanup incomplete; private resources retained)\.$/.test(
            error.message,
          ))
        ? error.message
        : 'Owned container verification refused or failed.',
    );
    process.exitCode = 1;
  }
}
