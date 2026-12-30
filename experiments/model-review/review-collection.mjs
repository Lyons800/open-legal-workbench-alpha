import { recordObservation, sha as bytesHash, validateAssessment } from './harness.mjs';
import { recordPrivateObservation } from './private-cases.mjs';
import { validateFidelityReview, summarizeFidelityReviews } from './extraction-fidelity.mjs';
import { validateWebFidelityAdmission, summarizeWebFidelityAdmission } from './web-admission.mjs';
import { referenceStatus, validateSealedPlan } from './review-reference.mjs';
import {
  bool,
  CONCLUSION_LABELS,
  copy,
  count,
  digest,
  evidence,
  fail,
  hash,
  id,
  ISSUE_LABELS,
  keys,
  list,
  measurement,
  oneOf,
  openSeal,
  PROPOSITION_LABELS,
  seal,
  text,
  unique,
} from './review-schema.mjs';

function validatePropositions(propositions, validated) {
  for (const proposition of list(propositions, 200)) {
    keys(proposition, ['id', 'criterionId', 'text']);
    id(proposition.id);
    id(proposition.criterionId);
    text(proposition.text);
    const assessment = validated.result.assessments.find(
      (row) => row.criterionId === proposition.criterionId,
    );
    if (!assessment) fail();
    const texts = [
      assessment.explanation,
      ...assessment.limitations,
      ...(assessment.suggestion
        ? [assessment.suggestion.title, assessment.suggestion.details]
        : []),
    ];
    if (!texts.some((item) => item.includes(proposition.text))) fail();
  }
  unique(propositions.map((item) => item.id));
}

const VALIDATION_CODES = [
  'valid',
  'INVALID_ASSESSMENT',
  'INVALID_EVIDENCE',
  'INVALID_CONTEXT',
  'RESPONSE_INVALID',
  'RESPONSE_INCOMPLETE',
  'PROVIDER_ERROR',
  'PROVIDER_REFUSAL',
];

/** E1 report typing is checked again on historical import; a digest is not a type validator. */
function validateReceiptReport(report, privateMode, bindingVersion) {
  keys(report, [
    'schemaVersion',
    'evidenceKind',
    'binding',
    'implementationSha256',
    'permissionAttestation',
    'permissionReferenceSha256',
    'attestedSpendLimitMicros',
    'attestedCurrency',
    'receiptSha256',
    'receiptBytes',
    'httpStatus',
    'validation',
    'resultSha256',
    'returnedModel',
    'returnedModelSha256',
    'usage',
    'usageProvenance',
    'observed',
    'metricsProvenance',
    'legalQuality',
    'qualifiedAnnotations',
    'realAccount',
    'fixtureUse',
  ]);
  if (
    report.schemaVersion !== (privateMode ? bindingVersion : 1) ||
    report.evidenceKind !== 'operator-imported-unverified-receipt' ||
    report.permissionAttestation !== 'operator-supplied-unverified-not-authorization' ||
    report.metricsProvenance !== 'latency-and-cost-operator-reported-not-measured' ||
    report.legalQuality !== 'not-evaluated' ||
    report.qualifiedAnnotations !== 'pending' ||
    report.realAccount !== 'not-verified' ||
    report.fixtureUse !==
      (privateMode
        ? 'private-cases-self-attested-not-certified-held-out'
        : 'public-prompt-development-not-held-out')
  )
    fail();
  for (const field of ['implementationSha256', 'permissionReferenceSha256', 'receiptSha256'])
    digest(report[field]);
  for (const field of ['resultSha256', 'returnedModelSha256'])
    if (report[field] !== null) digest(report[field]);
  count(report.attestedSpendLimitMicros);
  count(report.receiptBytes);
  count(report.httpStatus);
  if (
    !report.attestedSpendLimitMicros ||
    !report.receiptBytes ||
    report.receiptBytes > 262144 ||
    report.httpStatus < 100 ||
    report.httpStatus > 599
  )
    fail();
  oneOf(report.attestedCurrency, ['EUR', 'GBP', 'USD']);
  oneOf(report.validation, VALIDATION_CODES);
  if (
    report.returnedModel !== null &&
    !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,255}$/.test(text(report.returnedModel, 256))
  )
    fail();
  if (report.usage !== null) {
    keys(report.usage, ['inputTokens', 'outputTokens']);
    count(report.usage.inputTokens);
    count(report.usage.outputTokens);
  }
  oneOf(report.usageProvenance, [
    'unknown-after-validation-failure',
    'receipt-supplied-or-unknown-not-invoice-proof',
  ]);
  keys(report.observed, ['recordedAt', 'latencyMs', 'costMicros', 'currency']);
  const at = report.observed.recordedAt;
  if (
    typeof at !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(at) ||
    !Number.isFinite(Date.parse(at)) ||
    new Date(at).toISOString() !== at
  )
    fail();
  count(report.observed.latencyMs, true);
  count(report.observed.costMicros, true);
  if (report.observed.currency !== report.attestedCurrency) fail();
  if (
    report.validation === 'valid'
      ? report.resultSha256 === null
      : report.resultSha256 !== null || report.usage !== null || report.returnedModel !== null
  )
    fail();
}

/** Decode once through E1, then retain the exact private record for historical collection. */
export function prepareReview(
  plan,
  observations,
  preparedByCase,
  implementation,
  extractionFidelity,
  webAdmissions,
) {
  validateSealedPlan(plan);
  if (hash(implementation) !== hash(plan.implementation)) fail();
  keys(
    preparedByCase,
    plan.cases.map((item) => item.caseId),
  );
  for (const snapshot of plan.cases) {
    const prepared = preparedByCase[snapshot.caseId];
    if (
      !prepared ||
      hash(prepared.binding) !== hash(snapshot.binding) ||
      hash(prepared.fixture) !== hash(snapshot.fixture) ||
      hash(prepared.manifest) !== hash(snapshot.manifest) ||
      hash(prepared.plan.context) !== hash(snapshot.context)
    )
      fail();
  }
  for (const entry of list(observations, 100)) {
    keys(entry, ['scheduleId', 'observation', 'propositions']);
    if (!plan.input.schedule.some((row) => row.id === entry.scheduleId)) fail();
    list(entry.propositions, 200);
  }
  unique(observations.map((item) => item.scheduleId));
  const cases = plan.input.schedule.map((row) => {
    const entry = observations.find((item) => item.scheduleId === row.id);
    if (!entry || entry.observation === null) {
      if (entry && entry.propositions.length) fail();
      return {
        scheduleId: row.id,
        status: 'missing',
        observation: null,
        report: null,
        validated: null,
        outputSha256: null,
        propositions: [],
        inventoryStatus: 'no-output',
      };
    }
    const prepared = preparedByCase[row.caseId];
    const report = (plan.input.schemaVersion === 2 ? recordPrivateObservation : recordObservation)(
      prepared,
      entry.observation,
      implementation,
    );
    let validated = null;
    if (report.validation === 'valid') {
      const receipt = entry.observation.receipt;
      validated = validateAssessment(prepared, Buffer.from(receipt.base64, 'base64'), {
        httpStatus: receipt.httpStatus,
        ...(receipt.providerRequestId === null
          ? {}
          : { providerRequestId: receipt.providerRequestId }),
      });
      validatePropositions(entry.propositions, validated);
    } else if (entry.propositions.length) fail();
    return {
      scheduleId: row.id,
      status: validated ? 'completed' : 'failed',
      observation: copy(entry.observation),
      report,
      validated: copy(validated),
      outputSha256: validated ? hash(validated) : null,
      propositions: copy(entry.propositions),
      inventoryStatus: validated ? 'operator-supplied-not-verified-complete' : 'no-output',
    };
  });
  const packet =
    webAdmissions !== undefined
      ? seal(
          'qualified-review-packet',
          { plan, cases, extractionFidelity: extractionFidelity ?? [], webAdmissions },
          3,
        )
      : extractionFidelity === undefined
        ? seal('qualified-review-packet', { plan, cases })
        : seal('qualified-review-packet', { plan, cases, extractionFidelity }, 2);
  validatePacket(packet);
  return packet;
}

export function validatePacket(packet) {
  openSeal(
    packet,
    'qualified-review-packet',
    [
      'plan',
      'cases',
      ...(packet?.schemaVersion >= 2 ? ['extractionFidelity'] : []),
      ...(packet?.schemaVersion === 3 ? ['webAdmissions'] : []),
    ],
    [1, 2, 3],
  );
  validateSealedPlan(packet.plan);
  if (packet.schemaVersion >= 2) {
    if (packet.plan.input.schemaVersion !== 2) fail();
    const entries = list(packet.extractionFidelity, 40);
    unique(entries.map((entry) => entry.caseId));
    for (const entry of entries) {
      keys(entry, ['caseId', 'reviews']);
      const snapshot = packet.plan.cases.find((item) => item.caseId === entry.caseId);
      if (snapshot?.privateCase?.schemaVersion !== 2 || !list(entry.reviews, 10).length) fail();
      for (const review of entry.reviews) validateFidelityReview(review, snapshot.privateCase);
      summarizeFidelityReviews(entry.reviews, snapshot.privateCase);
    }
  }
  if (packet.schemaVersion === 3) {
    const entries = list(packet.webAdmissions, 40);
    unique(entries.map((entry) => entry.caseId));
    const docxCases = packet.plan.cases.filter((item) => item.privateCase?.schemaVersion === 2);
    if (!docxCases.length || entries.length !== docxCases.length) fail();
    for (const entry of entries) {
      keys(entry, ['caseId', 'admission']);
      const snapshot = docxCases.find((item) => item.caseId === entry.caseId);
      if (!snapshot) fail();
      validateWebFidelityAdmission(entry.admission, snapshot.privateCase);
      if (entry.admission.decision.outcome !== 'admit') fail();
    }
  }
  if (list(packet.cases, 100).length !== packet.plan.input.schedule.length) fail();
  for (const [index, row] of packet.cases.entries()) {
    keys(row, [
      'scheduleId',
      'status',
      'observation',
      'report',
      'validated',
      'outputSha256',
      'propositions',
      'inventoryStatus',
    ]);
    const scheduled = packet.plan.input.schedule[index];
    if (row.scheduleId !== scheduled.id) fail();
    oneOf(row.status, ['completed', 'failed', 'missing']);
    if (row.status === 'missing') {
      if (
        row.observation !== null ||
        row.report !== null ||
        row.validated !== null ||
        row.outputSha256 !== null ||
        row.propositions.length ||
        row.inventoryStatus !== 'no-output'
      )
        fail();
      continue;
    }
    const snapshot = packet.plan.cases.find((item) => item.caseId === scheduled.caseId);
    const privateMode = packet.plan.input.schemaVersion === 2;
    validateReceiptReport(row.report, privateMode, snapshot.binding.schemaVersion);
    if (
      !row.report ||
      !row.observation ||
      hash(row.report.binding) !== hash(snapshot.binding) ||
      hash(row.observation.binding) !== hash(snapshot.binding) ||
      row.report.implementationSha256 !== packet.plan.implementation.sha256 ||
      row.observation.implementationSha256 !== packet.plan.implementation.sha256 ||
      row.report.receiptSha256 !== hashReceipt(row.observation) ||
      hash(row.report.observed) !== hash(row.observation.observed)
    )
      fail();
    if (
      row.observation.schemaVersion !== (privateMode ? snapshot.binding.schemaVersion : 1) ||
      row.observation.permission.approvedFor !==
        (privateMode ? 'private-offline-receipt-import' : 'synthetic-public-fixtures') ||
      (privateMode && row.observation.permission.privateCaseSha256 !== snapshot.privateCase.sha256)
    )
      fail();
    if (row.status === 'failed') {
      if (
        row.report.validation === 'valid' ||
        row.validated !== null ||
        row.outputSha256 !== null ||
        row.propositions.length ||
        row.inventoryStatus !== 'no-output'
      )
        fail();
      continue;
    }
    digest(row.outputSha256);
    if (
      row.report.validation !== 'valid' ||
      hash(row.validated) !== row.outputSha256 ||
      row.inventoryStatus !== 'operator-supplied-not-verified-complete' ||
      row.validated.result.manifestSha256 !== snapshot.binding.manifestSha256 ||
      row.validated.result.contextSha256 !== snapshot.binding.contextSha256 ||
      row.validated.result.responseSha256 !== row.report.receiptSha256 ||
      row.validated.result.contentSha256 !== row.report.resultSha256
    )
      fail();
    const criteria = row.validated.result.assessments.map((item) => item.criterionId);
    if (hash(criteria) !== hash(snapshot.fixture.criteria.map((item) => item.id))) fail();
    const { contentSha256, ...resultContent } = row.validated.result;
    if (bytesHash(JSON.stringify(resultContent)) !== contentSha256) fail();
    unique(list(row.validated.spans, 1000).map((span) => span.id));
    for (const span of row.validated.spans) {
      const sourceIndex = snapshot.binding.sources.findIndex(
        (bound) =>
          bound.documentVersionId === span.documentVersionId &&
          bound.extractionVersionId === span.extractionVersionId,
      );
      if (sourceIndex < 0) fail();
      const bound = snapshot.binding.sources[sourceIndex];
      if (
        span.documentContentSha256 !== (bound.originalSha256 ?? bound.utf8Sha256) ||
        span.extractionTextSha256 !== bound.utf8Sha256 ||
        span.offsetUnit !== 'utf8-byte' ||
        span.quoteSha256 !== bytesHash(span.quote)
      )
        fail();
      evidence(
        {
          sourceId: snapshot.fixture.sources[sourceIndex].id,
          startByte: span.startByte,
          endByte: span.endByte,
          quote: span.quote,
        },
        snapshot.fixture.sources,
      );
    }
    for (const assessment of row.validated.result.assessments) {
      if (
        !assessment.spanIds.every((spanId) =>
          row.validated.spans.some((span) => span.id === spanId),
        )
      )
        fail();
    }
    validatePropositions(row.propositions, row.validated);
  }
  return packet;
}

// Receipt hashing uses exact bytes, never a JSON reserialization of the model response.
function hashReceipt(observation) {
  const bytes = Buffer.from(observation.receipt.base64, 'base64');
  // sha() is exported by E1; hash() deliberately means canonical structured content here.
  return bytesHash(bytes);
}

const unknownMinutes = () => ({ status: 'not-measured', value: null, reason: 'Not collected.' });
const blankItem = (itemId) => ({ id: itemId, label: 'unrated', reason: '', evidence: [] });

function materialFor(packet, row) {
  const scheduled = packet.plan.input.schedule.find((item) => item.id === row.scheduleId);
  const snapshot = packet.plan.cases.find((item) => item.caseId === scheduled.caseId);
  const reference = packet.plan.input.references.find((item) => item.caseId === scheduled.caseId);
  return {
    rubric: packet.plan.input.rubric,
    reference: {
      version: reference.version,
      issues: reference.issues,
      annotationStatus: referenceStatus(packet.plan, scheduled.caseId),
    },
    sources: snapshot.fixture.sources,
    jurisdiction: snapshot.fixture.jurisdiction,
    criteria: snapshot.fixture.criteria,
    playbookText: snapshot.fixture.playbookText ?? null,
    ...(packet.schemaVersion >= 2 && snapshot.privateCase?.schemaVersion === 2
      ? {
          humanExtractionFidelity: {
            summary: summarizeFidelityReviews(
              packet.extractionFidelity.find((item) => item.caseId === scheduled.caseId)?.reviews ??
                [],
              snapshot.privateCase,
            ),
            reviews:
              packet.extractionFidelity.find((item) => item.caseId === scheduled.caseId)?.reviews ??
              [],
          },
        }
      : {}),
    ...(packet.schemaVersion === 3 && snapshot.privateCase?.schemaVersion === 2
      ? {
          webFidelityAdmission: {
            summary: summarizeWebFidelityAdmission(
              packet.webAdmissions.find((item) => item.caseId === scheduled.caseId).admission,
            ),
            admission: packet.webAdmissions.find((item) => item.caseId === scheduled.caseId)
              .admission,
          },
        }
      : {}),
    ...(snapshot.privateCase?.schemaVersion === 2
      ? {
          originalExtractions: snapshot.privateCase.originalExtractions,
          extractionVerification: {
            mechanical: 'reproduction-recorded-in-packet-not-currently-reverified',
            fidelity: 'not-assessed',
          },
        }
      : {}),
    assessments: row.validated.result.assessments,
    spans: row.validated.spans,
    propositions: row.propositions,
  };
}

/** Explicit processor identity is masked; output prose can still identify a model or method. */
export function createReviewTemplate(packet, reviewerId) {
  validatePacket(packet);
  if (!packet.plan.input.reviewers.some((item) => item.id === reviewerId)) fail();
  const cases = packet.cases
    .filter(
      (row) =>
        row.status === 'completed' &&
        packet.plan.input.schedule
          .find((item) => item.id === row.scheduleId)
          .reviewerIds.includes(reviewerId),
    )
    .map((row) => {
      const material = materialFor(packet, row);
      return {
        scheduleId: row.scheduleId,
        outputSha256: row.outputSha256,
        material,
        review: {
          status: 'unrated',
          independenceAttested: false,
          priorInvolvement: false,
          wholeOutputReviewed: false,
          referenceAccepted: false,
          propositionInventoryComplete: false,
          issues: material.reference.issues.map((issue) => blankItem(issue.id)),
          conclusions: material.assessments
            .filter((item) => item.outcome !== 'unassessed')
            .map((item) => blankItem(item.criterionId)),
          propositions: row.propositions.map((item) => blankItem(item.id)),
          falsePositiveIssues: null,
          incorrectConfidentNonissues: null,
          timing: {
            activeMinutes: unknownMinutes(),
            elapsedMinutes: unknownMinutes(),
            modelWaitMinutes: unknownMinutes(),
            interruptionMinutes: unknownMinutes(),
            finished: false,
            residualErrors: null,
          },
          notes: '',
        },
      };
    });
  return copy({
    schemaVersion: 1,
    kind: 'qualified-review-sheet',
    packetSha256: packet.sha256,
    reviewerId,
    identityMasking: 'explicit-processor-metadata-only-not-verified-blinding',
    cases,
  });
}

function validateReview(review, material) {
  keys(review, [
    'status',
    'independenceAttested',
    'priorInvolvement',
    'wholeOutputReviewed',
    'referenceAccepted',
    'propositionInventoryComplete',
    'issues',
    'conclusions',
    'propositions',
    'falsePositiveIssues',
    'incorrectConfidentNonissues',
    'timing',
    'notes',
  ]);
  oneOf(review.status, ['unrated', 'incomplete', 'rated']);
  for (const flag of [
    'independenceAttested',
    'priorInvolvement',
    'wholeOutputReviewed',
    'referenceAccepted',
    'propositionInventoryComplete',
  ])
    bool(review[flag]);
  text(review.notes, 12000, true);
  const definitions = [
    ['issues', material.reference.issues.map((item) => item.id), ISSUE_LABELS],
    [
      'conclusions',
      material.assessments
        .filter((item) => item.outcome !== 'unassessed')
        .map((item) => item.criterionId),
      CONCLUSION_LABELS,
    ],
    ['propositions', material.propositions.map((item) => item.id), PROPOSITION_LABELS],
  ];
  for (const [dimension, expected, labels] of definitions) {
    const items = list(review[dimension], 200);
    if (items.length !== expected.length) fail();
    unique(items.map((item) => item.id));
    for (const item of items) {
      keys(item, ['id', 'label', 'reason', 'evidence']);
      if (!expected.includes(item.id)) fail();
      oneOf(item.label, labels);
      text(item.reason, 12000, item.label === 'unrated');
      list(item.evidence, 30).forEach((span) => evidence(span, material.sources));
      if (dimension === 'issues') {
        const reference = material.reference.issues.find((issue) => issue.id === item.id);
        if (
          reference.applicability === 'not-applicable'
            ? !['not-applicable', 'unrated'].includes(item.label)
            : item.label === 'not-applicable'
        )
          fail();
        if (
          item.label === 'unassessed' &&
          !material.assessments.some(
            (row) => row.criterionId === reference.criterionId && row.outcome === 'unassessed',
          )
        )
          fail();
      }
      if (review.status === 'rated' && item.label === 'unrated') fail();
    }
  }
  count(review.falsePositiveIssues, true);
  count(review.incorrectConfidentNonissues, true);
  keys(review.timing, [
    'activeMinutes',
    'elapsedMinutes',
    'modelWaitMinutes',
    'interruptionMinutes',
    'finished',
    'residualErrors',
  ]);
  for (const field of [
    'activeMinutes',
    'elapsedMinutes',
    'modelWaitMinutes',
    'interruptionMinutes',
  ])
    measurement(review.timing[field]);
  bool(review.timing.finished);
  count(review.timing.residualErrors, true);
  if (
    review.status === 'rated' &&
    (!review.independenceAttested ||
      review.priorInvolvement ||
      !review.wholeOutputReviewed ||
      !review.referenceAccepted ||
      !review.propositionInventoryComplete ||
      review.falsePositiveIssues === null ||
      review.incorrectConfidentNonissues === null)
  )
    fail();
}

function validateSheet(packet, sheet) {
  keys(sheet, ['schemaVersion', 'kind', 'packetSha256', 'reviewerId', 'identityMasking', 'cases']);
  if (
    sheet.schemaVersion !== 1 ||
    sheet.kind !== 'qualified-review-sheet' ||
    sheet.packetSha256 !== packet.sha256
  )
    fail();
  const template = createReviewTemplate(packet, sheet.reviewerId);
  if (sheet.identityMasking !== template.identityMasking) fail();
  unique(list(sheet.cases, 100).map((item) => item.scheduleId));
  for (const row of sheet.cases) {
    keys(row, ['scheduleId', 'outputSha256', 'material', 'review']);
    const expected = template.cases.find((item) => item.scheduleId === row.scheduleId);
    if (
      !expected ||
      row.outputSha256 !== expected.outputSha256 ||
      hash(row.material) !== hash(expected.material)
    )
      fail();
    validateReview(row.review, expected.material);
  }
}

export function reviewDisagreements(first, second) {
  const result = [];
  for (const dimension of ['issues', 'conclusions', 'propositions']) {
    for (const item of first.review[dimension]) {
      const other = second.review[dimension].find((candidate) => candidate.id === item.id);
      if (item.label !== other.label) result.push({ dimension, id: item.id });
    }
  }
  for (const dimension of ['falsePositiveIssues', 'incorrectConfidentNonissues']) {
    if (first.review[dimension] !== second.review[dimension])
      result.push({ dimension, id: dimension });
  }
  return result;
}

function caseRatings(packet, ratings, scheduleId) {
  const assigned = packet.plan.input.schedule.find((item) => item.id === scheduleId).reviewerIds;
  return assigned.map((reviewerId) =>
    ratings.find((item) => item.reviewerId === reviewerId && item.case.scheduleId === scheduleId),
  );
}

function validateAdjudication(packet, ratings, value) {
  keys(value, ['schemaVersion', 'kind', 'packetSha256', 'cases']);
  if (
    value.schemaVersion !== 1 ||
    value.kind !== 'qualified-review-adjudication' ||
    value.packetSha256 !== packet.sha256
  )
    fail();
  unique(list(value.cases, 100).map((item) => item.scheduleId));
  for (const row of value.cases) {
    keys(row, [
      'scheduleId',
      'adjudicatorId',
      'independenceAttested',
      'priorInvolvement',
      'ratingSha256s',
      'resolutions',
      'notes',
    ]);
    const scheduled = packet.plan.input.schedule.find((item) => item.id === row.scheduleId);
    if (!scheduled || row.adjudicatorId !== scheduled.adjudicatorId) fail();
    const pair = caseRatings(packet, ratings, row.scheduleId);
    bool(row.independenceAttested);
    bool(row.priorInvolvement);
    if (
      !row.independenceAttested ||
      row.priorInvolvement ||
      pair.some((item) => !item || item.case.review.status !== 'rated') ||
      hash(row.ratingSha256s) !== hash(pair.map((item) => item.sha256))
    )
      fail();
    const disagreements = reviewDisagreements(pair[0].case, pair[1].case);
    if (!disagreements.length) fail();
    unique(list(row.resolutions, 300).map((item) => `${item.dimension}:${item.id}`));
    for (const resolution of row.resolutions) {
      keys(resolution, ['dimension', 'id', 'value', 'reason', 'evidence']);
      if (
        !disagreements.some(
          (item) => item.dimension === resolution.dimension && item.id === resolution.id,
        )
      )
        fail();
      const labels = {
        issues: ISSUE_LABELS,
        conclusions: CONCLUSION_LABELS,
        propositions: PROPOSITION_LABELS,
      }[resolution.dimension];
      if (labels) {
        oneOf(resolution.value, labels);
        if (resolution.dimension === 'issues') {
          const reference = packet.plan.input.references
            .find((item) => item.caseId === scheduled.caseId)
            .issues.find((item) => item.id === resolution.id);
          if (
            reference.applicability === 'not-applicable'
              ? !['not-applicable', 'unrated'].includes(resolution.value)
              : resolution.value === 'not-applicable'
          )
            fail();
          if (
            resolution.value === 'unassessed' &&
            !packet.cases
              .find((item) => item.scheduleId === row.scheduleId)
              .validated.result.assessments.some(
                (item) =>
                  item.criterionId === reference.criterionId && item.outcome === 'unassessed',
              )
          )
            fail();
        }
      } else count(resolution.value, true);
      text(resolution.reason, 12000, resolution.value === null);
      const sources = packet.plan.cases.find((item) => item.caseId === scheduled.caseId).fixture
        .sources;
      list(resolution.evidence, 30).forEach((span) => evidence(span, sources));
    }
    text(row.notes, 12000, true);
  }
}

/** A new collection embeds all originals. Adjudication supplements rather than replaces them. */
export function collectReviews(packet, sheets = [], adjudications = []) {
  validatePacket(packet);
  const ratings = [];
  unique(list(sheets, 30).map((sheet) => sheet.reviewerId));
  for (const sheet of sheets) {
    validateSheet(packet, sheet);
    for (const row of sheet.cases) {
      const content = { packetSha256: packet.sha256, reviewerId: sheet.reviewerId, case: row };
      ratings.push({ ...content, sha256: hash(content) });
    }
  }
  const adjudicated = [];
  for (const value of list(adjudications, 100)) {
    validateAdjudication(packet, ratings, value);
    for (const row of value.cases) adjudicated.push({ ...copy(row), sha256: hash(row) });
  }
  unique(adjudicated.map((item) => item.scheduleId));
  return seal('qualified-review-collection', {
    packet,
    sheets: copy(sheets),
    ratings,
    adjudications: copy(adjudications),
    adjudicated,
  });
}

export function validateCollection(collection) {
  openSeal(collection, 'qualified-review-collection', [
    'packet',
    'sheets',
    'ratings',
    'adjudications',
    'adjudicated',
  ]);
  const reconstructed = collectReviews(
    collection.packet,
    collection.sheets,
    collection.adjudications,
  );
  if (reconstructed.sha256 !== collection.sha256) fail();
  return collection;
}

export function createAdjudicationTemplate(collection) {
  validateCollection(collection);
  const cases = [];
  for (const scheduled of collection.packet.plan.input.schedule) {
    const pair = caseRatings(collection.packet, collection.ratings, scheduled.id);
    if (pair.some((item) => !item || item.case.review.status !== 'rated')) continue;
    const disagreements = reviewDisagreements(pair[0].case, pair[1].case);
    if (!disagreements.length) continue;
    cases.push({
      scheduleId: scheduled.id,
      adjudicatorId: scheduled.adjudicatorId,
      independenceAttested: false,
      priorInvolvement: false,
      ratingSha256s: pair.map((item) => item.sha256),
      resolutions: disagreements.map((item) => ({
        ...item,
        value: null,
        reason: '',
        evidence: [],
      })),
      notes: '',
    });
  }
  return {
    schemaVersion: 1,
    kind: 'qualified-review-adjudication',
    packetSha256: collection.packet.sha256,
    cases,
  };
}
