import { canonical, sha } from './harness.mjs';
import { validateDocxCase } from './docx-cases.mjs';
import {
  bool,
  copy,
  count,
  digest,
  fail,
  hash,
  id,
  keys,
  list,
  oneOf,
  openSeal,
  seal,
  text,
  unique,
} from './review-schema.mjs';

export const FIDELITY_DIMENSIONS = Object.freeze([
  'body-and-unicode',
  'reading-order-and-tables',
  'numbering-and-crossrefs',
  'fields',
  'revisions-and-moves',
  'headers-and-footers',
  'notes',
  'comments',
  'drawings-and-textboxes',
  'hidden-and-alternate-content',
  'source-role',
]);
export const FIDELITY_STATUSES = Object.freeze([
  'not-reviewed',
  'partial',
  'scope-reviewed-no-discrepancy',
  'sample-reviewed-no-discrepancy',
  'scope-reviewed-with-exclusions',
  'discrepancies-recorded',
]);
const CHECK_STATUSES = [
  'matches-for-scope',
  'discrepancy',
  'not-applicable',
  'not-assessed',
  'outside-scope',
];
const SEMANTICS = Object.freeze({
  originalIdentity: 'exact-content-digest-not-authenticated',
  mechanicalVerification: 'historical-reproduction-record-not-a-current-rerun',
  humanReview: 'scope-specific-self-attested-not-independent-certification',
  reviewerQualifications: 'not-verified',
  originalLocators: 'reviewer-description-not-machine-resolvable-anchors',
  legalAcceptance: 'not-assessed',
});
const WARNINGS_BY_DIMENSION = Object.freeze({
  'reading-order-and-tables': ['TABLES_FLATTENED_TO_TEXT_WITHOUT_LAYOUT'],
  'numbering-and-crossrefs': ['LIST_NUMBERING_NOT_RENDERED'],
  fields: ['FIELD_RESULTS_ONLY_NOT_RECALCULATED'],
  'revisions-and-moves': ['TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED'],
  'headers-and-footers': ['HEADERS_AND_FOOTERS_OMITTED'],
  notes: ['FOOTNOTES_AND_ENDNOTES_OMITTED'],
  comments: ['COMMENTS_OMITTED'],
  'drawings-and-textboxes': ['IMAGES_AND_DRAWINGS_NOT_RENDERED', 'TEXT_BOXES_FLATTENED'],
  'hidden-and-alternate-content': [
    'HIDDEN_TEXT_INCLUDED',
    'ALTERNATIVE_DOCUMENT_PARTS_OMITTED',
    'ALTERNATE_CONTENT_FALLBACK_ONLY',
  ],
});

function validateAssignment(value) {
  keys(value, ['reviewer', 'scope']);
  keys(value.reviewer, ['id', 'name', 'experience']);
  id(value.reviewer.id);
  text(value.reviewer.name, 256);
  text(value.reviewer.experience, 4096);
  keys(value.scope, ['id', 'revisionState', 'revisionNotes', 'contentScope']);
  id(value.scope.id);
  oneOf(value.scope.revisionState, ['insertions-included-deletions-omitted', 'other', 'unknown']);
  text(value.scope.revisionNotes, 4096, value.scope.revisionState !== 'other');
  text(value.scope.contentScope, 4096);
}

function sourcePins(artifact) {
  return artifact.input.sources.map((source, index) => {
    const extraction = artifact.originalExtractions[index];
    return {
      sourceId: source.id,
      originalFile: `${source.id}.docx`,
      textFile: `${source.id}.txt`,
      warningsFile: `${source.id}.warnings.json`,
      originalSha256: extraction.original.sha256,
      originalByteLength: extraction.original.byteLength,
      originalMediaType: extraction.original.mediaType,
      originalExtractionSha256: extraction.sha256,
      textSha256: extraction.extraction.textSha256,
      textByteLength: extraction.extraction.utf8Bytes,
      warningsSha256: hash(extraction.extraction.warnings),
    };
  });
}

/** Pure metadata creation. Its caller must verify/copy real original bytes before exporting. */
export function createFidelityPacket(docxCase, assignment) {
  validateDocxCase(docxCase);
  validateAssignment(assignment);
  return validateFidelityPacket(
    seal('private-extraction-fidelity-packet', {
      privateCase: docxCase,
      assignment,
      sources: sourcePins(docxCase),
      semantics: SEMANTICS,
    }),
  );
}

/** Historical consistency only; neither this function nor JSON hashes open a DOCX viewer. */
export function validateFidelityPacket(packet) {
  openSeal(packet, 'private-extraction-fidelity-packet', [
    'privateCase',
    'assignment',
    'sources',
    'semantics',
  ]);
  validateDocxCase(packet.privateCase);
  validateAssignment(packet.assignment);
  if (
    canonical(packet.sources) !== canonical(sourcePins(packet.privateCase)) ||
    canonical(packet.semantics) !== canonical(SEMANTICS)
  )
    fail();
  return packet;
}

function blankReview() {
  return {
    completion: 'not-started',
    coverage: 'unknown',
    application: { name: '', version: '' },
    revisionView: 'unknown',
    revisionNotes: '',
    originalOpened: false,
    extractedTextRead: false,
    warningsReviewed: false,
    comparedExactOriginal: false,
    checks: FIDELITY_DIMENSIONS.map((dimension) => ({
      dimension,
      status: 'not-assessed',
      reason: '',
    })),
    findings: [],
    notes: '',
  };
}

export function createFidelityReviewTemplate(packet) {
  validateFidelityPacket(packet);
  return {
    schemaVersion: 1,
    kind: 'private-extraction-fidelity-sheet',
    packetSha256: packet.sha256,
    reviewerId: packet.assignment.reviewer.id,
    sources: packet.sources.map((source) => ({ sourceId: source.sourceId, review: blankReview() })),
  };
}

function validateFinding(value, source, review) {
  keys(value, [
    'id',
    'dimension',
    'severity',
    'originalLocator',
    'description',
    'extractionEvidence',
  ]);
  id(value.id);
  oneOf(value.dimension, FIDELITY_DIMENSIONS);
  oneOf(value.severity, ['material', 'minor', 'unknown']);
  text(value.originalLocator, 4096);
  text(value.description, 12000);
  if (review.checks.find((check) => check.dimension === value.dimension)?.status !== 'discrepancy')
    fail();
  if (value.extractionEvidence !== null) {
    const evidence = value.extractionEvidence;
    keys(evidence, ['startByte', 'endByte', 'quote']);
    count(evidence.startByte);
    count(evidence.endByte);
    text(evidence.quote);
    const bytes = Buffer.from(source.normalizedText, 'utf8');
    if (
      evidence.startByte >= evidence.endByte ||
      evidence.endByte > bytes.length ||
      !bytes.subarray(evidence.startByte, evidence.endByte).equals(Buffer.from(evidence.quote))
    )
      fail();
  }
}

function validateSourceReview(review, source, scope) {
  keys(review, [
    'completion',
    'coverage',
    'application',
    'revisionView',
    'revisionNotes',
    'originalOpened',
    'extractedTextRead',
    'warningsReviewed',
    'comparedExactOriginal',
    'checks',
    'findings',
    'notes',
  ]);
  oneOf(review.completion, ['not-started', 'partial', 'complete']);
  oneOf(review.coverage, ['whole-source', 'sample', 'unknown']);
  keys(review.application, ['name', 'version']);
  text(review.application.name, 256, true);
  text(review.application.version, 256, true);
  oneOf(review.revisionView, ['no-markup', 'all-markup', 'original', 'other', 'unknown']);
  text(review.revisionNotes, 4096, review.revisionView !== 'other');
  text(review.notes, 12000, true);
  const attestations = [
    'originalOpened',
    'extractedTextRead',
    'warningsReviewed',
    'comparedExactOriginal',
  ];
  for (const field of attestations) bool(review[field]);
  list(review.checks, FIDELITY_DIMENSIONS.length);
  if (canonical(review.checks.map((check) => check?.dimension)) !== canonical(FIDELITY_DIMENSIONS))
    fail();
  for (const check of review.checks) {
    keys(check, ['dimension', 'status', 'reason']);
    oneOf(check.status, CHECK_STATUSES);
    text(check.reason, 4096, check.status === 'not-assessed');
    if (
      check.status === 'not-applicable' &&
      (WARNINGS_BY_DIMENSION[check.dimension] ?? []).some((warning) =>
        source.extractionWarnings.includes(warning),
      )
    )
      fail();
    if (
      ['body-and-unicode', 'revisions-and-moves'].includes(check.dimension) &&
      ['not-applicable', 'outside-scope'].includes(check.status)
    )
      fail();
  }
  list(review.findings, 100);
  unique(review.findings.map((finding) => finding?.id));
  for (const finding of review.findings) validateFinding(finding, source, review);
  for (const check of review.checks) {
    if (
      check.status === 'discrepancy' &&
      !review.findings.some((finding) => finding.dimension === check.dimension)
    )
      fail();
  }
  if (review.completion === 'not-started') {
    if (
      attestations.some((field) => review[field]) ||
      review.coverage !== 'unknown' ||
      review.findings.length ||
      review.checks.some((check) => check.status !== 'not-assessed')
    )
      fail();
  }
  if (review.completion === 'complete') {
    if (
      attestations.some((field) => !review[field]) ||
      !review.application.name.trim() ||
      !review.application.version.trim() ||
      review.revisionView === 'unknown' ||
      scope.revisionState === 'unknown' ||
      review.coverage === 'unknown' ||
      review.checks.some((check) => check.status === 'not-assessed')
    )
      fail();
    if (
      scope.revisionState === 'insertions-included-deletions-omitted' &&
      source.extractionWarnings.includes(
        'TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED',
      ) &&
      review.revisionView === 'original' &&
      review.checks.find((check) => check.dimension === 'revisions-and-moves').status ===
        'matches-for-scope'
    )
      fail();
  }
}

function validateSheet(packet, sheet) {
  keys(sheet, ['schemaVersion', 'kind', 'packetSha256', 'reviewerId', 'sources']);
  if (
    sheet.schemaVersion !== 1 ||
    sheet.kind !== 'private-extraction-fidelity-sheet' ||
    sheet.packetSha256 !== packet.sha256 ||
    sheet.reviewerId !== packet.assignment.reviewer.id
  )
    fail();
  list(sheet.sources, 2);
  if (sheet.sources.length !== packet.sources.length) fail();
  for (const [index, entry] of sheet.sources.entries()) {
    keys(entry, ['sourceId', 'review']);
    if (entry.sourceId !== packet.sources[index].sourceId) fail();
    validateSourceReview(
      entry.review,
      packet.privateCase.input.sources[index],
      packet.assignment.scope,
    );
  }
}

function sourceStatus(review) {
  if (review.findings.length) return 'discrepancies-recorded';
  if (review.completion === 'not-started') return 'not-reviewed';
  if (review.completion !== 'complete') return 'partial';
  if (review.checks.some((check) => check.status === 'outside-scope'))
    return 'scope-reviewed-with-exclusions';
  if (review.coverage === 'sample') return 'sample-reviewed-no-discrepancy';
  return 'scope-reviewed-no-discrepancy';
}

function reviewSummary(packet, sheet) {
  const sources = sheet.sources.map((entry) => ({
    sourceId: entry.sourceId,
    status: sourceStatus(entry.review),
    coverage: entry.review.coverage,
    checks: Object.fromEntries(
      CHECK_STATUSES.map((status) => [
        status,
        entry.review.checks.filter((check) => check.status === status).length,
      ]),
    ),
    findings: Object.fromEntries(
      ['material', 'minor', 'unknown'].map((severity) => [
        severity,
        entry.review.findings.filter((finding) => finding.severity === severity).length,
      ]),
    ),
  }));
  const statuses = sources.map((source) => source.status);
  const status = statuses.includes('discrepancies-recorded')
    ? 'discrepancies-recorded'
    : statuses.every((value) => value === 'not-reviewed')
      ? 'not-reviewed'
      : statuses.some((value) => ['not-reviewed', 'partial'].includes(value))
        ? 'partial'
        : statuses.includes('scope-reviewed-with-exclusions')
          ? 'scope-reviewed-with-exclusions'
          : statuses.includes('sample-reviewed-no-discrepancy')
            ? 'sample-reviewed-no-discrepancy'
            : 'scope-reviewed-no-discrepancy';
  return {
    status,
    privateCaseSha256: packet.privateCase.sha256,
    packetSha256: packet.sha256,
    scopeSha256: hash(packet.assignment.scope),
    sources,
  };
}

/** Preserve the submitted original sheet. The caller separately verifies actual bundle files. */
export function collectFidelityReview(packet, sheet) {
  validateFidelityPacket(packet);
  validateSheet(packet, sheet);
  return validateFidelityReview(
    seal('private-extraction-fidelity-review', {
      packet,
      sheet,
      sheetSha256: hash(sheet),
      summary: reviewSummary(packet, sheet),
      semantics: SEMANTICS,
    }),
  );
}

export function validateFidelityReview(record, expectedCase) {
  openSeal(record, 'private-extraction-fidelity-review', [
    'packet',
    'sheet',
    'sheetSha256',
    'summary',
    'semantics',
  ]);
  validateFidelityPacket(record.packet);
  validateSheet(record.packet, record.sheet);
  digest(record.sheetSha256);
  if (
    record.sheetSha256 !== hash(record.sheet) ||
    canonical(record.summary) !== canonical(reviewSummary(record.packet, record.sheet)) ||
    canonical(record.semantics) !== canonical(SEMANTICS)
  )
    fail();
  if (expectedCase !== undefined) {
    validateDocxCase(expectedCase);
    if (record.packet.privateCase.sha256 !== expectedCase.sha256) fail();
  }
  return record;
}

/** Export only digests, enums and counts. Distinct scopes/reviewers are preserved, never averaged. */
export function summarizeFidelityReviews(records, expectedCase) {
  validateDocxCase(expectedCase);
  list(records, 10);
  for (const record of records) validateFidelityReview(record, expectedCase);
  unique(records.map((record) => record.packet.assignment.reviewer.id));
  unique(records.map((record) => record.sha256));
  const entries = records.map((record) => ({
    reviewSha256: record.sha256,
    packetSha256: record.packet.sha256,
    reviewerSha256: hash(record.packet.assignment.reviewer.id),
    scopeSha256: record.summary.scopeSha256,
    status: record.summary.status,
    sources: record.summary.sources.map(({ sourceId, ...summary }) => ({
      sourceSha256: sha(sourceId),
      ...copy(summary),
    })),
  }));
  return {
    humanExtractionFidelity: records.length
      ? 'scope-specific-self-attested-reviews-recorded'
      : 'not-assessed',
    privateCaseSha256: expectedCase.sha256,
    reviewerQualifications: 'not-verified',
    legalAcceptance: 'not-assessed',
    records: records.length,
    scopes: new Set(records.map((record) => record.summary.scopeSha256)).size,
    statuses: Object.fromEntries(
      FIDELITY_STATUSES.map((status) => [
        status,
        records.filter((record) => record.summary.status === status).length,
      ]),
    ),
    reviews: entries,
  };
}
