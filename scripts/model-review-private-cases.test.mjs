import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ROOT,
  MAX_JSON_BYTES,
  canonical,
  sha,
  syntheticEnvelope,
  syntheticProfile,
  explicitProfile,
  implementationBinding,
  validateAssessment,
  validateFixture,
} from '../experiments/model-review/harness.mjs';
import {
  validatePrivateCaseInput,
  ingestPrivateCase,
  validatePrivateCase,
  preparePrivateCase,
  validatePrivateCaseInventory,
  recordPrivateObservation,
} from '../experiments/model-review/private-cases.mjs';
import {
  sealReferencePlan,
  validateSealedPlan,
} from '../experiments/model-review/review-reference.mjs';
import {
  prepareReview,
  createReviewTemplate,
  collectReviews,
  validatePacket,
} from '../experiments/model-review/review-collection.mjs';
import { scoreCollection } from '../experiments/model-review/review-scorecard.mjs';

const AT = '2026-10-27T12:00:00.000Z';
const PRIVATE = 'PRIVATE_SYNTHETIC_MARKER_NOT_CLIENT_DATA';
const QUOTE = 'Cafe\u0301 notice: 14 days.';
const clone = (value) => JSON.parse(JSON.stringify(value));
const implementationContent = {
  nodeVersion: process.version,
  files: [{ path: 'fabricated-private-test.mjs', sha256: 'a'.repeat(64) }],
};
const implementation = {
  ...implementationContent,
  sha256: sha(canonical(implementationContent)),
};

function caseInput() {
  return {
    schemaVersion: 1,
    kind: 'private-review-case-input',
    id: 'private-synthetic-case',
    version: 'v1',
    title: PRIVATE,
    jurisdiction: 'ireland',
    provenance: {
      kind: 'owned-synthetic',
      authorityReference: PRIVATE,
      preparedBy: PRIVATE,
      offlineUseAttested: true,
    },
    classification: {
      role: 'release-evaluation',
      familyId: 'private-synthetic-family',
      priorExposure: 'not-exposed-attested',
      exposureNotes: PRIVATE,
    },
    sources: [
      { id: 'contract', normalizedText: `\uFEFF🎾 ${QUOTE}\r\n${PRIVATE}`, extractionWarnings: [] },
      {
        id: 'amendment',
        normalizedText: 'Fictional amendment keeps 14 days.',
        extractionWarnings: [PRIVATE],
      },
    ],
    criteria: [{ id: 'notice', text: `Literal fictional notice check. ${PRIVATE}` }],
    playbookText: `Fictional instruction: inspect literal notice wording. ${PRIVATE}`,
  };
}

function ingest(value = caseInput(), bytes = JSON.stringify(value)) {
  return ingestPrivateCase(value, { sha256: sha(bytes), byteLength: Buffer.byteLength(bytes) });
}

function evidence(input = caseInput()) {
  const source = input.sources[0].normalizedText;
  const startByte = Buffer.byteLength(source.slice(0, source.indexOf(QUOTE)));
  return [
    {
      sourceId: 'contract',
      startByte,
      endByte: startByte + Buffer.byteLength(QUOTE),
      quote: QUOTE,
    },
  ];
}

function receipt(prepared, boundImplementation = implementation) {
  const segment = prepared.plan.context.segments.find((item) => item.text.includes(QUOTE));
  assert.ok(segment, 'the fabricated quote must be in the exact prepared context');
  const output = {
    schemaVersion: 1,
    assessments: [
      {
        criterionId: 'notice',
        outcome: 'evidenced-issue',
        explanation: `Fabricated private assessment. ${PRIVATE}`,
        limitations: ['Synthetic test only; no legal conclusion.'],
        suggestion: null,
        citations: [{ segmentId: segment.id, quote: QUOTE }],
      },
    ],
  };
  return {
    schemaVersion: 2,
    binding: clone(prepared.binding),
    implementationSha256: boundImplementation.sha256,
    permission: {
      reference: PRIVATE,
      approvedFor: 'private-offline-receipt-import',
      privateCaseSha256: prepared.binding.privateCaseSha256,
      spendLimitMicros: 100,
      currency: 'EUR',
    },
    observed: { recordedAt: AT, latencyMs: null, costMicros: null, currency: 'EUR' },
    receipt: {
      base64: Buffer.from(JSON.stringify(syntheticEnvelope(output))).toString('base64'),
      httpStatus: 200,
      providerRequestId: null,
    },
  };
}

function referenceInput(artifact) {
  return {
    schemaVersion: 2,
    evaluationId: 'private-evaluation',
    objective: PRIVATE,
    rubric: {
      version: 'private-v1',
      issueCoverage: PRIVATE,
      unsupportedConclusions: PRIVATE,
      propositionSupport: PRIVATE,
      correctionTime: PRIVATE,
      completionDefinition: PRIVATE,
    },
    reviewers: ['reviewer-a', 'reviewer-b', 'adjudicator-c'].map((id) => ({
      id,
      name: PRIVATE,
      qualifications: PRIVATE,
      qualifiedForContractReview: true,
      jurisdictions: ['ireland'],
      conflicts: { declared: false, details: PRIVATE },
    })),
    references: [
      {
        caseId: 'private-case',
        privateCaseSha256: artifact.sha256,
        version: 'v1',
        author: PRIVATE,
        reviewAttestations: ['reviewer-a', 'reviewer-b'].map((reviewerId) => ({
          reviewerId,
          approved: true,
          notes: PRIVATE,
        })),
        issues: [
          {
            id: 'notice-issue',
            criterionId: 'notice',
            applicability: 'applicable',
            materiality: 'material',
            description: PRIVATE,
            evidence: evidence(artifact.input),
            exceptions: [],
            acceptableInterpretations: [PRIVATE],
          },
        ],
      },
    ],
    schedule: [
      {
        id: 'private-completed',
        caseId: 'private-case',
        comparatorId: 'fabricated-model',
        reviewerIds: ['reviewer-a', 'reviewer-b'],
        adjudicatorId: 'adjudicator-c',
      },
    ],
  };
}

function ratedSheet(packet, reviewerId) {
  const sheet = createReviewTemplate(packet, reviewerId);
  for (const item of sheet.cases) {
    Object.assign(item.review, {
      status: 'rated',
      independenceAttested: true,
      priorInvolvement: false,
      wholeOutputReviewed: true,
      referenceAccepted: true,
      propositionInventoryComplete: true,
      falsePositiveIssues: 0,
      incorrectConfidentNonissues: 0,
      notes: PRIVATE,
    });
    for (const rating of item.review.issues)
      Object.assign(rating, { label: 'covered', reason: PRIVATE, evidence: evidence() });
    for (const rating of [...item.review.conclusions, ...item.review.propositions])
      Object.assign(rating, { label: 'supported', reason: PRIVATE, evidence: evidence() });
  }
  return sheet;
}

function scenario() {
  const artifact = ingest();
  const input = referenceInput(artifact);
  const inventory = [{ caseId: 'private-case', artifact }];
  const prepared = preparePrivateCase(artifact, undefined, validatePrivateCaseInventory(inventory));
  const preparedByCase = { 'private-case': prepared };
  const plan = sealReferencePlan(input, preparedByCase, implementation);
  const observations = [
    {
      scheduleId: 'private-completed',
      observation: receipt(prepared),
      propositions: [
        {
          id: 'private-proposition',
          criterionId: 'notice',
          text: 'Fabricated private assessment.',
        },
      ],
    },
  ];
  const packet = prepareReview(plan, observations, preparedByCase, implementation);
  return { artifact, input, prepared, preparedByCase, plan, observations, packet };
}

function reseal(value) {
  const { sha256: previous, ...content } = value;
  void previous;
  return { ...content, sha256: sha(canonical(content)) };
}

test('private normalized-text ingestion binds raw input bytes and preserves scope without becoming a public fixture', () => {
  const input = caseInput();
  assert.deepEqual(validatePrivateCaseInput(input), input);
  const compact = ingest(input);
  const pretty = ingest(input, `${JSON.stringify(input, null, 2)}\n`);
  assert.deepEqual(compact.input, input);
  assert.equal(compact.kind, 'private-review-case');
  assert.equal(compact.inputSha256, sha(JSON.stringify(input)));
  assert.equal(compact.inputByteLength, Buffer.byteLength(JSON.stringify(input)));
  assert.notEqual(compact.sha256, pretty.sha256);
  assert.equal(validatePrivateCase(compact), compact);
  assert.throws(() => validateFixture(input));
  const permissioned = caseInput();
  permissioned.provenance.kind = 'permissioned-private';
  assert.doesNotThrow(() => ingest(permissioned));
  for (const source of compact.input.sources)
    assert.equal(Object.hasOwn(source, 'originalDocumentSha256'), false);
  assert.ok(compact.importSemantics, 'normalized-text-only import semantics must be explicit');
});

test('private schema rejects ambiguous provenance, unknown keys, malformed Unicode and unsupported release exposure', () => {
  for (const mutate of [
    (value) => {
      value.extra = PRIVATE;
    },
    (value) => {
      value.provenance.offlineUseAttested = false;
    },
    (value) => {
      value.provenance.kind = 'public-license-inferred';
    },
    (value) => {
      value.provenance.authorityReference = '';
    },
    (value) => {
      value.classification.priorExposure = 'unknown';
    },
    (value) => {
      value.classification.priorExposure = 'known-exposure';
    },
    (value) => {
      value.sources[0].normalizedText = '\ud800';
    },
    (value) => {
      value.sources[0].extractionWarnings = ['\ud800'];
    },
    (value) => {
      value.sources.push(clone(value.sources[0]));
    },
    (value) => {
      value.sources[0].id = 'other';
    },
    (value) => {
      value.sources[0].normalizedText = 'x'.repeat(131073);
    },
    (value) => {
      value.criteria.push(clone(value.criteria[0]));
    },
    (value) => {
      value.criteria = [];
    },
    (value) => {
      value.jurisdiction = 'unspecified';
    },
  ]) {
    const value = caseInput();
    mutate(value);
    assert.throws(() => ingest(value));
  }
  const development = caseInput();
  Object.assign(development.classification, { role: 'development', priorExposure: 'unknown' });
  assert.doesNotThrow(() => ingest(development));
  for (const metadata of [
    { sha256: 'not-a-digest', byteLength: 1 },
    { sha256: 'a'.repeat(64), byteLength: 0 },
    { sha256: 'a'.repeat(64), byteLength: MAX_JSON_BYTES + 1 },
  ])
    assert.throws(() => ingestPrivateCase(caseInput(), metadata));
});

test('private evidence preserves BOM, combining marks and half-open UTF-8 anchors through production receipt validation', () => {
  const artifact = ingest();
  const prepared = preparePrivateCase(artifact);
  const observed = receipt(prepared);
  const decoded = validateAssessment(prepared, Buffer.from(observed.receipt.base64, 'base64'));
  const span = decoded.spans[0];
  const expected = evidence()[0];
  assert.equal(span.startByte, expected.startByte);
  assert.equal(span.endByte, expected.endByte);
  assert.equal(span.quote, QUOTE);
  assert.notEqual(expected.startByte, artifact.input.sources[0].normalizedText.indexOf(QUOTE));
  assert.equal(
    prepared.binding.sources[0].utf8Sha256,
    sha(artifact.input.sources[0].normalizedText),
  );
  assert.equal(prepared.binding.caseKind, 'private-normalized-text');
  assert.equal(prepared.binding.privateCaseSha256, artifact.sha256);
  const envelope = JSON.parse(Buffer.from(observed.receipt.base64, 'base64').toString());
  const output = JSON.parse(envelope.output[0].content[0].text);
  output.assessments[0].citations[0].quote = 'Café notice: 14 days.';
  envelope.output[0].content[0].text = JSON.stringify(output);
  assert.throws(
    () => validateAssessment(prepared, Buffer.from(JSON.stringify(envelope))),
    /INVALID_EVIDENCE/,
  );
});

test('every private provenance, classification, source, criterion and playbook change invalidates an old receipt binding', () => {
  const artifact = ingest();
  const prepared = preparePrivateCase(artifact);
  const original = receipt(prepared);
  for (const mutate of [
    (value) => {
      value.version = 'v2';
    },
    (value) => {
      value.provenance.authorityReference += ' revised';
    },
    (value) => {
      value.provenance.preparedBy += ' revised';
    },
    (value) => {
      value.classification.familyId = 'another-family';
    },
    (value) => {
      value.sources[0].normalizedText += ' revised';
    },
    (value) => {
      value.sources[1].normalizedText += ' revised amendment';
    },
    (value) => {
      value.sources[0].extractionWarnings.push('revised warning');
    },
    (value) => {
      value.criteria[0].text += ' revised';
    },
    (value) => {
      value.playbookText += ' revised';
    },
  ]) {
    const changed = caseInput();
    mutate(changed);
    const changedArtifact = ingest(changed);
    const next = preparePrivateCase(changedArtifact);
    assert.notEqual(next.binding.privateCaseSha256, prepared.binding.privateCaseSha256);
    assert.throws(() => recordPrivateObservation(next, original, implementation));
  }
  const changedReceipt = clone(original);
  changedReceipt.permission.privateCaseSha256 = 'b'.repeat(64);
  assert.throws(() => recordPrivateObservation(prepared, changedReceipt, implementation));
  const publicPermission = clone(original);
  publicPermission.permission.approvedFor = 'synthetic-public-fixtures';
  assert.throws(() => recordPrivateObservation(prepared, publicPermission, implementation));
  const { configurationSha256, ...profile } = syntheticProfile();
  void configurationSha256;
  profile.model = 'another-fabricated-model';
  const reprofiled = preparePrivateCase(
    artifact,
    explicitProfile({ schemaVersion: 1, profiles: [profile] }),
  );
  assert.notEqual(reprofiled.binding.requestSha256, prepared.binding.requestSha256);
  assert.throws(() => recordPrivateObservation(reprofiled, original, implementation));
  const tampered = clone(artifact);
  tampered.input.sources[0].normalizedText += ' illicit change';
  assert.throws(() => validatePrivateCase(tampered));
});

test('private inventory binds exact case aliases and rejects known family or exact source reuse across evaluation roles', () => {
  const artifact = ingest();
  const single = [{ caseId: 'private-case', artifact }];
  const digest = validatePrivateCaseInventory(single);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(validatePrivateCaseInventory(clone(single)), digest);
  assert.notEqual(validatePrivateCaseInventory([{ caseId: 'renamed-case', artifact }]), digest);
  assert.throws(() =>
    validatePrivateCaseInventory([
      { caseId: 'private-case', artifact },
      { caseId: 'second-alias', artifact },
    ]),
  );
  const whitespaceAlias = ingest(caseInput(), `${JSON.stringify(caseInput(), null, 2)}\n`);
  assert.notEqual(whitespaceAlias.sha256, artifact.sha256);
  assert.throws(() =>
    validatePrivateCaseInventory([
      ...single,
      { caseId: 'whitespace-alias', artifact: whitespaceAlias },
    ]),
  );
  for (const sameFamily of [true, false]) {
    const development = caseInput();
    development.id = 'development-case';
    Object.assign(development.classification, {
      role: 'development',
      priorExposure: 'known-exposure',
      familyId: sameFamily ? artifact.input.classification.familyId : 'different-family',
    });
    if (sameFamily) development.sources[0].normalizedText += ' alternate family version';
    assert.throws(() =>
      validatePrivateCaseInventory([
        ...single,
        { caseId: 'development-case', artifact: ingest(development) },
      ]),
    );
  }
  const changedInventory = preparePrivateCase(artifact, undefined, 'b'.repeat(64));
  assert.notEqual(
    changedInventory.binding.corpusManifestSha256,
    preparePrivateCase(artifact).binding.corpusManifestSha256,
  );
});

test('private references, historical snapshots and receipts reject cross-case or changed context reuse', () => {
  const state = scenario();
  const changed = clone(state.input);
  changed.references[0].privateCaseSha256 = 'c'.repeat(64);
  assert.throws(() => sealReferencePlan(changed, state.preparedByCase, implementation));
  const stale = clone(state.prepared);
  stale.plan.context.segments[0].text += ' altered';
  assert.throws(() => sealReferencePlan(state.input, { 'private-case': stale }, implementation));
  const changedPacketInput = clone(state.observations);
  changedPacketInput[0].observation.binding.requestSha256 = 'c'.repeat(64);
  assert.throws(() =>
    prepareReview(state.plan, changedPacketInput, state.preparedByCase, implementation),
  );
  const tampered = clone(state.plan);
  tampered.cases[0].context.segments[0].text += ' altered';
  assert.throws(() => validateSealedPlan(reseal(tampered)));
  assert.equal(validatePacket(state.packet), state.packet);
  const changedReference = clone(state.input);
  changedReference.references[0].issues[0].description += ' revised';
  const newPlan = sealReferencePlan(changedReference, state.preparedByCase, implementation);
  assert.notEqual(newPlan.sha256, state.plan.sha256);
  const newPacket = prepareReview(
    newPlan,
    state.observations,
    state.preparedByCase,
    implementation,
  );
  assert.throws(() => collectReviews(newPacket, [ratedSheet(state.packet, 'reviewer-a')]));

  // Rehashing an envelope cannot make an old segment represent changed source bytes.
  // The new source, artifact, manifest and case binding remain internally consistent;
  // only the old, truncated context is substituted and rebound into the request.
  const revisedInput = caseInput();
  revisedInput.sources[0].normalizedText += ' Additional private source bytes.';
  const revisedArtifact = ingest(revisedInput);
  const revisedPrepared = preparePrivateCase(
    revisedArtifact,
    undefined,
    validatePrivateCaseInventory([{ caseId: 'private-case', artifact: revisedArtifact }]),
  );
  const staleContextPlan = sealReferencePlan(
    referenceInput(revisedArtifact),
    { 'private-case': revisedPrepared },
    implementation,
  );
  const snapshot = staleContextPlan.cases[0];
  const oldSegment = state.plan.cases[0].context.segments[0];
  Object.assign(snapshot.context.segments[0], {
    text: oldSegment.text,
    endByte: oldSegment.endByte,
    textSha256: oldSegment.textSha256,
  });
  const { contextSha256: previousContext, ...contextContent } = snapshot.context;
  void previousContext;
  snapshot.context.contextSha256 = sha(JSON.stringify(contextContent));
  snapshot.binding.contextSha256 = snapshot.context.contextSha256;
  const request = JSON.parse(snapshot.requestBody);
  const supplied = JSON.parse(request.input[0].content[0].text);
  supplied.context = snapshot.context;
  request.input[0].content[0].text = JSON.stringify(supplied);
  snapshot.requestBody = JSON.stringify(request);
  snapshot.binding.requestSha256 = sha(snapshot.requestBody);
  assert.throws(() => validateSealedPlan(reseal(staleContextPlan)));
});

test('private paired collection yields descriptive aggregate-only scores and retains missing output denominators', () => {
  const state = scenario();
  const collection = collectReviews(state.packet, [
    ratedSheet(state.packet, 'reviewer-a'),
    ratedSheet(state.packet, 'reviewer-b'),
  ]);
  const score = scoreCollection(collection);
  assert.equal(score.population.finalRated, 1);
  assert.equal(score.legalQuality, 'not-assessed');
  assert.equal(score.qualifiedAcceptance, 'not-assessed');
  assert.equal(score.realAccount, 'not-verified');
  for (const secret of [
    PRIVATE,
    QUOTE,
    state.artifact.input.title,
    state.artifact.input.provenance.authorityReference,
  ])
    assert.equal(JSON.stringify(score).includes(secret), false);
  assert.notEqual(score.fixtureUse, 'public-prompt-development-not-held-out');
  const missing = prepareReview(state.plan, [], state.preparedByCase, implementation);
  const missingScore = scoreCollection(collectReviews(missing));
  assert.equal(missingScore.population.scheduled, 1);
  assert.equal(missingScore.population.missing, 1);
  assert.equal(missingScore.population.finalRated, 0);
  const failedObservations = clone(state.observations);
  failedObservations[0].observation.receipt.httpStatus = 500;
  failedObservations[0].propositions = [];
  const failed = prepareReview(
    state.plan,
    failedObservations,
    state.preparedByCase,
    implementation,
  );
  const failedScore = scoreCollection(collectReviews(failed));
  assert.equal(failedScore.population.failed, 1);
  assert.equal(failedScore.population.finalRated, 0);
  assert.equal(failedScore.legalQuality, 'not-assessed');
});

test('private CLI ingestion, exact preparation and review collection roundtrip remain offline, immutable and private', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-private-cases-cli-'));
  const run = (script, ...args) =>
    spawnSync(process.execPath, [`experiments/model-review/${script}.mjs`, ...args], {
      cwd: ROOT,
      encoding: 'utf8',
    });
  const store = async (name, value) => {
    const path = join(directory, name);
    await writeFile(path, JSON.stringify(value), { mode: 0o600 });
    return path;
  };
  const load = async (path) => JSON.parse(await readFile(path, 'utf8'));
  const invoke = (script, ...args) => {
    const result = run(script, ...args);
    assert.equal(result.status, 0, result.stderr);
    for (const secret of [PRIVATE, QUOTE, directory]) {
      assert.equal(result.stdout.includes(secret), false);
      assert.equal(result.stderr.includes(secret), false);
    }
    return result;
  };
  try {
    const inputPath = await store('input.json', caseInput());
    const casePath = join(directory, 'case.json');
    invoke('private', 'ingest', '--input', inputPath, '--out', casePath);
    const artifact = await load(casePath);
    assert.equal(artifact.inputSha256, sha(await readFile(inputPath)));
    const casesPath = await store('cases.json', { 'private-case': casePath });
    const { configurationSha256, ...profile } = syntheticProfile();
    void configurationSha256;
    const profilePath = await store('profile.json', { schemaVersion: 1, profiles: [profile] });
    const profilesPath = await store('profiles.json', { 'private-case': profilePath });
    const preparedPath = join(directory, 'prepared.json');
    invoke(
      'private',
      'prepare',
      '--case',
      casePath,
      '--profile',
      profilePath,
      '--cases',
      casesPath,
      '--out',
      preparedPath,
    );
    const preparation = await load(preparedPath);
    const prepared = preparePrivateCase(
      artifact,
      syntheticProfile(),
      validatePrivateCaseInventory([{ caseId: 'private-case', artifact }]),
    );
    assert.deepEqual(preparation.cases[0].binding, prepared.binding);
    assert.equal(preparation.implementation.sha256, (await implementationBinding()).sha256);
    const observation = receipt(prepared, preparation.implementation);
    const observationPath = await store('observation.json', observation);
    const recordPath = join(directory, 'record.json');
    invoke(
      'private',
      'record',
      '--case',
      casePath,
      '--profile',
      profilePath,
      '--cases',
      casesPath,
      '--observation',
      observationPath,
      '--out',
      recordPath,
    );
    assert.equal((await load(recordPath)).validation, 'valid');
    const planInputPath = await store('reference-input.json', referenceInput(artifact));
    const planPath = join(directory, 'plan.json');
    invoke(
      'review',
      'seal',
      '--plan',
      planInputPath,
      '--cases',
      casesPath,
      '--profiles',
      profilesPath,
      '--out',
      planPath,
    );
    const observationsPath = await store('observations.json', {
      entries: [
        { scheduleId: 'private-completed', observationFile: observationPath, propositions: [] },
      ],
    });
    const packetPath = join(directory, 'packet.json');
    invoke(
      'review',
      'packet',
      '--plan',
      planPath,
      '--cases',
      casesPath,
      '--profiles',
      profilesPath,
      '--observations',
      observationsPath,
      '--out',
      packetPath,
    );
    const packet = await load(packetPath);
    const ratingsPaths = [];
    for (const reviewerId of ['reviewer-a', 'reviewer-b']) {
      const blankPath = join(directory, `${reviewerId}-blank.json`);
      invoke(
        'review',
        'sheet',
        '--packet',
        packetPath,
        '--reviewer',
        reviewerId,
        '--out',
        blankPath,
      );
      assert.deepEqual(await load(blankPath), createReviewTemplate(packet, reviewerId));
      ratingsPaths.push(await store(`${reviewerId}-rated.json`, ratedSheet(packet, reviewerId)));
    }
    const ratingsPath = await store('ratings.json', { files: ratingsPaths });
    const collectionPath = join(directory, 'collection.json');
    invoke(
      'review',
      'collect',
      '--packet',
      packetPath,
      '--ratings',
      ratingsPath,
      '--out',
      collectionPath,
    );
    const scorePath = join(directory, 'score.json');
    invoke('review', 'score', '--collection', collectionPath, '--out', scorePath);
    const exported = await load(scorePath);
    assert.equal(exported.scorecard.population.finalRated, 1);
    for (const secret of [PRIVATE, QUOTE, directory])
      assert.equal(JSON.stringify(exported).includes(secret), false);
    const againPath = join(directory, 'again.json');
    invoke('review', 'score', '--collection', collectionPath, '--out', againPath);
    assert.deepEqual(await load(againPath), exported);
    for (const path of [
      casePath,
      preparedPath,
      recordPath,
      planPath,
      packetPath,
      collectionPath,
      scorePath,
    ])
      assert.equal((await stat(path)).mode & 0o777, 0o600);
    const before = await readFile(casePath);
    assert.equal(run('private', 'ingest', '--input', inputPath, '--out', casePath).status, 1);
    assert.deepEqual(await readFile(casePath), before);
    const missingMap = run(
      'review',
      'seal',
      '--plan',
      planInputPath,
      '--out',
      join(directory, 'no-cases.json'),
    );
    assert.equal(missingMap.status, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('private ingestion CLI rejects unsafe paths, bounds and Unicode without exposing input text or filenames', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-private-input-'));
  const run = (...args) =>
    spawnSync(process.execPath, ['experiments/model-review/private.mjs', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
    });
  try {
    const path = join(directory, `${PRIVATE}.json`);
    await writeFile(path, JSON.stringify(caseInput()), { mode: 0o600 });
    const link = join(directory, 'linked.json');
    await symlink(path, link);
    const oversized = join(directory, 'oversized.json');
    await writeFile(oversized, Buffer.alloc(MAX_JSON_BYTES + 1, 32));
    const malformed = join(directory, 'malformed.json');
    await writeFile(malformed, Buffer.from([0x22, 0xff, 0x22]));
    const nested = join(directory, 'nested.json');
    await writeFile(nested, '['.repeat(26) + '0' + ']'.repeat(26));
    const badUnicode = join(directory, 'unicode.json');
    await writeFile(badUnicode, JSON.stringify({ ...caseInput(), title: '\ud800' }));
    const linkedParent = join(directory, 'linked-parent');
    await symlink(directory, linkedParent);
    for (const unsafe of [
      link,
      oversized,
      malformed,
      nested,
      badUnicode,
      join(linkedParent, `${PRIVATE}.json`),
      join(ROOT, 'README.md'),
    ]) {
      const result = run('ingest', '--input', unsafe, '--out', join(directory, 'rejected.json'));
      assert.equal(result.status, 1);
      assert.equal(result.stderr.includes(PRIVATE), false);
      assert.equal(result.stderr.includes(directory), false);
      assert.equal(result.stdout.includes(PRIVATE), false);
    }
    const publicDirectory = join(directory, 'public');
    await mkdir(publicDirectory);
    await chmod(publicDirectory, 0o755);
    assert.equal(
      run('ingest', '--input', path, '--out', join(publicDirectory, 'rejected.json')).status,
      1,
    );
    const publicInput = join(publicDirectory, 'input.json');
    await writeFile(publicInput, JSON.stringify(caseInput()));
    assert.equal(
      run('ingest', '--input', publicInput, '--out', join(directory, 'bad-parent.json')).status,
      1,
    );
    assert.equal(
      run('ingest', '--input', path, '--out', join(linkedParent, 'rejected.json')).status,
      1,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
