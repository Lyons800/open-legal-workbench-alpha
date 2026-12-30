// Original Apache-2.0 offline evidence runner. A passing harness can report a blocked capability.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inspectStructuralBridge } from './engine.mjs';

const root = new URL('../../../', import.meta.url);
const source = new URL('./', import.meta.url);
const output = new URL('.artifacts/docx-structural-proof/', root);
const fixtures = new URL('fixtures/', output);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const args = process.argv.slice(2).filter((arg) => arg !== '--');
assert.ok(
  args.every((arg) => arg === '--record') && args.length <= 1,
  'Only --record is supported.',
);
mkdirSync(fixtures, { recursive: true });

// Do not regenerate or weaken either legacy measurement configuration.
const legacy = JSON.parse(readFileSync(new URL('../fixture-manifest.json', source), 'utf8'));
assert.equal(legacy.fixtures.length, 40);
for (const fixture of legacy.fixtures) {
  assert.equal(
    sha256(readFileSync(new URL(`../fixtures/${fixture.file}`, source))),
    fixture.sha256,
    'A legacy fixture changed; its historical evidence must remain intact.',
  );
}
const generated = JSON.parse(
  execFileSync(
    'python3',
    [fileURLToPath(new URL('fixtures.py', source)), '--out', fileURLToPath(fixtures)],
    { encoding: 'utf8', timeout: 15_000, maxBuffer: 1_048_576 },
  ),
);
const expected = JSON.parse(readFileSync(new URL('fixture-manifest.json', source), 'utf8'));
assert.deepEqual(generated, expected, 'Owned fixtures must reproduce their retained manifest.');
execFileSync(
  'python3',
  ['-m', 'unittest', 'discover', '-s', fileURLToPath(source), '-p', 'test_*.py', '-v'],
  { stdio: 'inherit', timeout: 30_000 },
);
execFileSync(process.execPath, ['--test', fileURLToPath(new URL('engine.test.mjs', source))], {
  stdio: 'inherit',
  timeout: 30_000,
});

const records = [];
for (const fixture of generated.fixtures) {
  const bytes = new Uint8Array(readFileSync(new URL(fixture.file, fixtures)));
  const projection = JSON.parse(readFileSync(new URL(fixture.projectionFile, fixtures), 'utf8'));
  assert.equal(sha256(bytes), fixture.sha256);
  assert.equal(projection.inputSha256, fixture.sha256);
  const report = await inspectStructuralBridge(bytes, projection);
  assert.equal(report.engine.packageVersion, '14.2.0');
  assert.ok(report.observations.structureElementCount > 0);
  assert.ok(report.observations.sessionParagraphHandles > 0);
  // These are measured assertions of the pinned first-gate limitation, not a mock refusal.
  assert.equal(report.observations.structureElementsWithAnchorId, 0);
  assert.equal(report.status, 'blocked');
  assert.equal(report.candidateProduced, false);
  assert.equal(report.mutationAttempted, false);
  assert.equal(report.saveAttempted, false);
  assert.equal(report.bindings.length, projection.anchors.length);
  assert.ok(report.bindings.every((binding) => binding.status === 'unresolved'));
  assert.equal(report.observations.versionBefore, report.observations.versionAfter);
  assert.equal(sha256(bytes), fixture.sha256, 'The input binary must remain immutable.');
  records.push({
    fixture: fixture.id,
    sourceProjectionVerified: true,
    sourceAnchorCount: projection.anchors.length,
    ...report,
  });
}
const evidence = {
  schemaVersion: 1,
  experiment: 'exact-structural-handle-bridge-v1',
  harnessStatus: 'passed',
  capabilityStatus: 'blocked',
  candidateProduced: false,
  fixtureCount: records.length,
  legacyFixtureHashesVerified: 40,
  legacyReportsModified: false,
  resolvedBindings: 0,
  unresolvedBindings: records.reduce((count, record) => count + record.bindings.length, 0),
  node: process.version,
  scope:
    'Four first-gate controls; no 50-input editing matrix, artifact persistence, tracked batch or Word acceptance.',
  records,
};
const serialized = JSON.stringify(evidence, null, 2) + '\n';
writeFileSync(new URL('bridge-proof.json', output), serialized);
if (args.includes('--record')) {
  // Recording a reviewed repository snapshot uses the existing root development formatter.
  // The ordinary isolated CI proof does not need or load any product workspace dependency.
  const { format, resolveConfig } = await import('prettier');
  mkdirSync(new URL('results/', source), { recursive: true });
  const snapshot = new URL('results/bridge-proof.json', source);
  writeFileSync(
    snapshot,
    await format(serialized, { ...(await resolveConfig(fileURLToPath(snapshot))), parser: 'json' }),
  );
}
console.log(
  JSON.stringify({
    harnessStatus: evidence.harnessStatus,
    capabilityStatus: evidence.capabilityStatus,
    fixtureCount: evidence.fixtureCount,
    sourceAnchors: evidence.unresolvedBindings,
    resolvedBindings: 0,
    candidateProduced: false,
  }),
);
