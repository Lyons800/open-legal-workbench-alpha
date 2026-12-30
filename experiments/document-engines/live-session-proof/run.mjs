// Original Apache-2.0 proof runner. All inputs synthetic; engine remains outside the product.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { output, prepareControls, sha256 } from './controls.mjs';
import { loadBuiltEngine } from './runtime.mjs';
import { exerciseRepeatedTarget, inspectLiveBindings } from './proof.mjs';

const args = process.argv.slice(2).filter((arg) => arg !== '--');
assert.ok(
  args.length <= 1 && args.every((arg) => arg === '--record'),
  'Only --record is supported.',
);
const historical = new URL('../structural-proof/results/bridge-proof.json', import.meta.url);
const historicalSha256 = sha256(readFileSync(historical));
const source = new URL('./', import.meta.url);
execFileSync(
  process.execPath,
  [
    '--test',
    ...['bindings.test.mjs', 'runtime.test.mjs', 'engine.test.mjs'].map((path) =>
      fileURLToPath(new URL(path, source)),
    ),
  ],
  {
    stdio: 'inherit',
    timeout: 120_000,
  },
);
const controls = prepareControls();
const { engine, identity } = await loadBuiltEngine();
const records = controls.map((control) => inspectLiveBindings(engine, control));
const mutationControls = controls
  .slice(0, 2)
  .map((control) => exerciseRepeatedTarget(engine, control));
const evidence = {
  schemaVersion: 1,
  experiment: 'same-live-session-structural-mapping-v1',
  harnessStatus: 'passed',
  capabilityStatus: 'passed-within-main-plain-paragraph-profile',
  engine: { name: 'docxodus-experimental-source-build', ...identity },
  node: process.version,
  fixtureCount: records.length,
  sourceAnchorCount: records.reduce((sum, record) => sum + record.sourceAnchorCount, 0),
  resolvedBindings: records.reduce((sum, record) => sum + record.resolvedBindings, 0),
  sourceOutOfProfile: records.reduce((sum, record) => sum + record.sourceOutOfProfile.length, 0),
  legacyFixtureHashesVerified: 40,
  historicalNoGoReportSha256: historicalSha256,
  historicalReportsModified: false,
  privateHandlesRetained: false,
  candidateProduced: false,
  saveAttempted: false,
  scope:
    'Read-only live mapping plus two owned in-memory untracked mutation controls. No saved candidate, tracked edit, package preservation or Word acceptance claim; no product engine adoption.',
  records,
  mutationControls,
};
assert.equal(evidence.resolvedBindings, 14);
assert.equal(evidence.sourceOutOfProfile, 1);
assert.equal(sha256(readFileSync(historical)), historicalSha256);
const serialized = JSON.stringify(evidence, null, 2) + '\n';
writeFileSync(new URL('live-session-proof.json', output), serialized);
if (args.includes('--record')) {
  const { format, resolveConfig } = await import('prettier');
  mkdirSync(new URL('results/', source), { recursive: true });
  const snapshot = new URL('results/live-session-proof.json', source);
  writeFileSync(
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
    candidateProduced: false,
  }),
);
