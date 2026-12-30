import { summarizeWebFidelityAdmission } from './web-admission.mjs';
import { reviewDisagreements, validateCollection } from './review-collection.mjs';
import { referenceStatus } from './review-reference.mjs';
import { summarizeFidelityReviews } from './extraction-fidelity.mjs';
import {
  CONCLUSION_LABELS,
  copy,
  hash,
  ISSUE_LABELS,
  PROPOSITION_LABELS,
  seal,
} from './review-schema.mjs';

const rate = (numerator, denominator) => ({
  numerator,
  denominator,
  rate: denominator === 0 ? null : numerator / denominator,
  reason: denominator === 0 ? 'zero-denominator' : null,
});
const counts = (labels) => Object.fromEntries(labels.map((label) => [label, 0]));

function emptyMetrics() {
  return {
    ratedCases: 0,
    issueLabels: counts(ISSUE_LABELS),
    materiality: Object.fromEntries(
      ['critical', 'material', 'other'].map((label) => [label, { covered: 0, applicable: 0 }]),
    ),
    conclusionLabels: counts(CONCLUSION_LABELS),
    propositionLabels: counts(PROPOSITION_LABELS),
    abstentions: 0,
    falsePositiveIssues: 0,
    incorrectConfidentNonissues: 0,
  };
}

function addMetrics(target, review, reference, output) {
  target.ratedCases++;
  for (const issue of review.issues) {
    target.issueLabels[issue.label]++;
    const expected = reference.issues.find((item) => item.id === issue.id);
    if (expected.applicability === 'applicable') {
      target.materiality[expected.materiality].applicable++;
      if (issue.label === 'covered') target.materiality[expected.materiality].covered++;
    }
  }
  for (const item of review.conclusions) target.conclusionLabels[item.label]++;
  for (const item of review.propositions) target.propositionLabels[item.label]++;
  target.abstentions += output.result.assessments.filter(
    (row) => row.outcome === 'unassessed',
  ).length;
  target.falsePositiveIssues += review.falsePositiveIssues;
  target.incorrectConfidentNonissues += review.incorrectConfidentNonissues;
}

function finishMetrics(value) {
  const applicable = Object.values(value.materiality).reduce(
    (sum, item) => sum + item.applicable,
    0,
  );
  const asserted = Object.entries(value.conclusionLabels)
    .filter(([label]) => !['unassessed', 'unrated'].includes(label))
    .reduce((sum, [, amount]) => sum + amount, 0);
  const unsupported = [
    'contradicted',
    'missing-evidence',
    'omitted-exception-amendment',
    'outside-context',
  ].reduce((sum, label) => sum + value.conclusionLabels[label], 0);
  const material = Object.values(value.propositionLabels).reduce((sum, item) => sum + item, 0);
  return {
    ratedCases: value.ratedCases,
    issueCoverage: {
      ...rate(value.issueLabels.covered, applicable),
      labelCounts: value.issueLabels,
      byMateriality: Object.fromEntries(
        Object.entries(value.materiality).map(([label, item]) => [
          label,
          rate(item.covered, item.applicable),
        ]),
      ),
    },
    unsupportedConclusions: {
      ...rate(unsupported, asserted),
      labelCounts: value.conclusionLabels,
      unassessedCriteria: value.abstentions,
      unratedConclusions: value.conclusionLabels.unrated,
    },
    propositionSupport: {
      ...rate(value.propositionLabels.supported, material),
      labelCounts: value.propositionLabels,
    },
    falsePositiveIssues: value.falsePositiveIssues,
    incorrectConfidentNonissues: value.incorrectConfidentNonissues,
  };
}

function distribution(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const length = sorted.length;
  return {
    count: length,
    total: length ? sorted.reduce((sum, value) => sum + value, 0) : null,
    minimum: length ? sorted[0] : null,
    maximum: length ? sorted.at(-1) : null,
    median: length
      ? (sorted[Math.floor((length - 1) / 2)] + sorted[Math.floor(length / 2)]) / 2
      : null,
  };
}

function timingSummary(ratings) {
  const timings = ratings.map((item) => item.case.review.timing);
  return {
    provenance: 'human-reported-not-independently-measured',
    records: timings.length,
    finishedWorkProducts: timings.filter((item) => item.finished).length,
    unfinishedWorkProducts: timings.filter((item) => !item.finished).length,
    knownResidualErrors: timings.filter((item) => item.residualErrors !== null).length,
    residualErrors:
      timings.every((item) => item.residualErrors !== null) && timings.length
        ? timings.reduce((sum, item) => sum + item.residualErrors, 0)
        : null,
    minutes: Object.fromEntries(
      ['activeMinutes', 'elapsedMinutes', 'modelWaitMinutes', 'interruptionMinutes'].map(
        (field) => {
          const values = timings.map((timing) => timing[field]);
          return [
            field,
            {
              statusCounts: Object.fromEntries(
                ['reported', 'not-measured', 'not-applicable'].map((status) => [
                  status,
                  values.filter((item) => item.status === status).length,
                ]),
              ),
              allReportedTasks: distribution(
                values.filter((item) => item.status === 'reported').map((item) => item.value),
              ),
              finishedReportedTasks: distribution(
                timings
                  .filter((item) => item.finished && item[field].status === 'reported')
                  .map((item) => item[field].value),
              ),
            },
          ];
        },
      ),
    ),
  };
}

function pairedItems(first, second, reference, output) {
  const result = [];
  const inventory = {
    issues: reference.issues.map((item) => item.id),
    conclusions: output.validated.result.assessments
      .filter((item) => item.outcome !== 'unassessed')
      .map((item) => item.criterionId),
    propositions: output.propositions.map((item) => item.id),
  };
  for (const dimension of Object.keys(inventory)) {
    for (const itemId of inventory[dimension]) {
      result.push({
        dimension,
        id: itemId,
        left: first?.review[dimension].find((item) => item.id === itemId)?.label ?? 'missing',
        right: second?.review[dimension].find((item) => item.id === itemId)?.label ?? 'missing',
      });
    }
  }
  for (const dimension of ['falsePositiveIssues', 'incorrectConfidentNonissues']) {
    result.push({
      dimension,
      id: dimension,
      left: first?.review[dimension] ?? 'missing',
      right: second?.review[dimension] ?? 'missing',
    });
  }
  return result;
}

function agreementDimension() {
  return {
    scheduledItems: 0,
    jointlyRatedItems: 0,
    agreements: 0,
    disagreements: 0,
    missingOrUnratedPairs: 0,
    crossTab: [],
  };
}

function observeAgreement(target, item) {
  target.scheduledItems++;
  const cell = target.crossTab.find(
    (entry) => entry.left === item.left && entry.right === item.right,
  );
  if (cell) cell.count++;
  else target.crossTab.push({ left: item.left, right: item.right, count: 1 });
  if (
    [item.left, item.right].some((value) => ['missing', 'unrated', 'unassessed'].includes(value))
  ) {
    target.missingOrUnratedPairs++;
  } else {
    target.jointlyRatedItems++;
    if (item.left === item.right) target.agreements++;
    else target.disagreements++;
  }
}

function outputObservations(rows) {
  const attempted = rows.filter((row) => row.status !== 'missing');
  return {
    provenance: 'operator-reported-cost-latency-receipt-supplied-usage-not-invoice-proof',
    latencyMs: {
      reported: distribution(
        attempted
          .filter((row) => row.report.observed.latencyMs !== null)
          .map((row) => row.report.observed.latencyMs),
      ),
      notMeasured: attempted.filter((row) => row.report.observed.latencyMs === null).length,
      missingInvocations: rows.length - attempted.length,
    },
    cost: ['EUR', 'GBP', 'USD'].map((currency) => {
      const matching = attempted.filter((row) => row.report.observed.currency === currency);
      return {
        currency,
        accountingStatus: 'operator-reported-unverified',
        micros: distribution(
          matching
            .filter((row) => row.report.observed.costMicros !== null)
            .map((row) => row.report.observed.costMicros),
        ),
        notMeasured: matching.filter((row) => row.report.observed.costMicros === null).length,
      };
    }),
    usage: {
      suppliedReceipts: attempted.filter((row) => row.report.usage !== null).length,
      unknownReceipts: attempted.filter((row) => row.report.usage === null).length,
      inputTokens: distribution(
        attempted
          .filter((row) => row.report.usage !== null)
          .map((row) => row.report.usage.inputTokens),
      ),
      outputTokens: distribution(
        attempted
          .filter((row) => row.report.usage !== null)
          .map((row) => row.report.usage.outputTokens),
      ),
    },
  };
}

/** Fixed label arithmetic only. There is deliberately no acceptance threshold or legal composite. */
export function scoreCollection(collection) {
  validateCollection(collection);
  const { packet, ratings, adjudicated } = collection;
  const plan = packet.plan;
  const summaries = [];
  const metrics = emptyMetrics();
  const reviewerMetrics = new Map();
  const groupMetrics = new Map();
  const agreement = {
    comparedItems: 0,
    jointlyRatedItems: 0,
    agreements: 0,
    disagreements: 0,
    missingOrUnratedPairs: 0,
    adjudicatedItems: 0,
    unresolvedItems: 0,
  };
  const dimensions = Object.fromEntries(
    [
      'issues',
      'conclusions',
      'propositions',
      'falsePositiveIssues',
      'incorrectConfidentNonissues',
    ].map((name) => [name, agreementDimension()]),
  );
  for (const scheduled of plan.input.schedule) {
    const output = packet.cases.find((item) => item.scheduleId === scheduled.id);
    const pair = scheduled.reviewerIds.map((reviewerId) =>
      ratings.find(
        (item) => item.reviewerId === reviewerId && item.case.scheduleId === scheduled.id,
      ),
    );
    const reference = plan.input.references.find((item) => item.caseId === scheduled.caseId);
    const snapshot = plan.cases.find((item) => item.caseId === scheduled.caseId);
    const annotated = referenceStatus(plan, scheduled.caseId);
    const adjudication = adjudicated.find((item) => item.scheduleId === scheduled.id);
    const fullPair = pair.every(Boolean);
    const disagreements = fullPair ? reviewDisagreements(pair[0].case, pair[1].case) : [];
    const unresolved = disagreements.filter(
      (item) =>
        !adjudication?.resolutions.some(
          (resolution) =>
            resolution.dimension === item.dimension &&
            resolution.id === item.id &&
            resolution.value !== null &&
            resolution.value !== 'unrated',
        ),
    );
    const bothRated = fullPair && pair.every((item) => item.case.review.status === 'rated');
    const effective =
      bothRated && !unresolved.length && annotated === 'two-reviewer-approval-self-attested';
    if (output.status === 'completed') {
      for (const item of pairedItems(pair[0]?.case, pair[1]?.case, reference, output)) {
        agreement.comparedItems++;
        observeAgreement(dimensions[item.dimension], item);
        if (
          [item.left, item.right].some((value) =>
            ['missing', 'unrated', 'unassessed'].includes(value),
          )
        ) {
          agreement.missingOrUnratedPairs++;
        } else {
          agreement.jointlyRatedItems++;
          if (item.left === item.right) agreement.agreements++;
          else agreement.disagreements++;
        }
      }
      agreement.unresolvedItems += unresolved.length;
      agreement.adjudicatedItems += disagreements.length - unresolved.length;
    }
    if (!groupMetrics.has(scheduled.comparatorId))
      groupMetrics.set(scheduled.comparatorId, emptyMetrics());
    for (const rating of pair.filter(Boolean)) {
      if (!reviewerMetrics.has(rating.reviewerId))
        reviewerMetrics.set(rating.reviewerId, emptyMetrics());
      if (rating.case.review.status === 'rated')
        addMetrics(
          reviewerMetrics.get(rating.reviewerId),
          rating.case.review,
          reference,
          output.validated,
        );
    }
    if (effective) {
      const review = copy(pair[0].case.review);
      for (const resolution of adjudication?.resolutions ?? []) {
        if (['issues', 'conclusions', 'propositions'].includes(resolution.dimension)) {
          review[resolution.dimension].find((item) => item.id === resolution.id).label =
            resolution.value;
        } else review[resolution.dimension] = resolution.value;
      }
      addMetrics(metrics, review, reference, output.validated);
      addMetrics(groupMetrics.get(scheduled.comparatorId), review, reference, output.validated);
    }
    summaries.push({
      scheduleSha256: hash(scheduled.id),
      caseSha256: hash(scheduled.caseId),
      comparatorSha256: hash(scheduled.comparatorId),
      jurisdiction: snapshot.fixture.jurisdiction,
      invocation: output.status,
      validation: output.report?.validation ?? 'missing',
      outputSha256: output.outputSha256,
      referenceStatus: annotated,
      reviewerStates: pair.map((item) => item?.case.review.status ?? 'missing'),
      independentReviews: pair.filter((item) => item?.case.review.status === 'rated').length,
      disagreementItems: disagreements.length,
      unresolvedItems: unresolved.length,
      adjudication: adjudication ? 'recorded-self-attested' : 'absent',
      finalRating: effective ? 'paired-resolved-self-attested' : 'not-assessed',
    });
  }
  const populationFor = (cases) => {
    const scheduled = cases.length;
    const completed = cases.filter((row) => row.invocation === 'completed').length;
    const finalRated = cases.filter(
      (row) => row.finalRating === 'paired-resolved-self-attested',
    ).length;
    return {
      scheduled,
      attempted: cases.filter((row) => row.invocation !== 'missing').length,
      completed,
      failed: cases.filter((row) => row.invocation === 'failed').length,
      missing: cases.filter((row) => row.invocation === 'missing').length,
      pairedReviews: cases.filter((row) => row.reviewerStates.every((state) => state !== 'missing'))
        .length,
      twoCompleteIndependentReviews: cases.filter((row) => row.independentReviews === 2).length,
      finalRated,
      unassessed: scheduled - finalRated,
      unresolvedCases: cases.filter((row) => row.unresolvedItems > 0).length,
      referenceReviewPending: cases.filter(
        (row) => row.referenceStatus === 'pending-reference-review',
      ).length,
      completion: rate(completed, scheduled),
      ratedCoverage: rate(finalRated, scheduled),
    };
  };
  return seal('qualified-review-scorecard', {
    scoringVersion: 'qualified-review-scorecard-v1',
    collectionSha256: collection.sha256,
    packetSha256: packet.sha256,
    planSha256: plan.sha256,
    evaluationSha256: hash(plan.input.evaluationId),
    rubricSha256: hash(plan.input.rubric),
    referencesSha256: hash(plan.input.references),
    legalQuality: 'not-assessed',
    realAccount: 'not-verified',
    qualifiedAcceptance: 'not-assessed',
    reviewerQualifications: 'self-attested-not-verified',
    artifactIntegrity: 'content-addressed-not-authenticated',
    identityMasking: 'explicit-processor-metadata-only-not-verified-blinding',
    fixtureUse:
      plan.input.schemaVersion === 2
        ? 'private-cases-self-attested-not-certified-held-out'
        : 'public-prompt-development-not-held-out',
    ...(plan.input.schemaVersion === 2
      ? {
          privateCaseDeclarations: {
            provenanceVerification: 'operator-attested-not-verified',
            originalDocumentVerification: plan.cases.some(
              (item) => item.privateCase.schemaVersion === 2,
            )
              ? 'docx-reproduction-recorded-not-human-fidelity'
              : 'not-performed',
            ...(plan.cases.some((item) => item.privateCase.schemaVersion === 2)
              ? {
                  humanExtractionFidelity:
                    packet.schemaVersion === 3
                      ? 'scoped-web-observations-with-explicit-case-admission'
                      : packet.schemaVersion >= 2 && packet.extractionFidelity.length
                        ? 'scope-specific-self-attested-reviews-recorded'
                        : 'not-assessed',
                  originalSourceCounts: {
                    docx: plan.cases
                      .filter((item) => item.privateCase.schemaVersion === 2)
                      .reduce((sum, item) => sum + item.fixture.sources.length, 0),
                    operatorNormalizedText: plan.cases
                      .filter((item) => item.privateCase.schemaVersion === 1)
                      .reduce((sum, item) => sum + item.fixture.sources.length, 0),
                  },
                }
              : {}),
            heldOut: 'not-established',
            inventorySha256: plan.cases[0].binding.corpusManifestSha256,
            roles: Object.fromEntries(
              ['development', 'release-evaluation'].map((role) => [
                role,
                plan.cases.filter((item) => item.privateCase.input.classification.role === role)
                  .length,
              ]),
            ),
            exposure: Object.fromEntries(
              ['not-exposed-attested', 'known-exposure', 'unknown'].map((exposure) => [
                exposure,
                plan.cases.filter(
                  (item) => item.privateCase.input.classification.priorExposure === exposure,
                ).length,
              ]),
            ),
          },
        }
      : {}),
    metricPopulation: 'paired-complete-reviews-resolved-under-self-attested-reviewed-references',
    ...(packet.schemaVersion >= 2
      ? {
          extractionFidelity: {
            admissionDecision:
              packet.schemaVersion === 3 ? 'not-made-by-offline-e5-observations' : 'not-made',
            qualityMetricsPopulation: 'unchanged-by-fidelity-records',
            cases: plan.cases
              .filter((item) => item.privateCase?.schemaVersion === 2)
              .map((item) => ({
                caseSha256: hash(item.caseId),
                summary: summarizeFidelityReviews(
                  packet.extractionFidelity.find((entry) => entry.caseId === item.caseId)
                    ?.reviews ?? [],
                  item.privateCase,
                ),
              })),
          },
        }
      : {}),
    ...(packet.schemaVersion === 3
      ? {
          webFidelityAdmissions: {
            qualityMetricsPopulation: 'unchanged-by-admission-records',
            cases: packet.webAdmissions.map((entry) => ({
              caseSha256: hash(entry.caseId),
              summary: summarizeWebFidelityAdmission(entry.admission),
            })),
          },
        }
      : {}),
    population: populationFor(summaries),
    agreement: {
      ...agreement,
      ...rate(agreement.agreements, agreement.jointlyRatedItems),
      dimensions: Object.fromEntries(
        Object.entries(dimensions).map(([name, value]) => [
          name,
          { ...value, ...rate(value.agreements, value.jointlyRatedItems) },
        ]),
      ),
    },
    metrics: finishMetrics(metrics),
    independentReviewerMetrics: [...reviewerMetrics].map(([reviewerId, value]) => ({
      reviewerSha256: hash(reviewerId),
      metrics: finishMetrics(value),
    })),
    comparators: [...groupMetrics].map(([comparatorId, value]) => {
      const comparatorSha256 = hash(comparatorId);
      const cases = summaries.filter((row) => row.comparatorSha256 === comparatorSha256);
      const ids = plan.input.schedule
        .filter((row) => row.comparatorId === comparatorId)
        .map((row) => row.id);
      return {
        comparatorSha256,
        population: populationFor(cases),
        metrics: finishMetrics(value),
        correctionTime: timingSummary(ratings.filter((item) => ids.includes(item.case.scheduleId))),
        observations: outputObservations(
          packet.cases.filter((row) => ids.includes(row.scheduleId)),
        ),
      };
    }),
    correctionTime: timingSummary(ratings),
    observations: outputObservations(packet.cases),
    cases: summaries,
  });
}
