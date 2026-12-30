// Serial owned proof: owner never imports/initializes the engine or parses package XML.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { release } from 'node:os';
import {
  prepareHarness,
  output,
  root,
  exactAttributeRefusals,
  assertHistoricalUnchanged,
} from './controls.mjs';
import { prepareCandidate } from './pipeline.mjs';
import { canonicalSha, sha256 } from './protocol.mjs';

const args = process.argv.slice(2).filter((arg) => arg !== '--');
assert.ok(
  args.length <= 1 && args.every((arg) => arg === '--record'),
  'Only --record is supported',
);
const environment = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
const enforcementPaths = [
  ...[
    'bundle.mjs',
    'protocol.mjs',
    'worker.mjs',
    'pipeline.mjs',
    'controls.mjs',
    'run.mjs',
    'validation.mjs',
    'validation_policy.mjs',
    'validation_worker.py',
    'validation_bootstrap.py',
    'validation_probe.py',
  ].map((name) => `experiments/document-engines/confined-candidate-proof/${name}`),
  ...[
    'bundle.mjs',
    'protocol.mjs',
    'worker.mjs',
    'linux.mjs',
    'supervisor.py',
    'policy.py',
    'bootstrap.c',
  ].map((name) => `experiments/document-engines/confined-runtime-proof/${name}`),
  'experiments/document-engines/saved-candidate-proof/engine.mjs',
  'experiments/document-engines/saved-candidate-proof/validation.py',
  'experiments/document-engines/saved-candidate-proof/declaration.py',
  'experiments/document-engines/live-session-proof/bindings.mjs',
  'experiments/document-engines/live-session-proof/controls.mjs',
  'experiments/document-engines/structural-proof/opc.py',
];
enforcementPaths.push(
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
    enforcementPaths.map(async (path) => ({
      path,
      sha256: sha256(await readFile(new URL(path, root))),
    })),
  );
const enforcementSources = await sourceInventory();
const firstVersion = (command) => {
  const first = execFileSync(command, ['--version'], {
    env: environment,
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 16384,
  }).split('\n')[0];
  assert.ok(first.length > 0 && first.length <= 512);
  return first;
};
const host = {
  platform: process.platform,
  architecture: process.arch,
  kernel: release(),
  bubblewrap: firstVersion('/usr/bin/bwrap'),
  systemd: firstVersion('/usr/bin/systemd-run'),
  python: firstVersion('/usr/bin/python3'),
};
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
    'test_*.py',
    '-v',
  ],
  { stdio: 'inherit', timeout: 30000, env: environment },
);
const tests = (await readdir(new URL('./', import.meta.url)))
  .filter((name) => name.endsWith('.test.mjs'))
  .sort();
assert.ok(
  tests.includes('pipeline.test.mjs') && tests.includes('engine-guards.test.mjs'),
  'Proof controls missing',
);
execFileSync(
  process.execPath,
  [
    '--test',
    '--test-concurrency=1',
    ...tests.map((name) => fileURLToPath(new URL(name, import.meta.url))),
  ],
  { stdio: 'inherit', timeout: 240000, env: process.env },
);
const harness = await prepareHarness();
const records = [];
for (const example of harness.cases) {
  const record = await prepareCandidate(example, harness);
  assert.equal(
    record.rawValidation.status,
    'refused',
    'Raw declaration metadata refusal disappeared',
  );
  assert.equal(record.rawValidation.reason, 'xml_document_metadata_changed');
  assert.equal(record.finalValidation.status, 'passed');
  const exactRefusal = exactAttributeRefusals.has(record.id);
  assert.equal(record.exactAttributeValidation.status, exactRefusal ? 'refused' : 'passed');
  if (exactRefusal) assert.equal(record.exactAttributeValidation.reason, 'intra_target_changed');
  records.push(record);
}
assert.equal(records.length, 11);
assert.equal(records.filter((record) => record.operation === 'save-only').length, 4);
assert.equal(records.filter((record) => record.operation === 'literal-edit').length, 7);
assert.equal(
  records.filter((record) => record.exactAttributeValidation.status === 'passed').length,
  8,
);
assert.equal(records.filter((record) => record.finalValidation.status === 'passed').length, 11);
assert.equal(harness.candidateBundle.manifest.entries.length, 246);
assert.equal(harness.readonlyBundle.manifest.entries.length, 241);
for (const bundle of [harness.candidateBundle, harness.readonlyBundle])
  for (const entry of bundle.manifest.entries) {
    assert.equal(
      sha256(await readFile(`${bundle.bundleDirectory}/${entry.path}`)),
      entry.sha256,
      'Staged asset changed during proof',
    );
  }
for (const control of harness.controls) assert.equal(sha256(control.bytes), control.fixture.sha256);
await assertHistoricalUnchanged(harness.historical);
assert.deepEqual(
  await sourceInventory(),
  enforcementSources,
  'Enforcement source changed during proof',
);
const evidence = {
  schemaVersion: 1,
  experiment: 'confined-untracked-literal-candidate-v1',
  harnessStatus: 'passed',
  capabilityStatus: 'passed-within-owned-confined-touched-leaf-space-profile',
  nodeProfileId: 'linux-docx-node-wasm-v1',
  validatorProfileId: 'linux-docx-python-candidate-v1',
  node: process.version,
  host,
  engine: harness.candidateBundle.engineIdentity,
  candidateRuntimeManifestSha256: harness.candidateBundle.manifestSha256,
  readonlyRuntimeManifestSha256: harness.readonlyBundle.manifestSha256,
  stagedCandidateAssetCount: harness.candidateBundle.manifest.entries.length,
  stagedReadonlyAssetCount: harness.readonlyBundle.manifest.entries.length,
  enforcementSources,
  enforcementSourceSha256: canonicalSha(enforcementSources),
  provenanceStatus: 'local-measured-source-inventory-not-a-signature',
  fixtureCount: harness.controls.length,
  operationCount: records.length,
  saveOnlyCases: 4,
  literalCases: 7,
  rawStrictPasses: 0,
  exactAttributeFinalPasses: 8,
  spacePolicyFinalPasses: 11,
  exactAttributeProfileStatus: 'blocked',
  freshConfinedFinalReopens: records.length,
  legacyFixtureHashesVerified: 40,
  structuralFixtureHashesVerified: 4,
  historicalReports: harness.historical,
  historicalReportsModified: false,
  candidateBytesProduced: true,
  productCandidateCommitted: false,
  artifactApproved: false,
  privateHandlesRetained: false,
  trackedEditsVerified: false,
  wordCompatibilityVerified: false,
  scope:
    'Owned synthetic controls only. Raw/final bytes remain distinct; explicit declaration transform, independent strict package validation and fresh confined final-byte reopens. No product persistence, approval/download, tracked delivery, supported installation, Word acceptance or general engine adoption.',
  records,
};
await mkdir(output, { recursive: true });
const serialized = `${JSON.stringify(evidence, null, 2)}\n`;
await writeFile(new URL('confined-candidate-proof.json', output), serialized);
if (args.includes('--record')) {
  const { format, resolveConfig } = await import('prettier');
  const snapshot = new URL('results/confined-candidate-proof.json', import.meta.url);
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
    operations: records.length,
    rawStrictPasses: 0,
    exactAttributeFinalPasses: 8,
    spacePolicyFinalPasses: 11,
    freshConfinedFinalReopens: records.length,
    productCandidateCommitted: false,
  }),
);
