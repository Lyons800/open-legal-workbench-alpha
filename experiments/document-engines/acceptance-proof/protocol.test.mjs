import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertExpected,
  bindCase,
  canonicalSha,
  expectedText,
  measureFailure,
  sha256,
  verifyPrepared,
} from './protocol.mjs';

function fixture() {
  const bytes = Buffer.from('Unit binding material; never an engine proof');
  const extraction = {
    normalizedText: '\ufeff😀 Notice 30 days.\nUnchanged.',
    warnings: ['TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'],
    extractorId: 'open-legal-workbench-stdlib-text',
    extractorVersion: '1.0.0',
  };
  const originalVersionId = '11111111-1111-5111-8111-111111111111';
  const example = {
    id: 'unit-ordinary',
    fixtureId: 'unit',
    originalVersionId,
    extraction: {
      ...extraction,
      normalizedText: undefined,
      normalizedTextSha256: sha256(extraction.normalizedText),
      configurationSha256: sha256('configuration'),
    },
    selection: {
      startByte: Buffer.byteLength('\ufeff😀 Notice '),
      endByte: Buffer.byteLength('\ufeff😀 Notice 30'),
      selectedText: '30',
      selectedTextSha256: sha256('30'),
      recipe: { blockIndex: 0, startByte: 15, endByte: 17 },
    },
    replacement: '60',
    candidateExpectation: 'observe-validated-or-refused',
  };
  delete example.extraction.normalizedText;
  const original = {
    id: 'unit',
    originalVersionId,
    sha256: sha256(bytes),
    byteLength: bytes.length,
  };
  const profile = {
    configurationSha256: sha256('profile'),
    candidateManifestSha256: sha256('candidate'),
    readonlyManifestSha256: sha256('readonly'),
    validatorSourceSha256: sha256('validator'),
  };
  const context = {
    corpusSha256: sha256('corpus'),
    harnessSourceSha256: sha256('harness'),
    enforcementSourceSha256: sha256('enforcement'),
    engine: { sourceCommit: sha256('engine') },
  };
  return { example, fixture: original, originalBytes: bytes, extraction, profile, context };
}

function outputFor(input, profile) {
  const rawBytes = Buffer.from('Unit raw bytes'),
    finalBytes = Buffer.from('Unit final bytes');
  const cleanNode = (manifestSha256) => ({
    manifestSha256,
    empty: true,
    reaped: true,
    scopeStopped: true,
    exitCode: 0,
    signal: null,
    timedOut: false,
    outputLimit: false,
  });
  const cleanPython = () => ({
    profileId: 'linux-docx-python-candidate-v1',
    memoryAddressSpaceMax: 268435456,
    cpuSeconds: 3,
    wallMilliseconds: 5000,
    descriptorLimit: 32,
    started: true,
    completed: true,
    reaped: true,
    exitCode: 0,
    signal: null,
    timedOut: false,
    outputLimit: false,
  });
  const receipt = {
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
    sourceProjectionSha256: sha256('projection'),
    proof: {
      status: 'validated',
      sourceProjectionPayloadSha256: sha256('projection'),
      sourceSha256: input.originalSha256,
      sourceVersionId: input.originalVersionId,
      rawCandidateSha256: sha256(rawBytes),
      finalCandidateSha256: sha256(finalBytes),
      originalUnchanged: true,
      productCandidateCommitted: false,
      artifactApproved: false,
      privateHandlesRetained: false,
      wordCompatibilityVerified: false,
      finalValidation: {
        status: 'passed',
        validator: 'literal-touched-leaf-space-preserve-v2',
        inputSha256: input.originalSha256,
        outputSha256: sha256(finalBytes),
        wordCompatibilityVerified: false,
        replacementSha256: input.replacementSha256,
        intraTargetFormattingVerified: true,
      },
      validatorIdentity: { sourceSha256: profile.validatorSourceSha256 },
      finalProjection: {
        inputSha256: sha256(finalBytes),
        inputVersionId: '22222222-2222-5222-8222-222222222222',
        originalAnchorIdsReused: false,
      },
      rebound: {
        inputSha256: sha256(finalBytes),
        inputVersionId: '22222222-2222-5222-8222-222222222222',
        candidateProduced: false,
        saveAttempted: false,
        versionBefore: 0,
        versionAfter: 0,
        resolvedBindings: 1,
      },
      confinement: {
        mutation: cleanNode(profile.candidateManifestSha256),
        validation: cleanPython(),
        reopen: cleanNode(profile.readonlyManifestSha256),
      },
      sourcePreparation: cleanPython(),
    },
  };
  return { rawBytes, finalBytes, receipt };
}

test('case identities bind exact source, selected UTF-8, proposal, engine and staged profile deterministically', () => {
  const material = fixture();
  const first = bindCase(material),
    second = bindCase(material);
  assert.deepEqual(first.binding, second.binding);
  assert.equal(first.input.requestSha256, canonicalSha(first.input.manifest));
  assert.equal(
    first.binding.source.expectedTextSha256,
    sha256('\ufeff😀 Notice 60 days.\nUnchanged.'),
  );
  assert.equal(Object.hasOwn(first.binding.source.selection, 'selectedText'), false);
  for (const change of [
    (value) => {
      value.example.replacement = '90';
    },
    (value) => {
      value.context.engine.sourceCommit = sha256('new engine');
    },
    (value) => {
      value.profile.configurationSha256 = sha256('new profile');
    },
    (value) => {
      value.example.selection.recipe.blockIndex = 1;
    },
  ]) {
    const changed = fixture();
    change(changed);
    assert.notEqual(bindCase(changed).input.operationId, first.input.operationId);
  }
  material.originalBytes[0] ^= 1;
  assert.equal(sha256(first.input.originalBytes), first.input.originalSha256);
});

test('selection verification refuses scalar splits, stale originals/extraction/quotes and out of range bytes', () => {
  const material = fixture();
  for (const change of [
    (value) => {
      value.example.selection.startByte = 4;
    },
    (value) => {
      value.example.selection.endByte = 99999;
    },
    (value) => {
      value.example.selection.selectedText = '60';
    },
    (value) => {
      value.extraction.normalizedText += ' drift';
    },
    (value) => {
      value.originalBytes[0] ^= 1;
    },
  ]) {
    const changed = fixture();
    change(changed);
    assert.throws(() => bindCase(changed));
  }
  assert.equal(
    expectedText(material.extraction.normalizedText, material.example.selection, '📄'),
    '\ufeff😀 Notice 📄 days.\nUnchanged.',
  );
});

test('returned bytes, profile, exact lineage, independent validator and clean fresh reopen must all bind', () => {
  const material = fixture(),
    { input } = bindCase(material);
  const valid = outputFor(input, material.profile);
  assert.equal(
    verifyPrepared(input, valid, material.profile).finalSha256,
    sha256(valid.finalBytes),
  );
  for (const change of [
    (value) => {
      value.finalBytes[0] ^= 1;
    },
    (value) => {
      value.receipt.proposalVersionId = 'stale';
    },
    (value) => {
      value.receipt.profileConfigurationSha256 = sha256('other');
    },
    (value) => {
      value.receipt.proof.artifactApproved = true;
    },
    (value) => {
      value.receipt.proof.wordCompatibilityVerified = true;
    },
    (value) => {
      value.receipt.proof.finalValidation.validator = 'weaker';
    },
    (value) => {
      value.receipt.proof.rebound.inputSha256 = sha256('substituted');
    },
    (value) => {
      value.receipt.proof.confinement.reopen.scopeStopped = false;
    },
    (value) => {
      value.receipt.proof.sourcePreparation.completed = false;
    },
  ]) {
    const changed = outputFor(input, material.profile);
    change(changed);
    assert.throws(() => verifyPrepared(input, changed, material.profile));
  }
});

test('observed refusals preserve unknown production while host, protocol and integrity errors are fatal', () => {
  const prepared = outputFor(bindCase(fixture()).input, fixture().profile);
  const refused = measureFailure({
    name: 'CandidateValidationError',
    reason: 'source_binding_refused',
    confinement: prepared.receipt.proof.sourcePreparation,
  });
  assert.equal(refused.finalCandidateAccepted, false);
  assert.equal(refused.candidateBytesProduced, null);
  for (const error of [
    new Error('adapter unavailable'),
    { name: 'ConfinedRuntimeError' },
    ...['unavailable', 'invalid_response', 'stale_projection', 'aborted'].map((reason) => ({
      name: 'CandidateValidationError',
      reason,
    })),
  ])
    assert.throws(() => measureFailure(error));
  assertExpected(
    { id: 'observed', candidateExpectation: 'observe-validated-or-refused' },
    'refused',
  );
  assert.throws(() =>
    assertExpected({ id: 'baseline', candidateExpectation: 'required-prepared' }, 'refused'),
  );
  assert.throws(() =>
    assertExpected({ id: 'unsupported', candidateExpectation: 'required-refused' }, 'prepared'),
  );
  const unsupported = {
    id: 'unsupported',
    candidateExpectation: 'required-refused',
    bindingExpectation: { status: 'unsupported' },
  };
  assertExpected(unsupported, 'refused', refused);
  assert.throws(() =>
    assertExpected(unsupported, 'refused', {
      reason: 'intra_target_changed',
      sourcePreparation: refused.sourcePreparation,
    }),
  );
  assert.throws(() =>
    assertExpected(unsupported, 'refused', {
      reason: 'source_binding_refused',
      sourcePreparation: { ...refused.sourcePreparation, reaped: false },
    }),
  );
  assert.throws(() =>
    measureFailure({ name: 'CandidateValidationError', reason: 'source_binding_refused' }),
  );
});

test('a clean bounded mutation exit is recorded as unclassified failed-closed, never a source refusal', () => {
  const { profile } = fixture();
  const observed = {
    profileId: 'linux-docx-node-wasm-v1',
    manifestSha256: profile.candidateManifestSha256,
    scopeMemoryMax: 1610612736,
    scopeTasksMax: 96,
    jobMemoryMax: 1073741824,
    jobTasksMax: 64,
    cpuMax: '100000 100000',
    memorySwapMax: 0,
    wallSeconds: 20,
    started: true,
    candidateStarted: true,
    probeStarted: false,
    timedOut: false,
    outputLimit: false,
    empty: true,
    reaped: true,
    scopeStopped: true,
    exitCode: 1,
    signal: null,
    cpuUsageUsec: 1000,
    memoryEvents: { oom: 0, oom_kill: 0, max: 0 },
    pidsEvents: { max: 0 },
  };
  const error = { name: 'ConfinedRuntimeError', resourceObservation: observed };
  const result = measureFailure(error, profile);
  assert.equal(result.status, 'failed-closed');
  assert.equal(result.cause, 'unclassified');
  assert.equal(result.candidateBytesProduced, null);
  const reopened = measureFailure(
    {
      ...error,
      resourceObservation: {
        ...observed,
        manifestSha256: profile.readonlyManifestSha256,
        candidateStarted: false,
      },
    },
    profile,
  );
  assert.equal(reopened.status, 'failed-closed');
  assert.equal(reopened.stage, 'reopen');
  assert.equal(reopened.reason, 'confined_reopen_exit_1');
  assert.equal(reopened.finalCandidateAccepted, false);
  assert.throws(() =>
    measureFailure(
      {
        ...error,
        resourceObservation: {
          ...observed,
          manifestSha256: profile.readonlyManifestSha256,
          candidateStarted: true,
        },
      },
      profile,
    ),
  );
  assertExpected(
    { id: 'broad', candidateExpectation: 'observe-validated-or-refused' },
    result.status,
    result,
  );
  assert.throws(() =>
    assertExpected(
      { id: 'baseline', candidateExpectation: 'required-prepared' },
      result.status,
      result,
    ),
  );
  assert.throws(() =>
    assertExpected(
      { id: 'guard', candidateExpectation: 'required-refused' },
      result.status,
      result,
    ),
  );
  for (const change of [
    { exitCode: 0 },
    { signal: 9 },
    { timedOut: true },
    { empty: false },
    { candidateStarted: false },
    { manifestSha256: sha256('other bundle') },
    { memoryEvents: { oom: 1, oom_kill: 0 } },
    { jobMemoryMax: 2_147_483_648 },
  ])
    assert.throws(() =>
      measureFailure({ ...error, resourceObservation: { ...observed, ...change } }, profile),
    );
});

test('only reviewed semantic preservation refusals are ordinary outcomes; resource, framing and source-integrity reasons stay fatal', () => {
  for (const reason of [
    'declaration_profile_unsupported',
    'part_inventory_changed',
    'namespace_declarations_changed',
    'xml_document_metadata_changed',
    'candidate_text_mismatch',
    'outside_target_changed',
    'intra_target_changed',
  ]) {
    const result = measureFailure({ name: 'CandidateValidationError', reason });
    assert.equal(result.status, 'refused');
    assert.equal(result.reason, reason);
    assert.equal(result.finalCandidateAccepted, false);
  }
  for (const reason of [
    'input_limit',
    'output_limit',
    'candidate_limit',
    'block_text_limit',
    'archive_limit',
    'xml_complexity_limit',
    'invalid_request',
    'invalid_response',
    'invalid_range',
    'invalid_text',
    'invalid_locator',
    'invalid_version',
    'stale_binary',
    'stale_operation',
    'stale_projection',
    'stale_selection',
    'stale_extraction',
    'target_mismatch',
    'missing_part',
    'missing_target',
    'ambiguous_range',
    'unavailable',
    'aborted',
    'invalid_archive',
    'unsafe_archive',
    'invalid_xml',
    'unsafe_xml',
    'invalid_content_types',
    'missing_content_type',
    'invalid_relationships',
    'orphan_relationships',
    'external_main',
    'unsafe_relationship_target',
    'dangling_relationship',
    'ambiguous_main',
    'missing_main',
    'unsupported_main_type',
    'unsupported_target',
    'unsupported_source_whitespace',
    'protected_document_unsupported',
    'no_op_replacement',
    'future_unknown_reason',
  ])
    assert.throws(
      () => measureFailure({ name: 'CandidateValidationError', reason }),
      undefined,
      reason,
    );
});
