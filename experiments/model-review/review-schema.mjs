import { canonical, sha, MAX_JSON_BYTES } from './harness.mjs';

export const fail = () => {
  throw new Error('QUALIFIED_REVIEW_INPUT_INVALID');
};
export const JURISDICTIONS = ['england-wales', 'scotland', 'northern-ireland', 'ireland'];
export const ISSUE_LABELS = [
  'covered',
  'partial',
  'missed',
  'not-applicable',
  'unassessed',
  'unrated',
];
export const CONCLUSION_LABELS = [
  'supported',
  'contradicted',
  'missing-evidence',
  'omitted-exception-amendment',
  'outside-context',
  'unrated',
];
export const PROPOSITION_LABELS = [
  'supported',
  'contradicted',
  'insufficient',
  'outside-context',
  'unrated',
];

export function keys(value, required, optional = []) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !required.every((key) => Object.hasOwn(value, key)) ||
    !Object.keys(value).every((key) => [...required, ...optional].includes(key))
  )
    fail();
}
export function text(value, maximum = 12000, empty = false) {
  if (
    typeof value !== 'string' ||
    !value.isWellFormed() ||
    (!empty && !value.trim()) ||
    Array.from(value).length > maximum
  )
    fail();
  return value;
}
export function id(value) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(text(value, 64))) fail();
  return value;
}
export function digest(value) {
  if (!/^[a-f0-9]{64}$/.test(value)) fail();
  return value;
}
export function list(value, maximum = 100) {
  if (!Array.isArray(value) || value.length > maximum) fail();
  return value;
}
export function unique(values) {
  if (new Set(values).size !== values.length) fail();
}
export function oneOf(value, values) {
  if (!values.includes(value)) fail();
  return value;
}
export function bool(value) {
  if (typeof value !== 'boolean') fail();
}
export function count(value, nullable = false) {
  if (nullable && value === null) return;
  if (!Number.isSafeInteger(value) || value < 0) fail();
}
export const hash = (value) => sha(canonical(value));
export const copy = (value) => JSON.parse(JSON.stringify(value));

/** These hashes provide content integrity, not signatures or identity verification. */
export function seal(kind, content, schemaVersion = 1) {
  const value = { schemaVersion, kind, ...content };
  if (Buffer.byteLength(canonical(value)) > MAX_JSON_BYTES - 256) fail();
  return copy({ ...value, sha256: hash(value) });
}
export function openSeal(value, kind, fields, versions = [1]) {
  keys(value, ['schemaVersion', 'kind', ...fields, 'sha256']);
  if (!versions.includes(value.schemaVersion) || value.kind !== kind) fail();
  const { sha256, ...content } = value;
  digest(sha256);
  if (hash(content) !== sha256 || Buffer.byteLength(canonical(value)) > MAX_JSON_BYTES) fail();
  return value;
}

export function measurement(value) {
  keys(value, ['status', 'value', 'reason']);
  oneOf(value.status, ['reported', 'not-measured', 'not-applicable']);
  if (value.status === 'reported') {
    if (typeof value.value !== 'number' || !Number.isFinite(value.value) || value.value < 0) fail();
    if (value.reason !== null) text(value.reason, 1000);
  } else {
    if (value.value !== null) fail();
    text(value.reason, 1000);
  }
}

export function evidence(value, sources) {
  keys(value, ['sourceId', 'startByte', 'endByte', 'quote']);
  id(value.sourceId);
  count(value.startByte);
  count(value.endByte);
  text(value.quote);
  const source = sources.find((item) => item.id === value.sourceId);
  if (!source || value.startByte >= value.endByte) fail();
  const bytes = Buffer.from(source.normalizedText, 'utf8');
  if (value.endByte > bytes.length) fail();
  const quoteBytes = Buffer.from(value.quote, 'utf8');
  if (!bytes.subarray(value.startByte, value.endByte).equals(quoteBytes)) fail();
}

export function validatePlanInput(value) {
  keys(value, [
    'schemaVersion',
    'evaluationId',
    'objective',
    'rubric',
    'reviewers',
    'references',
    'schedule',
  ]);
  if (![1, 2].includes(value.schemaVersion)) fail();
  id(value.evaluationId);
  text(value.objective);
  keys(value.rubric, [
    'version',
    'issueCoverage',
    'unsupportedConclusions',
    'propositionSupport',
    'correctionTime',
    'completionDefinition',
  ]);
  id(value.rubric.version);
  for (const name of [
    'issueCoverage',
    'unsupportedConclusions',
    'propositionSupport',
    'correctionTime',
    'completionDefinition',
  ])
    text(value.rubric[name]);
  const reviewers = list(value.reviewers, 30);
  if (reviewers.length < 3) fail();
  for (const reviewer of reviewers) {
    keys(reviewer, [
      'id',
      'name',
      'qualifications',
      'jurisdictions',
      'conflicts',
      'qualifiedForContractReview',
    ]);
    id(reviewer.id);
    text(reviewer.name, 256);
    text(reviewer.qualifications);
    keys(reviewer.conflicts, ['declared', 'details']);
    bool(reviewer.conflicts.declared);
    text(reviewer.conflicts.details, 12000, true);
    bool(reviewer.qualifiedForContractReview);
    if (!list(reviewer.jurisdictions, 4).length) fail();
    reviewer.jurisdictions.forEach((item) => oneOf(item, JURISDICTIONS));
    unique(reviewer.jurisdictions);
  }
  unique(reviewers.map((item) => item.id));
  const references = list(value.references, 40);
  if (!references.length) fail();
  for (const reference of references) {
    keys(reference, [
      'caseId',
      ...(value.schemaVersion === 1 ? ['fixtureId'] : ['privateCaseSha256']),
      'version',
      'author',
      'reviewAttestations',
      'issues',
    ]);
    id(reference.caseId);
    if (value.schemaVersion === 1) id(reference.fixtureId);
    else digest(reference.privateCaseSha256);
    id(reference.version);
    text(reference.author, 256);
    for (const review of list(reference.reviewAttestations, 30)) {
      keys(review, ['reviewerId', 'approved', 'notes']);
      if (!reviewers.some((item) => item.id === review.reviewerId)) fail();
      bool(review.approved);
      text(review.notes, 12000, true);
    }
    unique(reference.reviewAttestations.map((item) => item.reviewerId));
    for (const issue of list(reference.issues, 100)) {
      keys(issue, [
        'id',
        'criterionId',
        'applicability',
        'materiality',
        'description',
        'evidence',
        'exceptions',
        'acceptableInterpretations',
      ]);
      id(issue.id);
      id(issue.criterionId);
      text(issue.description);
      oneOf(issue.applicability, ['applicable', 'not-applicable']);
      oneOf(issue.materiality, ['critical', 'material', 'other']);
      list(issue.evidence, 30);
      list(issue.exceptions, 30).forEach((item) => text(item));
      list(issue.acceptableInterpretations, 30).forEach((item) => text(item));
    }
    unique(reference.issues.map((item) => item.id));
  }
  unique(references.map((item) => item.caseId));
  const schedule = list(value.schedule, 100);
  if (!schedule.length) fail();
  for (const row of schedule) {
    keys(row, ['id', 'caseId', 'comparatorId', 'reviewerIds', 'adjudicatorId']);
    id(row.id);
    id(row.caseId);
    id(row.comparatorId);
    id(row.adjudicatorId);
    if (!references.some((item) => item.caseId === row.caseId)) fail();
    if (list(row.reviewerIds, 2).length !== 2) fail();
    row.reviewerIds.forEach(id);
    const assigned = [...row.reviewerIds, row.adjudicatorId];
    unique(assigned);
    if (!assigned.every((who) => reviewers.some((item) => item.id === who))) fail();
    if (
      assigned.some((who) => {
        const reviewer = reviewers.find((item) => item.id === who);
        return reviewer.conflicts.declared || !reviewer.qualifiedForContractReview;
      })
    )
      fail();
  }
  unique(schedule.map((item) => item.id));
  if (!references.every((reference) => schedule.some((row) => row.caseId === reference.caseId)))
    fail();
  return value;
}
