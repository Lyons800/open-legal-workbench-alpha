// Serial controller: static owned entries only; never loads or mutates the document engine here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { release } from 'node:os';
import { output, assertHistoricalUnchanged } from './controls.mjs';
import { sha256 } from './protocol.mjs';

const args = process.argv.slice(2).filter((value) => value !== '--');
assert.ok(
  args.length <= 1 && args.every((value) => value === '--record'),
  'Only --record is supported',
);
await mkdir(output, { recursive: true });
const reportDirectory = await mkdtemp(fileURLToPath(new URL('report-', output)));
const enforcementFiles = [
  'linux.mjs',
  'supervisor.py',
  'policy.py',
  'bootstrap.c',
  'bundle.mjs',
  'protocol.mjs',
  'worker.mjs',
  'probe.mjs',
];
enforcementFiles.push(
  ...[
    'services/document-candidates/index.mjs',
    ...[
      'bundle.mjs',
      'linux.mjs',
      'supervisor.py',
      'policy.py',
      'bootstrap.c',
      'worker.mjs',
      'protocol.mjs',
      'probe.mjs',
    ].map((name) => `services/document-candidates/confined-runtime-proof/${name}`),
    ...[
      'bundle.mjs',
      'protocol.mjs',
      'worker.mjs',
      'pipeline.mjs',
      'validation.mjs',
      'validation_policy.mjs',
      'validation_worker.py',
      'validation_bootstrap.py',
      'validation_probe.py',
      'source_worker.py',
    ].map((name) => `services/document-candidates/confined-candidate-proof/${name}`),
    ...['engine.mjs', 'validation.py', 'declaration.py'].map(
      (name) => `services/document-candidates/saved-candidate-proof/${name}`,
    ),
    'services/document-candidates/structural-proof/opc.py',
    'services/document-candidates/live-session-proof/bindings.mjs',
    'services/document-candidates/live-session-proof/runtime.mjs',
    'services/document-candidates/live-session-proof/controls.mjs',
    'services/documents/extract.py',
    'services/documents/inspect_binding.py',
  ],
);
const sourceInventory = () =>
  Promise.all(
    enforcementFiles.map(async (path) => ({
      path,
      sha256: sha256(
        await readFile(
          new URL(path.startsWith('services/') ? `../../../${path}` : path, import.meta.url),
        ),
      ),
    })),
  );
const enforcementSources = await sourceInventory();
const fixedEnvironment = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
const firstVersionLine = (command) => {
  const first = execFileSync(command, ['--version'], {
    env: fixedEnvironment,
    encoding: 'utf8',
    maxBuffer: 16_384,
    timeout: 5000,
  }).split('\n')[0];
  assert.ok(first.length > 0 && first.length <= 512, 'Public host version unavailable');
  return first;
};
const cpuStat = await readFile('/sys/fs/cgroup/cpu.stat', 'utf8');
assert.ok(cpuStat.length <= 4096, 'Public CPU counter inventory excessive');
const cpuStatFields = cpuStat
  .trim()
  .split('\n')
  .map((line) => line.split(/\s+/)[0]);
assert.ok(
  cpuStatFields.length <= 32 && cpuStatFields.every((name) => /^[a-z][a-z0-9_.]{0,63}$/.test(name)),
  'Public CPU counter inventory malformed',
);
const host = {
  platform: process.platform,
  architecture: process.arch,
  kernel: release(),
  bubblewrap: firstVersionLine('/usr/bin/bwrap'),
  systemd: firstVersionLine('/usr/bin/systemd-run'),
  cpuStatFields,
};
// Public host mechanisms only: preserve prerequisite diagnostics even when no proof report is emitted.
console.log(JSON.stringify({ confinementHost: host }));
execFileSync(
  '/usr/bin/python3',
  [
    '-I',
    '-B',
    '-m',
    'unittest',
    'discover',
    '-s',
    fileURLToPath(new URL('./', import.meta.url)),
    '-p',
    'test_linux.py',
  ],
  { stdio: 'inherit', timeout: 30_000, env: fixedEnvironment },
);
execFileSync(
  process.execPath,
  [
    '--test',
    '--test-concurrency=1',
    ...['protocol.test.mjs', 'bundle.test.mjs', 'harness.test.mjs', 'adversarial.test.mjs'].map(
      (path) => fileURLToPath(new URL(path, import.meta.url)),
    ),
  ],
  {
    stdio: 'inherit',
    timeout: 480_000,
    env: { ...process.env, LEGAL_DOCX_CONFINED_REPORT_DIRECTORY: reportDirectory },
  },
);
const projection = JSON.parse(await readFile(`${reportDirectory}/projection.json`, 'utf8'));
const adversarial = JSON.parse(await readFile(`${reportDirectory}/adversarial.json`, 'utf8'));
assert.equal(adversarial.length, 21, 'Owned hostile-control matrix incomplete');
await assertHistoricalUnchanged(projection.historical);
assert.deepEqual(
  await sourceInventory(),
  enforcementSources,
  'Enforcement source changed during proof',
);
const evidence = {
  schemaVersion: 1,
  experiment: 'confined-read-only-node-wasm-projection-v1',
  harnessStatus: 'passed',
  capabilityStatus: 'passed-within-owned-linux-read-only-profile',
  profileId: 'linux-docx-node-wasm-v1',
  engine: projection.engineIdentity,
  node: process.version,
  host,
  enforcementSources,
  enforcementSourceSha256: sha256(JSON.stringify(enforcementSources)),
  provenanceStatus: 'local-measured-source-inventory-not-a-signature',
  projectionManifestSha256: projection.manifestSha256,
  stagedAssetCount: projection.stagedAssetCount,
  fixtureCount: projection.records.length,
  resolvedBindings: projection.records.reduce((sum, row) => sum + row.resolvedBindings, 0),
  sourceOutOfProfile: projection.records.reduce(
    (sum, row) => sum + row.sourceOutOfProfile.length,
    0,
  ),
  adversarialObservations: adversarial.length,
  legacyFixtureHashesVerified: 40,
  historicalReports: projection.historical,
  historicalReportsModified: false,
  privateHandlesRetained: false,
  candidateProduced: false,
  saveAttempted: false,
  scope:
    'Four synthetic read-only projections and static hostile Linux controls. No product adoption, arbitrary-upload certification, mutation, saved-package fidelity or Word acceptance claim.',
  projection: projection.records,
  adversarial,
};
assert.equal(evidence.fixtureCount, 4);
assert.equal(evidence.resolvedBindings, 14);
assert.equal(evidence.sourceOutOfProfile, 1);
const serialized = JSON.stringify(evidence, null, 2) + '\n';
await writeFile(new URL('confined-runtime-proof.json', output), serialized);
if (args.includes('--record')) {
  const { format, resolveConfig } = await import('prettier');
  const snapshot = new URL('results/confined-runtime-proof.json', import.meta.url);
  await mkdir(new URL('results/', import.meta.url), { recursive: true });
  await writeFile(
    snapshot,
    await format(serialized, { ...(await resolveConfig(fileURLToPath(snapshot))), parser: 'json' }),
  );
}
console.log(
  JSON.stringify({
    harnessStatus: evidence.harnessStatus,
    capabilityStatus: evidence.capabilityStatus,
    resolvedBindings: evidence.resolvedBindings,
    sourceOutOfProfile: evidence.sourceOutOfProfile,
    adversarialObservations: adversarial.length,
    candidateProduced: false,
  }),
);
