import {
  assertContract,
  FIDELITY_DIMENSIONS,
  FIDELITY_PREVIEW_POLICY_VERSION,
  FIDELITY_EXPORT_MAX_BYTES,
  type CreateFidelityReviewInput,
  type DocumentDetail,
  type FidelityBinding,
  type FidelityReview,
  type FidelityWorkspace,
  type FidelityExport,
} from '@open-legal-workbench/contracts';

export type FidelityErrorCode =
  | 'INVALID_FIDELITY_REVIEW'
  | 'FIDELITY_BINDING_MISMATCH'
  | 'FIDELITY_REQUEST_CONFLICT'
  | 'FIDELITY_REVIEW_LIMIT'
  | 'INVALID_FIDELITY_EXPORT'
  | 'FIDELITY_EXPORT_LIMIT';
export class FidelityError extends Error {
  constructor(readonly code: FidelityErrorCode) {
    super(code);
    this.name = 'FidelityError';
  }
}
export type FidelitySha256 = (bytes: Uint8Array) => string;
const encoder = new TextEncoder();
const fail = (): never => {
  throw new FidelityError('INVALID_FIDELITY_REVIEW');
};
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(',')}}`;
  return JSON.stringify(value);
};
const hash = (value: unknown, sha256: FidelitySha256) => sha256(encoder.encode(canonical(value)));

const WARNINGS_BY_DIMENSION: Readonly<
  Partial<Record<(typeof FIDELITY_DIMENSIONS)[number], readonly string[]>>
> = {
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
};

/** Pins immutable original and extraction identities separately; warnings are comparison material. */
export function fidelityBinding(document: DocumentDetail, sha256: FidelitySha256): FidelityBinding {
  assertContract('document-detail', document);
  const d = document.documentVersion,
    e = document.extractionVersion;
  if (
    d.mediaType !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    d.id !== document.id ||
    d.matterId !== document.matterId ||
    d.byteLength !== document.byteLength ||
    d.mediaType !== document.mediaType ||
    e.documentVersionId !== d.id ||
    e.documentContentSha256 !== d.contentSha256 ||
    !e.normalizedText.isWellFormed() ||
    e.normalizedText.includes('\0') ||
    sha256(encoder.encode(e.normalizedText)) !== e.textSha256
  )
    fail();
  const binding = {
    documentVersionId: d.id,
    documentContentSha256: d.contentSha256,
    originalByteLength: d.byteLength,
    extractionVersionId: e.id,
    extractionTextSha256: e.textSha256,
    extractorId: e.extractorId,
    extractorVersion: e.extractorVersion,
    configurationSha256: e.configurationSha256,
    warningsSha256: hash(document.warnings, sha256),
  };
  assertContract('fidelity-binding', binding);
  return Object.freeze(binding);
}

/** Stable across JSONB key order; the retry token is not part of the argument digest. */
export function fidelitySubmissionSha256(
  input: CreateFidelityReviewInput,
  sha256: FidelitySha256,
): string {
  assertContract('create-fidelity-review-input', input);
  return hash(
    { binding: input.binding, scope: input.scope, review: input.review, display: input.display },
    sha256,
  );
}

function validateReview(
  input: CreateFidelityReviewInput,
  document: DocumentDetail,
): FidelityReview['status'] {
  const { review, scope } = input;
  if (
    !input.display.limitationsAcknowledged ||
    !scope.contentScope.trim() ||
    (scope.revisionState === 'other' && !scope.revisionNotes.trim()) ||
    (review.revisionView === 'other' && !review.revisionNotes.trim()) ||
    review.checks.some((check, i) => check.dimension !== FIDELITY_DIMENSIONS[i])
  )
    fail();
  for (const check of review.checks) {
    if (check.status !== 'not-assessed' && !check.reason.trim()) fail();
    if (
      ['body-and-unicode', 'revisions-and-moves'].includes(check.dimension) &&
      ['not-applicable', 'outside-scope'].includes(check.status)
    )
      fail();
    if (
      check.status === 'not-applicable' &&
      WARNINGS_BY_DIMENSION[check.dimension]?.some((warning) => document.warnings.includes(warning))
    )
      fail();
    if (
      check.status === 'discrepancy' &&
      !review.findings.some((finding) => finding.dimension === check.dimension)
    )
      fail();
  }
  if (new Set(review.findings.map((finding) => finding.id)).size !== review.findings.length) fail();
  const bytes = encoder.encode(document.extractionVersion.normalizedText);
  for (const finding of review.findings) {
    if (
      !finding.originalLocator.trim() ||
      !finding.description.trim() ||
      review.checks.find((check) => check.dimension === finding.dimension)?.status !== 'discrepancy'
    )
      fail();
    const evidence = finding.extractionEvidence;
    if (evidence) {
      if (
        !evidence.quote.isWellFormed() ||
        evidence.startByte >= evidence.endByte ||
        evidence.endByte > bytes.length
      )
        fail();
      let quote: string;
      try {
        quote = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          bytes.slice(evidence.startByte, evidence.endByte),
        );
      } catch {
        return fail();
      }
      if (quote !== evidence.quote) fail();
    }
  }
  const attestations = [
    review.originalOpened,
    review.extractedTextRead,
    review.warningsReviewed,
    review.comparedExactOriginal,
  ];
  if (
    review.completion === 'not-started' &&
    (attestations.some(Boolean) ||
      review.coverage !== 'unknown' ||
      review.findings.length ||
      review.checks.some((check) => check.status !== 'not-assessed'))
  )
    fail();
  if (review.completion === 'complete') {
    if (
      attestations.some((value) => !value) ||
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
      document.warnings.includes('TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED') &&
      review.revisionView === 'original' &&
      review.checks.find((check) => check.dimension === 'revisions-and-moves')?.status ===
        'matches-for-scope'
    )
      fail();
  }
  if (review.findings.length) return 'discrepancies-recorded';
  if (review.completion === 'not-started') return 'not-reviewed';
  if (review.completion !== 'complete') return 'partial';
  if (review.checks.some((check) => check.status === 'outside-scope'))
    return 'scope-reviewed-with-exclusions';
  if (review.coverage === 'sample') return 'sample-reviewed-no-discrepancy';
  return 'scope-reviewed-no-discrepancy';
}

/** Current authorization and server attribution belong to the caller's transaction. */
export function createFidelityReview(
  document: DocumentDetail,
  input: CreateFidelityReviewInput,
  author: { id: string; principalId: string; createdAt: string },
  sha256: FidelitySha256,
): FidelityReview {
  assertContract('create-fidelity-review-input', input);
  if (canonical(input.binding) !== canonical(fidelityBinding(document, sha256)))
    throw new FidelityError('FIDELITY_BINDING_MISMATCH');
  const record = {
    schemaVersion: 1 as const,
    id: author.id,
    matterId: document.matterId,
    createdBy: author.principalId,
    createdAt: author.createdAt,
    requestId: input.requestId,
    submissionSha256: fidelitySubmissionSha256(input, sha256),
    binding: input.binding,
    scope: input.scope,
    review: input.review,
    display: { ...input.display, previewPolicyVersion: FIDELITY_PREVIEW_POLICY_VERSION },
    status: validateReview(input, document),
    humanReview: 'scope-specific-self-attestation' as const,
    legalAcceptance: 'not-assessed' as const,
  };
  assertContract('fidelity-review', record);
  return structuredClone(record);
}

/** Reconstruct historical metadata against the immutable source instead of trusting stored summaries. */
export function validateFidelityReview(
  record: FidelityReview,
  document: DocumentDetail,
  sha256: FidelitySha256,
): FidelityReview {
  assertContract('fidelity-review', record);
  const expected = createFidelityReview(
    document,
    {
      requestId: record.requestId,
      binding: record.binding,
      scope: record.scope,
      review: record.review,
      display: { limitationsAcknowledged: record.display.limitationsAcknowledged },
    },
    { id: record.id, principalId: record.createdBy, createdAt: record.createdAt },
    sha256,
  );
  if (canonical(expected) !== canonical(record)) fail();
  return expected;
}

const exportSemantics = Object.freeze({
  history: 'complete-authorized-source-history-at-export' as const,
  authority: 'authenticated-source-read-at-export-not-offline-authority' as const,
  integrity: 'content-digest-not-signature' as const,
  admission: 'not-assessed' as const,
});

/** Snapshot all observations, including partial and discrepant records. No admission is implied. */
export function createFidelityExport(
  workspace: FidelityWorkspace,
  author: { principalId: string; exportedAt: string },
  sha256: FidelitySha256,
): FidelityExport {
  assertContract('fidelity-workspace', workspace);
  if (canonical(workspace.binding) !== canonical(fidelityBinding(workspace.document, sha256)))
    throw new FidelityError('INVALID_FIDELITY_EXPORT');
  const records = workspace.records.map((record) =>
    validateFidelityReview(record, workspace.document, sha256),
  );
  const identities = new Set<string>();
  const submissions = new Set<string>();
  for (const [index, record] of records.entries()) {
    const previous = records[index - 1];
    const submission = `${record.createdBy}:${record.requestId}`;
    if (
      identities.has(record.id) ||
      submissions.has(submission) ||
      (previous &&
        (previous.createdAt > record.createdAt ||
          (previous.createdAt === record.createdAt && previous.id >= record.id)))
    )
      throw new FidelityError('INVALID_FIDELITY_EXPORT');
    identities.add(record.id);
    submissions.add(submission);
  }
  const content = {
    schemaVersion: 1 as const,
    kind: 'web-extraction-fidelity-export' as const,
    exportedAt: author.exportedAt,
    exportedBy: author.principalId,
    document: workspace.document,
    binding: workspace.binding,
    records,
    historySha256: hash(records, sha256),
    semantics: exportSemantics,
  };
  const result = { ...content, sha256: hash(content, sha256) };
  assertContract('fidelity-export', result);
  if (encoder.encode(canonical(result)).byteLength > FIDELITY_EXPORT_MAX_BYTES)
    throw new FidelityError('FIDELITY_EXPORT_LIMIT');
  return structuredClone(result);
}

/** Offline consumers can check frozen content, not current access or authenticated provenance. */
export function validateFidelityExport(
  value: FidelityExport,
  sha256: FidelitySha256,
): FidelityExport {
  assertContract('fidelity-export', value);
  const expected = createFidelityExport(
    { document: value.document, binding: value.binding, records: value.records },
    { principalId: value.exportedBy, exportedAt: value.exportedAt },
    sha256,
  );
  if (canonical(expected) !== canonical(value)) throw new FidelityError('INVALID_FIDELITY_EXPORT');
  return expected;
}
