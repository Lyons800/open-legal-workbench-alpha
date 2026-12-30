// Original Apache-2.0 offline experiment; raw failures remain part of the evidence.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareControls, root, sha256 } from '../live-session-proof/controls.mjs';
import { loadBuiltEngine } from '../live-session-proof/runtime.mjs';
import { createCandidate, inspectReopened, saveOnly } from './engine.mjs';

const source = new URL('./', import.meta.url);
const output = new URL('.artifacts/docx-saved-candidate-proof/', root);
const args = process.argv.slice(2).filter((arg) => arg !== '--');
assert.ok(
  args.length <= 1 && args.every((arg) => arg === '--record'),
  'Only --record is supported.',
);
mkdirSync(output, { recursive: true });
const runDirectory = pathToFileURL(`${mkdtempSync(fileURLToPath(new URL('run-', output)))}/`);
const historicalPaths = [
  '../structural-proof/results/bridge-proof.json',
  '../live-session-proof/results/live-session-proof.json',
];
const historical = historicalPaths.map((path) => ({
  path,
  sha256: sha256(readFileSync(new URL(path, source))),
}));
execFileSync(
  'python3',
  ['-m', 'unittest', 'discover', '-s', fileURLToPath(source), '-p', 'test_*.py', '-v'],
  {
    stdio: 'inherit',
    timeout: 30_000,
  },
);
execFileSync(process.execPath, ['--test', fileURLToPath(new URL('engine.test.mjs', source))], {
  stdio: 'inherit',
  timeout: 120_000,
});
const controls = prepareControls();
const { engine, identity } = await loadBuiltEngine();

function python(script, args) {
  return JSON.parse(
    execFileSync('python3', [fileURLToPath(new URL(script, source)), ...args], {
      encoding: 'utf8',
      timeout: 15_000,
      maxBuffer: 2_097_152,
    }),
  );
}
function validate(original, candidate, request) {
  const result = spawnSync(
    'python3',
    [
      fileURLToPath(new URL('validation.py', source)),
      '--original',
      original,
      '--candidate',
      candidate,
      '--request',
      request,
    ],
    {
      encoding: 'utf8',
      timeout: 15_000,
      maxBuffer: 1_048_576,
    },
  );
  assert.ifError(result.error);
  assert.ok(result.status === 0 || result.status === 2, 'validator_process_failed');
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, result.status === 0 ? 'passed' : 'refused');
  return report;
}
function requestFor(control, needle, replacement) {
  const target = control.projection.anchors.find(
    (anchor) =>
      anchor.partUri === '/word/document.xml' &&
      (control.fixture.id === '42-repeated-cells'
        ? anchor.path.some((step) => step.localName === 'tc' && step.index === 2)
        : anchor.path.at(-1).localName === 'p' &&
          anchor.path.at(-1).index === (control.fixture.id === '41-repeated-body' ? 3 : 2)),
  );
  assert.ok(target, 'owned_target_missing');
  const start = target.text.indexOf(needle);
  assert.ok(start >= 0);
  return {
    request: {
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
    },
    target,
  };
}
function record(control, id, operation, edit) {
  const original = fileURLToPath(new URL(`${id}.original.docx`, runDirectory));
  const raw = fileURLToPath(new URL(`${id}.raw.docx`, runDirectory));
  const candidate = fileURLToPath(new URL(`${id}.docx`, runDirectory));
  const requestFile = fileURLToPath(new URL(`${id}.request.json`, runDirectory));
  writeFileSync(original, control.bytes);
  const produced =
    operation === 'noop'
      ? saveOnly(engine, control)
      : createCandidate(engine, control, edit.request);
  writeFileSync(raw, produced.candidateBytes);
  const validationRequest =
    operation === 'noop'
      ? { operation }
      : {
          operation,
          projection: control.projection,
          anchor: edit.target,
          start: edit.request.range.start,
          end: edit.request.range.end,
          replacement: edit.request.replacement,
        };
  writeFileSync(requestFile, JSON.stringify(validationRequest));
  const rawValidation = validate(original, raw, requestFile);
  const transform = python('declaration.py', [
    '--original',
    original,
    '--raw',
    raw,
    '--output',
    candidate,
  ]);
  assert.equal(transform.status, 'derived');
  const finalValidation = validate(original, candidate, requestFile);
  let spacePolicyValidation = finalValidation;
  let spacePolicyRequestSha256 = null;
  if (operation === 'literal-edit') {
    const spaceRequest = { ...validationRequest, operation: 'literal-edit-space-preserve' };
    const spaceRequestFile = fileURLToPath(new URL(`${id}.space.request.json`, runDirectory));
    const serialized = JSON.stringify(spaceRequest);
    writeFileSync(spaceRequestFile, serialized);
    spacePolicyRequestSha256 = sha256(serialized);
    spacePolicyValidation = validate(original, candidate, spaceRequestFile);
  }
  const candidateBytes = new Uint8Array(readFileSync(candidate));
  assert.equal(transform.rawCandidateSha256, sha256(produced.candidateBytes));
  assert.equal(transform.derivedCandidateSha256, sha256(candidateBytes));
  const projection = python('project.py', [
    '--input',
    candidate,
    '--source-version',
    control.projection.inputVersionId,
  ]);
  writeFileSync(
    new URL(`${id}.projection.json`, runDirectory),
    JSON.stringify(projection, null, 2) + '\n',
  );
  assert.notEqual(projection.inputVersionId, control.projection.inputVersionId);
  assert.equal(projection.inputSha256, sha256(candidateBytes));
  const rebound = inspectReopened(engine, { bytes: candidateBytes, projection });
  const originalText = control.projection.anchors.map((anchor) => anchor.anchorId);
  assert.ok(
    projection.anchors.every((anchor) => !originalText.includes(anchor.anchorId)),
    'saved_anchor_reused',
  );
  assert.equal(sha256(control.bytes), control.fixture.sha256);
  return {
    id,
    fixture: control.fixture.id,
    operation,
    requestSha256: sha256(JSON.stringify(validationRequest)),
    spacePolicyRequestSha256,
    targetNodeSha256: edit?.target.nodeSha256 ?? null,
    measurements: produced.measurements,
    rawValidation,
    transform,
    finalValidation,
    spacePolicyValidation,
    rebound,
    candidatePublished: false,
    originalUnchanged: true,
  };
}
const records = controls.map((control) => record(control, `${control.fixture.id}-noop`, 'noop'));
for (const control of controls) {
  records.push(
    record(
      control,
      `${control.fixture.id}-literal`,
      'literal-edit',
      requestFor(control, '30', '60'),
    ),
  );
}
const unicode = controls.find((control) => control.fixture.id === '44-unicode-split-runs');
for (const [id, needle, replacement] of [
  ['cross-run-literal', 'is 30', 'is **60** "days"'],
  ['deletion', '30', ''],
  ['supplementary-scalar', '🧾', '📄'],
])
  records.push(
    record(unicode, `44-${id}`, 'literal-edit', requestFor(unicode, needle, replacement)),
  );
for (const entry of historical)
  assert.equal(sha256(readFileSync(new URL(entry.path, source))), entry.sha256);
const passed = records.filter((record) => record.finalValidation.status === 'passed').length;
const spacePassed = records.filter(
  (record) => record.spacePolicyValidation.status === 'passed',
).length;
// Assert the observed baseline before writing a passed harness report. V1's three failed
// positives stay failed; V2 requires an explicit predicted attribute on touched leaves.
const expectedRefusals = new Set([
  '44-unicode-split-runs-literal',
  '44-cross-run-literal',
  '44-deletion',
]);
assert.equal(records.length, 11);
assert.equal(passed, 8);
assert.equal(spacePassed, 11);
for (const record of records) {
  assert.equal(record.rawValidation.status, 'refused');
  assert.equal(record.rawValidation.reason, 'xml_document_metadata_changed');
  assert.equal(
    record.finalValidation.status,
    expectedRefusals.has(record.id) ? 'refused' : 'passed',
  );
  if (expectedRefusals.has(record.id))
    assert.equal(record.finalValidation.reason, 'intra_target_changed');
}
const evidence = {
  schemaVersion: 1,
  experiment: 'saved-literal-candidate-v1',
  harnessStatus: 'passed',
  capabilityStatus: 'passed-within-touched-leaf-space-profile',
  exactAttributeProfileStatus: 'blocked',
  node: process.version,
  engine: { name: 'docxodus-experimental-source-build', ...identity },
  fixtureCount: controls.length,
  operationCount: records.length,
  strictFinalPasses: passed,
  spacePolicyFinalPasses: spacePassed,
  rawStrictPasses: records.filter((record) => record.rawValidation.status === 'passed').length,
  candidateBytesProduced: true,
  candidatePublished: false,
  productEngineAdopted: false,
  trackedEditsVerified: false,
  wordCompatibilityVerified: false,
  privateHandlesRetained: false,
  historicalReports: historical,
  historicalReportsModified: false,
  legacyFixtureHashesVerified: 40,
  scope:
    'Owned offline controls only. Raw engine outputs and exact-attribute V1 no-go retained; bounded declaration-label adapter, unchanged outside-target checker and explicit touched-leaf whitespace V2 policy. No application persistence, approval, export, tracking receipt, Word acceptance or general editor adoption.',
  records,
};
const serialized = JSON.stringify(evidence, null, 2) + '\n';
writeFileSync(new URL('saved-candidate-proof.json', output), serialized);
if (args.includes('--record')) {
  const { format, resolveConfig } = await import('prettier');
  mkdirSync(new URL('results/', source), { recursive: true });
  const snapshot = new URL('results/saved-candidate-proof.json', source);
  writeFileSync(
    snapshot,
    await format(serialized, { ...(await resolveConfig(fileURLToPath(snapshot))), parser: 'json' }),
  );
}
console.log(
  JSON.stringify({
    harnessStatus: evidence.harnessStatus,
    capabilityStatus: evidence.capabilityStatus,
    operations: records.length,
    strictFinalPasses: passed,
    spacePolicyFinalPasses: spacePassed,
    rawStrictPasses: evidence.rawStrictPasses,
    candidatePublished: false,
  }),
);
