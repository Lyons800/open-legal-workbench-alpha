// Fixed offline composition. Every parse/engine operation runs across its own confinement boundary.
import { runConfined } from '../confined-runtime-proof/linux.mjs';
import assert from 'node:assert/strict';
import {
  encodeProjectRequest,
  decodeProjectResponse,
} from '../confined-runtime-proof/protocol.mjs';
import {
  canonicalSha,
  sha256,
  encodeCandidateRequest,
  decodeCandidateResponse,
} from './protocol.mjs';
import { validateCandidate } from './validation.mjs';

function assertCleanObservation(observation) {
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

const refuse = () => {
  throw new Error('confined_candidate_pipeline_invalid');
};
const requireValue = (value) => {
  if (!value) refuse();
};
const digest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
/** Capture caller-owned bytes and metadata synchronously before any child or identity lookup. */
export function captureCandidateInvocation(example, bundles) {
  requireValue(
    example?.control?.bytes instanceof Uint8Array &&
      typeof example.id === 'string' &&
      /^[0-9a-z-]{1,122}$/.test(example.id),
  );
  const pair = (value) => {
    requireValue(
      typeof value?.bundleDirectory === 'string' &&
        value.bundleDirectory.startsWith('/') &&
        digest(value.manifestSha256),
    );
    // Engine/build descriptions are not execution authority. Retain only the two fixed inputs.
    return Object.freeze({
      bundleDirectory: value.bundleDirectory,
      manifestSha256: value.manifestSha256,
    });
  };
  try {
    const captured = globalThis.structuredClone(example);
    // structuredClone preserves SharedArrayBuffer backing stores; always take an owned byte copy.
    captured.control.bytes = new Uint8Array(captured.control.bytes);
    return {
      example: captured,
      candidateBundle: pair(bundles?.candidateBundle),
      readonlyBundle: pair(bundles?.readonlyBundle),
    };
  } catch {
    return refuse();
  }
}
export function validationOperation({ control, operation, edit }) {
  if (operation === 'save-only' && edit === null) return { operation: 'noop' };
  requireValue(operation === 'literal-edit' && edit);
  const anchors = control.projection.anchors.filter(
    (anchor) => anchor.anchorId === edit.sourceAnchorId,
  );
  requireValue(anchors.length === 1);
  return {
    operation: 'literal-edit-space-preserve',
    projection: control.projection,
    anchor: anchors[0],
    start: edit.range.start,
    end: edit.range.end,
    replacement: edit.replacement,
  };
}
export function verifyNodeCompletion(result, bundle, program = 'project') {
  assertCleanObservation(result.resourceObservation);
  const observed = result.resourceObservation;
  requireValue(
    observed.manifestSha256 === bundle.manifestSha256 &&
      observed.probeStarted === false &&
      ['project', 'candidate'].includes(program) &&
      observed.candidateStarted === (program === 'candidate') &&
      observed.exitCode === 0 &&
      observed.signal === null &&
      observed.timedOut === false &&
      observed.outputLimit === false,
  );
  requireValue(
    Array.isArray(result.inheritedDescriptorReceipts) &&
      result.inheritedDescriptorReceipts.length === 0,
  );
}
/** Rehash all bytes and inter-stage links; no returned engine declaration is preservation authority. */
export function verifyValidationLinks(example, produced, validated) {
  const { control } = example;
  const operation = validationOperation(example);
  requireValue(
    control.bytes instanceof Uint8Array && sha256(control.bytes) === control.fixture.sha256,
  );
  requireValue(
    produced.rawCandidateBytes instanceof Uint8Array &&
      produced.rawCandidateBytes.length > 0 &&
      produced.rawCandidateBytes.length <= 512 * 1024,
  );
  requireValue(
    digest(produced.requestSha256) &&
      produced.projectionPayloadSha256 === canonicalSha(control.projection),
  );
  const rawSha256 = sha256(produced.rawCandidateBytes);
  requireValue(
    produced.measurements?.candidateSha256 === rawSha256 &&
      produced.measurements.candidateByteLength === produced.rawCandidateBytes.length &&
      produced.measurements.inputSha256 === control.fixture.sha256 &&
      produced.measurements.inputUnchanged === true,
  );
  const final = validated.finalBytes;
  requireValue(final instanceof Uint8Array && final.length > 0 && final.length <= 512 * 1024);
  const finalSha256 = sha256(final);
  const binding = validated.binding;
  requireValue(
    binding?.originalSha256 === control.fixture.sha256 &&
      binding.rawCandidateSha256 === rawSha256 &&
      binding.finalCandidateSha256 === finalSha256 &&
      binding.originalByteLength === control.bytes.length &&
      binding.rawCandidateByteLength === produced.rawCandidateBytes.length &&
      binding.finalCandidateByteLength === final.length &&
      binding.operationSha256 === canonicalSha(operation) &&
      binding.sourceProjectionPayloadSha256 === canonicalSha(control.projection),
  );
  requireValue(
    JSON.stringify(validated.receiptOrder) ===
      JSON.stringify([
        'raw-validation',
        'declaration-label-transform',
        'final-byte-validation',
        'final-byte-projection',
      ]),
  );
  const transform = validated.transform;
  requireValue(
    transform?.adapter === 'utf8-declaration-label-restoration-v1' &&
      transform.status === 'derived' &&
      transform.originalSha256 === control.fixture.sha256 &&
      transform.rawCandidateSha256 === rawSha256 &&
      transform.derivedCandidateSha256 === finalSha256 &&
      transform.substantiveValidationPerformed === false,
  );
  requireValue(
    Array.isArray(transform.changedParts) &&
      transform.changedParts.length <= 256 &&
      new Set(transform.changedParts.map((part) => part.partUri)).size ===
        transform.changedParts.length &&
      transform.changedParts.every(
        (part) =>
          typeof part.partUri === 'string' &&
          part.partUri.startsWith('/') &&
          digest(part.rawPartSha256) &&
          digest(part.derivedPartSha256),
      ),
  );
  const validation = validated.finalValidation;
  requireValue(
    validation?.status === 'passed' &&
      validation.inputSha256 === control.fixture.sha256 &&
      validation.outputSha256 === finalSha256 &&
      validation.wordCompatibilityVerified === false &&
      validation.validator ===
        (example.operation === 'save-only'
          ? 'whole-package-noop-v1'
          : 'literal-touched-leaf-space-preserve-v2'),
  );
  if (example.operation === 'literal-edit') {
    const source = operation.anchor;
    const text = Buffer.from(source.text, 'utf8');
    const expected = Buffer.concat([
      text.subarray(0, operation.start),
      Buffer.from(operation.replacement, 'utf8'),
      text.subarray(operation.end),
    ]);
    requireValue(
      validation.targetPartUri === source.partUri &&
        validation.beforeNodeSha256 === source.nodeSha256 &&
        validation.startUtf8 === operation.start &&
        validation.endUtf8 === operation.end &&
        validation.replacementSha256 === sha256(operation.replacement) &&
        validation.afterTextSha256 === sha256(expected) &&
        validation.intraTargetFormattingVerified === true,
    );
  } else requireValue(validation.wholePackageCompared === true);
  const projection = validated.projection;
  requireValue(
    projection?.schemaVersion === 1 &&
      projection.inputSha256 === finalSha256 &&
      typeof projection.inputVersionId === 'string' &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(projection.inputVersionId) &&
      projection.inputVersionId !== control.projection.inputVersionId &&
      canonicalSha(projection.projection) === canonicalSha(control.projection.projection) &&
      projection.projectionSha256 === control.projection.projectionSha256 &&
      Array.isArray(projection.anchors) &&
      Array.isArray(projection.excluded),
  );
  const oldAnchors = new Set(control.projection.anchors.map((anchor) => anchor.anchorId));
  requireValue(
    projection.anchors.every((anchor) => !oldAnchors.has(anchor.anchorId)) &&
      new Set(projection.anchors.map((anchor) => anchor.anchorId)).size ===
        projection.anchors.length,
  );
  const observed = validated.confinement;
  requireValue(
    observed?.profileId === 'linux-docx-python-candidate-v1' &&
      observed.memoryAddressSpaceMax === 268435456 &&
      observed.cpuSeconds === 3 &&
      observed.wallMilliseconds === 5000 &&
      observed.descriptorLimit === 32 &&
      observed.started === true &&
      observed.completed === true &&
      observed.reaped === true &&
      observed.timedOut === false &&
      observed.outputLimit === false &&
      observed.exitCode === 0 &&
      observed.signal === null,
  );
  requireValue(
    validated.productCandidateCommitted === false &&
      digest(validated.requestSha256) &&
      validated.validatorIdentity?.profileId === observed.profileId &&
      digest(validated.validatorIdentity.sourceSha256),
  );
  return {
    rawSha256,
    finalSha256,
    operationSha256: canonicalSha(operation),
    finalProjectionPayloadSha256: canonicalSha(projection),
  };
}

export async function prepareCandidateBytes(input, bundles, { signal } = {}) {
  if (signal?.aborted) throw new Error('candidate_aborted');
  const { example, candidateBundle, readonlyBundle } = captureCandidateInvocation(input, bundles);
  const { control, operation, edit } = example;
  const sourceSha256 = sha256(control.bytes);
  const rawResult = await runConfined({
    bundleDirectory: candidateBundle.bundleDirectory,
    manifestSha256: candidateBundle.manifestSha256,
    input: encodeCandidateRequest(control, candidateBundle, operation, edit),
    program: 'candidate',
    signal,
  });
  verifyNodeCompletion(rawResult, candidateBundle, 'candidate');
  const produced = decodeCandidateResponse(
    rawResult.stdout,
    control,
    candidateBundle,
    operation,
    edit,
  );
  const validated = await validateCandidate({
    signal,
    originalBytes: control.bytes,
    rawCandidateBytes: produced.rawCandidateBytes,
    operation: validationOperation(example),
    originalVersionId: control.projection.inputVersionId,
    originalProjection: control.projection,
    sourceProjectionPayloadSha256: canonicalSha(control.projection),
  });
  const links = verifyValidationLinks(example, produced, validated);
  const finalControl = {
    fixture: { id: `${example.id}-final`, sha256: links.finalSha256 },
    bytes: validated.finalBytes,
    projection: validated.projection,
  };
  const reopened = await runConfined({
    bundleDirectory: readonlyBundle.bundleDirectory,
    manifestSha256: readonlyBundle.manifestSha256,
    input: encodeProjectRequest(finalControl, readonlyBundle),
    program: 'project',
    signal,
  });
  verifyNodeCompletion(reopened, readonlyBundle);
  const rebound = decodeProjectResponse(reopened.stdout, finalControl, readonlyBundle);
  requireValue(
    sha256(control.bytes) === sourceSha256 &&
      sourceSha256 === control.fixture.sha256 &&
      sha256(produced.rawCandidateBytes) === links.rawSha256 &&
      sha256(validated.finalBytes) === links.finalSha256,
  );
  return {
    rawBytes: new Uint8Array(produced.rawCandidateBytes),
    finalBytes: new Uint8Array(validated.finalBytes),
    receipt: {
      id: example.id,
      fixture: control.fixture.id,
      operation,
      requestSha256: produced.requestSha256,
      sourceProjectionPayloadSha256: produced.projectionPayloadSha256,
      sourceVersionId: control.projection.inputVersionId,
      sourceSha256,
      targetNodeSha256: edit
        ? control.projection.anchors.find((anchor) => anchor.anchorId === edit.sourceAnchorId)
            .nodeSha256
        : null,
      rawCandidateSha256: links.rawSha256,
      rawCandidateByteLength: produced.rawCandidateBytes.length,
      finalCandidateSha256: links.finalSha256,
      finalCandidateByteLength: validated.finalBytes.length,
      validationRequestSha256: validated.requestSha256,
      operationSha256: links.operationSha256,
      rawValidation: validated.rawValidation,
      transform: validated.transform,
      exactAttributeValidation: validated.exactAttributeValidation,
      finalValidation: validated.finalValidation,
      finalProjection: {
        inputVersionId: validated.projection.inputVersionId,
        inputSha256: validated.projection.inputSha256,
        projectionSha256: validated.projection.projectionSha256,
        payloadSha256: links.finalProjectionPayloadSha256,
        anchorCount: validated.projection.anchors.length,
        excludedCount: validated.projection.excluded.length,
        originalAnchorIdsReused: false,
      },
      rebound: {
        inputVersionId: rebound.inputVersionId,
        inputSha256: rebound.inputSha256,
        resolvedBindings: rebound.resolvedBindings,
        sourceOutOfProfileCount: rebound.sourceOutOfProfile.length,
        versionBefore: rebound.versionBefore,
        versionAfter: rebound.versionAfter,
        sameSessionInfoCrosscheck: rebound.sameSessionInfoCrosscheck,
        candidateProduced: rebound.candidateProduced,
        saveAttempted: rebound.saveAttempted,
      },
      confinement: {
        mutation: rawResult.resourceObservation,
        validation: validated.confinement,
        reopen: reopened.resourceObservation,
      },
      validatorIdentity: validated.validatorIdentity,
      originalUnchanged: true,
      candidateProduced: true,
      productCandidateCommitted: false,
      artifactApproved: false,
      privateHandlesRetained: false,
      wordCompatibilityVerified: false,
    },
  };
}

export async function prepareCandidate(input, bundles, options) {
  return (await prepareCandidateBytes(input, bundles, options)).receipt;
}
