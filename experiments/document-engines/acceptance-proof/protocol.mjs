// Owned offline acceptance bindings. No product approval or native Word claim is inferred here.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const sorted = (value) =>
  Array.isArray(value)
    ? value.map(sorted)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, sorted(value[key])]),
        )
      : value;
export const canonicalJson = (value) => JSON.stringify(sorted(value));
export const canonicalSha = (value) => sha256(canonicalJson(value));
// Reviewed semantic results from source preparation, declaration restoration and the
// literal whole-package V2 validator. New reasons require an explicit classification.
const SEMANTIC_REFUSALS = new Set([
  'source_binding_refused',
  'declaration_profile_unsupported',
  'part_inventory_changed',
  'namespace_declarations_changed',
  'xml_document_metadata_changed',
  'candidate_text_mismatch',
  'outside_target_changed',
  'intra_target_changed',
]);
function cleanPython(observed) {
  assert.equal(observed?.profileId, 'linux-docx-python-candidate-v1');
  assert.equal(observed.memoryAddressSpaceMax, 268435456);
  assert.equal(observed.cpuSeconds, 3);
  assert.equal(observed.wallMilliseconds, 5000);
  assert.equal(observed.descriptorLimit, 32);
  assert.equal(observed.started, true);
  assert.equal(observed.completed, true);
  assert.equal(observed.reaped, true);
  assert.equal(observed.exitCode, 0);
  assert.equal(observed.signal, null);
  assert.equal(observed.timedOut, false);
  assert.equal(observed.outputLimit, false);
}
const uuid = (kind, material) => {
  const bytes = createHash('sha1')
    .update(`owned-docx-acceptance-v1:${kind}:${material}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export function expectedText(normalizedText, selection, replacement) {
  assert.equal(typeof normalizedText, 'string');
  assert.equal(normalizedText.isWellFormed(), true);
  const bytes = Buffer.from(normalizedText);
  const { startByte, endByte, selectedText, selectedTextSha256 } = selection;
  assert.ok(Number.isSafeInteger(startByte) && Number.isSafeInteger(endByte));
  assert.ok(0 <= startByte && startByte < endByte && endByte <= bytes.length);
  const decode = (part) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(part);
  decode(bytes.subarray(0, startByte));
  const selected = decode(bytes.subarray(startByte, endByte));
  decode(bytes.subarray(endByte));
  assert.equal(selected, selectedText);
  assert.equal(sha256(selected), selectedTextSha256);
  assert.ok(
    typeof replacement === 'string' && replacement.isWellFormed() && replacement.length > 0,
  );
  return decode(
    Buffer.concat([
      bytes.subarray(0, startByte),
      Buffer.from(replacement),
      bytes.subarray(endByte),
    ]),
  );
}

/** The complete owned case and actual staged engine/profile identity are frozen in the request. */
export function bindCase({ example, fixture, originalBytes, extraction, profile, context }) {
  assert.equal(sha256(originalBytes), fixture.sha256);
  assert.equal(originalBytes.length, fixture.byteLength);
  assert.equal(example.originalVersionId, fixture.originalVersionId);
  assert.equal(example.fixtureId, fixture.id);
  assert.equal(sha256(extraction.normalizedText), example.extraction.normalizedTextSha256);
  for (const key of ['warnings', 'extractorId', 'extractorVersion'])
    assert.deepEqual(extraction[key], example.extraction[key]);
  const text = expectedText(extraction.normalizedText, example.selection, example.replacement);
  const source = {
    fixtureId: fixture.id,
    originalVersionId: fixture.originalVersionId,
    originalSha256: fixture.sha256,
    originalByteLength: fixture.byteLength,
    extraction: example.extraction,
    selection: {
      startByte: example.selection.startByte,
      endByte: example.selection.endByte,
      selectedTextSha256: example.selection.selectedTextSha256,
      recipeSha256: canonicalSha(example.selection.recipe),
    },
    replacementSha256: sha256(example.replacement),
    expectedTextSha256: sha256(text),
  };
  const intent = {
    schemaVersion: 1,
    experiment: 'owned-docx-acceptance-v1',
    caseId: example.id,
    caseSha256: canonicalSha(example),
    corpusSha256: context.corpusSha256,
    harnessSourceSha256: context.harnessSourceSha256,
    enforcementSourceSha256: context.enforcementSourceSha256,
    source,
    profile: {
      configurationSha256: profile.configurationSha256,
      candidateManifestSha256: profile.candidateManifestSha256,
      readonlyManifestSha256: profile.readonlyManifestSha256,
      validatorSourceSha256: profile.validatorSourceSha256,
      engine: context.engine,
    },
  };
  const operationSha256 = canonicalSha(intent);
  const manifest = {
    ...intent,
    operationId: uuid('operation', operationSha256),
    proposalVersionId: uuid('proposal-version', operationSha256),
  };
  return {
    input: {
      manifest,
      requestSha256: canonicalSha(manifest),
      profileConfigurationSha256: profile.configurationSha256,
      operationId: manifest.operationId,
      proposalVersionId: manifest.proposalVersionId,
      originalBytes: new Uint8Array(originalBytes),
      originalVersionId: fixture.originalVersionId,
      originalSha256: fixture.sha256,
      normalizedText: extraction.normalizedText,
      extractionTextSha256: example.extraction.normalizedTextSha256,
      extractorId: extraction.extractorId,
      extractorVersion: extraction.extractorVersion,
      extractionConfigurationSha256: example.extraction.configurationSha256,
      warnings: [...extraction.warnings],
      startByte: example.selection.startByte,
      endByte: example.selection.endByte,
      selectedText: example.selection.selectedText,
      selectedTextSha256: example.selection.selectedTextSha256,
      replacement: example.replacement,
      replacementSha256: sha256(example.replacement),
    },
    binding: {
      caseId: example.id,
      caseSha256: intent.caseSha256,
      corpusSha256: context.corpusSha256,
      operationId: manifest.operationId,
      proposalVersionId: manifest.proposalVersionId,
      operationSha256,
      requestSha256: canonicalSha(manifest),
      source,
      profile: intent.profile,
    },
  };
}

/** Recheck returned bytes and lineage; a successful engine declaration alone is insufficient. */
export function verifyPrepared(input, output, profile) {
  const { rawBytes, finalBytes, receipt } = output;
  assert.ok(rawBytes instanceof Uint8Array && rawBytes.length > 0 && rawBytes.length <= 524288);
  assert.ok(
    finalBytes instanceof Uint8Array && finalBytes.length > 0 && finalBytes.length <= 524288,
  );
  for (const [key, value] of Object.entries({
    schemaVersion: 1,
    adapter: 'confined-literal-candidate-v1',
    requestSha256: input.requestSha256,
    profileConfigurationSha256: profile.configurationSha256,
    originalSha256: input.originalSha256,
    rawSha256: sha256(rawBytes),
    rawByteLength: rawBytes.length,
    finalSha256: sha256(finalBytes),
    finalByteLength: finalBytes.length,
    extractionTextSha256: input.extractionTextSha256,
    proposalVersionId: input.proposalVersionId,
    validatorSourceSha256: profile.validatorSourceSha256,
  }))
    assert.equal(receipt[key], value, `Receipt binding mismatch: ${key}`);
  const proof = receipt.proof;
  assert.equal(proof.status, 'validated');
  assert.equal(receipt.sourceProjectionSha256, proof.sourceProjectionPayloadSha256);
  assert.equal(proof.sourceSha256, input.originalSha256);
  assert.equal(proof.sourceVersionId, input.originalVersionId);
  assert.equal(proof.rawCandidateSha256, receipt.rawSha256);
  assert.equal(proof.finalCandidateSha256, receipt.finalSha256);
  assert.equal(proof.originalUnchanged, true);
  for (const name of [
    'productCandidateCommitted',
    'artifactApproved',
    'privateHandlesRetained',
    'wordCompatibilityVerified',
  ])
    assert.equal(proof[name], false);
  assert.equal(proof.finalValidation.status, 'passed');
  assert.equal(proof.finalValidation.validator, 'literal-touched-leaf-space-preserve-v2');
  assert.equal(proof.finalValidation.inputSha256, input.originalSha256);
  assert.equal(proof.finalValidation.outputSha256, receipt.finalSha256);
  assert.equal(proof.finalValidation.wordCompatibilityVerified, false);
  assert.equal(proof.finalValidation.replacementSha256, input.replacementSha256);
  assert.equal(proof.finalValidation.intraTargetFormattingVerified, true);
  assert.equal(proof.validatorIdentity.sourceSha256, profile.validatorSourceSha256);
  assert.equal(proof.finalProjection.inputSha256, receipt.finalSha256);
  assert.notEqual(proof.finalProjection.inputVersionId, input.originalVersionId);
  assert.equal(proof.finalProjection.originalAnchorIdsReused, false);
  assert.equal(proof.rebound.inputSha256, receipt.finalSha256);
  assert.equal(proof.rebound.inputVersionId, proof.finalProjection.inputVersionId);
  assert.equal(proof.rebound.candidateProduced, false);
  assert.equal(proof.rebound.saveAttempted, false);
  assert.equal(proof.rebound.versionBefore, 0);
  assert.equal(proof.rebound.versionAfter, 0);
  assert.ok(proof.rebound.resolvedBindings > 0);
  for (const [stage, manifestSha256] of [
    ['mutation', profile.candidateManifestSha256],
    ['reopen', profile.readonlyManifestSha256],
  ]) {
    const observed = proof.confinement[stage];
    assert.equal(observed.manifestSha256, manifestSha256);
    assert.equal(observed.empty, true);
    assert.equal(observed.reaped, true);
    assert.equal(observed.scopeStopped, true);
    assert.equal(observed.exitCode, 0);
    assert.equal(observed.signal, null);
    assert.equal(observed.timedOut, false);
    assert.equal(observed.outputLimit, false);
  }
  for (const observed of [proof.sourcePreparation, proof.confinement.validation]) {
    cleanPython(observed);
  }
  return {
    rawSha256: receipt.rawSha256,
    rawByteLength: rawBytes.length,
    finalSha256: receipt.finalSha256,
    finalByteLength: finalBytes.length,
    receiptSha256: canonicalSha(receipt),
  };
}

/** Unexpected host, transport or integrity failures are fatal, never corpus refusals. */
export function measureFailure(error, profile) {
  if (error?.name === 'ConfinedRuntimeError') {
    const observed = error.resourceObservation;
    assert.equal(observed?.profileId, 'linux-docx-node-wasm-v1');
    const stage =
      observed.manifestSha256 === profile?.candidateManifestSha256 ? 'mutation' : 'reopen';
    assert.equal(
      observed.manifestSha256,
      stage === 'mutation' ? profile?.candidateManifestSha256 : profile?.readonlyManifestSha256,
    );
    assert.match(observed.manifestSha256, /^[a-f0-9]{64}$/);
    for (const [name, expected] of Object.entries({
      scopeMemoryMax: 1610612736,
      scopeTasksMax: 96,
      jobMemoryMax: 1073741824,
      jobTasksMax: 64,
      cpuMax: '100000 100000',
      memorySwapMax: 0,
      wallSeconds: 20,
      started: true,
      candidateStarted: stage === 'mutation',
      probeStarted: false,
      timedOut: false,
      outputLimit: false,
      empty: true,
      reaped: true,
      scopeStopped: true,
      exitCode: 1,
      signal: null,
    }))
      assert.equal(observed[name], expected, `Failed-closed mutation observation: ${name}`);
    assert.ok(Number.isSafeInteger(observed.cpuUsageUsec) && observed.cpuUsageUsec >= 0);
    assert.equal(observed.memoryEvents?.oom, 0);
    assert.equal(observed.memoryEvents?.oom_kill, 0);
    assert.ok(Object.values(observed.memoryEvents).every((value) => value === 0));
    assert.ok(
      observed.pidsEvents && Object.values(observed.pidsEvents).every((value) => value === 0),
    );
    return {
      status: 'failed-closed',
      reason: stage === 'mutation' ? 'confined_candidate_exit_1' : 'confined_reopen_exit_1',
      stage,
      cause: 'unclassified',
      resourceObservation: observed,
      candidateBytesProduced: null,
      finalCandidateAccepted: false,
    };
  }
  assert.equal(error?.name, 'CandidateValidationError', 'Unexpected adapter or host failure');
  assert.ok(
    typeof error.reason === 'string' && SEMANTIC_REFUSALS.has(error.reason),
    'Unclassified, protocol, resource or source-integrity failure',
  );
  if (error.reason === 'source_binding_refused') cleanPython(error.confinement);
  return {
    status: 'refused',
    reason: error.reason,
    sourcePreparation: error.reason === 'source_binding_refused' ? error.confinement : null,
    candidateBytesProduced: null,
    finalCandidateAccepted: false,
  };
}

export function assertExpected(example, status, refusal) {
  assert.ok(['prepared', 'refused', 'failed-closed'].includes(status));
  assert.ok(
    ['required-prepared', 'required-refused', 'observe-validated-or-refused'].includes(
      example.candidateExpectation,
    ),
  );
  if (example.candidateExpectation === 'required-prepared')
    assert.equal(status, 'prepared', example.id);
  if (example.candidateExpectation === 'required-refused')
    assert.equal(status, 'refused', example.id);
  if (example.bindingExpectation?.status === 'unsupported') {
    assert.equal(status, 'refused', example.id);
    assert.equal(
      refusal?.reason,
      'source_binding_refused',
      'Unsupported selection must stop before engine execution',
    );
    cleanPython(refusal.sourcePreparation);
  }
}
