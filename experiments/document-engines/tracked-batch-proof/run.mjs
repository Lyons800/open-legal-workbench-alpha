// Original Apache-2.0 owned offline proof. No product artifact, approval or external effect.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareControls, root, sha256 } from '../live-session-proof/controls.mjs';
import { loadBuiltEngine } from '../live-session-proof/runtime.mjs';
import { inspectReopened } from '../saved-candidate-proof/engine.mjs';
import {
  createTrackedCandidate,
  probeAtomicRollback,
  resolveCandidateRevisions,
  revisionAuthor,
} from './engine.mjs';

const here = new URL('./', import.meta.url);
const output = new URL('.artifacts/docx-tracked-batch-proof/', root);
const args = process.argv.slice(2).filter((arg) => arg !== '--');
assert.ok(
  args.length <= 1 && args.every((arg) => arg === '--record'),
  'Only --record is supported.',
);
mkdirSync(output, { recursive: true });
const directory = pathToFileURL(`${mkdtempSync(fileURLToPath(new URL('run-', output)))}/`);
const path = (name) => fileURLToPath(new URL(name, directory));
const histories = [
  '../structural-proof/results/bridge-proof.json',
  '../live-session-proof/results/live-session-proof.json',
  '../saved-candidate-proof/results/saved-candidate-proof.json',
].map((name) => ({ path: name, sha256: sha256(readFileSync(new URL(name, here))) }));
prepareControls(); // Independently reproduce all four structural inputs and verify forty legacy hashes.
const python = (script, argv) =>
  JSON.parse(
    execFileSync('python3', [fileURLToPath(new URL(script, here)), ...argv], {
      encoding: 'utf8',
      timeout: 20_000,
      maxBuffer: 4_194_304,
    }),
  );
const generated = python('fixtures.py', ['--out', fileURLToPath(directory)]);
assert.deepEqual(
  generated,
  JSON.parse(readFileSync(new URL('fixture-manifest.json', here), 'utf8')),
);
execFileSync(
  'python3',
  ['-m', 'unittest', 'discover', '-s', fileURLToPath(here), '-p', 'test_*.py', '-v'],
  { stdio: 'inherit', timeout: 30_000 },
);
execFileSync(process.execPath, ['--test', fileURLToPath(new URL('engine.test.mjs', here))], {
  stdio: 'inherit',
  timeout: 120_000,
});
const controls = generated.fixtures.map((fixture) => ({
  fixture,
  bytes: new Uint8Array(readFileSync(path(fixture.file))),
  projection: JSON.parse(readFileSync(path(fixture.projectionFile), 'utf8')),
  inventory: JSON.parse(readFileSync(path(fixture.inventoryFile), 'utf8')),
}));
const { engine, identity } = await loadBuiltEngine();
function requestFor(control) {
  const target = control.projection.anchors.find(
    (anchor) => anchor.anchorId === control.fixture.targetSourceAnchorId,
  );
  assert.ok(target);
  const index = target.text.indexOf('30');
  assert.ok(index >= 0);
  return {
    target,
    request: {
      inputSha256: control.fixture.sha256,
      inputVersionId: control.projection.inputVersionId,
      projectionSha256: control.projection.projectionSha256,
      sourceAnchorId: target.anchorId,
      fullTextSha256: target.textSha256,
      sessionVersion: 0,
      range: {
        start: Buffer.byteLength(target.text.slice(0, index)),
        end: Buffer.byteLength(target.text.slice(0, index + 2)),
      },
      expectedText: '30',
      replacement: '60',
    },
  };
}
function inspect(file) {
  const inventory = python('opc.py', ['--input', file]);
  assert.equal(inventory.inputSha256, sha256(readFileSync(file)));
  return inventory;
}
function derive(control, id, bytes) {
  const raw = path(`${id}.raw.docx`);
  const declaration = path(`${id}.declaration.docx`);
  const final = path(`${id}.docx`);
  writeFileSync(raw, bytes);
  const declarationReceipt = python('../saved-candidate-proof/declaration.py', [
    '--original',
    path(control.fixture.file),
    '--raw',
    raw,
    '--output',
    declaration,
  ]);
  assert.equal(declarationReceipt.status, 'derived');
  assert.equal(declarationReceipt.rawCandidateSha256, sha256(bytes));
  const settingsReceipt = python('settings.py', [
    '--original',
    path(control.fixture.file),
    '--candidate',
    declaration,
    '--output',
    final,
  ]);
  assert.equal(settingsReceipt.status, 'derived');
  assert.equal(settingsReceipt.candidateSha256, declarationReceipt.derivedCandidateSha256);
  const finalBytes = new Uint8Array(readFileSync(final));
  assert.equal(settingsReceipt.derivedCandidateSha256, sha256(finalBytes));
  const rawInventory = inspect(raw);
  const finalInventory = inspect(final);
  assert.deepEqual(
    finalInventory.carriers,
    rawInventory.carriers,
    'adapter_changed_revision_carriers',
  );
  assert.deepEqual(
    finalInventory.tracking,
    control.inventory.tracking,
    'source_tracking_not_restored',
  );
  assert.deepEqual(finalInventory.protection, control.inventory.protection);
  writeFileSync(path(`${id}.inventory.json`), JSON.stringify(finalInventory, null, 2));
  return {
    raw,
    final,
    rawInventory,
    finalInventory,
    finalBytes,
    declarationReceipt,
    settingsReceipt,
  };
}
function validate(control, produced, tracked, derived, operation, target, request) {
  const payload = {
    operation,
    projection: control.projection,
    anchor: target,
    start: request.range.start,
    end: request.range.end,
    replacement: request.replacement,
    author: revisionAuthor,
    receipt: produced.receipt,
  };
  const serialized = JSON.stringify(payload);
  const requestFile = path(`${control.fixture.id}.${operation}.request.json`);
  writeFileSync(requestFile, serialized);
  const result = spawnSync(
    'python3',
    [
      fileURLToPath(new URL('opc.py', here)),
      '--original',
      path(control.fixture.file),
      '--candidate',
      derived.final,
      '--raw-tracked',
      tracked.raw,
      '--tracked',
      tracked.final,
      '--request',
      requestFile,
    ],
    { encoding: 'utf8', timeout: 20_000, maxBuffer: 4_194_304 },
  );
  assert.ifError(result.error);
  assert.ok(result.status === 0 || result.status === 2, 'independent_validator_process_failed');
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, result.status === 0 ? 'passed' : 'refused');
  return { report, requestSha256: sha256(serialized) };
}
const records = [];
const protectedRefusals = [];
for (const control of controls) {
  const { target, request } = requestFor(control);
  if (control.fixture.protected) {
    const unopened = {
      openDocxSession() {
        assert.fail('protected source must refuse before engine open');
      },
    };
    assert.throws(
      () => createTrackedCandidate(unopened, control, request),
      /protected_document_unsupported/,
    );
    protectedRefusals.push({
      fixture: control.fixture.id,
      protectedSourceRefusedBeforeOpen: true,
      candidateProduced: false,
    });
    continue;
  }
  const produced = createTrackedCandidate(engine, control, request);
  writeFileSync(
    path(`${control.fixture.id}.tracked.receipt.json`),
    JSON.stringify(produced.receipt),
  );
  assert.equal(
    sha256(readFileSync(path(`${control.fixture.id}.tracked.receipt.json`))),
    produced.measurements.rawReceiptSha256,
  );
  const tracked = derive(control, `${control.fixture.id}.tracked`, produced.candidateBytes);
  const trackedCheck = validate(control, produced, tracked, tracked, 'tracked', target, request);
  records.push({
    fixture: control.fixture.id,
    operation: 'tracked',
    originalSha256: control.fixture.sha256,
    finalSha256: sha256(tracked.finalBytes),
    measurements: produced.measurements,
    declarationReceipt: tracked.declarationReceipt,
    settingsReceipt: tracked.settingsReceipt,
    validation: trackedCheck.report,
    validationRequestSha256: trackedCheck.requestSha256,
    plainTrackedTargetRebindSupported: false,
    candidatePublished: false,
  });
  // Do not resolve even the raw package until its final derived counterpart passes the independent proof.
  assert.equal(trackedCheck.report.status, 'passed', 'tracked_candidate_preservation_refused');
  for (const decision of ['accept', 'reject']) {
    const resolved = resolveCandidateRevisions(engine, {
      bytes: produced.candidateBytes,
      receipt: produced.receipt,
      independentInventory: tracked.rawInventory,
      decision,
    });
    writeFileSync(
      path(`${control.fixture.id}.${decision}.receipt.json`),
      JSON.stringify(resolved.receipt),
    );
    assert.equal(
      sha256(readFileSync(path(`${control.fixture.id}.${decision}.receipt.json`))),
      sha256(JSON.stringify(resolved.receipt)),
    );
    const derived = derive(control, `${control.fixture.id}.${decision}`, resolved.candidateBytes);
    const checked = validate(control, produced, tracked, derived, decision, target, request);
    assert.equal(checked.report.status, 'passed', 'resolved_candidate_preservation_refused');
    const projection = python('../saved-candidate-proof/project.py', [
      '--input',
      derived.final,
      '--source-version',
      control.projection.inputVersionId,
    ]);
    writeFileSync(
      path(`${control.fixture.id}.${decision}.projection.json`),
      JSON.stringify(projection, null, 2),
    );
    const rebound = inspectReopened(engine, { bytes: derived.finalBytes, projection });
    records.push({
      fixture: control.fixture.id,
      operation: decision,
      originalSha256: control.fixture.sha256,
      finalSha256: sha256(derived.finalBytes),
      measurements: resolved.measurements,
      rawResolutionReceiptSha256: sha256(JSON.stringify(resolved.receipt)),
      declarationReceipt: derived.declarationReceipt,
      settingsReceipt: derived.settingsReceipt,
      validation: checked.report,
      validationRequestSha256: checked.requestSha256,
      rebound,
      resolutionInputScope: 'exact raw tracked package; no approval of a derived artifact',
      candidatePublished: false,
    });
  }
  assert.equal(sha256(control.bytes), control.fixture.sha256);
}
const rollback = probeAtomicRollback(engine, controls[0], requestFor(controls[0]).request);
const { receipt: rollbackReceipt, ...safeRollback } = rollback;
writeFileSync(path('rollback.receipt.json'), JSON.stringify(rollbackReceipt));
assert.equal(
  sha256(readFileSync(path('rollback.receipt.json'))),
  sha256(JSON.stringify(rollbackReceipt)),
);
assert.equal(records.length, 12);
assert.equal(protectedRefusals.length, 2);
assert.ok(records.every((record) => record.validation.status === 'passed'));
for (const history of histories)
  assert.equal(sha256(readFileSync(new URL(history.path, here))), history.sha256);
const evidence = {
  schemaVersion: 1,
  experiment: 'tracked-native-batch-proof-v1',
  harnessStatus: 'passed',
  capabilityStatus: 'passed-within-single-run-tracked-profile',
  node: process.version,
  engine: { name: 'docxodus-experimental-source-build', ...identity },
  fixtureCount: controls.length,
  positiveOperationCount: records.length,
  protectedRefusalCount: protectedRefusals.length,
  originalLegacyHashesVerified: 40,
  structuralControlsReproduced: 4,
  historicalReports: histories,
  historicalReportsModified: false,
  privateHandlesInRetainedReport: false,
  rawReceiptDiagnosticsContainPrivateHandles: true,
  receiptPackageHashScope: 'logical engine checkpoint; distinct from saved-byte SHA256',
  observedRevisionDatesScope:
    'engine execution clock, not verified human attribution or reproducible bytes',
  candidatePublished: false,
  productEngineAdopted: false,
  wordCompatibilityVerified: false,
  scope:
    'Owned offline single-run targets only. Raw tracked revision decisions precede explicit declaration/settings derivation; no durable artifacts, final-derived approval, general tracked-target plain rebind, Word or browser adoption.',
  rollback: { ...safeRollback, rawReceiptSha256: sha256(JSON.stringify(rollbackReceipt)) },
  protectedRefusals,
  records,
};
const serialized = JSON.stringify(evidence, null, 2) + '\n';
writeFileSync(new URL('tracked-batch-proof.json', output), serialized);
writeFileSync(
  new URL('latest-run.json', output),
  JSON.stringify({ directory: fileURLToPath(directory) }),
);
if (args.includes('--record')) {
  const { format, resolveConfig } = await import('prettier');
  const snapshot = new URL('results/tracked-batch-proof.json', here);
  mkdirSync(new URL('results/', here), { recursive: true });
  const formatted = await format(serialized, {
    ...(await resolveConfig(fileURLToPath(snapshot))),
    parser: 'json',
  });
  writeFileSync(snapshot, formatted);
  writeFileSync(
    new URL('record-run.json', output),
    JSON.stringify({
      directory: fileURLToPath(directory),
      retainedSnapshotSha256: sha256(formatted),
    }),
  );
}
console.log(
  JSON.stringify({
    harnessStatus: evidence.harnessStatus,
    capabilityStatus: evidence.capabilityStatus,
    positiveOperations: records.length,
    protectedRefusals: protectedRefusals.length,
    candidatePublished: false,
  }),
);
