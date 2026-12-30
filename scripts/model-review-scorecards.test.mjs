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
  loadCorpus,
  prepareAssessment,
  syntheticOutput,
  syntheticEnvelope,
  implementationBinding,
} from '../experiments/model-review/harness.mjs';
import { sealReferencePlan } from '../experiments/model-review/review-reference.mjs';
import {
  prepareReview,
  createReviewTemplate,
  collectReviews,
  createAdjudicationTemplate,
} from '../experiments/model-review/review-collection.mjs';
import { scoreCollection } from '../experiments/model-review/review-scorecard.mjs';

const AT = '2026-10-27T12:00:00.000Z';
const PRIVATE = 'PRIVATE SYNTHETIC NOTES: no actual qualification or legal review';
const clone = (value) => JSON.parse(JSON.stringify(value));
const implementationRecord = {
  nodeVersion: process.version,
  files: [{ path: 'synthetic-test-implementation.mjs', sha256: 'a'.repeat(64) }],
};
const implementation = { sha256: sha(canonical(implementationRecord)), ...implementationRecord };

function receipt(prepared, overrides = {}) {
  return {
    schemaVersion: 1,
    binding: clone(prepared.binding),
    implementationSha256: implementation.sha256,
    permission: {
      reference: PRIVATE,
      approvedFor: 'synthetic-public-fixtures',
      spendLimitMicros: 100,
      currency: 'EUR',
    },
    observed: { recordedAt: AT, latencyMs: null, costMicros: null, currency: 'EUR' },
    receipt: {
      base64: Buffer.from(
        JSON.stringify(syntheticEnvelope(syntheticOutput(prepared), overrides)),
      ).toString('base64'),
      httpStatus: 200,
      providerRequestId: null,
    },
  };
}

async function scenario() {
  const corpus = await loadCorpus('01-ew-notice-baseline');
  const item = corpus.fixtures[0];
  const prepared = prepareAssessment(item.fixture, item.sha256, undefined, corpus.manifestSha256);
  const preparedByCase = { 'synthetic-case': prepared };
  const quote = item.fixture.expectations.positiveCitations[0].quote;
  const source = item.fixture.sources[0].normalizedText;
  const startByte = Buffer.byteLength(source.slice(0, source.indexOf(quote)));
  const evidence = [
    { sourceId: 'contract', startByte, endByte: startByte + Buffer.byteLength(quote), quote },
  ];
  const input = {
    schemaVersion: 1,
    evaluationId: 'synthetic-evaluation',
    objective: 'Regression data only; no real lawyer, model or legal-quality claim.',
    rubric: {
      version: 'synthetic-v1',
      issueCoverage: 'Identify the fictional literal threshold issue.',
      unsupportedConclusions: 'Evaluate support for each asserted conclusion.',
      propositionSupport: 'Review every declared material proposition.',
      correctionTime: 'Record active reading and correction effort.',
      completionDefinition: 'All fictional criteria checked and finished output inspected.',
    },
    reviewers: ['reviewer-a', 'reviewer-b', 'adjudicator-c'].map((id) => ({
      id,
      name: `${PRIVATE} ${id}`,
      qualifications: PRIVATE,
      qualifiedForContractReview: true,
      jurisdictions: ['england-wales'],
      conflicts: { declared: false, details: 'A fictional declaration, not verified fact.' },
    })),
    references: [
      {
        caseId: 'synthetic-case',
        fixtureId: item.fixture.id,
        version: 'synthetic-v1',
        author: 'synthetic-author',
        reviewAttestations: ['reviewer-a', 'reviewer-b'].map((reviewerId) => ({
          reviewerId,
          approved: true,
          notes: PRIVATE,
        })),
        issues: [
          {
            id: 'short-notice',
            criterionId: 'notice-minimum',
            applicability: 'applicable',
            materiality: 'critical',
            description: 'An invented threshold issue, with no local-law claim.',
            evidence,
            exceptions: [],
            acceptableInterpretations: ['Literal wording review only.'],
          },
        ],
      },
    ],
    schedule: [
      {
        id: 'completed',
        caseId: 'synthetic-case',
        comparatorId: 'fabricated-a',
        reviewerIds: ['reviewer-a', 'reviewer-b'],
        adjudicatorId: 'adjudicator-c',
      },
    ],
  };
  const observations = [
    {
      scheduleId: 'completed',
      observation: receipt(prepared),
      propositions: [
        {
          id: 'notice-proposition',
          criterionId: 'notice-minimum',
          text: 'Fabricated deterministic engineering fixture',
        },
      ],
    },
  ];
  const plan = sealReferencePlan(input, preparedByCase, implementation);
  const packet = prepareReview(plan, observations, preparedByCase, implementation);
  return { input, prepared, preparedByCase, observations, plan, packet, evidence };
}

function ratedSheet(packet, reviewerId, evidence, label = 'covered') {
  const sheet = createReviewTemplate(packet, reviewerId);
  for (const item of sheet.cases) {
    const review = item.review;
    review.status = 'rated';
    review.independenceAttested = true;
    review.priorInvolvement = false;
    review.wholeOutputReviewed = true;
    review.referenceAccepted = true;
    review.propositionInventoryComplete = true;
    for (const rating of review.issues) Object.assign(rating, { label, reason: PRIVATE, evidence });
    for (const rating of [...review.conclusions, ...review.propositions])
      Object.assign(rating, { label: 'supported', reason: PRIVATE, evidence });
    review.falsePositiveIssues = 0;
    review.incorrectConfidentNonissues = 0;
    review.notes = PRIVATE;
  }
  return sheet;
}

test('sealed references bind synthetic source, rubric, roster and whole scheduled comparison before outputs', async () => {
  const state = await scenario();
  assert.deepEqual(
    sealReferencePlan(state.input, state.preparedByCase, implementation),
    state.plan,
  );
  const initial = canonical(state.input);
  const cases = [
    (input) => {
      input.reviewers[1].id = input.reviewers[0].id;
    },
    (input) => {
      input.reviewers[0].jurisdictions = ['ireland'];
    },
    (input) => {
      input.reviewers[0].conflicts.declared = true;
    },
    (input) => {
      input.reviewers[0].qualifiedForContractReview = false;
    },
    (input) => {
      input.schedule[0].reviewerIds = ['reviewer-a', 'reviewer-a'];
    },
    (input) => {
      input.schedule[0].adjudicatorId = 'reviewer-a';
    },
    (input) => {
      input.schedule.push(clone(input.schedule[0]));
    },
    (input) => {
      input.references[0].issues[0].criterionId = 'foreign-criterion';
    },
    (input) => {
      input.references[0].issues[0].evidence[0].startByte++;
    },
    (input) => {
      input.references[0].issues[0].evidence[0].sourceId = 'foreign-source';
    },
    (input) => {
      input.references[0].reviewAttestations[1].reviewerId = 'reviewer-a';
    },
    (input) => {
      input.references[0].extra = 'unknown-field';
    },
  ];
  for (const mutate of cases) {
    const input = clone(state.input);
    mutate(input);
    assert.throws(() => sealReferencePlan(input, state.preparedByCase, implementation));
  }
  assert.equal(canonical(state.input), initial);
  for (const mutate of [
    (input) => {
      input.rubric.version = 'synthetic-v2';
    },
    (input) => {
      input.references[0].version = 'synthetic-v2';
    },
    (input) => {
      input.reviewers[0].qualifications += ' amended declaration';
    },
    (input) => {
      input.schedule[0].comparatorId = 'different-comparison';
    },
  ]) {
    const input = clone(state.input);
    mutate(input);
    const next = sealReferencePlan(input, state.preparedByCase, implementation);
    const packet = prepareReview(next, state.observations, state.preparedByCase, implementation);
    const old = createReviewTemplate(state.packet, 'reviewer-a');
    assert.throws(() => collectReviews(packet, [old]));
  }
});

test('packet refuses cross-case receipts, altered requests and stale sealed preparation before rating', async () => {
  const state = await scenario();
  for (const mutate of [
    (rows) => {
      rows[0].scheduleId = 'foreign-schedule';
    },
    (rows) => {
      rows.push(clone(rows[0]));
    },
    (rows) => {
      rows[0].observation.binding.requestSha256 = 'b'.repeat(64);
    },
    (rows) => {
      rows[0].observation.binding.sources[0].utf8Sha256 = 'b'.repeat(64);
    },
    (rows) => {
      rows[0].observation.implementationSha256 = 'b'.repeat(64);
    },
    (rows) => {
      rows[0].propositions[0].criterionId = 'foreign-criterion';
    },
    (rows) => {
      rows[0].propositions.push(clone(rows[0].propositions[0]));
    },
  ]) {
    const rows = clone(state.observations);
    mutate(rows);
    assert.throws(() => prepareReview(state.plan, rows, state.preparedByCase, implementation));
  }
  const fixture = clone(state.prepared.fixture);
  fixture.sources[0].normalizedText += ' Amended source bytes.';
  const changed = prepareAssessment(fixture, sha(canonical(fixture)));
  assert.throws(() =>
    prepareReview(state.plan, state.observations, { 'synthetic-case': changed }, implementation),
  );
  const resealed = clone(state.plan);
  resealed.cases[0].fixture.sources[0].normalizedText +=
    ' A substituted source under the old binding.';
  const { sha256: previous, ...content } = resealed;
  assert.notEqual(previous, sha(canonical(content)));
  resealed.sha256 = sha(canonical(content));
  assert.throws(() =>
    prepareReview(resealed, state.observations, state.preparedByCase, implementation),
  );
});

test('a material proposition must belong to its declared existing criterion, including limitations', async () => {
  const state = await scenario();
  const corpus = await loadCorpus('10-ew-ten-literal-criteria');
  const item = corpus.fixtures[0];
  const prepared = prepareAssessment(item.fixture, item.sha256, undefined, corpus.manifestSha256);
  const preparedByCase = { 'synthetic-case': prepared };
  const input = clone(state.input);
  input.references[0].fixtureId = item.fixture.id;
  input.references[0].issues = [];
  const plan = sealReferencePlan(input, preparedByCase, implementation);
  const output = syntheticOutput(prepared);
  for (const assessment of output.assessments) {
    assessment.explanation = `Synthetic statement exclusively about ${assessment.criterionId}.`;
    assessment.limitations = [`Synthetic limitation exclusively about ${assessment.criterionId}.`];
  }
  const observation = receipt(prepared);
  observation.receipt.base64 = Buffer.from(JSON.stringify(syntheticEnvelope(output))).toString(
    'base64',
  );
  for (const text of [output.assessments[0].explanation, output.assessments[0].limitations[0]]) {
    const rows = [
      {
        scheduleId: 'completed',
        observation,
        propositions: [{ id: 'criterion-proposition', criterionId: 'notice', text }],
      },
    ];
    const packet = prepareReview(plan, rows, preparedByCase, implementation);
    assert.equal(
      createReviewTemplate(packet, 'reviewer-a').cases[0].material.propositions[0].criterionId,
      'notice',
    );
    const reassigned = clone(rows);
    reassigned[0].propositions[0].criterionId = 'payment';
    assert.throws(() => prepareReview(plan, reassigned, preparedByCase, implementation));
  }
});

test('collection rejects foreign and duplicate identities instead of retargeting or overwriting independent ratings', async () => {
  const state = await scenario();
  const sheet = ratedSheet(state.packet, 'reviewer-a', state.evidence);
  const untouched = canonical(sheet);
  assert.doesNotThrow(() => collectReviews(state.packet, [sheet]));
  assert.equal(canonical(sheet), untouched);
  assert.throws(() => collectReviews(state.packet, [sheet, clone(sheet)]));
  assert.throws(() => createReviewTemplate(state.packet, 'foreign-reviewer'));
  for (const mutate of [
    (value) => {
      value.packetSha256 = 'b'.repeat(64);
    },
    (value) => {
      value.reviewerId = 'adjudicator-c';
    },
    (value) => {
      value.cases[0].scheduleId = 'foreign-schedule';
    },
    (value) => {
      value.cases[0].outputSha256 = 'b'.repeat(64);
    },
    (value) => {
      value.cases[0].review.issues[0].id = 'foreign-issue';
    },
    (value) => {
      value.cases[0].review.conclusions[0].id = 'foreign-criterion';
    },
    (value) => {
      value.cases[0].review.propositions[0].id = 'foreign-proposition';
    },
    (value) => {
      value.cases[0].review.issues.push(clone(value.cases[0].review.issues[0]));
    },
    (value) => {
      value.cases[0].review.independenceAttested = false;
    },
    (value) => {
      value.cases[0].review.priorInvolvement = true;
    },
    (value) => {
      value.cases[0].review.wholeOutputReviewed = false;
    },
    (value) => {
      value.cases[0].review.referenceAccepted = false;
    },
    (value) => {
      value.cases[0].review.propositionInventoryComplete = false;
    },
    (value) => {
      value.cases[0].review.conclusions[0].label = 'unrated';
    },
    (value) => {
      value.cases[0].review.falsePositiveIssues = -1;
    },
    (value) => {
      value.cases[0].review.issues[0].evidence[0].endByte++;
    },
    (value) => {
      value.cases[0].review.extra = PRIVATE;
    },
  ]) {
    const value = clone(sheet);
    mutate(value);
    assert.throws(() => collectReviews(state.packet, [value]));
  }
});

test('private templates expose complete allowed output and preserve unrated and incomplete records without inventing qualification', async () => {
  const state = await scenario();
  const sheet = createReviewTemplate(state.packet, 'reviewer-a');
  assert.deepEqual(
    sheet.cases[0].material.assessments,
    state.packet.cases[0].validated.result.assessments,
  );
  assert.deepEqual(sheet.cases[0].material.sources, state.prepared.fixture.sources);
  assert.deepEqual(sheet.cases[0].material.criteria, state.prepared.fixture.criteria);
  assert.equal(sheet.cases[0].material.playbookText, state.prepared.fixture.playbookText);
  assert.equal(sheet.cases[0].review.status, 'unrated');
  assert.equal(sheet.cases[0].review.timing.activeMinutes.value, null);
  assert.equal(sheet.cases[0].review.timing.activeMinutes.status, 'not-measured');
  const incomplete = clone(sheet);
  incomplete.cases[0].review.status = 'incomplete';
  incomplete.cases[0].review.notes = PRIVATE;
  const collection = collectReviews(state.packet, [incomplete]);
  assert.deepEqual(collection.sheets[0], incomplete);
  assert.deepEqual(collection.ratings[0].case.review, incomplete.cases[0].review);
  assert.equal(JSON.stringify(scoreCollection(collection)).includes(PRIVATE), false);
});

test('adjudication binds the assigned third reviewer and exact originals while retaining their disagreement and reasons', async () => {
  const state = await scenario();
  const first = ratedSheet(state.packet, 'reviewer-a', state.evidence);
  const second = ratedSheet(state.packet, 'reviewer-b', state.evidence, 'missed');
  const sheetsBefore = canonical([first, second]);
  const original = collectReviews(state.packet, [first, second]);
  const adjudication = createAdjudicationTemplate(original);
  assert.equal(adjudication.cases.length, 1);
  assert.equal(adjudication.cases[0].adjudicatorId, 'adjudicator-c');
  adjudication.cases[0].independenceAttested = true;
  adjudication.cases[0].priorInvolvement = false;
  assert.deepEqual(
    adjudication.cases[0].ratingSha256s,
    original.ratings.map((rating) => rating.sha256),
  );
  Object.assign(adjudication.cases[0].resolutions[0], {
    value: 'partial',
    reason: PRIVATE,
    evidence: state.evidence,
  });
  const finished = collectReviews(state.packet, [first, second], [adjudication]);
  assert.deepEqual(finished.ratings, original.ratings);
  assert.deepEqual(finished.sheets, original.sheets);
  assert.deepEqual(finished.adjudications, [adjudication]);
  assert.equal(canonical([first, second]), sheetsBefore);
  assert.deepEqual(createAdjudicationTemplate(original), createAdjudicationTemplate(original));
  assert.throws(() =>
    collectReviews(state.packet, [first, second], [adjudication, clone(adjudication)]),
  );
  for (const mutate of [
    (value) => {
      value.packetSha256 = 'b'.repeat(64);
    },
    (value) => {
      value.cases[0].adjudicatorId = 'reviewer-a';
    },
    (value) => {
      value.cases[0].independenceAttested = false;
    },
    (value) => {
      value.cases[0].priorInvolvement = true;
    },
    (value) => {
      value.cases[0].ratingSha256s[0] = 'b'.repeat(64);
    },
    (value) => {
      value.cases[0].resolutions[0].id = 'foreign-issue';
    },
    (value) => {
      value.cases[0].resolutions.push(clone(value.cases[0].resolutions[0]));
    },
    (value) => {
      value.cases[0].resolutions[0].evidence[0].startByte++;
    },
  ]) {
    const changed = clone(adjudication);
    mutate(changed);
    assert.throws(() => collectReviews(state.packet, [first, second], [changed]));
  }
  const changedFirst = clone(first);
  changedFirst.cases[0].review.notes += ' Later revision.';
  assert.throws(() => collectReviews(state.packet, [changedFirst, second], [adjudication]));
  const incompleteFirst = clone(first);
  incompleteFirst.cases[0].review.status = 'incomplete';
  const incompleteCollection = collectReviews(state.packet, [incompleteFirst, second]);
  assert.equal(createAdjudicationTemplate(incompleteCollection).cases.length, 0);
  const premature = clone(adjudication);
  premature.cases[0].ratingSha256s = incompleteCollection.ratings.map((rating) => rating.sha256);
  assert.throws(() => collectReviews(state.packet, [incompleteFirst, second], [premature]));
});

test('a changed canonical output cannot inherit an original receipt identity by recomputing envelope digests', async () => {
  const state = await scenario();
  const tampered = clone(state.packet);
  tampered.cases[0].validated.result.assessments[0].explanation +=
    ' Unsupported substituted reasoning.';
  tampered.cases[0].outputSha256 = sha(canonical(tampered.cases[0].validated));
  const { sha256: previous, ...content } = tampered;
  assert.notEqual(previous, sha(canonical(content)));
  tampered.sha256 = sha(canonical(content));
  assert.throws(() => createReviewTemplate(tampered, 'reviewer-a'));
});

test('historical packet report labels and numeric accounting cannot carry arbitrary private strings through resealed exports', async () => {
  const state = await scenario();
  const failed = prepareReview(
    state.plan,
    [
      {
        scheduleId: 'completed',
        observation: receipt(state.prepared, { status: 'incomplete' }),
        propositions: [],
      },
    ],
    state.preparedByCase,
    implementation,
  );
  for (const [original, mutate] of [
    [
      failed,
      (row) => {
        row.report.validation = PRIVATE;
      },
    ],
    [
      state.packet,
      (row) => {
        row.report.observed.latencyMs = PRIVATE;
        row.observation.observed.latencyMs = PRIVATE;
      },
    ],
    [
      state.packet,
      (row) => {
        row.report.observed.costMicros = PRIVATE;
        row.observation.observed.costMicros = PRIVATE;
      },
    ],
    [
      state.packet,
      (row) => {
        row.report.usage = { inputTokens: PRIVATE, outputTokens: 0 };
      },
    ],
    [
      state.packet,
      (row) => {
        row.report.observed.currency = PRIVATE;
        row.observation.observed.currency = PRIVATE;
      },
    ],
  ]) {
    const altered = clone(original);
    mutate(altered.cases[0]);
    const { sha256: previous, ...content } = altered;
    assert.notEqual(previous, sha(canonical(content)));
    altered.sha256 = sha(canonical(content));
    assert.throws(() => scoreCollection(collectReviews(altered)));
  }
});

test('reported zero, unknown time and not-applicable time remain distinct and malformed measurements reject', async () => {
  const state = await scenario();
  const sheet = ratedSheet(state.packet, 'reviewer-a', state.evidence);
  Object.assign(sheet.cases[0].review.timing, {
    activeMinutes: { status: 'reported', value: 0, reason: 'Synthetic reported zero.' },
    elapsedMinutes: { status: 'reported', value: 0.5, reason: null },
    modelWaitMinutes: { status: 'not-measured', value: null, reason: 'No observation collected.' },
    interruptionMinutes: {
      status: 'not-applicable',
      value: null,
      reason: 'Synthetic uninterrupted exercise.',
    },
    finished: true,
    residualErrors: 0,
  });
  const collection = collectReviews(state.packet, [sheet]);
  const timing = collection.ratings[0].case.review.timing;
  assert.equal(timing.activeMinutes.value, 0);
  assert.equal(timing.modelWaitMinutes.value, null);
  assert.equal(timing.interruptionMinutes.status, 'not-applicable');
  for (const measurement of [
    { status: 'reported', value: -1, reason: null },
    { status: 'reported', value: null, reason: null },
    { status: 'reported', value: Infinity, reason: null },
    { status: 'not-measured', value: 0, reason: 'Incorrect invented zero.' },
    { status: 'not-measured', value: null, reason: '' },
    { status: 'not-applicable', value: 0, reason: 'Incorrect invented zero.' },
    { status: 'measured', value: 0, reason: null },
  ]) {
    const changed = clone(sheet);
    changed.cases[0].review.timing.activeMinutes = measurement;
    assert.throws(() => collectReviews(state.packet, [changed]));
  }
});

test('scorecard separates unresolved disagreement from final adjudication, original agreement and unknown time', async () => {
  const state = await scenario();
  const first = ratedSheet(state.packet, 'reviewer-a', state.evidence);
  const second = ratedSheet(state.packet, 'reviewer-b', state.evidence, 'missed');
  const collection = collectReviews(state.packet, [first, second]);
  const unresolved = scoreCollection(collection);
  assert.equal(unresolved.population.scheduled, 1);
  assert.equal(unresolved.population.finalRated, 0);
  assert.equal(unresolved.population.unresolvedCases, 1);
  assert.equal(unresolved.metrics.issueCoverage.denominator, 0);
  assert.equal(unresolved.metrics.issueCoverage.rate, null);
  assert.equal(unresolved.agreement.disagreements, 1);
  assert.equal(unresolved.agreement.agreements, 4);
  assert.equal(unresolved.agreement.unresolvedItems, 1);
  assert.equal(unresolved.correctionTime.minutes.activeMinutes.allReportedTasks.total, null);
  const adjudication = createAdjudicationTemplate(collection);
  Object.assign(adjudication.cases[0], { independenceAttested: true, priorInvolvement: false });
  Object.assign(adjudication.cases[0].resolutions[0], {
    value: 'partial',
    reason: PRIVATE,
    evidence: state.evidence,
  });
  const score = scoreCollection(collectReviews(state.packet, [first, second], [adjudication]));
  assert.equal(score.population.finalRated, 1);
  assert.equal(score.population.unresolvedCases, 0);
  assert.equal(score.agreement.disagreements, 1);
  assert.equal(score.agreement.agreements, 4);
  assert.equal(score.agreement.adjudicatedItems, 1);
  assert.equal(score.metrics.issueCoverage.numerator, 0);
  assert.equal(score.metrics.issueCoverage.denominator, 1);
  assert.equal(score.metrics.issueCoverage.rate, 0);
  assert.equal(score.metrics.issueCoverage.labelCounts.partial, 1);
  assert.equal(score.metrics.unsupportedConclusions.numerator, 0);
  assert.equal(score.metrics.unsupportedConclusions.denominator, 1);
  assert.equal(score.metrics.propositionSupport.rate, 1);
  assert.equal(score.legalQuality, 'not-assessed');
  assert.equal(score.qualifiedAcceptance, 'not-assessed');
  assert.equal(score.reviewerQualifications, 'self-attested-not-verified');
  assert.equal(score.realAccount, 'not-verified');
  for (const forbidden of [
    PRIVATE,
    state.prepared.fixture.sources[0].normalizedText,
    state.observations[0].observation.receipt.base64,
    '"reviewer-a"',
    'synthetic-evaluation',
    state.prepared.profile.endpoint,
    state.prepared.fixture.expectations.positiveCitations[0].quote,
  ])
    assert.equal(
      JSON.stringify(score).includes(forbidden),
      false,
      `Private field leaked: ${forbidden}`,
    );
  assert.deepEqual(
    scoreCollection(collectReviews(state.packet, [first, second], [adjudication])),
    score,
  );
});

test('all scheduled failures and missing outputs remain counted while abstentions remain separate from asserted conclusions', async () => {
  const state = await scenario();
  const input = clone(state.input);
  for (const id of ['failed', 'missing', 'abstained'])
    input.schedule.push({ ...clone(input.schedule[0]), id });
  const observations = clone(state.observations);
  observations.push({
    scheduleId: 'failed',
    observation: receipt(state.prepared, { status: 'incomplete' }),
    propositions: [],
  });
  const abstention = receipt(state.prepared);
  const output = syntheticOutput(state.prepared);
  Object.assign(output.assessments[0], { outcome: 'unassessed', citations: [] });
  abstention.receipt.base64 = Buffer.from(JSON.stringify(syntheticEnvelope(output))).toString(
    'base64',
  );
  observations.push({ scheduleId: 'abstained', observation: abstention, propositions: [] });
  const plan = sealReferencePlan(input, state.preparedByCase, implementation);
  const packet = prepareReview(plan, observations, state.preparedByCase, implementation);
  const sheets = ['reviewer-a', 'reviewer-b'].map((id) => ratedSheet(packet, id, state.evidence));
  for (const sheet of sheets) {
    assert.deepEqual(
      sheet.cases.map((item) => item.scheduleId),
      ['completed', 'abstained'],
    );
    const abstained = sheet.cases.find((item) => item.scheduleId === 'abstained');
    assert.equal(abstained.review.conclusions.length, 0);
    assert.equal(abstained.review.propositions.length, 0);
    abstained.review.issues[0].label = 'unassessed';
  }
  const score = scoreCollection(collectReviews(packet, sheets));
  assert.deepEqual(
    Object.fromEntries(
      ['scheduled', 'attempted', 'completed', 'failed', 'missing', 'finalRated'].map((key) => [
        key,
        score.population[key],
      ]),
    ),
    { scheduled: 4, attempted: 3, completed: 2, failed: 1, missing: 1, finalRated: 2 },
  );
  assert.deepEqual(score.population.completion, {
    numerator: 2,
    denominator: 4,
    rate: 0.5,
    reason: null,
  });
  assert.deepEqual(score.population.ratedCoverage, {
    numerator: 2,
    denominator: 4,
    rate: 0.5,
    reason: null,
  });
  assert.equal(score.metrics.issueCoverage.numerator, 1);
  assert.equal(score.metrics.issueCoverage.denominator, 2);
  assert.equal(score.metrics.issueCoverage.labelCounts.unassessed, 1);
  assert.equal(score.metrics.unsupportedConclusions.denominator, 1);
  assert.equal(score.metrics.unsupportedConclusions.unassessedCriteria, 1);
  assert.equal(score.metrics.propositionSupport.denominator, 1);
  assert.equal(score.observations.latencyMs.reported.total, null);
  assert.equal(score.observations.latencyMs.notMeasured, 3);
  assert.equal(score.observations.latencyMs.missingInvocations, 1);
  assert.equal(score.observations.cost.find((item) => item.currency === 'EUR').micros.total, null);
  assert.equal(
    score.cases.find((item) => item.invocation === 'failed').validation,
    'RESPONSE_INCOMPLETE',
  );
  assert.equal(score.comparators[0].population.scheduled, 4);
});

test('not applicable issues, pending reference approval and empty rated populations never produce perfect undefined rates', async () => {
  const state = await scenario();
  const input = clone(state.input);
  input.references[0].issues[0].applicability = 'not-applicable';
  const plan = sealReferencePlan(input, state.preparedByCase, implementation);
  const packet = prepareReview(plan, state.observations, state.preparedByCase, implementation);
  const sheets = ['reviewer-a', 'reviewer-b'].map((id) =>
    ratedSheet(packet, id, state.evidence, 'not-applicable'),
  );
  const score = scoreCollection(collectReviews(packet, sheets));
  assert.equal(score.population.finalRated, 1);
  assert.equal(score.metrics.issueCoverage.denominator, 0);
  assert.equal(score.metrics.issueCoverage.rate, null);
  assert.equal(score.metrics.issueCoverage.labelCounts['not-applicable'], 1);
  for (const type of ['critical', 'material', 'other'])
    assert.equal(score.metrics.issueCoverage.byMateriality[type].rate, null);
  const pendingInput = clone(state.input);
  pendingInput.references[0].reviewAttestations = [];
  const pendingPlan = sealReferencePlan(pendingInput, state.preparedByCase, implementation);
  const pendingPacket = prepareReview(
    pendingPlan,
    state.observations,
    state.preparedByCase,
    implementation,
  );
  const pendingSheets = ['reviewer-a', 'reviewer-b'].map((id) =>
    ratedSheet(pendingPacket, id, state.evidence),
  );
  const pending = scoreCollection(collectReviews(pendingPacket, pendingSheets));
  assert.equal(pending.population.twoCompleteIndependentReviews, 1);
  assert.equal(pending.population.referenceReviewPending, 1);
  assert.equal(pending.population.finalRated, 0);
  const missingPacket = prepareReview(state.plan, [], state.preparedByCase, implementation);
  const missing = scoreCollection(collectReviews(missingPacket));
  assert.equal(missing.population.missing, 1);
  assert.equal(missing.population.completion.rate, 0);
  for (const dimension of ['issueCoverage', 'unsupportedConclusions', 'propositionSupport']) {
    assert.equal(missing.metrics[dimension].denominator, 0);
    assert.equal(missing.metrics[dimension].rate, null);
  }
  assert.equal(missing.agreement.rate, null);
  assert.equal(missing.correctionTime.minutes.activeMinutes.allReportedTasks.total, null);
});

test('reviewers cannot relabel asserted conclusions or applicable answered issues as abstentions to change denominators', async () => {
  const state = await scenario();
  const sheets = ['reviewer-a', 'reviewer-b'].map((id) =>
    ratedSheet(state.packet, id, state.evidence),
  );
  for (const sheet of sheets) sheet.cases[0].review.conclusions[0].label = 'unassessed';
  assert.throws(() => collectReviews(state.packet, sheets));
  const issue = ratedSheet(state.packet, 'reviewer-a', state.evidence, 'unassessed');
  assert.throws(() => collectReviews(state.packet, [issue]));
});

test('missing independent reviews remain missing agreement observations in every expected rating dimension', async () => {
  const state = await scenario();
  const first = ratedSheet(state.packet, 'reviewer-a', state.evidence);
  const report = scoreCollection(collectReviews(state.packet, [first]));
  assert.equal(report.population.pairedReviews, 0);
  assert.equal(report.population.finalRated, 0);
  assert.equal(report.agreement.jointlyRatedItems, 0);
  assert.equal(report.agreement.missingOrUnratedPairs, 5);
  assert.equal(report.agreement.rate, null);
  for (const dimension of [
    'issues',
    'conclusions',
    'propositions',
    'falsePositiveIssues',
    'incorrectConfidentNonissues',
  ]) {
    const agreement = report.agreement.dimensions[dimension];
    assert.equal(agreement.scheduledItems, 1);
    assert.equal(agreement.jointlyRatedItems, 0);
    assert.equal(agreement.missingOrUnratedPairs, 1);
    assert.equal(agreement.rate, null);
    assert.equal(agreement.reason, 'zero-denominator');
    assert.equal(
      agreement.crossTab.reduce((sum, row) => sum + row.count, 0),
      1,
    );
    assert.equal(agreement.crossTab[0].right, 'missing');
  }
});

test('CLI roundtrip preserves private history, exports safe reproducible scores and enforces bounded new-file IO', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-scorecard-cli-'));
  const run = (...args) =>
    spawnSync(process.execPath, ['experiments/model-review/review.mjs', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
    });
  const store = async (name, value) => {
    const path = join(directory, name);
    await writeFile(path, JSON.stringify(value), { mode: 0o600 });
    return path;
  };
  const load = async (path) => JSON.parse(await readFile(path, 'utf8'));
  const invoke = (...args) => {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.includes(PRIVATE), false);
    assert.equal(result.stdout.includes('normalizedText'), false);
    return result;
  };
  try {
    const state = await scenario();
    const input = await store('input.json', state.input);
    const planPath = join(directory, 'plan.json');
    invoke('seal', '--plan', input, '--out', planPath);
    const plan = await load(planPath);
    assert.equal(plan.implementation.sha256, (await implementationBinding()).sha256);
    const observation = clone(state.observations[0].observation);
    observation.implementationSha256 = plan.implementation.sha256;
    const observationPath = await store('observation.json', observation);
    const observationManifest = await store('observations.json', {
      entries: [
        {
          scheduleId: 'completed',
          observationFile: observationPath,
          propositions: state.observations[0].propositions,
        },
      ],
    });
    const packetPath = join(directory, 'packet.json');
    invoke(
      'packet',
      '--plan',
      planPath,
      '--observations',
      observationManifest,
      '--out',
      packetPath,
    );
    const packet = await load(packetPath);
    const sheetPaths = [];
    for (const id of ['reviewer-a', 'reviewer-b']) {
      const sheetPath = join(directory, `${id}-blank.json`);
      invoke('sheet', '--packet', packetPath, '--reviewer', id, '--out', sheetPath);
      assert.deepEqual(await load(sheetPath), createReviewTemplate(packet, id));
      sheetPaths.push(
        await store(
          `${id}-rating.json`,
          ratedSheet(packet, id, state.evidence, id === 'reviewer-a' ? 'covered' : 'missed'),
        ),
      );
    }
    const ratings = await store('ratings.json', { files: sheetPaths });
    const unresolvedPath = join(directory, 'unresolved.json');
    invoke('collect', '--packet', packetPath, '--ratings', ratings, '--out', unresolvedPath);
    const adjudicationPath = join(directory, 'adjudication-blank.json');
    invoke('adjudication-sheet', '--collection', unresolvedPath, '--out', adjudicationPath);
    const adjudication = await load(adjudicationPath);
    Object.assign(adjudication.cases[0], { independenceAttested: true, priorInvolvement: false });
    Object.assign(adjudication.cases[0].resolutions[0], {
      value: 'covered',
      reason: PRIVATE,
      evidence: state.evidence,
    });
    const adjudicationCompleted = await store('adjudication-completed.json', adjudication);
    const adjudications = await store('adjudications.json', { files: [adjudicationCompleted] });
    const collectionPath = join(directory, 'collection.json');
    invoke(
      'collect',
      '--packet',
      packetPath,
      '--ratings',
      ratings,
      '--adjudications',
      adjudications,
      '--out',
      collectionPath,
    );
    const collection = await load(collectionPath);
    assert.deepEqual(collection.ratings, (await load(unresolvedPath)).ratings);
    const scorePath = join(directory, 'score.json');
    invoke('score', '--collection', collectionPath, '--out', scorePath);
    const exported = await load(scorePath);
    assert.deepEqual(exported.scorecard, scoreCollection(collection));
    assert.equal(exported.scorecard.population.finalRated, 1);
    assert.equal(JSON.stringify(exported).includes(PRIVATE), false);
    assert.equal(
      JSON.stringify(exported).includes(state.prepared.fixture.sources[0].normalizedText),
      false,
    );
    assert.ok(exported.tooling.files.some((file) => file.path.endsWith('/review-scorecard.mjs')));
    const againPath = join(directory, 'score-again.json');
    invoke('score', '--collection', collectionPath, '--out', againPath);
    assert.deepEqual(await load(againPath), exported);
    for (const path of [
      planPath,
      packetPath,
      ...sheetPaths,
      unresolvedPath,
      adjudicationPath,
      collectionPath,
      scorePath,
    ])
      assert.equal((await stat(path)).mode & 0o777, 0o600);
    const before = await readFile(scorePath, 'utf8');
    assert.equal(run('score', '--collection', collectionPath, '--out', scorePath).status, 1);
    assert.equal(await readFile(scorePath, 'utf8'), before);
    const link = join(directory, 'linked-input.json');
    await symlink(collectionPath, link);
    const oversized = join(directory, 'oversized.json');
    await writeFile(oversized, Buffer.alloc(MAX_JSON_BYTES + 1, 32), { mode: 0o600 });
    for (const path of [link, oversized, join(ROOT, 'README.md')]) {
      const result = run('score', '--collection', path, '--out', join(directory, 'rejected.json'));
      assert.equal(result.status, 1);
      assert.equal(result.stderr.includes(PRIVATE), false);
      assert.equal(result.stdout.includes(PRIVATE), false);
    }
    const publicDirectory = join(directory, 'public');
    await mkdir(publicDirectory);
    await chmod(publicDirectory, 0o755);
    assert.equal(
      run('score', '--collection', collectionPath, '--out', join(publicDirectory, 'score.json'))
        .status,
      1,
    );
    const linkedParent = join(directory, 'linked-parent');
    await symlink(directory, linkedParent);
    assert.equal(
      run('score', '--collection', collectionPath, '--out', join(linkedParent, 'score.json'))
        .status,
      1,
    );
    assert.equal(
      run(
        'sheet',
        '--packet',
        packetPath,
        '--reviewer',
        'foreign-reviewer',
        '--out',
        join(directory, 'foreign.json'),
      ).status,
      1,
    );
    assert.equal(
      run(
        'score',
        '--collection',
        collectionPath,
        '--collection',
        collectionPath,
        '--out',
        join(directory, 'duplicate.json'),
      ).status,
      1,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
