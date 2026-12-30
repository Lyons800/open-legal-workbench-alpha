import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmod,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { createServer, isIPv4 } from 'node:net';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { OwnedDockerResources } from './container-clean-host.mjs';
import { runReleaseBrowserWorkflow } from './self-host-browser-workflow.mjs';
import {
  seedFirmCriteriaRecovery,
  verifyFirmCriteriaRecovery,
} from './self-host-firm-criteria.mjs';
import {
  packagedCellProfile,
  packagedCellPolicySql,
  packagedCellSubject,
  packagedCellContainerProgram,
} from './self-host-table-assistance.mjs';

import { packagedBatchContainerProgram } from './self-host-table-assistance-batch.mjs';
import {
  packagedMatterProfile,
  packagedMatterPolicySql,
  packagedMatterContainerProgram,
} from './self-host-matter-assistant.mjs';
import { packagedRetrievalContainerProgram } from './self-host-matter-retrieval.mjs';
import { packagedConversationNoteContainerProgram } from './self-host-matter-conversation-notes.mjs';
import { packagedPdfPageEvidenceContainerProgram } from './self-host-pdf-page-evidence.mjs';
import { packagedPdfIntakeContainerProgram } from './self-host-pdf-intake.mjs';
import { packagedPdfUploadOperationProgram } from './self-host-pdf-upload-operation.mjs';
import {
  packagedConversationProfile,
  packagedConversationContainerProgram,
} from './self-host-matter-conversations.mjs';

const execute = promisify(execFile);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const label = 'org.openlegalworkbench.installation';
const refused = () => new Error('Compose administrator acceptance refused or failed.');
const refusalReasons = new Set([
  'refused',
  'unavailable',
  'host-tools-metadata',
  'plugin-selection',
  'plugin-shadowed',
  'plugin-path',
  'plugin-ownership',
  'plugin-hash',
  'plugin-version-lock',
  'plugin-version',
  'daemon-platform',
  'daemon-confinement',
  'apparmor-enforcement',
  'image-import',
  'image-identity',
  'postgres-image-import',
  'postgres-image-identity',
  'compose-normalization',
  'service-image',
  'service-policy',
  'owned-container-id',
  'owned-container-created',
  'owned-container-name',
  'owned-container-image',
  'owned-config-mac-address',
  'owned-config-hostname',
  'owned-config-labels',
  'owned-config-env',
  'owned-config-command',
  'owned-config-entrypoint',
  'owned-config-other',
  'owned-host-network-mode',
  'owned-host-runtime',
  'owned-host-init',
  'owned-host-console',
  'owned-host-log',
  'owned-host-ports',
  'owned-host-other',
  'owned-mount-shape',
  'owned-mount-mode',
  'owned-mount-propagation',
  'owned-mount-source',
  'owned-mount-destination',
  'owned-mount-rw',
  'owned-mount-name',
  'owned-mount-driver',
  'owned-mount-type',
  'owned-mount-other',
  'owned-resource-snapshot',
  'postgres-readiness',
  'postgres-sql',
  'new-database-target',
  'new-database-schema',
  'postgres-oom',
  'postgres-start-permission',
  'postgres-start-readonly',
  'postgres-start-missing',
  'postgres-start-error',
  'postgres-exit-clean',
  'postgres-exit-1',
  'postgres-exit-126',
  'postgres-exit-127',
  'postgres-exit-137',
  'postgres-exit-other',
  'postgres-start-unavailable',
  'postgres-readiness-timeout',
  'owned-host-annotations',
  'owned-host-auto-remove',
  'owned-host-binds',
  'owned-host-blkio-device-read-bps',
  'owned-host-blkio-device-read-iops',
  'owned-host-blkio-device-write-bps',
  'owned-host-blkio-device-write-iops',
  'owned-host-blkio-weight',
  'owned-host-blkio-weight-device',
  'owned-host-cap-add',
  'owned-host-cap-drop',
  'owned-host-cgroup',
  'owned-host-cgroup-parent',
  'owned-host-cgroupns-mode',
  'owned-host-container-id-file',
  'owned-host-cpu-count',
  'owned-host-cpu-percent',
  'owned-host-cpu-period',
  'owned-host-cpu-quota',
  'owned-host-cpu-realtime-period',
  'owned-host-cpu-realtime-runtime',
  'owned-host-cpu-shares',
  'owned-host-cpuset-cpus',
  'owned-host-cpuset-mems',
  'owned-host-device-cgroup-rules',
  'owned-host-device-requests',
  'owned-host-devices',
  'owned-host-dns',
  'owned-host-dns-options',
  'owned-host-dns-search',
  'owned-host-extra-hosts',
  'owned-host-group-add',
  'owned-host-io-maximum-bandwidth',
  'owned-host-io-maximum-iops',
  'owned-host-ipc-mode',
  'owned-host-isolation',
  'owned-host-kernel-memory',
  'owned-host-kernel-memory-tcp',
  'owned-host-links',
  'owned-host-masked-paths',
  'owned-host-memory',
  'owned-host-memory-reservation',
  'owned-host-memory-swap',
  'owned-host-memory-swappiness',
  'owned-host-mounts',
  'owned-host-nano-cpus',
  'owned-host-oom-kill-disable',
  'owned-host-oom-score-adj',
  'owned-host-pid-mode',
  'owned-host-pids-limit',
  'owned-host-privileged',
  'owned-host-publish-all-ports',
  'owned-host-readonly-paths',
  'owned-host-readonly-rootfs',
  'owned-host-restart-policy',
  'owned-host-security-opt',
  'owned-host-shm-size',
  'owned-host-storage-opt',
  'owned-host-sysctls',
  'owned-host-tmpfs',
  'owned-host-ulimits',
  'owned-host-ulimits-null-to-list',
  'owned-host-userns-mode',
  'owned-host-uts-mode',
  'owned-host-volume-driver',
  'owned-host-volumes-from',
]);
const phases = new Set([
  'initialized',
  'installing',
  'stopped',
  'running',
  'starting',
  'stopping',
  'identity-operating',
  'restoring',
  'upgrading',
  'recovery-required',
]);
const pendingOperations = new Set([
  'install-migrate',
  'create-workbench-database',
  'backup',
  'restore-archive',
  ...[
    'data',
    'edge',
    'volume',
    'postgres',
    'migrate',
    'preflight',
    'parserVerify',
    'identity',
    'api',
    'ingestion',
  ].flatMap((service) =>
    ['create', 'start', 'stop', 'remove'].map((operation) => `${operation}-${service}`),
  ),
]);

/** Fixed diagnostic projection; never copy stderr, private state, paths, URLs or names. */
export function administratorFailureSummary(stderr, state) {
  const match =
    typeof stderr === 'string' && stderr.length <= 65536
      ? /^Administrator operation refused or unavailable; reason=([a-z0-9-]+); services are not automatically resumed\.\n?$/.exec(
          stderr,
        )
      : undefined;
  const reason = match && refusalReasons.has(match[1]) ? match[1] : 'unavailable';
  const phase = phases.has(state?.phase) ? state.phase : 'unknown';
  const pending =
    state?.pending === null
      ? 'none'
      : pendingOperations.has(state?.pending?.operation)
        ? state.pending.operation
        : 'unknown';
  const receipts = { container: 0, network: 0, volume: 0 };
  if (state?.receipts && typeof state.receipts === 'object' && !Array.isArray(state.receipts)) {
    const records = Object.values(state.receipts);
    if (records.length <= 32)
      for (const record of records)
        if (record && Object.hasOwn(receipts, record.kind)) receipts[record.kind]++;
  }
  return { reason, phase, pending, receipts };
}
const checks = Object.freeze([
  'original-schema22-package-and-current-schema23-adapter-provenance',
  'pinned-local-compose-and-effective-runtime-confinement',
  'explicit-fresh-install-and-identity-operators',
  'api-edge-and-internal-data-network-separation',
  'https-oidc-built-csp-docx-evidence-review-task-table',
  'foreign-endpoint-refusal-preserves-unrelated-container',
  'exact-schema22-to23-upgrade-with-stopped-schema22-recovery-point',
  'explicit-publisher-status-recovers-current-cas-revision',
  'schema22-rows-library-assistance-batches-evidence-notes-retrieval-and-conversations-preserved-before-schema23-notes',
  'retrieval-exact-plans-results-receipts-unknown-and-cancelled-survive-encrypted-fresh-restore',
  'conversation-exact-ancestors-canonical-citations-cancelled-unknown-and-replay-survive-restart-encrypted-restore',
  'explicit-conversation-note-frozen-origin-human-revisions-citations-and-replay-survive-restart-encrypted-restore',
  'atomic-published-criteria-table-lineage-survives-encrypted-fresh-restore',
  'table-assistance-result-human-save-provenance-and-lost-ack-replay-survive-encrypted-fresh-restore',
  'bounded-batch-child-results-cancellation-and-unknown-holds-survive-encrypted-fresh-restore',
  'matter-question-receipts-citations-and-versioned-note-origins-survive-encrypted-fresh-restore',
  'api-worker-postgres-restart-preserves-session-and-history',
  'quiesced-binary-backup-and-corruption-before-target-resources',
  'new-installation-fresh-volume-restore-and-authority-fingerprints',
  'native-pq-recipient-custody-with-pinned-offline-age',
  'wrong-key-and-damaged-ciphertext-refusal-before-publication',
  'authenticated-capsule-recovery-through-shipped-restore',
  'restored-sessions-revoked-before-reopening-and-fresh-sign-in',
  'shipped-offline-collector-keeps-synthetic-preparation-pending',
  'owned-resource-cleanup-before-report',
]);

/** The shipped restore CLI initializes its absent target and requires all init flags. */
export function composeFreshRestoreArguments({
  backup,
  packageRoot,
  configPath,
  secretPath,
  certificatePath,
}) {
  return [
    'restore',
    '--backup',
    backup,
    '--package',
    packageRoot,
    '--config',
    configPath,
    '--oidc-secret',
    secretPath,
    '--oidc-ca',
    certificatePath,
  ];
}

export function composeProofArguments(args) {
  const upload =
    args.length === 8 &&
    args[6] === '--transition' &&
    ['schema25-to26', 'schema26-to27'].includes(args[7]);
  const storage = args.length === 8 && args[6] === '--transition' && args[7] === 'schema23-to24';
  const intake =
    args.length === 10 &&
    args[6] === '--transition' &&
    args[7] === 'schema24-to25' &&
    args[8] === '--schema23-seed-package';
  if (
    (!storage && !intake && !upload && args.length !== 6) ||
    args[0] !== '--baseline-package' ||
    args[2] !== '--candidate-package' ||
    args[4] !== '--report' ||
    [args[1], args[3], args[5], ...(intake ? [args[9]] : [])].some(
      (value) => typeof value !== 'string' || !isAbsolute(value) || resolve(value) !== value,
    ) ||
    args[1] === args[3] ||
    (intake && [args[1], args[3], args[5]].includes(args[9]))
  )
    throw refused();
  return {
    baselinePackage: args[1],
    candidatePackage: args[3],
    report: args[5],
    ...(storage || intake || upload ? { transition: args[7] } : {}),
    ...(intake ? { schema23SeedPackage: args[9] } : {}),
  };
}

async function command(binary, args, options = {}) {
  try {
    const { input, ...executionOptions } = options;
    const pending = execute(binary, args, {
      encoding: 'utf8',
      timeout: 300_000,
      maxBuffer: 4 * 1024 * 1024,
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
      ...executionOptions,
    });
    if (input !== undefined) {
      pending.child.stdin.on('error', () => {});
      pending.child.stdin.end(input);
    }
    return await pending;
  } catch {
    throw refused();
  }
}
async function freePort() {
  const server = createServer();
  await new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', accept);
  });
  const port = server.address().port;
  await new Promise((accept, reject) =>
    server.close((error) => (error ? reject(error) : accept())),
  );
  return port;
}
async function close(server) {
  if (!server) return;
  await new Promise((accept, reject) => {
    server.close((error) => (error ? reject(error) : accept()));
    server.closeAllConnections?.();
  });
}

/** Refuse mismatched historical packages before any Docker or installation mutation. */
function assertExactComposeTransition(baseline, candidate, { from, to, commit }) {
  assert.notEqual(baseline.imageId, candidate.imageId);
  assert.notEqual(baseline.sourceCommit, candidate.sourceCommit);
  assert.equal(baseline.sourceCommit, commit);
  assert.equal(baseline.packageSourceCommit, baseline.sourceCommit);
  assert.equal(candidate.packageSourceCommit, candidate.sourceCommit);
  assert.notEqual(baseline.packageSourceCommit, candidate.packageSourceCommit);
  for (const release of [baseline, candidate]) {
    assert.equal(release.files.length, 23);
    assert.equal(
      release.files.some((row) => row.path === 'upgrade.md'),
      true,
    );
  }
  assert.equal(baseline.schemaVersionExpected, from);
  assert.equal(candidate.schemaVersionExpected, to);
  assert.equal(baseline.migrationManifest.length, from);
  assert.equal(candidate.migrationManifest.length, to);
  assert.deepEqual(baseline.migrationManifest, candidate.migrationManifest.slice(0, from));
}

/** Preserve the original exact22→23 lane even when the current registry advances. */
export function assertComposeUpgradeTransition(baseline, candidate) {
  assertExactComposeTransition(baseline, candidate, {
    from: 22,
    to: 23,
    commit: '5b2abf71beda6c45a2312001ca83cd874ad4065e',
  });
  assert.equal(candidate.sourceCommit, 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f');
}

/** New, separately named adjacent23→24 storage-only lane; never a direct historical upgrade. */
export function assertComposePdfUpgradeTransition(baseline, candidate) {
  assertExactComposeTransition(baseline, candidate, {
    from: 23,
    to: 24,
    commit: 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f',
  });
  assert.equal(candidate.sourceCommit, '88fc41c65252be0115edf61d4fb6790c650d0603');
}

/** Distinct adjacent24→25 queue-profile lane from the actual immutable schema24 source. */
export function assertComposePdfIntakeUpgradeTransition(baseline, candidate) {
  assertExactComposeTransition(baseline, candidate, {
    from: 24,
    to: 25,
    commit: '88fc41c65252be0115edf61d4fb6790c650d0603',
  });
  assert.equal(candidate.sourceCommit, 'cacfaa349416149fbfc4e9763e38a2f9f868cb17');
}

/** Immutable upload-operation baseline, separate from the reader upgrade. */
export function assertComposePdfUploadUpgradeTransition(baseline, candidate) {
  assertExactComposeTransition(baseline, candidate, {
    from: 25,
    to: 26,
    commit: 'cacfaa349416149fbfc4e9763e38a2f9f868cb17',
  });
  assert.equal(candidate.sourceCommit, '8a1f775fd78ed5f0b253833193f32e09f92ff460');
}

export function assertComposePdfReaderUpgradeTransition(baseline, candidate) {
  assertExactComposeTransition(baseline, candidate, {
    from: 26,
    to: 27,
    commit: '8a1f775fd78ed5f0b253833193f32e09f92ff460',
  });
}

export function assertComposePdfIntakePreparation(seed, baseline, candidate) {
  assertComposePdfUpgradeTransition(seed, baseline);
  assertComposePdfIntakeUpgradeTransition(baseline, candidate);
  assert.equal(new Set([seed.sourceCommit, baseline.sourceCommit, candidate.sourceCommit]).size, 3);
  assert.equal(new Set([seed.imageId, baseline.imageId, candidate.imageId]).size, 3);
}

const historical24AcceptanceProtocolSha256 =
  '979aff776f7796e6953ac3cfae53f0910078e5e00c48a9bd253ae37fee43c1b7';
/** Only this exact unpublished historical kit is known to refuse its24 packet. */
export function historicalSchema24AcceptancePolicy(release, protocolSha256) {
  assert.equal(release.sourceCommit, '88fc41c65252be0115edf61d4fb6790c650d0603');
  assert.equal(release.packageSourceCommit, release.sourceCommit);
  assert.equal(release.schemaVersionExpected, 24);
  assert.equal(protocolSha256, historical24AcceptanceProtocolSha256);
  return Object.freeze({
    offlineAcceptancePrepared: false,
    collectionStatus: 'known-unsupported-historical-schema',
    reason: 'original-schema24-acceptance-protocol-supports-through23',
    schemaVersionExpected: 24,
    protocolSha256,
    productionApproved: false,
    confidentialUseApproved: false,
  });
}

/** Exact pinned historical implementation guard; runs only against that verified kit. */
export function historicalSchema24AcceptanceProgram(expected) {
  return [
    'import sys,json,hashlib',
    'from pathlib import Path',
    'root=Path(sys.argv[1])',
    `assert hashlib.sha256((root/"acceptance_protocol.py").read_bytes()).hexdigest()=="${historical24AcceptanceProtocolSha256}"`,
    'sys.path.insert(0,str(root))',
    'import acceptance,acceptance_protocol,admin',
    'assert Path(acceptance_protocol.__file__).resolve()==root/"acceptance_protocol.py"',
    'output=Path(sys.argv[3])',
    'try:',
    '    acceptance.prepare(root,sys.argv[2],output)',
    'except admin.Refused as error:',
    '    guard=None',
    '    trace=error.__traceback__',
    '    while trace is not None:',
    '        if trace.tb_frame.f_code is acceptance_protocol.validate_package_binding.__code__ and trace.tb_lineno==102:',
    '            guard=trace.tb_frame.f_locals["value"]',
    '        trace=trace.tb_next',
    '    assert guard is not None and guard["schemaVersionExpected"]==24',
    '    assert error.reason=="refused"',
    '    acceptance_protocol.validate_package_binding({**guard,"schemaVersionExpected":23})',
    '    assert not output.exists()',
    `    print(json.dumps(json.loads(${JSON.stringify(JSON.stringify(expected))})))`,
    'else:',
    '    raise AssertionError("Historical unsupported kit unexpectedly accepted")',
  ].join('\n');
}

/** The pinned schema22 UI revises v2; genuine schema23/24 already ship v3.
 * Creation and compatibility reads stay v2. Every candidate in these lanes uses v3 revisions. */
export function composeBrowserNoteVersions(transition) {
  if (
    transition !== undefined &&
    !['schema23-to24', 'schema24-to25', 'schema25-to26', 'schema26-to27'].includes(transition)
  )
    throw refused();
  return Object.freeze({
    noteRevisionVersion: transition === undefined ? 2 : 3,
    restartedNoteRevisionVersion: 3,
  });
}

/** Root-only synthetic controller; administrator operations never receive a development DB. */
export async function verifyComposeHost(options) {
  assert.ok(
    options.transition === undefined ||
      ['schema23-to24', 'schema24-to25', 'schema25-to26', 'schema26-to27'].includes(
        options.transition,
      ),
  );
  const pdfIntakeTransition = options.transition === 'schema24-to25';
  const pdfStorageTransition = options.transition === 'schema23-to24';
  const pdfReaderTransition = options.transition === 'schema26-to27';
  const pdfUploadTransition = pdfReaderTransition || options.transition === 'schema25-to26';
  const pdfTransition = pdfStorageTransition || pdfIntakeTransition || pdfUploadTransition;
  const fromSchema = pdfReaderTransition
      ? 26
      : pdfUploadTransition
        ? 25
        : pdfIntakeTransition
          ? 24
          : pdfStorageTransition
            ? 23
            : 22,
    toSchema = fromSchema + 1;
  const initialSchema = pdfIntakeTransition ? 23 : fromSchema;
  if (!pdfIntakeTransition) assert.equal(options.schema23SeedPackage, undefined);
  composeProofArguments([
    '--baseline-package',
    options.baselinePackage,
    '--candidate-package',
    options.candidatePackage,
    '--report',
    options.report,
    ...(options.transition ? ['--transition', options.transition] : []),
    ...(pdfIntakeTransition ? ['--schema23-seed-package', options.schema23SeedPackage] : []),
  ]);
  assert.equal(process.platform, 'linux');
  assert.equal(process.arch, 'x64');
  assert.equal(process.geteuid(), 0);
  assert.equal(await realpath(dirname(options.report)), dirname(options.report));
  await assert.rejects(lstat(options.report), { code: 'ENOENT' });
  // Packages and all administrative state enter root-owned custody before execution.
  // A private leaf below a runner-owned checkout could otherwise be renamed by its parent owner.
  const privateRoot = await mkdtemp('/tmp/legal-compose-proof-');
  await chmod(privateRoot, 0o700);
  const packageOptions = {
    baselinePackage: join(privateRoot, 'baseline-package'),
    candidatePackage: join(privateRoot, 'candidate-package'),
    ...(pdfIntakeTransition
      ? { schema23SeedPackage: join(privateRoot, 'schema23-seed-package') }
      : {}),
  };
  for (const key of Object.keys(packageOptions)) {
    await cp(options[key], packageOptions[key], {
      recursive: true,
      errorOnExist: true,
      force: false,
      dereference: false,
    });
    // Artifact transfer normalizes directory modes; establish private package custody again.
    assert.ok((await lstat(packageOptions[key])).isDirectory());
    await chmod(packageOptions[key], 0o700);
  }
  options = { ...options, ...packageOptions };
  const releases = await Promise.all(
    Object.values(packageOptions).map(async (root) =>
      JSON.parse(await readFile(join(root, 'release-manifest.json'), 'utf8')),
    ),
  );
  const [baseline, candidate, seed] = releases;
  if (pdfIntakeTransition) assertComposePdfIntakePreparation(seed, baseline, candidate);
  else if (pdfStorageTransition) assertComposePdfUpgradeTransition(baseline, candidate);
  else if (pdfReaderTransition) assertComposePdfReaderUpgradeTransition(baseline, candidate);
  else if (pdfUploadTransition) assertComposePdfUploadUpgradeTransition(baseline, candidate);
  else assertComposeUpgradeTransition(baseline, candidate);
  const dockerConfig = join(privateRoot, 'controller-docker');
  await mkdir(dockerConfig, { mode: 0o700 });
  const docker = async (args, options = {}) =>
    (
      await command(
        '/usr/bin/docker',
        ['--host', 'unix:///var/run/docker.sock', '--config', dockerConfig, ...args],
        { timeout: 30_000, ...options },
      )
    ).stdout;
  const inspect = async (kind, id) => {
    const values = JSON.parse(await docker([kind, 'inspect', id]));
    assert.equal(values.length, 1);
    return values[0];
  };
  const attemptedNewRoots = new Set();
  const installations = new Map(),
    captured = new Map();
  const remember = async (root) => {
    let known = installations.get(root);
    if (!known && !attemptedNewRoots.has(root)) return;
    let stateInfo;
    try {
      stateInfo = await lstat(join(root, 'state.json'));
    } catch (error) {
      if (error.code === 'ENOENT' && !known) return;
      throw error;
    }
    assert.ok(stateInfo.isFile() && stateInfo.uid === 0 && stateInfo.nlink === 1);
    assert.equal(stateInfo.mode & 0o7777, 0o600);
    const state = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'));
    if (!known) {
      // This new root was absent under our protected parent before this exact CLI call.
      // Its durable creation receipts grant cleanup authority even when restore later fails.
      assert.match(state.config.installationId, /^[a-f0-9-]{36}$/);
      known = state.config.installationId;
      installations.set(root, known);
    }
    assert.equal(state.config.installationId, known);
    for (const record of Object.values(state.receipts)) {
      assert.ok(['container', 'network', 'volume'].includes(record.kind));
      const value = await inspect(record.kind, record.identifier);
      const labels = value.Labels ?? value.Config?.Labels;
      assert.equal(labels?.[label], known);
      if (record.kind === 'volume') {
        assert.equal(value.Name, record.snapshot.Name);
        assert.equal(value.CreatedAt, record.snapshot.CreatedAt);
      } else assert.equal(value.Id, record.snapshot.Id);
      captured.set(`${record.kind}:${record.identifier}`, {
        kind: record.kind,
        id: record.identifier,
        installationId: known,
        created: record.kind === 'volume' ? value.CreatedAt : value.Created,
      });
    }
  };
  const initialPackage = pdfIntakeTransition
    ? options.schema23SeedPackage
    : options.baselinePackage;
  const initialRelease = pdfIntakeTransition ? seed : baseline;
  let administratorPackage = initialPackage;
  const admin = async (
    root,
    args,
    { reject = false, packageRoot = administratorPackage, hostileEnvironment = false } = {},
  ) => {
    let result;
    if (['init', 'restore'].includes(args[0]) && !installations.has(root)) {
      assert.equal(dirname(root), privateRoot);
      try {
        await lstat(root);
      } catch (error) {
        assert.equal(error.code, 'ENOENT');
        attemptedNewRoots.add(root);
      }
    }
    try {
      const child = await execute(
        '/usr/bin/python3',
        [join(packageRoot, 'admin.py'), '--installation', root, ...args],
        {
          encoding: 'utf8',
          timeout: 360_000,
          maxBuffer: 65536,
          env: {
            PATH: '/usr/bin:/bin',
            LANG: 'C.UTF-8',
            ...(hostileEnvironment
              ? {
                  DOCKER_HOST: 'unix:///unavailable-synthetic-daemon.sock',
                  COMPOSE_FILE: '/unavailable-synthetic-override.json',
                  COMPOSE_PROFILES: 'unavailable',
                }
              : {}),
          },
        },
      );
      assert.equal(reject, false);
      assert.equal(child.stderr, '');
      result = JSON.parse(child.stdout);
      assert.equal(result.schemaVersion, 1);
      assert.equal(result.status, 'completed');
      if (!installations.has(root)) {
        assert.match(result.installationId, /^[a-f0-9-]{36}$/);
        installations.set(root, result.installationId);
      }
    } catch (error) {
      if (!reject || error.code !== 1) {
        let state;
        try {
          state = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'));
        } catch {
          /* No journal yet. */
        }
        console.error(
          `Compose administrator operation failed: ${JSON.stringify(administratorFailureSummary(error.stderr, state))}`,
        );
        throw refused();
      }
      assert.equal(error.stdout, '');
      assert.match(error.stderr, /^Administrator operation refused or unavailable;/);
    } finally {
      await remember(root);
    }
    return result;
  };
  const initialRoot = join(privateRoot, 'initial'),
    restoredRoot = join(privateRoot, 'restored');
  const ageDirectory = '/usr/local/lib/legal-workbench/age-v1.3.2';
  const custody = async (args, { reject = false } = {}) => {
    try {
      const child = await execute(
        '/usr/bin/python3',
        [join(options.candidatePackage, 'custody.py'), ...args],
        {
          encoding: 'utf8',
          timeout: 180_000,
          maxBuffer: 65536,
          env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
        },
      );
      assert.equal(reject, false);
      assert.equal(child.stderr, '');
      const value = JSON.parse(child.stdout);
      assert.equal(value.status, 'completed');
      return value;
    } catch (error) {
      if (!reject || error.code !== 1) throw refused();
      assert.equal(error.stdout, '');
      assert.equal(
        error.stderr,
        'Custody operation refused or unavailable; output is not accepted recovery material.\n',
      );
    }
  };
  let issuer, proxy, browser, context, failure, result;
  const canaries = new OwnedDockerResources(docker);
  let stage = 'fixture setup';
  try {
    const gateway = (await inspect('network', 'bridge')).IPAM.Config[0].Gateway;
    assert.ok(
      isIPv4(gateway) && /^(?:10\.|172\.(?:1[6-9]|2[0-9]|3[01])\.|192\.168\.)/.test(gateway),
    );
    const keyPath = join(privateRoot, 'tls.key'),
      certificatePath = join(privateRoot, 'tls.crt');
    await command('/usr/bin/openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certificatePath,
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      `subjectAltName=IP:127.0.0.1,IP:${gateway}`,
    ]);
    await chmod(keyPath, 0o600);
    await chmod(certificatePath, 0o600);
    const tls = { key: await readFile(keyPath), cert: await readFile(certificatePath) };
    const { startTestOidcIssuer } =
      await import('../apps/server/dist/infrastructure/identity/testing/oidc-issuer.js');
    issuer = await startTestOidcIssuer({ tls, bindHost: gateway, advertisedHostname: gateway });
    const apiPort = await freePort();
    proxy = createTlsServer(tls, (request, response) => {
      const upstream = httpRequest(
        {
          hostname: '127.0.0.1',
          port: apiPort,
          path: request.url,
          method: request.method,
          headers: request.headers,
        },
        (reply) => {
          response.writeHead(reply.statusCode ?? 502, reply.headers);
          reply.pipe(response);
        },
      );
      upstream.on('error', () => {
        if (!response.headersSent) response.writeHead(503);
        response.end();
      });
      request.pipe(upstream);
    });
    await new Promise((accept, reject) => {
      proxy.once('error', reject);
      proxy.listen(0, '127.0.0.1', accept);
    });
    const publicOrigin = `https://127.0.0.1:${proxy.address().port}`;
    const configPath = join(privateRoot, 'config.json'),
      secretPath = join(privateRoot, 'oidc-secret');
    await writeFile(
      configPath,
      JSON.stringify({
        schemaVersion: 1,
        publicOrigin,
        oidcIssuer: issuer.issuer,
        oidcClientId: issuer.clientId,
        apiPort,
      }),
      { mode: 0o600, flag: 'wx' },
    );
    await writeFile(secretPath, issuer.clientSecret, { mode: 0o600, flag: 'wx' });
    const initArguments = (packageRoot) => [
      '--package',
      packageRoot,
      '--config',
      configPath,
      '--oidc-secret',
      secretPath,
      '--oidc-ca',
      certificatePath,
    ];
    const restoreArguments = (backup, packageRoot) =>
      composeFreshRestoreArguments({
        backup,
        packageRoot,
        configPath,
        secretPath,
        certificatePath,
      });
    stage = 'administrator initialize';
    const refusedEnvironmentRoot = join(privateRoot, 'refused-environment');
    await admin(refusedEnvironmentRoot, ['init', ...initArguments(initialPackage)], {
      reject: true,
      hostileEnvironment: true,
    });
    await assert.rejects(lstat(refusedEnvironmentRoot), { code: 'ENOENT' });
    await admin(initialRoot, ['init', ...initArguments(initialPackage)], {
      packageRoot: initialPackage,
    });
    const originalInitialization = hash(await readFile(join(initialRoot, 'state.json')));
    await admin(initialRoot, ['init', ...initArguments(initialPackage)], { reject: true });
    assert.equal(hash(await readFile(join(initialRoot, 'state.json'))), originalInitialization);
    await writeFile(
      join(initialRoot, '.env'),
      'COMPOSE_FILE=/unavailable-synthetic-override.json\n',
      { flag: 'wx', mode: 0o600 },
    );
    stage = 'administrator install';
    await admin(initialRoot, ['install']);
    const principalId = randomUUID(),
      firmId = randomUUID(),
      pdfColleagueId = pdfTransition ? randomUUID() : null;
    const identityOperation = async (root, operation, input) => {
      const path = join(privateRoot, `identity-${randomUUID()}.json`);
      await writeFile(path, JSON.stringify(input), { mode: 0o600, flag: 'wx' });
      const value = await admin(root, ['identity', '--operation', operation, '--input', path]);
      assert.equal(value.phase, 'stopped');
      await assert.rejects(lstat(join(root, 'secrets', 'identity-input')), { code: 'ENOENT' });
      return value;
    };
    for (const [operation, input] of [
      [
        'provision',
        {
          operator: 'synthetic-compose-acceptance',
          principalId,
          firmId,
          displayName: 'Synthetic administrator solicitor',
          createFirm: true,
        },
      ],
      [
        'link',
        {
          operator: 'synthetic-compose-acceptance',
          principalId,
          firmId,
          issuer: issuer.issuer,
          subject: 'synthetic-solicitor',
        },
      ],
    ]) {
      stage = `administrator identity ${operation}`;
      await identityOperation(initialRoot, operation, input);
    }
    if (pdfTransition)
      await identityOperation(initialRoot, 'provision', {
        operator: 'synthetic-compose-pdf-storage',
        principalId: pdfColleagueId,
        firmId,
        displayName: 'Owned PDF source-restricted colleague',
        createFirm: false,
      });
    const validateTopology = async (root, imageId) => {
      const status = await admin(root, ['status']);
      const [api, worker, postgres, data, edge] = await Promise.all([
        inspect('container', status.containers.api.id),
        inspect('container', status.containers.ingestion.id),
        inspect('container', status.containers.postgres.id),
        inspect('network', status.networks.data.id),
        inspect('network', status.networks.edge.id),
      ]);
      assert.equal(api.Image, imageId);
      assert.equal(worker.Image, imageId);
      assert.equal(data.Internal, true);
      assert.equal(edge.Internal, false);
      assert.equal(Object.keys(api.NetworkSettings.Networks).length, 2);
      assert.equal(Object.keys(worker.NetworkSettings.Networks).length, 1);
      assert.equal(Object.keys(postgres.NetworkSettings.Networks).length, 1);
      assert.equal(api.HostConfig.PortBindings['4310/tcp'][0].HostIp, '127.0.0.1');
      for (const item of [api, worker]) {
        assert.equal(item.Config.User, '10001:10001');
        assert.equal(item.HostConfig.ReadonlyRootfs, true);
        assert.deepEqual(item.HostConfig.CapDrop, ['ALL']);
        assert.ok(item.HostConfig.SecurityOpt.includes('apparmor=legal-workbench-container-v1'));
        assert.equal(
          item.Config.Env.some((value) =>
            /^(?:LEGAL_ADMIN_|LEGAL_MODEL_|LEGAL_PROCESSOR_)/.test(value),
          ),
          false,
        );
        assert.equal(
          item.Mounts.every(
            (mount) =>
              mount.Type === 'bind' && !mount.RW && dirname(mount.Source) === join(root, 'secrets'),
          ),
          true,
        );
      }
      return status;
    };
    const schemaData = async (root, selectedTables) => {
      const status = await admin(root, ['status']);
      assert.equal(status.phase, 'stopped');
      const sql = async (statement) =>
        JSON.parse(
          await docker([
            'exec',
            status.containers.postgres.id,
            'psql',
            '--username',
            'postgres',
            '--dbname',
            'workbench',
            '--no-psqlrc',
            '--tuples-only',
            '--no-align',
            '--set',
            'ON_ERROR_STOP=1',
            '--quiet',
            '--command',
            statement,
          ]),
        );
      const tables =
        selectedTables ??
        (await sql(
          "SELECT json_agg(tablename ORDER BY tablename) FROM pg_tables WHERE schemaname='workbench' AND tablename<>'schema_migrations';",
        ));
      assert.ok(Array.isArray(tables) && tables.length > 0 && tables.length <= 128);
      const rows = [];
      for (const table of tables) {
        assert.match(table, /^[a-z][a-z_]{0,62}$/);
        // Migration25 adds four fields. Preserve every actual old value, not a filtered row set.
        const row =
          pdfIntakeTransition && table === 'ingestion_jobs'
            ? "to_jsonb(t)-ARRAY['intake_profile','pdf_page_map_id','pdf_configuration_sha256','pdf_error_code']"
            : 'to_jsonb(t)';
        const fingerprint = await sql(
          `SELECT json_build_object('rows',count(*),'digest',md5(COALESCE(string_agg(md5((${row})::text),'' ORDER BY md5((${row})::text)),''))) FROM workbench."${table}" t;`,
        );
        assert.ok(Number.isSafeInteger(fingerprint.rows) && fingerprint.rows >= 0);
        assert.match(fingerprint.digest, /^[a-f0-9]{32}$/);
        rows.push({ table, ...fingerprint });
      }
      return { tables, sha256: hash(JSON.stringify(rows)) };
    };
    stage = `explicit baseline schema${initialSchema} publisher capability through shipped operator`;
    const publisherStatusInput = {
      operator: 'synthetic-compose-library-publisher',
      firmId,
      principalId,
    };
    assert.deepEqual(
      (await identityOperation(initialRoot, 'library-publisher-status', publisherStatusInput))
        .publisher,
      { revision: 0, active: false },
    );
    await identityOperation(initialRoot, 'library-publisher', {
      operator: 'synthetic-compose-library-publisher',
      firmId,
      principalId,
      active: true,
      expectedRevision: 0,
    });
    assert.deepEqual(
      (await identityOperation(initialRoot, 'library-publisher-status', publisherStatusInput))
        .publisher,
      { revision: 1, active: true },
    );
    stage = 'administrator explicit start';
    await admin(initialRoot, ['start']);
    const initialStatus = await validateTopology(initialRoot, initialRelease.imageId);
    stage = 'foreign endpoint refusal';
    const canary = await canaries.create('container', [
      '--network',
      initialStatus.networks.data.id,
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges:true',
      '--read-only',
      '--entrypoint',
      '/usr/local/bin/node',
      initialRelease.imageId,
      '-e',
      'setInterval(()=>{},1000)',
    ]);
    await docker(['start', canary.id]);
    await admin(initialRoot, ['status'], { reject: true });
    assert.equal((await canaries.inspect(canary)).State.Running, true);
    await canaries.cleanup();
    let activeRoot = initialRoot,
      recoveryPoint,
      backupResult,
      custodyResult,
      governedHistory,
      assistanceHistory,
      savedAssistanceHistory,
      assistanceSubject,
      batchHistory,
      matterHistory,
      retrievalHistory,
      conversationHistory,
      conversationNoteHistory,
      pdfSubject,
      legacyPdf,
      pdfHistory,
      matterSubject,
      retainedSchema22Data;
    const assistanceProfile = await packagedCellProfile();
    const batchProfile = await packagedCellProfile(undefined, 'synthetic-packaged-batch');
    const matterProfile = await packagedMatterProfile();
    const conversationProfile = await packagedConversationProfile();
    const assistance = async (root, proof, save = false) => {
      const status = await admin(root, ['status']);
      const program = await packagedCellContainerProgram({
        subject: assistanceSubject,
        profile: assistanceProfile,
        proof,
        save,
      });
      return JSON.parse(
        await docker(
          [
            'exec',
            '--interactive',
            status.containers.api.id,
            '/usr/local/bin/node',
            '--input-type=module',
          ],
          { input: program, timeout: 60_000 },
        ),
      );
    };
    const batchAssistance = async (root, proof) => {
      const status = await admin(root, ['status']);
      const program = await packagedBatchContainerProgram({
        actorId: principalId,
        table: governedHistory.table,
        profile: batchProfile,
        otherProfiles: [assistanceProfile],
        protectedRunIds: [assistanceHistory.queuedRunId],
        proof,
      });
      return JSON.parse(
        await docker(
          [
            'exec',
            '--interactive',
            status.containers.api.id,
            '/usr/local/bin/node',
            '--input-type=module',
          ],
          { input: program, timeout: 60000 },
        ),
      );
    };
    const matterAssistance = async (root, proof) => {
      const status = await admin(root, ['status']);
      const program = await packagedMatterContainerProgram({
        subject: matterSubject,
        profile: matterProfile,
        proof,
      });
      return JSON.parse(
        await docker(
          [
            'exec',
            '--interactive',
            status.containers.api.id,
            '/usr/local/bin/node',
            '--input-type=module',
          ],
          { input: program, timeout: 60000 },
        ),
      );
    };
    const retrievalAssistance = async (root, proof) => {
      const status = await admin(root, ['status']);
      const program = await packagedRetrievalContainerProgram({
        subject: matterSubject,
        profile: matterProfile,
        proof,
      });
      return JSON.parse(
        await docker(
          [
            'exec',
            '--interactive',
            status.containers.api.id,
            '/usr/local/bin/node',
            '--input-type=module',
          ],
          { input: program, timeout: 60000 },
        ),
      );
    };
    const conversationAssistance = async (root, proof) => {
      const status = await admin(root, ['status']);
      const program = await packagedConversationContainerProgram({
        subject: matterSubject,
        profile: conversationProfile,
        proof,
      });
      return JSON.parse(
        await docker(
          [
            'exec',
            '--interactive',
            status.containers.api.id,
            '/usr/local/bin/node',
            '--input-type=module',
          ],
          { input: program, timeout: 60000 },
        ),
      );
    };

    const conversationNotes = async (root, proof) => {
      const status = await admin(root, ['status']);
      const program = await packagedConversationNoteContainerProgram({
        conversation: conversationHistory,
        proof,
      });
      return JSON.parse(
        await docker(
          [
            'exec',
            '--interactive',
            status.containers.api.id,
            '/usr/local/bin/node',
            '--input-type=module',
          ],
          { input: program, timeout: 60000 },
        ),
      );
    };
    const pdfPageEvidence = async (root, proof, expectedAccess = true) => {
      assert.equal(pdfTransition, true);
      const status = await admin(root, ['status']);
      const program = await packagedPdfPageEvidenceContainerProgram({
        subject: pdfSubject ?? { actorId: principalId, noGrantActorId: pdfColleagueId },
        legacy: legacyPdf,
        proof,
        expectedAccess,
        mappedOnly: pdfUploadTransition,
      });
      return JSON.parse(
        await docker(
          [
            'exec',
            '--interactive',
            status.containers.api.id,
            '/usr/local/bin/node',
            '--input-type=module',
          ],
          { input: program, timeout: 60000 },
        ),
      );
    };
    // The owner operator mutates only these generated fixture UUIDs. This is not
    // an app authority bypass or a product grant-management operation.
    const pdfOwnerMutation = async (root, operation) => {
      assert.equal(pdfTransition, true);
      const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
      for (const value of [firmId, principalId, pdfColleagueId, pdfSubject?.matterId])
        assert.ok(typeof value === 'string' && uuid.test(value));
      let sql, expected;
      if (operation === 'membership') {
        sql = `INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES('${pdfSubject.matterId}','${pdfColleagueId}','${firmId}') RETURNING principal_id`;
        expected = pdfColleagueId;
      } else {
        assert.ok(operation === 'deny' || operation === 'restore');
        assert.ok(
          typeof pdfHistory?.documentVersionId === 'string' &&
            uuid.test(pdfHistory.documentVersionId),
        );
        sql = `UPDATE workbench.document_access SET active=${operation === 'restore' ? 'true' : 'false'} WHERE document_version_id='${pdfHistory.documentVersionId}' AND principal_id='${principalId}' RETURNING document_version_id`;
        expected = pdfHistory.documentVersionId;
      }
      const status = await admin(root, ['status']);
      assert.equal(
        (
          await docker([
            'exec',
            status.containers.postgres.id,
            'psql',
            '--username',
            'postgres',
            '--dbname',
            'workbench',
            '--no-psqlrc',
            '--set',
            'ON_ERROR_STOP=1',
            '--quiet',
            '--tuples-only',
            '--no-align',
            '--command',
            sql,
          ])
        ).trim(),
        expected,
      );
    };
    const verifyPdf = async (root) => {
      assert.deepEqual(await pdfPageEvidence(root, pdfHistory), { status: 'passed' });
      await pdfOwnerMutation(root, 'deny');
      try {
        assert.deepEqual(await pdfPageEvidence(root, pdfHistory, false), { status: 'passed' });
      } finally {
        await pdfOwnerMutation(root, 'restore');
      }
      assert.deepEqual(await pdfPageEvidence(root, pdfHistory), { status: 'passed' });
    };
    let legacyIntakeHistory, retainedPdfIntakeHistory, pdfIntakePreparation;
    const intake = async (root, operation, proof, expectedAccess = true) => {
      assert.ok(pdfIntakeTransition || pdfUploadTransition);
      const status = await admin(root, ['status']);
      const program = await packagedPdfIntakeContainerProgram({
        operation,
        subject: pdfSubject,
        proof,
        expectedAccess,
        configurationSha256: pdfHistory?.configurationSha256,
      });
      return JSON.parse(
        await docker(
          [
            'exec',
            '--interactive',
            status.containers.api.id,
            '/usr/local/bin/node',
            '--input-type=module',
          ],
          { input: program, timeout: 60000 },
        ),
      );
    };
    const legacyIntakeGrant = async (root, active) => {
      const documentId = legacyIntakeHistory?.completed.documentId;
      assert.match(documentId, /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
      assert.equal(typeof active, 'boolean');
      const status = await admin(root, ['status']);
      const output = await docker([
        'exec',
        status.containers.postgres.id,
        'psql',
        '--username',
        'postgres',
        '--dbname',
        'workbench',
        '--no-psqlrc',
        '--tuples-only',
        '--no-align',
        '--set',
        'ON_ERROR_STOP=1',
        '--quiet',
        '--command',
        `UPDATE workbench.document_access SET active=${active ? 'true' : 'false'} WHERE document_version_id='${documentId}' AND principal_id='${principalId}' RETURNING document_version_id`,
      ]);
      assert.equal(output.trim(), documentId);
    };
    let uploadOperationHistory;
    let baselineRecoveryVerified = false;
    const uploadOperation = async (root, proof) => {
      assert.equal(pdfUploadTransition, true);
      const status = await admin(root, ['status']);
      const program = packagedPdfUploadOperationProgram({ subject: pdfSubject, proof });
      return JSON.parse(
        await docker(
          ['exec', '--interactive', status.containers.api.id, 'node', '--input-type=module'],
          { input: program, timeout: 60_000 },
        ),
      );
    };
    const verifyUploadOperation = async (root) => {
      if (!pdfUploadTransition) return;
      assert.deepEqual(await uploadOperation(root, uploadOperationHistory), { status: 'passed' });
    };
    const verifyIntake = async (root) => {
      assert.deepEqual(await intake(root, 'legacy-verify', legacyIntakeHistory), {
        status: 'passed',
      });
      assert.deepEqual(await intake(root, 'pdf-verify', retainedPdfIntakeHistory), {
        status: 'passed',
      });
      await legacyIntakeGrant(root, false);
      try {
        assert.deepEqual(await intake(root, 'legacy-verify', legacyIntakeHistory, false), {
          status: 'passed',
        });
      } finally {
        await legacyIntakeGrant(root, true);
      }
      assert.deepEqual(await intake(root, 'legacy-verify', legacyIntakeHistory), {
        status: 'passed',
      });
    };
    stage = 'built browser workflow';
    const browserResult = await runReleaseBrowserWorkflow({
      publicOrigin,
      issuerOrigin: issuer.issuer,
      principalId,
      tokenRequestCount: issuer.tokenRequestCount,
      requireRestoredSignIn: true,
      evidenceNotes: true,
      // The initial schema 22–25 installation predates the mixed Files workspace.
      mixedFiles: pdfReaderTransition,
      // The first browser edits the genuine pinned baseline; the callback upgrades one schema.
      ...composeBrowserNoteVersions(options.transition),
      onResources: (resources) => {
        browser = resources.browser;
        context = resources.context ?? context;
      },
      onStage: (value) => {
        stage = value;
      },
      restartRuntime: async ({ matterId, documentId }) => {
        stage = `actual schema${initialSchema} publication adoption revision and withdrawal before upgrade`;
        governedHistory = await seedFirmCriteriaRecovery({
          context,
          publicOrigin,
          matterId,
          documentId,
        });
        stage = 'ordinary app role table assistance through exact shipped compiled modules';
        assistanceSubject = packagedCellSubject(principalId, governedHistory.table);
        const assistanceStatus = await admin(initialRoot, ['status']);
        await docker([
          'exec',
          assistanceStatus.containers.postgres.id,
          'psql',
          '--username',
          'postgres',
          '--dbname',
          'workbench',
          '--no-psqlrc',
          '--set',
          'ON_ERROR_STOP=1',
          '--quiet',
          '--command',
          packagedCellPolicySql(assistanceProfile, assistanceSubject, firmId),
        ]);
        assistanceHistory = await assistance(initialRoot);
        stage = `original schema${initialSchema} explicit human save before upgrade`;
        savedAssistanceHistory = await assistance(initialRoot, assistanceHistory, true);
        const savedTableResponse = await context.request.get(
          `${publicOrigin}/api/matters/${matterId}/review-tables/${assistanceSubject.tableId}`,
        );
        try {
          assert.equal(savedTableResponse.status(), 200);
          governedHistory.table = (await savedTableResponse.json()).table;
        } finally {
          await savedTableResponse.dispose();
        }
        stage = `original schema${initialSchema} bounded batch before upgrade`;
        const batchStatus = await admin(initialRoot, ['status']);
        await docker([
          'exec',
          batchStatus.containers.postgres.id,
          'psql',
          '--username',
          'postgres',
          '--dbname',
          'workbench',
          '--no-psqlrc',
          '--set',
          'ON_ERROR_STOP=1',
          '--quiet',
          '--command',
          packagedCellPolicySql(batchProfile, assistanceSubject, firmId, 3),
        ]);
        batchHistory = await batchAssistance(initialRoot);
        governedHistory.workflow.counts.criteria++;
        governedHistory.workflow.counts.tables++;
        // The old installation and original 23-leaf package stay unchanged. The
        // current adapter must verify that journal/package before the transition.
        administratorPackage = options.candidatePackage;
        stage = `original schema${initialSchema} matter questions and explicit versioned notes through shipped owners`;
        matterSubject = {
          actorId: principalId,
          matterId,
          sources: governedHistory.table.table.inputDocuments,
        };
        const scopedInputsResponse = await context.request.get(
          `${publicOrigin}/api/matters/${matterId}/assistant/inputs`,
        );
        try {
          assert.equal(scopedInputsResponse.status(), 200);
          const scopedInputs = await scopedInputsResponse.json();
          assert.equal(scopedInputs.hasMore, false);
          assert.ok(scopedInputs.items.length >= 1 && scopedInputs.items.length <= 4);
          matterSubject.sources = scopedInputs.items.map((item) => item.input);
        } finally {
          await scopedInputsResponse.dispose();
        }
        const matterStatus = await admin(initialRoot, ['status']);
        await docker([
          'exec',
          matterStatus.containers.postgres.id,
          'psql',
          '--username',
          'postgres',
          '--dbname',
          'workbench',
          '--no-psqlrc',
          '--set',
          'ON_ERROR_STOP=1',
          '--quiet',
          '--command',
          packagedMatterPolicySql(matterProfile, matterSubject, firmId, 6),
        ]);
        matterHistory = await matterAssistance(initialRoot);
        stage = `original schema${initialSchema} exact retrieval plans and execution journals before upgrade`;
        retrievalHistory = await retrievalAssistance(initialRoot);
        stage = `original schema${initialSchema} source-bound conversations before upgrade`;
        const conversationStatus = await admin(initialRoot, ['status']);
        await docker([
          'exec',
          conversationStatus.containers.postgres.id,
          'psql',
          '--username',
          'postgres',
          '--dbname',
          'workbench',
          '--no-psqlrc',
          '--set',
          'ON_ERROR_STOP=1',
          '--quiet',
          '--command',
          packagedMatterPolicySql(
            conversationProfile,
            matterSubject,
            firmId,
            8 + matterSubject.sources.length,
          ),
        ]);
        conversationHistory = await conversationAssistance(initialRoot);
        if (pdfTransition) {
          stage = `original schema${initialSchema} conversation-answer note and human revision before upgrade`;
          conversationNoteHistory = await conversationNotes(initialRoot);
          stage = pdfUploadTransition
            ? `genuine schema${fromSchema} isolated PDF recovery subject`
            : `original schema${initialSchema} unmapped PDF metadata through genuine shipped owner`;
          const legacy = await pdfPageEvidence(initialRoot);
          pdfSubject = legacy.subject;
          assert.equal(legacy.legacy === null, pdfUploadTransition);
          legacyPdf = legacy.legacy;
          if (pdfUploadTransition) {
            stage = `genuine schema${fromSchema} mapped PDF, canonical evidence and current grant`;
            pdfHistory = await pdfPageEvidence(initialRoot);
            await verifyPdf(initialRoot);
            stage = `genuine schema${fromSchema} completed legacy receipts and retained PDF intake`;
            const worker = (await admin(initialRoot, ['status'])).containers.ingestion;
            assert.equal(worker.running, true);
            await docker(['stop', worker.id]);
            assert.equal((await inspect('container', worker.id)).State.Running, false);
            legacyIntakeHistory = await intake(initialRoot, 'legacy-stage');
            retainedPdfIntakeHistory = await intake(initialRoot, 'pdf-stage');
            await verifyIntake(initialRoot);
            if (pdfReaderTransition) {
              stage = 'schema26 stages an upload receipt before the reader upgrade';
              uploadOperationHistory = await uploadOperation(initialRoot);
              await verifyUploadOperation(initialRoot);
            }
          }

          await pdfOwnerMutation(initialRoot, 'membership');
          if (pdfIntakeTransition) {
            stage =
              'genuine schema23 historical unmapped preparation upgrades normally to frozen24';
            await admin(initialRoot, ['stop'], { packageRoot: options.baselinePackage });
            const preparationBackup = join(privateRoot, 'schema23-preparation-backup');
            await admin(
              initialRoot,
              ['upgrade', '--package', options.baselinePackage, '--backup', preparationBackup],
              { packageRoot: options.baselinePackage },
            );
            const preparedState = JSON.parse(
              await readFile(join(initialRoot, 'state.json'), 'utf8'),
            );
            assert.equal(preparedState.phase, 'stopped');
            assert.equal(preparedState.package, options.baselinePackage);
            assert.equal(preparedState.sourceCommit, baseline.sourceCommit);
            assert.equal(preparedState.previousRelease.fromSchema, 23);
            assert.equal(preparedState.previousRelease.toSchema, 24);
            const seedBackup = JSON.parse(
              await readFile(join(preparationBackup, 'backup.json'), 'utf8'),
            );
            assert.deepEqual(seedBackup.migrationManifest, seed.migrationManifest);
            assert.equal(seedBackup.sourceCommit, seed.sourceCommit);
            assert.equal(seedBackup.imageId, seed.imageId);
            await admin(initialRoot, ['start'], { packageRoot: options.baselinePackage });
            await validateTopology(initialRoot, baseline.imageId);
            pdfIntakePreparation = {
              kind: 'genuine-schema23-historical-unmapped-preparation-to-schema24',
              fromSchema: 23,
              toSchema: 24,
              fromSourceCommit: seed.sourceCommit,
              toSourceCommit: baseline.sourceCommit,
              fromPackageSourceCommit: seed.packageSourceCommit,
              toPackageSourceCommit: baseline.packageSourceCommit,
              fromImageId: seed.imageId,
              toImageId: baseline.imageId,
              fromPackageSha256: hash(
                await readFile(join(options.schema23SeedPackage, 'release-manifest.json')),
              ),
              toPackageSha256: hash(
                await readFile(join(options.baselinePackage, 'release-manifest.json')),
              ),
              backupSha256: hash(await readFile(join(preparationBackup, 'backup.json'))),
              archiveSha256: seedBackup.archiveSha256,
            };
            stage = 'original genuine schema24 map/config/span/outbox and current source authority';
            pdfHistory = await pdfPageEvidence(initialRoot);
            await verifyPdf(initialRoot);
            stage = 'original genuine schema24 completed and failed legacy TXT receipts';
            // Test-controller scheduling isolation: this proof must be the sole claimer.
            // Keep the owned API for image imports; normal admin stop/migrate/start follows.
            const oldWorker = (await admin(initialRoot, ['status'])).containers.ingestion;
            assert.equal(oldWorker.running, true);
            const runningWorker = await inspect('container', oldWorker.id);
            assert.equal(runningWorker.Id, oldWorker.id);
            assert.equal(runningWorker.Image, baseline.imageId);
            await docker(['stop', oldWorker.id]);
            const stoppedWorker = await inspect('container', oldWorker.id);
            assert.equal(stoppedWorker.Id, oldWorker.id);
            assert.equal(stoppedWorker.Image, baseline.imageId);
            assert.equal(stoppedWorker.State.Running, false);
            legacyIntakeHistory = await intake(initialRoot, 'legacy-stage');
          }
        }
        stage = `quiesce schema${fromSchema} before complete retained-row fingerprint`;
        await admin(initialRoot, ['stop']);
        retainedSchema22Data = await schemaData(initialRoot);
        if (pdfIntakeTransition) {
          stage = 'schema24 populated backup and distinct failed migration clone';
          const originalBackup = join(privateRoot, 'schema24-failure-probe-source');
          await admin(initialRoot, ['backup', '--output', originalBackup]);
          const failedRoot = join(privateRoot, 'schema25-failed-upgrade');
          await assert.rejects(lstat(failedRoot), { code: 'ENOENT' });
          await admin(failedRoot, restoreArguments(originalBackup, options.baselinePackage));
          const restoredClone = JSON.parse(await readFile(join(failedRoot, 'state.json'), 'utf8'));
          const originalState = JSON.parse(await readFile(join(initialRoot, 'state.json'), 'utf8'));
          assert.equal(restoredClone.phase, 'stopped');
          assert.equal(restoredClone.package, options.baselinePackage);
          assert.equal(restoredClone.sourceCommit, baseline.sourceCommit);
          assert.equal(
            restoredClone.restoredFrom,
            hash(await readFile(join(originalBackup, 'backup.json'))),
          );
          assert.notEqual(restoredClone.config.installationId, originalState.config.installationId);
          assert.equal('api' in restoredClone.receipts, false);
          assert.equal('ingestion' in restoredClone.receipts, false);
          const oldSql = async (root, statement) => {
            const status = await admin(root, ['status']);
            return JSON.parse(
              await docker([
                'exec',
                status.containers.postgres.id,
                'psql',
                '--username',
                'postgres',
                '--dbname',
                'workbench',
                '--no-psqlrc',
                '--tuples-only',
                '--no-align',
                '--set',
                'ON_ERROR_STOP=1',
                '--quiet',
                '--command',
                statement,
              ]),
            );
          };
          const originalJobs = await oldSql(
            initialRoot,
            `SELECT COALESCE(json_agg(to_jsonb(j) ORDER BY id),'[]'::json) FROM workbench.ingestion_jobs j;`,
          );
          const failedStatus = await admin(failedRoot, ['status']);
          assert.equal(failedStatus.phase, 'stopped');
          assert.notEqual(
            failedStatus.containers.postgres.id,
            (await admin(initialRoot, ['status'])).containers.postgres.id,
          );
          await docker([
            'exec',
            failedStatus.containers.postgres.id,
            'psql',
            '--username',
            'postgres',
            '--dbname',
            'workbench',
            '--no-psqlrc',
            '--set',
            'ON_ERROR_STOP=1',
            '--quiet',
            '--command',
            'ALTER TABLE workbench.ingestion_jobs ADD CONSTRAINT ingestion_jobs_intake_profile_check CHECK(true)',
          ]);
          const failedBackup = join(privateRoot, 'schema24-failed-upgrade-backup');
          await admin(
            failedRoot,
            ['upgrade', '--package', options.candidatePackage, '--backup', failedBackup],
            { reject: true },
          );
          const failedState = JSON.parse(await readFile(join(failedRoot, 'state.json'), 'utf8'));
          assert.equal(failedState.phase, 'recovery-required');
          assert.equal(failedState.previousRelease.fromSchema, 24);
          assert.equal(failedState.previousRelease.toSchema, 25);
          assert.equal('api' in failedState.receipts, false);
          assert.equal('ingestion' in failedState.receipts, false);
          const failedRecovery = JSON.parse(
            await readFile(join(failedBackup, 'backup.json'), 'utf8'),
          );
          assert.deepEqual(failedRecovery.migrationManifest, baseline.migrationManifest);
          assert.equal(failedRecovery.sourceCommit, baseline.sourceCommit);
          assert.equal(failedRecovery.imageId, baseline.imageId);
          const rollback = await oldSql(
            failedRoot,
            "SELECT json_build_object('ledger',(SELECT json_agg(json_build_object('version',version,'name',name,'sha256',sha256) ORDER BY version) FROM workbench.schema_migrations),'absent',NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='workbench' AND table_name='ingestion_jobs' AND column_name IN ('intake_profile','pdf_page_map_id','pdf_configuration_sha256','pdf_error_code')),'oldCheck',EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='workbench.ingestion_jobs'::regclass AND conname='ingestion_jobs_media_type_check'));",
          );
          assert.deepEqual(rollback, {
            ledger: baseline.migrationManifest,
            absent: true,
            oldCheck: true,
          });
          assert.deepEqual(
            await oldSql(
              failedRoot,
              `SELECT COALESCE(json_agg(to_jsonb(j) ORDER BY id),'[]'::json) FROM workbench.ingestion_jobs j;`,
            ),
            originalJobs,
          );
          await admin(failedRoot, ['start'], { reject: true });
        }
        stage = 'administrator upgrade with recovery point';
        recoveryPoint = join(privateRoot, 'pre-upgrade');
        await admin(initialRoot, [
          'upgrade',
          '--package',
          options.candidatePackage,
          '--backup',
          recoveryPoint,
        ]);
        const stopped = await admin(initialRoot, ['status']);
        assert.equal(stopped.phase, 'stopped');
        assert.ok(
          Object.entries(stopped.containers).every(
            ([name, item]) => name === 'postgres' || !item.running,
          ),
        );
        const previous = JSON.parse(
          await readFile(join(initialRoot, 'state.json'), 'utf8'),
        ).previousRelease;
        assert.equal(previous.fromSchema, fromSchema);
        assert.equal(previous.toSchema, toSchema);
        const oldRecovery = JSON.parse(await readFile(join(recoveryPoint, 'backup.json'), 'utf8'));
        assert.deepEqual(oldRecovery.migrationManifest, baseline.migrationManifest);
        assert.equal(oldRecovery.sourceCommit, baseline.sourceCommit);
        if (pdfUploadTransition) {
          stage = `restore the exact schema${fromSchema} recovery point into a fresh volume`;
          const rollbackRoot = join(privateRoot, `schema${fromSchema}-recovery-point-restore`);
          const candidateAdministrator = administratorPackage;
          administratorPackage = options.baselinePackage;
          try {
            await admin(rollbackRoot, restoreArguments(recoveryPoint, options.baselinePackage));
            const rollback = await admin(rollbackRoot, ['status']);
            assert.equal(rollback.phase, 'stopped');
            assert.notEqual(rollback.volume.name, stopped.volume.name);
            assert.notEqual(rollback.containers.postgres.id, stopped.containers.postgres.id);
            assert.deepEqual(
              await schemaData(rollbackRoot, retainedSchema22Data.tables),
              retainedSchema22Data,
            );
            await admin(rollbackRoot, ['start']);
            await validateTopology(rollbackRoot, baseline.imageId);
            await verifyPdf(rollbackRoot);
            await verifyIntake(rollbackRoot);
            if (pdfReaderTransition) await verifyUploadOperation(rollbackRoot);
            await admin(rollbackRoot, ['stop']);
            baselineRecoveryVerified = true;
          } finally {
            administratorPackage = candidateAdministrator;
          }
        }

        assert.deepEqual(
          await schemaData(initialRoot, retainedSchema22Data.tables),
          retainedSchema22Data,
        );
        stage = `schema${toSchema} retains explicit publisher capability`;
        assert.deepEqual(
          (await identityOperation(initialRoot, 'library-publisher-status', publisherStatusInput))
            .publisher,
          { revision: 1, active: true },
        );
        stage = 'administrator start upgraded artifact';
        await admin(initialRoot, ['start']);
        await validateTopology(initialRoot, candidate.imageId);
        stage = `schema${toSchema} retains publication adoption revision and withdrawal`;
        await verifyFirmCriteriaRecovery({ context, publicOrigin, expected: governedHistory });
        stage = `schema${toSchema} preserves original schema${fromSchema} human save`;
        assert.deepEqual(await assistance(initialRoot, savedAssistanceHistory), {
          status: 'passed',
        });
        stage = `schema${toSchema} preserves original schema${fromSchema} bounded batch`;
        assert.deepEqual(await batchAssistance(initialRoot, batchHistory), { status: 'passed' });
        stage = `schema${toSchema} preserves original schema${fromSchema} matter questions and note versions`;
        assert.deepEqual(await matterAssistance(initialRoot, matterHistory), { status: 'passed' });
        stage = `schema${toSchema} retains original schema${fromSchema} retrieval plans and execution journals`;
        assert.deepEqual(await retrievalAssistance(initialRoot, retrievalHistory), {
          status: 'passed',
        });
        stage = `schema${toSchema} retains original schema${fromSchema} private conversations`;
        assert.deepEqual(await conversationAssistance(initialRoot, conversationHistory), {
          status: 'passed',
        });
        if (pdfTransition) {
          stage = `schema${toSchema} preserves original schema${fromSchema} conversation-answer note and human revision`;
          assert.deepEqual(await conversationNotes(initialRoot, conversationNoteHistory), {
            status: 'passed',
          });
          if (pdfStorageTransition) {
            stage = 'schema24 new immutable map/config, Unicode evidence, outbox and current ACL';
            pdfHistory = await pdfPageEvidence(initialRoot);
          }
          await verifyPdf(initialRoot);
          if (pdfIntakeTransition) {
            stage = 'schema25 legacy exact receipt replay and retained authored PDF input identity';
            assert.deepEqual(await intake(initialRoot, 'legacy-verify', legacyIntakeHistory), {
              status: 'passed',
            });
            retainedPdfIntakeHistory = await intake(initialRoot, 'pdf-stage');
            await verifyIntake(initialRoot);
          }
          if (pdfUploadTransition) {
            stage = `schema${toSchema} verifies migrated mapped PDF evidence`;
            await verifyPdf(initialRoot);
            stage = `schema${toSchema} verifies retained legacy and PDF intake`;
            await verifyIntake(initialRoot);
            if (!pdfReaderTransition) {
              stage = 'schema26 stages the upload operation under the restricted role';
              uploadOperationHistory = await uploadOperation(initialRoot);
            }
            stage = `schema${toSchema} replays the exact upload receipt under the restricted role`;
            await verifyUploadOperation(initialRoot);
          }
        } else {
          stage = 'schema23 explicit conversation-answer note and human revision';
          conversationNoteHistory = await conversationNotes(initialRoot);
        }
        stage = 'administrator runtime and database restart';
        await admin(initialRoot, ['stop']);
        const status = await admin(initialRoot, ['status']);
        await docker(['stop', status.containers.postgres.id]);
        await docker(['start', status.containers.postgres.id]);
        let databaseReady = false;
        for (let attempt = 0; attempt < 100; attempt++) {
          try {
            await docker([
              'exec',
              status.containers.postgres.id,
              'pg_isready',
              '--host',
              '127.0.0.1',
              '--username',
              'postgres',
              '--dbname',
              'postgres',
              '--timeout',
              '1',
            ]);
            databaseReady = true;
            break;
          } catch {
            await delay(200);
          }
        }
        assert.equal(databaseReady, true);
        // Explicit start rechecks role/preflight; no migration or identity hook.
        await admin(initialRoot, ['start']);
        assert.deepEqual(await retrievalAssistance(initialRoot, retrievalHistory), {
          status: 'passed',
        });
        assert.deepEqual(await conversationAssistance(initialRoot, conversationHistory), {
          status: 'passed',
        });
        assert.deepEqual(await conversationNotes(initialRoot, conversationNoteHistory), {
          status: 'passed',
        });
        if (pdfTransition) await verifyPdf(initialRoot);
        if (pdfIntakeTransition || pdfUploadTransition) await verifyIntake(initialRoot);
        await verifyUploadOperation(initialRoot);
      },
      restoreRuntime: async () => {
        stage = 'administrator quiesced backup';
        const backup = join(privateRoot, 'recovery');
        backupResult = await admin(initialRoot, ['backup', '--output', backup]);
        assert.equal(backupResult.phase, 'stopped');
        stage = 'recipient-only encrypted backup custody';
        const keyCustody = join(privateRoot, 'synthetic-recovery-custodians');
        await mkdir(keyCustody, { mode: 0o700 });
        const identities = [],
          recipients = [];
        const keygen = join(ageDirectory, 'age-keygen');
        assert.equal(
          hash(await readFile(keygen)),
          '0a0009db842259d6717f7eeb30acb6b90d2a2eb924c6acd0a0db0ca1f1537899',
        );
        for (let number = 0; number < 3; number++) {
          const identity = join(keyCustody, `identity-${number}`);
          await command(keygen, ['-pq', '-o', identity]);
          await chmod(identity, 0o600);
          identities.push(identity);
          recipients.push((await command(keygen, ['-y', identity])).stdout);
        }
        const recipientsPath = join(privateRoot, 'public-recovery-recipients');
        await writeFile(recipientsPath, recipients.slice(0, 2).join(''), {
          flag: 'wx',
          mode: 0o600,
        });
        const sealed = join(privateRoot, 'sealed-recovery');
        const common = ['--age-bin', join(ageDirectory, 'age')];
        custodyResult = await custody([
          'seal',
          '--backup',
          backup,
          '--expected-backup-sha256',
          backupResult.backupSha256,
          '--recipients',
          recipientsPath,
          ...common,
          '--output',
          sealed,
        ]);
        assert.equal(custodyResult.recipientCount, 2);
        assert.equal(custodyResult.recipientType, 'MLKEM768-X25519');
        assert.equal(
          hash(await readFile(join(sealed, 'recovery.age'))),
          custodyResult.ciphertextSha256,
        );
        assert.deepEqual((await readdir(sealed)).sort(), ['custody.json', 'recovery.age']);
        const transported = join(privateRoot, 'synthetic-ciphertext-transfer');
        await cp(sealed, transported, { recursive: true, errorOnExist: true, force: false });
        const unsealArguments = (source, identity, output) => [
          'unseal',
          '--sealed',
          source,
          '--expected-sha256',
          custodyResult.ciphertextSha256,
          '--identity',
          identity,
          ...common,
          '--output',
          output,
        ];
        stage = 'wrong recovery identity refusal';
        const wrongOutput = join(privateRoot, 'refused-key-recovery');
        await custody(unsealArguments(transported, identities[2], wrongOutput), { reject: true });
        await assert.rejects(lstat(wrongOutput), { code: 'ENOENT' });
        stage = 'truncated encrypted capsule refusal';
        const damaged = join(privateRoot, 'damaged-sealed-recovery');
        await cp(transported, damaged, { recursive: true, errorOnExist: true, force: false });
        const encryptedBytes = await readFile(join(damaged, 'recovery.age'));
        await writeFile(
          join(damaged, 'recovery.age'),
          encryptedBytes.subarray(0, encryptedBytes.length - 1),
        );
        await custody(unsealArguments(damaged, identities[0], wrongOutput), { reject: true });
        await assert.rejects(lstat(wrongOutput), { code: 'ENOENT' });
        stage = 'authenticated encrypted recovery with either recipient';
        const recoveredBackup = join(privateRoot, 'recovered-backup');
        for (let number = 0; number < 2; number++) {
          const output =
            number === 0 ? recoveredBackup : join(privateRoot, 'second-recipient-backup');
          const recovered = await custody(unsealArguments(transported, identities[number], output));
          assert.equal(recovered.ciphertextSha256, custodyResult.ciphertextSha256);
          for (const [name, expected] of [
            ['archive.dump', backupResult.archiveSha256],
            ['backup.json', backupResult.backupSha256],
          ])
            assert.equal(hash(await readFile(join(output, name))), expected);
        }
        const badBackup = join(privateRoot, 'corrupt-recovery');
        await cp(backup, badBackup, { recursive: true, errorOnExist: true, force: false });
        const badArchive = join(badBackup, 'archive.dump'),
          bytes = await readFile(badArchive);
        bytes[bytes.length - 1] ^= 1;
        await writeFile(badArchive, bytes);
        const badRoot = join(privateRoot, 'refused-restore');
        stage = 'corrupt recovery refusal before target resources';
        await admin(badRoot, restoreArguments(badBackup, options.candidatePackage), {
          reject: true,
        });
        await assert.rejects(lstat(badRoot), { code: 'ENOENT' });
        stage = 'restore refuses existing installation';
        const stateBefore = hash(await readFile(join(initialRoot, 'state.json')));
        await admin(initialRoot, restoreArguments(backup, options.candidatePackage), {
          reject: true,
        });
        assert.equal(hash(await readFile(join(initialRoot, 'state.json'))), stateBefore);
        stage = 'administrator restore to fresh installation';
        await admin(restoredRoot, restoreArguments(recoveredBackup, options.candidatePackage));
        const restored = await admin(restoredRoot, ['status']);
        const original = await admin(initialRoot, ['status']);
        assert.notEqual(restored.volume.name, original.volume.name);
        assert.notEqual(restored.containers.postgres.id, original.containers.postgres.id);
        assert.equal(restored.phase, 'stopped');
        stage = 'explicit recovered authority and session reconciliation';
        const controls = [
          ['principal-active', { principalId }],
          ['identity-active', { issuer: issuer.issuer, subject: 'synthetic-solicitor' }],
          ['firm-active', { firmId }],
        ];
        for (const [operation, subject] of controls)
          await identityOperation(restoredRoot, operation, {
            operator: 'synthetic-recovery-reconciliation',
            ...subject,
            active: false,
          });
        await admin(restoredRoot, ['start']);
        const denied = await context.request.get(`${publicOrigin}/api/session`);
        try {
          assert.equal(denied.status(), 401);
        } finally {
          await denied.dispose();
        }
        await admin(restoredRoot, ['stop']);
        for (const [operation, subject] of controls)
          await identityOperation(restoredRoot, operation, {
            operator: 'synthetic-explicit-test-reactivation',
            ...subject,
            active: true,
          });
        await admin(restoredRoot, ['start']);
        await validateTopology(restoredRoot, candidate.imageId);
        activeRoot = restoredRoot;
      },
    });
    assert.equal(activeRoot, restoredRoot);
    stage = 'restored exact firm publication adoption and local table history';
    await verifyFirmCriteriaRecovery({ context, publicOrigin, expected: governedHistory });
    assert.deepEqual(await assistance(activeRoot, savedAssistanceHistory), { status: 'passed' });
    assert.deepEqual(await batchAssistance(activeRoot, batchHistory), { status: 'passed' });
    assert.deepEqual(await matterAssistance(activeRoot, matterHistory), { status: 'passed' });
    assert.deepEqual(await retrievalAssistance(activeRoot, retrievalHistory), { status: 'passed' });
    assert.deepEqual(await conversationAssistance(activeRoot, conversationHistory), {
      status: 'passed',
    });
    assert.deepEqual(await conversationNotes(activeRoot, conversationNoteHistory), {
      status: 'passed',
    });
    if (pdfTransition) await verifyPdf(activeRoot);
    if (pdfIntakeTransition || pdfUploadTransition) await verifyIntake(activeRoot);
    await verifyUploadOperation(activeRoot);
    stage = 'shipped offline acceptance preparation remains pending';
    const acceptancePlan = join(privateRoot, 'synthetic-acceptance-plan.json');
    await writeFile(
      acceptancePlan,
      JSON.stringify({
        schemaVersion: 1,
        environment: 'synthetic-rehearsal',
        expectedPackageSha256: hash(
          await readFile(join(options.candidatePackage, 'release-manifest.json')),
        ),
        scope: {
          firmReference: 'owned-synthetic-fixture',
          environmentReference: 'disposable-ci-runner',
          permissionReference: 'synthetic-mechanical-checks-only',
          excludedConfidentialData: true,
        },
        configuration: JSON.parse(await readFile(configPath, 'utf8')),
        operator: {
          id: 'synthetic-operator',
          name: 'Synthetic fixture operator',
          role: 'test controller',
          priorInvolvement: false,
          conflicts: 'Synthetic fixture; no actual independent person.',
        },
        reviewer: {
          id: 'synthetic-reviewer',
          name: 'Synthetic fixture reviewer',
          role: 'test fixture',
          priorInvolvement: false,
          conflicts: 'Synthetic fixture; no actual independent person.',
        },
      }),
      { mode: 0o600, flag: 'wx' },
    );
    const acceptancePacket = join(privateRoot, 'synthetic-pilot-packet');
    let acceptanceCollection;
    if (pdfStorageTransition) {
      const protocolSha256 = hash(
        await readFile(join(options.candidatePackage, 'acceptance_protocol.py')),
      );
      const expected = historicalSchema24AcceptancePolicy(candidate, protocolSha256);
      // Invoke the actual old prepare function; accept ONLY its pinned schema24 guard site.
      // The positive23 control proves every other package-binding field is representable.
      const historicalProbe = historicalSchema24AcceptanceProgram(expected);
      const observed = JSON.parse(
        (
          await command('/usr/bin/python3', [
            '-I',
            '-S',
            '-B',
            '-c',
            historicalProbe,
            options.candidatePackage,
            acceptancePlan,
            acceptancePacket,
          ])
        ).stdout,
      );
      assert.deepEqual(observed, expected);
      // The actual shipped CLI must also refuse with its fixed safe diagnostic and no output.
      let refused = false;
      try {
        await execute(
          '/usr/bin/python3',
          [
            join(options.candidatePackage, 'acceptance.py'),
            'prepare',
            '--package',
            options.candidatePackage,
            '--plan',
            acceptancePlan,
            '--out',
            acceptancePacket,
          ],
          {
            encoding: 'utf8',
            timeout: 300000,
            maxBuffer: 65536,
            env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
          },
        );
      } catch (error) {
        assert.equal(error.code, 1);
        assert.equal(error.signal, null);
        assert.equal(error.stdout, '');
        assert.equal(
          error.stderr,
          'Administrator acceptance command refused or unavailable; no independent approval is established.\n',
        );
        refused = true;
      }
      assert.equal(refused, true);
      await assert.rejects(lstat(acceptancePacket), { code: 'ENOENT' });
      acceptanceCollection = observed;
    } else {
      const prepared = JSON.parse(
        (
          await command('/usr/bin/python3', [
            join(options.candidatePackage, 'acceptance.py'),
            'prepare',
            '--package',
            options.candidatePackage,
            '--plan',
            acceptancePlan,
            '--out',
            acceptancePacket,
          ])
        ).stdout,
      );
      assert.equal(prepared.collectionStatus, 'pending');
      assert.equal(prepared.observationCount, 0);
      assert.equal(prepared.productionApproved, false);
      assert.equal(prepared.confidentialUseApproved, false);
      assert.equal(Object.keys(prepared.gates).length, 7);
      assert.ok(Object.values(prepared.gates).every((value) => value === 'pending'));
      const pendingSummary = JSON.parse(
        (
          await command('/usr/bin/python3', [
            join(options.candidatePackage, 'acceptance.py'),
            'summary',
            '--packet',
            acceptancePacket,
          ])
        ).stdout,
      );
      assert.deepEqual(pendingSummary, prepared);
      acceptanceCollection = {
        offlineAcceptancePrepared: true,
        collectionStatus: pendingSummary.collectionStatus,
        observationCount: pendingSummary.observationCount,
        productionApproved: pendingSummary.productionApproved,
        confidentialUseApproved: pendingSummary.confidentialUseApproved,
      };
    }
    if (pdfUploadTransition) assert.equal(baselineRecoveryVerified, true);
    result = {
      schemaVersion: 1,
      status: 'passed',
      profile: 'compose-administrator-v1',
      scope: pdfUploadTransition
        ? `exact-schema${fromSchema}-to${toSchema}-upgrade-and-independent-restores`
        : pdfStorageTransition
          ? 'historical-storage-upgrade-and-restore-with-known-offline-kit-limitation'
          : 'synthetic-administration-and-metadata-upgrade-restore',
      packageSourceCommit: candidate.packageSourceCommit,
      baselinePackageSourceCommit: baseline.packageSourceCommit,
      baselineSourceCommit: baseline.sourceCommit,
      sourceCommit: candidate.sourceCommit,
      baselineImageId: baseline.imageId,
      imageId: candidate.imageId,
      sourceFixtureSha256: browserResult.sourceFixtureSha256,
      archiveSha256: backupResult.archiveSha256,
      archiveBytes: backupResult.archiveBytes,
      upgrade: {
        fromSchema,
        toSchema,
        ...(pdfUploadTransition
          ? {
              [`retainedSchema${fromSchema}DataSha256`]: retainedSchema22Data.sha256,
              [`freshSchema${fromSchema}RecoveryPointRestored`]: baselineRecoveryVerified,
              [`freshSchema${toSchema}RecoveryRestored`]: true,
              exactUploadOperationReplayed: true,
            }
          : {}),
        previousSupportedRelease: false,
        ...(pdfIntakeTransition
          ? {
              retainedSchema24DataSha256: retainedSchema22Data.sha256,
              legacyJobProjection: 'all-original-fields-exact',
              preparation: pdfIntakePreparation,
            }
          : pdfUploadTransition
            ? {}
            : pdfStorageTransition
              ? { retainedSchema23DataSha256: retainedSchema22Data.sha256 }
              : { retainedSchema22DataSha256: retainedSchema22Data.sha256 }),
        baselineMigrationManifestSha256: hash(JSON.stringify(baseline.migrationManifest)),
        migrationManifestSha256: hash(JSON.stringify(candidate.migrationManifest)),
        ...(pdfTransition
          ? {
              pdfPageEvidence: {
                scope: 'authored-metadata-storage-only-not-parser-or-intake-truth',
                documentVersionId: pdfHistory.documentVersionId,
                extractionVersionId: pdfHistory.extractionVersionId,
                pageMapSha256: pdfHistory.mapSha256,
                configurationSha256: pdfHistory.configurationSha256,
                unicodeSpanSha256: pdfHistory.spanSha256,
                outboxSha256: pdfHistory.outboxSha256,
                legacyUnmappedPreserved: 'passed',
                currentGrantRevocationAndNoGrantColleague: 'passed',
                restart: 'passed',
                encryptedFreshRestore: 'passed',
              },
            }
          : {}),
        ...(pdfIntakeTransition
          ? {
              pdfIntakeProfile: {
                scope: 'legacy-TXT-execution-and-authored-retained-PDF-metadata-only',
                legacyCompletedReceiptReplayConflictAndCurrentRevocation: 'passed',
                retainedOriginalConfigurationReservedIdentitiesAndRun: 'passed',
                noFabricatedExtractionOrPageMap: 'passed',
                failedMigrationRollbackAndStoppedSchema24RecoveryPoint: 'passed',
                restart: 'passed',
                encryptedFreshRestore: 'passed',
              },
            }
          : {}),
        publications: governedHistory.item.history.length,
        adoptions: governedHistory.adoptions.length,
        tableAssistanceBatch: {
          id: batchHistory.input.batchId,
          children: 3,
          completed: 1,
          unknown: 1,
          cancelled: 1,
          lostAcknowledgementReplay: 'passed',
        },
        tableAssistance: {
          runs: 4,
          validatedResults: 1,
          unknownOutcomes: 1,
          embeddedCitations: assistanceHistory.spanIds.length,
          resultSha256: assistanceHistory.resultSha256,
          humanSaveProvenanceId: savedAssistanceHistory.provenance.id,
          savedAnswerVersion: savedAssistanceHistory.provenance.answerVersion,
          lostAcknowledgementReplay: 'passed',
        },
        matterConversationNotes: {
          noteId: conversationNoteHistory.create.noteId,
          versions: 2,
          exactFrozenOriginAndCitations: 'passed',
          humanRevisionsAndReplay: 'passed',
          restart: 'passed',
          encryptedFreshRestore: 'passed',
        },
        matterConversations: {
          conversationId: conversationHistory.conversationId,
          turns: 4,
          validatedResults: 2,
          exactInheritedEvidence: 'passed',
          cancelledAndUnknown: 'passed',
          lostAcknowledgementReplay: 'passed',
          restart: 'passed',
          encryptedFreshRestore: 'passed',
        },
        matterRetrieval: {
          plansAndExactContexts: 'passed',
          completedCancelledQueuedAndUnknown: 'passed',
          lostAcknowledgementReplay: 'passed',
          restart: 'passed',
          encryptedFreshRestore: 'passed',
        },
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
      },
      custody: {
        ageVersion: custodyResult.ageVersion,
        recipientType: custodyResult.recipientType,
        recipientCount: custodyResult.recipientCount,
        ciphertextSha256: custodyResult.ciphertextSha256,
        ciphertextBytes: custodyResult.ciphertextBytes,
      },
      acceptanceCollection,
      checks: pdfUploadTransition
        ? [
            `genuine-schema${fromSchema}-mapped-pdf-and-intake-fixtures`,
            `exact-schema${fromSchema}-to${toSchema}-data-preserving-upgrade`,
            `fresh-schema${fromSchema}-restore-from-the-upgrade-recovery-point`,
            `fresh-schema${toSchema}-restore-from-the-candidate-backup`,
            'restricted-application-role-upload-operation-replay',
          ]
        : pdfIntakeTransition
          ? [
              ...checks.filter((name) => !name.includes('schema22') && !name.includes('schema23')),
              'genuine-schema23-unmapped-preparation-through-normal-schema24-upgrade',
              'original-schema24-package-and-current-schema25-input-owner-provenance',
              'exact-schema24-to25-with-stopped-schema24-recovery-point',
              'all-original-job-fields-and-map-config-span-outbox-current-acl-preserved',
              'legacy-receipt-replay-conflict-revocation-and-retained-input-fresh-restore',
            ]
          : pdfStorageTransition
            ? [
                ...checks.filter(
                  (name) =>
                    !name.includes('schema22') &&
                    !name.includes('schema23') &&
                    name !== 'shipped-offline-collector-keeps-synthetic-preparation-pending',
                ),
                'exact-historical-schema24-offline-kit-refusal-no-prepared-packet',
                'original-schema23-package-and-current-schema24-storage-provenance',
                'exact-schema23-to24-with-stopped-schema23-recovery-point',
                'original-schema23-conversation-notes-and-all-retained-rows-preserved',
                'pdf-metadata-map-config-unicode-span-outbox-current-acl-and-legacy-unmapped-restored',
              ]
            : checks,
      limitations: [
        'Synthetic administrator rehearsal, not independent firm installation acceptance.',
        ...(pdfStorageTransition
          ? [
              'Original88fc schema24 offline kit cannot represent24; its exact pinned refusal is checked and offlineAcceptancePrepared is false. This historical lane accepts storage/restore mechanics only.',
            ]
          : []),
        pdfIntakeTransition
          ? 'Genuine schema23 preparation creates historical unmapped input before normal upgrade to frozen schema24; the separate measured baseline24-to25 transition never skips23-to25. Authored retained input and metadata do not prove PDF submission, parser truth, worker dispatch or API/model admission.'
          : pdfStorageTransition
            ? 'One exact unpublished schema23 source to schema24 storage transition; authored map/config metadata does not prove parser truth, PDF intake or API/model admission.'
            : 'One exact unpublished schema22 source to schema23 transition; no downgrade, general historical compatibility or PostgreSQL-major upgrade accepted.',
        'Synthetic local ciphertext transfer; independent off-host durability and separate key custodians remain untested.',
        'Actual firm IdP/TLS, independently verified same-client subjects and operational support remain gates.',
        'API has general edge egress; inner parser remains isolated and optional external dispatch stays disabled.',
        'Owned assistance policy/response fixtures exercise shipped app-role repository/planner/decoder and receipt recovery, not administrator processing-policy configuration or real inference.',
      ],
    };
  } catch {
    failure = refused();
    console.error(`Compose acceptance failed during ${stage}.`);
  } finally {
    const cleanup = async (operation) => {
      try {
        await operation();
      } catch {
        failure ??= refused();
      }
    };
    await cleanup(() => context?.close());
    await cleanup(() => browser?.close());
    await cleanup(() => close(proxy));
    await cleanup(() => issuer?.close());
    await cleanup(() => canaries.cleanup());
    for (const kind of ['container', 'volume', 'network']) {
      for (const record of [...captured.values()].filter((item) => item.kind === kind)) {
        await cleanup(async () => {
          const ids = (
            await docker([
              kind,
              'ls',
              ...(kind === 'container' ? ['--all'] : []),
              '--format',
              kind === 'container' ? '{{.ID}}' : '{{.Name}}',
              ...(kind === 'container' ? ['--no-trunc'] : []),
            ])
          )
            .trim()
            .split('\n');
          // Older service IDs explicitly removed during upgrade are already gone.
          if (kind === 'container' && !ids.includes(record.id)) return;
          const value = await inspect(kind, record.id);
          assert.equal((value.Labels ?? value.Config?.Labels)?.[label], record.installationId);
          assert.equal(kind === 'volume' ? value.CreatedAt : value.Created, record.created);
          if (kind === 'container') {
            assert.equal(value.Id, record.id);
            if (value.State.Running) await docker(['stop', record.id]);
            await docker(['rm', record.id]);
          } else {
            if (kind === 'network') assert.deepEqual(value.Containers ?? {}, {});
            await docker([kind, 'rm', record.id]);
          }
        });
      }
    }
    for (const installationId of installations.values())
      for (const kind of ['container', 'network', 'volume'])
        await cleanup(async () =>
          assert.equal(
            (
              await docker([
                kind,
                'ls',
                ...(kind === 'container' ? ['--all'] : []),
                '--filter',
                `label=${label}=${installationId}`,
                '--format',
                kind === 'container' ? '{{.ID}}' : '{{.Name}}',
              ])
            ).trim(),
            '',
          ),
        );
    // Failed evidence and unresolved creation intents remain private for diagnosis.
    if (!failure) await cleanup(() => rm(privateRoot, { recursive: true }));
  }
  if (failure || !result) throw refused();
  await writeFile(options.report, `${JSON.stringify(result, null, 2)}\n`, {
    mode: 0o600,
    flag: 'wx',
  });
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await verifyComposeHost(composeProofArguments(process.argv.slice(2)));
    console.log(
      JSON.stringify({
        status: result.status,
        sourceCommit: result.sourceCommit,
        checks: result.checks.length,
      }),
    );
  } catch {
    console.error('Compose administrator verification refused or failed.');
    process.exitCode = 1;
  }
}
