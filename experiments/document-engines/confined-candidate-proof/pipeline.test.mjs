// Inter-stage authority controls use owned inert bytes; no engine or unconfined XML parser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalSha, sha256 } from './protocol.mjs';
import {
  captureCandidateInvocation,
  verifyValidationLinks,
  verifyNodeCompletion,
  validationOperation,
} from './pipeline.mjs';

const hash = '1'.repeat(64);
function exampleData() {
  const bytes = new Uint8Array([1, 2, 3]);
  const raw = new Uint8Array([4, 5, 6]);
  const final = new Uint8Array([7, 8, 9]);
  const control = {
    bytes,
    fixture: { id: 'owned', sha256: sha256(bytes) },
    projection: {
      schemaVersion: 1,
      inputVersionId: '11111111-1111-4111-8111-111111111111',
      inputSha256: sha256(bytes),
      projection: { name: 'owned-profile', schemaVersion: 1 },
      projectionSha256: hash,
      anchors: [{ anchorId: 'source-anchor' }],
      excluded: [],
    },
  };
  const example = { id: 'owned-noop', control, operation: 'save-only', edit: null };
  const produced = {
    rawCandidateBytes: raw,
    requestSha256: hash,
    projectionPayloadSha256: canonicalSha(control.projection),
    measurements: {
      candidateSha256: sha256(raw),
      candidateByteLength: raw.length,
      inputSha256: sha256(bytes),
      inputUnchanged: true,
    },
  };
  const validated = {
    finalBytes: final,
    binding: {
      originalSha256: sha256(bytes),
      rawCandidateSha256: sha256(raw),
      finalCandidateSha256: sha256(final),
      originalByteLength: bytes.length,
      rawCandidateByteLength: raw.length,
      finalCandidateByteLength: final.length,
      operationSha256: canonicalSha({ operation: 'noop' }),
      sourceProjectionPayloadSha256: canonicalSha(control.projection),
    },
    receiptOrder: [
      'raw-validation',
      'declaration-label-transform',
      'final-byte-validation',
      'final-byte-projection',
    ],
    transform: {
      adapter: 'utf8-declaration-label-restoration-v1',
      status: 'derived',
      originalSha256: sha256(bytes),
      rawCandidateSha256: sha256(raw),
      derivedCandidateSha256: sha256(final),
      changedParts: [
        { partUri: '/word/document.xml', rawPartSha256: hash, derivedPartSha256: hash },
      ],
      substantiveValidationPerformed: false,
    },
    finalValidation: {
      status: 'passed',
      inputSha256: sha256(bytes),
      outputSha256: sha256(final),
      wordCompatibilityVerified: false,
      validator: 'whole-package-noop-v1',
      wholePackageCompared: true,
    },
    projection: {
      ...globalThis.structuredClone(control.projection),
      inputVersionId: '22222222-2222-4222-8222-222222222222',
      inputSha256: sha256(final),
      anchors: [{ anchorId: 'new-final-anchor' }],
    },
    confinement: {
      profileId: 'linux-docx-python-candidate-v1',
      memoryAddressSpaceMax: 268435456,
      cpuSeconds: 3,
      wallMilliseconds: 5000,
      descriptorLimit: 32,
      started: true,
      completed: true,
      reaped: true,
      timedOut: false,
      outputLimit: false,
      exitCode: 0,
      signal: null,
    },
    productCandidateCommitted: false,
    requestSha256: hash,
    validatorIdentity: { profileId: 'linux-docx-python-candidate-v1', sourceSha256: hash },
  };
  return { example, produced, validated };
}

test('invocation captures original bytes, complete source/edit metadata and both bundle identities', () => {
  const { example } = exampleData();
  example.operation = 'literal-edit';
  example.edit = {
    sourceAnchorId: 'source-anchor',
    range: { start: 1, end: 2 },
    replacement: '60',
  };
  example.control.projection.anchors[0].path = [{ namespace: 'owned', localName: 'p', index: 2 }];
  const bundles = {
    candidateBundle: {
      bundleDirectory: '/owned/candidate',
      manifestSha256: hash,
      engineIdentity: { ignored: 'owned' },
    },
    readonlyBundle: { bundleDirectory: '/owned/readonly', manifestSha256: '2'.repeat(64) },
  };
  const expected = globalThis.structuredClone({ example, bundles });
  const captured = captureCandidateInvocation(example, bundles);
  example.id = 'changed-id';
  example.operation = 'save-only';
  example.control.bytes[0] ^= 1;
  example.control.fixture.id = 'changed-fixture';
  example.control.fixture.sha256 = '3'.repeat(64);
  example.control.projection.inputVersionId = '33333333-3333-4333-8333-333333333333';
  example.control.projection.anchors[0].path[0].index = 3;
  example.control.projection.excluded.push({ reason: 'changed' });
  example.edit.range.end = 3;
  example.edit.replacement = 'changed';
  example.control = null;
  bundles.candidateBundle.bundleDirectory = '/changed/candidate';
  bundles.candidateBundle.manifestSha256 = '4'.repeat(64);
  bundles.readonlyBundle.bundleDirectory = '/changed/readonly';
  bundles.readonlyBundle.manifestSha256 = '5'.repeat(64);
  assert.deepEqual(captured.example, expected.example);
  assert.deepEqual(captured.candidateBundle, {
    bundleDirectory: '/owned/candidate',
    manifestSha256: hash,
  });
  assert.deepEqual(captured.readonlyBundle, {
    bundleDirectory: '/owned/readonly',
    manifestSha256: '2'.repeat(64),
  });
  assert.equal(Object.isFrozen(captured.candidateBundle), true);
  assert.equal(Object.isFrozen(captured.readonlyBundle), true);
});

test('invalid or uncloneable invocation inputs refuse synchronously before execution', () => {
  const bundles = {
    candidateBundle: { bundleDirectory: '/owned/candidate', manifestSha256: hash },
    readonlyBundle: { bundleDirectory: '/owned/readonly', manifestSha256: hash },
  };
  for (const change of [
    (value) => {
      value.id = 'invalid/id';
    },
    (value) => {
      value.control.bytes = [];
    },
    (value) => {
      value.control.uncloneable = () => {};
    },
  ]) {
    const { example } = exampleData();
    change(example);
    assert.throws(
      () => captureCandidateInvocation(example, bundles),
      /confined_candidate_pipeline_invalid/,
    );
  }
  for (const changed of [
    { ...bundles, candidateBundle: { bundleDirectory: 'relative', manifestSha256: hash } },
    {
      ...bundles,
      readonlyBundle: { bundleDirectory: '/owned/readonly', manifestSha256: 'unknown' },
    },
  ])
    assert.throws(
      () => captureCandidateInvocation(exampleData().example, changed),
      /confined_candidate_pipeline_invalid/,
    );
});

test('source bytes use private memory even when the caller supplies a shared backing store', () => {
  const { example } = exampleData();
  const shared = new Uint8Array(new SharedArrayBuffer(3));
  shared.set(example.control.bytes);
  example.control.bytes = shared;
  const pair = { bundleDirectory: '/owned/bundle', manifestSha256: hash };
  const captured = captureCandidateInvocation(example, {
    candidateBundle: pair,
    readonlyBundle: pair,
  });
  shared[0] ^= 1;
  assert.deepEqual(captured.example.control.bytes, new Uint8Array([1, 2, 3]));
  assert.equal(captured.example.control.bytes.buffer instanceof SharedArrayBuffer, false);
});

test('rehashes exact original/raw/final bytes and separately binds complete projection payload', () => {
  const { example, produced, validated } = exampleData();
  const checked = verifyValidationLinks(example, produced, validated);
  assert.equal(checked.rawSha256, sha256(produced.rawCandidateBytes));
  assert.equal(checked.finalSha256, sha256(validated.finalBytes));
  assert.equal(checked.finalProjectionPayloadSha256, canonicalSha(validated.projection));
  assert.notEqual(produced.projectionPayloadSha256, example.control.projection.projectionSha256);
});

test('forged source/raw/final/operation/transform/validation/projection links refuse', () => {
  const changes = [
    ({ example }) => {
      example.control.bytes[0] ^= 1;
    },
    ({ produced }) => {
      produced.rawCandidateBytes[0] ^= 1;
    },
    ({ produced }) => {
      produced.measurements.candidateByteLength += 1;
    },
    ({ produced }) => {
      produced.projectionPayloadSha256 = hash;
    },
    ({ validated }) => {
      validated.finalBytes[0] ^= 1;
    },
    ({ validated }) => {
      validated.binding.originalSha256 = hash;
    },
    ({ validated }) => {
      validated.binding.rawCandidateSha256 = hash;
    },
    ({ validated }) => {
      validated.binding.finalCandidateSha256 = hash;
    },
    ({ validated }) => {
      validated.binding.operationSha256 = hash;
    },
    ({ validated }) => {
      validated.binding.sourceProjectionPayloadSha256 = hash;
    },
    ({ validated }) => {
      validated.binding.finalCandidateByteLength += 1;
    },
    ({ validated }) => {
      validated.receiptOrder.reverse();
    },
    ({ validated }) => {
      validated.transform.rawCandidateSha256 = hash;
    },
    ({ validated }) => {
      validated.transform.derivedCandidateSha256 = hash;
    },
    ({ validated }) => {
      validated.transform.substantiveValidationPerformed = true;
    },
    ({ validated }) => {
      validated.transform.changedParts.push({ ...validated.transform.changedParts[0] });
    },
    ({ validated }) => {
      validated.finalValidation.status = 'refused';
    },
    ({ validated }) => {
      validated.finalValidation.outputSha256 = hash;
    },
    ({ validated }) => {
      validated.finalValidation.wordCompatibilityVerified = true;
    },
    ({ validated }) => {
      validated.finalValidation.wholePackageCompared = false;
    },
    ({ validated }) => {
      validated.projection.inputSha256 = hash;
    },
    ({ example, validated }) => {
      validated.projection.inputVersionId = example.control.projection.inputVersionId;
    },
    ({ validated }) => {
      validated.projection.anchors[0].anchorId = 'source-anchor';
    },
    ({ validated }) => {
      validated.projection.anchors.push({ ...validated.projection.anchors[0] });
    },
    ({ validated }) => {
      validated.productCandidateCommitted = true;
    },
    ({ validated }) => {
      validated.validatorIdentity.sourceSha256 = 'unknown';
    },
  ];
  for (const change of changes) {
    const data = exampleData();
    change(data);
    assert.throws(
      () => verifyValidationLinks(data.example, data.produced, data.validated),
      /confined_candidate_pipeline_invalid/,
    );
  }
  assert.equal(changes.length, 26);
});

test('early successful validation output does not bypass process completion', () => {
  for (const changes of [
    { started: false },
    { completed: false },
    { reaped: false },
    { timedOut: true },
    { outputLimit: true },
    { exitCode: 1 },
    { signal: 'SIGKILL' },
    { profileId: 'other' },
    { memoryAddressSpaceMax: 536870912 },
    { cpuSeconds: 30 },
    { wallMilliseconds: 50000 },
    { descriptorLimit: 512 },
  ]) {
    const data = exampleData();
    Object.assign(data.validated.confinement, changes);
    assert.throws(
      () => verifyValidationLinks(data.example, data.produced, data.validated),
      /confined_candidate_pipeline_invalid/,
    );
  }
});

test('literal validation receipt binds exact requested node/range/replacement and expected final text', () => {
  const data = exampleData();
  const anchor = {
    anchorId: 'source-anchor',
    partUri: '/word/document.xml',
    nodeSha256: hash,
    text: 'Café 🧾: 30',
    textSha256: sha256('Café 🧾: 30'),
  };
  data.example.control.projection.anchors = [anchor];
  const start = Buffer.byteLength('Café 🧾: ');
  data.example.operation = 'literal-edit';
  data.example.edit = {
    sourceAnchorId: anchor.anchorId,
    range: { start, end: start + 2 },
    replacement: '60',
  };
  const operation = validationOperation(data.example);
  data.produced.projectionPayloadSha256 = canonicalSha(data.example.control.projection);
  data.validated.binding.sourceProjectionPayloadSha256 = data.produced.projectionPayloadSha256;
  data.validated.binding.operationSha256 = canonicalSha(operation);
  data.validated.finalValidation = {
    ...data.validated.finalValidation,
    validator: 'literal-touched-leaf-space-preserve-v2',
    targetPartUri: anchor.partUri,
    beforeNodeSha256: anchor.nodeSha256,
    startUtf8: start,
    endUtf8: start + 2,
    replacementSha256: sha256('60'),
    afterTextSha256: sha256('Café 🧾: 60'),
    intraTargetFormattingVerified: true,
  };
  assert.doesNotThrow(() => verifyValidationLinks(data.example, data.produced, data.validated));
  for (const [key, value] of [
    ['targetPartUri', '/word/header1.xml'],
    ['beforeNodeSha256', '2'.repeat(64)],
    ['startUtf8', start + 1],
    ['endUtf8', start + 1],
    ['replacementSha256', hash],
    ['afterTextSha256', hash],
    ['intraTargetFormattingVerified', false],
  ]) {
    const changed = globalThis.structuredClone(data);
    changed.validated.finalValidation[key] = value;
    assert.throws(
      () => verifyValidationLinks(changed.example, changed.produced, changed.validated),
      /confined_candidate_pipeline_invalid/,
    );
  }
});

test('Node mutation/reopen output requires unchanged limits, clean lifecycle and exact manifest', () => {
  const bundle = { manifestSha256: hash };
  const observation = {
    profileId: 'linux-docx-node-wasm-v1',
    scopeMemoryMax: 1_610_612_736,
    jobMemoryMax: 1_073_741_824,
    scopeTasksMax: 96,
    jobTasksMax: 64,
    cpuMax: '100000 100000',
    memorySwapMax: 0,
    wallSeconds: 20,
    cpuUsageUsec: 1,
    started: true,
    empty: true,
    reaped: true,
    scopeStopped: true,
    manifestSha256: hash,
    probeStarted: false,
    candidateStarted: false,
    exitCode: 0,
    signal: null,
    timedOut: false,
    outputLimit: false,
  };
  const result = { resourceObservation: observation, inheritedDescriptorReceipts: [] };
  assert.doesNotThrow(() => verifyNodeCompletion(result, bundle));
  assert.throws(() => verifyNodeCompletion(result, bundle, 'candidate'));
  assert.doesNotThrow(() =>
    verifyNodeCompletion(
      { ...result, resourceObservation: { ...observation, candidateStarted: true } },
      bundle,
      'candidate',
    ),
  );
  for (const change of [
    { empty: false },
    { reaped: false },
    { scopeStopped: false },
    { manifestSha256: '2'.repeat(64) },
    { timedOut: true },
    { outputLimit: true },
    { exitCode: 1 },
    { jobTasksMax: 128 },
  ]) {
    assert.throws(() =>
      verifyNodeCompletion(
        { ...result, resourceObservation: { ...observation, ...change } },
        bundle,
      ),
    );
  }
  assert.throws(() =>
    verifyNodeCompletion({ ...result, inheritedDescriptorReceipts: [{ descriptor: 31 }] }, bundle),
  );
});
