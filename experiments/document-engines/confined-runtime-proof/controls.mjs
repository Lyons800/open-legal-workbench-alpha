// Original Apache-2.0 experiment control composition; never initializes the engine in the owner.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { TextDecoder, TextEncoder } from 'node:util';
import { prepareControls, sha256 } from '../live-session-proof/controls.mjs';
import { buildBundle } from './bundle.mjs';

export const root = new URL('../../../', import.meta.url);
export const output = new URL('.artifacts/docx-confined-runtime-proof/', root);
export const modes = Object.freeze([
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
export function encodeProbe(mode, metadata = {}) {
  assert.ok(modes.includes(mode), 'Unknown owned probe mode');
  return new TextEncoder().encode(JSON.stringify({ schemaVersion: 1, mode, metadata }));
}
export function decodeProbe(stdout, mode) {
  const value = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(stdout));
  assert.deepEqual(Object.keys(value).sort(), [
    'checks',
    'mode',
    'operation',
    'schemaVersion',
    'status',
  ]);
  assert.equal(value.schemaVersion, 1);
  assert.equal(value.operation, 'confinement-probe');
  assert.equal(value.mode, mode);
  assert.equal(value.status, 'passed');
  assert.ok(value.checks && typeof value.checks === 'object' && !Array.isArray(value.checks));
  return value;
}
export function assertCleanObservation(observation) {
  assert.ok(observation && typeof observation === 'object', 'Executed job observation missing');
  assert.equal(observation.started, true, 'Job did not start');
  assert.equal(observation.empty, true, 'Owned job still populated');
  assert.equal(observation.reaped, true, 'Owned child not reaped');
  assert.equal(observation.scopeStopped, true, 'Owned transient scope not stopped');
  assert.equal(observation.profileId, 'linux-docx-node-wasm-v1');
  assert.equal(observation.scopeMemoryMax, 1_610_612_736);
  assert.equal(observation.jobMemoryMax, 1_073_741_824);
  assert.equal(observation.scopeTasksMax, 96);
  assert.equal(observation.jobTasksMax, 64);
  assert.equal(observation.cpuMax, '100000 100000', 'CPU profile changed');
  assert.equal(observation.memorySwapMax, 0);
  assert.equal(observation.wallSeconds, 20);
  assert.ok(Number.isSafeInteger(observation.cpuUsageUsec) && observation.cpuUsageUsec >= 0);
}
export function assertProbeStarted(observation) {
  assertCleanObservation(observation);
  assert.equal(observation.probeStarted, true, 'Static probe entry did not execute');
}
export async function prepareHarness() {
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(fileURLToPath(new URL('run-', output)));
  const bundle = await buildBundle({ outputDirectory: `${directory}/bundle` });
  const controls = prepareControls();
  const historicalPaths = [
    'experiments/document-engines/structural-proof/results/bridge-proof.json',
    'experiments/document-engines/live-session-proof/results/live-session-proof.json',
    'experiments/document-engines/saved-candidate-proof/results/saved-candidate-proof.json',
    'experiments/document-engines/tracked-batch-proof/results/tracked-batch-proof.json',
  ];
  const historical = await Promise.all(
    historicalPaths.map(async (path) => ({
      path,
      sha256: sha256(await readFile(new URL(path, root))),
    })),
  );
  return { directory, bundle, controls, historical };
}
export async function assertHistoricalUnchanged(historical) {
  for (const row of historical)
    assert.equal(
      sha256(await readFile(new URL(row.path, root))),
      row.sha256,
      'Historical evidence changed',
    );
}
