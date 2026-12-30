// Actual confined mutation refusals. A setup refusal cannot stand in for executed-child evidence.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildCandidateBundle } from './bundle.mjs';
import { output, editFor } from './controls.mjs';
import { prepareControls } from '../live-session-proof/controls.mjs';
import { runConfined, ConfinedRuntimeError } from '../confined-runtime-proof/linux.mjs';
import { assertCleanObservation } from '../confined-runtime-proof/controls.mjs';
import { canonicalJson, canonicalSha, sha256, encodeCandidateRequest } from './protocol.mjs';

let directory, bundle, control;
before(async () => {
  await mkdir(output, { recursive: true });
  directory = await mkdtemp(fileURLToPath(new URL('execution-', output)));
  bundle = await buildCandidateBundle({ outputDirectory: `${directory}/bundle` });
  control = prepareControls()[0];
});
after(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});
function resign(value) {
  const unsigned = { ...value };
  delete unsigned.requestSha256;
  return Buffer.from(canonicalJson({ ...unsigned, requestSha256: canonicalSha(unsigned) }) + '\n');
}
async function refused(input) {
  await assert.rejects(
    runConfined({
      bundleDirectory: bundle.bundleDirectory,
      manifestSha256: bundle.manifestSha256,
      input,
      program: 'candidate',
    }),
    (error) => {
      assert.ok(error instanceof ConfinedRuntimeError);
      assert.equal(error.message, 'DOCX_RUNTIME_UNAVAILABLE');
      assertCleanObservation(error.resourceObservation);
      assert.equal(
        error.resourceObservation.candidateStarted,
        true,
        'Fixed candidate entry did not execute',
      );
      assert.equal(error.resourceObservation.manifestSha256, bundle.manifestSha256);
      assert.equal(error.resourceObservation.timedOut, false);
      assert.equal(error.resourceObservation.outputLimit, false);
      assert.notEqual(error.resourceObservation.exitCode, 0);
      assert.equal(Object.hasOwn(error, 'stdout'), false);
      return true;
    },
  );
}
test('actual candidate child refuses a changed frame runtime pin and forbidden source range', async () => {
  const edit = editFor(control),
    request = JSON.parse(encodeCandidateRequest(control, bundle, 'literal-edit', edit));
  const runtime = globalThis.structuredClone(request);
  runtime.runtimeManifestSha256 = 'f'.repeat(64);
  await refused(resign(runtime));
  const range = globalThis.structuredClone(request);
  range.edit.range.end = range.edit.range.start;
  await refused(resign(range));
});
test('actual candidate child refuses a forged structural path and preserves original and staged assets', async () => {
  const request = JSON.parse(
    encodeCandidateRequest(control, bundle, 'literal-edit', editFor(control)),
  );
  request.projection.anchors
    .find((row) => row.anchorId === request.edit.sourceAnchorId)
    .path.at(-1).index += 100;
  request.projectionPayloadSha256 = canonicalSha(request.projection);
  await refused(resign(request));
  assert.equal(sha256(control.bytes), control.fixture.sha256);
  for (const entry of bundle.manifest.entries)
    assert.equal(sha256(await readFile(`${bundle.bundleDirectory}/${entry.path}`)), entry.sha256);
});
