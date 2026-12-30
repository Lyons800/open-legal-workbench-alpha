// Owned synthetic matrix; no engine imports or application data.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { prepareControls } from '../live-session-proof/controls.mjs';
import { buildBundle } from '../confined-runtime-proof/bundle.mjs';
import { buildCandidateBundle } from './bundle.mjs';
import { sha256 } from './protocol.mjs';

export const root = new URL('../../../', import.meta.url);
export const output = new URL('.artifacts/docx-confined-candidate-proof/', root);
export const exactAttributeRefusals = new Set([
  '44-unicode-split-runs-literal',
  '44-cross-run-literal',
  '44-deletion',
]);
export function editFor(control, needle = '30', replacement = '60') {
  const targets = control.projection.anchors.filter(
    (anchor) =>
      anchor.partUri === '/word/document.xml' &&
      (control.fixture.id === '42-repeated-cells'
        ? anchor.path.some((step) => step.localName === 'tc' && step.index === 2)
        : anchor.path.at(-1).localName === 'p' &&
          anchor.path.at(-1).index === (control.fixture.id === '41-repeated-body' ? 3 : 2)),
  );
  assert.equal(targets.length, 1, 'Owned target ambiguous');
  const target = targets[0];
  const start = target.text.indexOf(needle);
  assert.ok(start >= 0, 'Owned literal missing');
  return {
    inputSha256: control.fixture.sha256,
    inputVersionId: control.projection.inputVersionId,
    projectionSha256: control.projection.projectionSha256,
    sessionVersion: 0,
    sourceAnchorId: target.anchorId,
    fullTextSha256: target.textSha256,
    range: {
      start: Buffer.byteLength(target.text.slice(0, start)),
      end: Buffer.byteLength(target.text.slice(0, start + needle.length)),
    },
    expectedText: needle,
    replacement,
  };
}
export function candidateCases(controls) {
  assert.equal(controls.length, 4);
  const cases = controls.map((control) => ({
    id: `${control.fixture.id}-noop`,
    control,
    operation: 'save-only',
    edit: null,
  }));
  for (const control of controls)
    cases.push({
      id: `${control.fixture.id}-literal`,
      control,
      operation: 'literal-edit',
      edit: editFor(control),
    });
  const unicode = controls.find((control) => control.fixture.id === '44-unicode-split-runs');
  assert.ok(unicode);
  for (const [id, needle, replacement] of [
    ['cross-run-literal', 'is 30', 'is **60** "days"'],
    ['deletion', '30', ''],
    ['supplementary-scalar', '🧾', '📄'],
  ])
    cases.push({
      id: `44-${id}`,
      control: unicode,
      operation: 'literal-edit',
      edit: editFor(unicode, needle, replacement),
    });
  assert.equal(cases.length, 11);
  assert.equal(new Set(cases.map(({ id }) => id)).size, 11);
  return cases;
}
export async function historicalInventory() {
  return await Promise.all(
    [
      'structural-proof/results/bridge-proof.json',
      'live-session-proof/results/live-session-proof.json',
      'saved-candidate-proof/results/saved-candidate-proof.json',
      'tracked-batch-proof/results/tracked-batch-proof.json',
      'confined-runtime-proof/results/confined-runtime-proof.json',
    ].map(async (path) => ({
      path,
      sha256: sha256(await readFile(new URL(`../${path}`, import.meta.url))),
    })),
  );
}
export async function assertHistoricalUnchanged(historical) {
  assert.deepEqual(await historicalInventory(), historical, 'Historical evidence changed');
}
export async function prepareHarness() {
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(fileURLToPath(new URL('run-', output)));
  const historical = await historicalInventory();
  const controls = prepareControls(); // Independently reproduces all 40 legacy + four structural fixture hashes.
  const candidateBundle = await buildCandidateBundle({
    outputDirectory: `${directory}/candidate-bundle`,
  });
  const readonlyBundle = await buildBundle({ outputDirectory: `${directory}/readonly-bundle` });
  return {
    directory,
    historical,
    controls,
    cases: candidateCases(controls),
    candidateBundle,
    readonlyBundle,
  };
}
