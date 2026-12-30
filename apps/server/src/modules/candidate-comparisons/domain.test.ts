import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type {
  CandidateComparison,
  CreateCandidateObservationInput,
} from '@open-legal-workbench/contracts';
import { createSourceSpan } from '../evidence/index.js';
import { createCandidateDocx } from '../../test-support/candidate-docx.js';
import {
  buildCandidateComparison,
  candidateComparisonConfigurationSha256,
  candidateObservationSubmissionSha256,
  createCandidateObservation,
  validateCandidateComparison,
  validateCandidateObservation,
  type CandidateComparisonExtraction,
  type CandidateComparisonSource,
} from './index.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = (text: string) => sha256(Buffer.from(text));
const now = '2026-10-29T12:00:00.000Z';

/** Owned source and parser observations test domain semantics; they do not establish DOCX fidelity. */
function fixture() {
  const originalText = '\ufeffÉire 😀 e\u0301 notice; notice.\nUnchanged paragraph.';
  const replacementText = 'é ⇢ e\u0301';
  const startByte = Buffer.byteLength(originalText.slice(0, originalText.indexOf('notice')));
  const endByte = startByte + Buffer.byteLength('notice');
  const finalText = originalText.replace('notice', replacementText);
  const originalBytes = createCandidateDocx(originalText);
  const finalBytes = createCandidateDocx(finalText);
  const matterId = randomUUID(),
    reviewId = randomUUID(),
    principalId = randomUUID();
  const inputSetSha256 = digest('Owned immutable full review input set.');
  const documentVersion = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    matterId,
    contentSha256: sha256(originalBytes),
    mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    byteLength: originalBytes.length,
    createdAt: now,
  };
  const extractionVersion = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText: originalText,
    textSha256: digest(originalText),
    textEncoding: 'utf-8' as const,
    extractorId: 'open-legal-workbench-stdlib-text',
    extractorVersion: '1.0.0',
    configurationSha256: candidateComparisonConfigurationSha256(sha256),
    createdAt: now,
  };
  const target = createSourceSpan(
    { id: randomUUID(), documentVersion, extractionVersion, startByte, endByte, createdAt: now },
    sha256,
  );
  const proposal = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    reviewId,
    findingId: randomUUID(),
    findingContentVersion: 1 as const,
    inputSetSha256,
    target,
    createdBy: principalId,
    createdAt: now,
    reviewRevision: 2,
  };
  const version = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    proposalId: proposal.id,
    reviewId,
    inputSetSha256,
    contentVersion: 1,
    replacementText,
    replacementSha256: digest(replacementText),
    rationale: 'Owned exact replacement.',
    createdBy: principalId,
    createdAt: now,
    reviewRevision: 2,
  };
  const runId = randomUUID(),
    manifestSha256 = digest('Owned preparation manifest');
  const source = {
    inspection: {
      candidateId: randomUUID(),
      runId,
      approval: 'unapproved',
      manifestSha256,
      originalSha256: documentVersion.contentSha256,
      rawSha256: digest('Owned raw bytes'),
      rawByteLength: 20,
      finalSha256: sha256(finalBytes),
      finalByteLength: finalBytes.length,
      receiptSha256: digest('Owned validation receipt'),
      createdAt: now,
    },
    run: {
      id: runId,
      matterId,
      reviewId,
      inputSetSha256,
      proposalVersionId: version.id,
      proposalContentVersion: 1,
      selectedTextSha256: target.quoteSha256,
      startByte,
      endByte,
      manifestSha256,
    },
    proposal,
    version,
    documentVersion,
    extractionVersion,
    originalWarnings: ['TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'],
    finalBytes,
  } satisfies CandidateComparisonSource;
  const extraction: CandidateComparisonExtraction = {
    normalizedText: finalText,
    warnings: ['TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'],
    extractorId: extractionVersion.extractorId,
    extractorVersion: extractionVersion.extractorVersion,
    configurationSha256: extractionVersion.configurationSha256,
    sourceSha256: digest('Owned synthetic parser implementation identity'),
  };
  return { source, extraction, finalText, principalId };
}

type FixtureSource = ReturnType<typeof fixture>['source'];

function input(comparison: CandidateComparison): CreateCandidateObservationInput {
  return {
    operationId: randomUUID(),
    binding: comparison.binding,
    disposition: 'matches-proposal',
    notes: '',
  };
}
const author = () => ({
  id: randomUUID(),
  principalId: randomUUID(),
  createdByName: 'Synthetic reviewer',
  createdAt: now,
});

test('whole-text comparison preserves BOM, Unicode forms and exact position among repeated passages', () => {
  const f = fixture();
  const comparison = buildCandidateComparison(f.source, f.extraction, sha256);
  assert.equal(comparison.textMatches, true);
  assert.equal(comparison.observedText, f.finalText);
  assert.equal(comparison.observedText.startsWith('\ufeffÉire 😀 e\u0301'), true);
  assert.equal(comparison.observedText.includes('; notice.'), true);
  assert.equal(comparison.expectedTextSha256, comparison.observedTextSha256);
  assert.equal(comparison.binding.proposalVersionId, f.source.version.id);
  assert.deepEqual(validateCandidateComparison(comparison, sha256), comparison);
});

test('a replacement substring cannot hide changes elsewhere in the final normalized document', () => {
  const f = fixture();
  const comparison = buildCandidateComparison(
    f.source,
    { ...f.extraction, normalizedText: f.finalText.replace('Unchanged', 'Changed') },
    sha256,
  );
  assert.equal(comparison.textMatches, false);
  assert.notEqual(comparison.expectedTextSha256, comparison.observedTextSha256);
  assert.throws(() => createCandidateObservation(comparison, input(comparison), author(), sha256));
  assert.throws(() =>
    createCandidateObservation(
      comparison,
      { ...input(comparison), disposition: 'needs-attention', notes: ' \n ' },
      author(),
      sha256,
    ),
  );
  const record = createCandidateObservation(
    comparison,
    {
      ...input(comparison),
      disposition: 'needs-attention',
      notes: 'The second paragraph differs.',
    },
    author(),
    sha256,
  );
  assert.equal(record.approval, 'unapproved');
  assert.equal(record.scope, 'normalized-text-only');
});

test('byte, proposal version, extraction profile and split UTF-8 identities are refused', () => {
  for (const mutate of [
    (s: FixtureSource) => {
      s.finalBytes[0] = s.finalBytes[0]! ^ 1;
    },
    (s: FixtureSource) => {
      s.inspection.finalByteLength += 1;
    },
    (s: FixtureSource) => {
      s.version.id = randomUUID();
    },
    (s: FixtureSource) => {
      s.version.contentVersion += 1;
    },
    (s: FixtureSource) => {
      s.extractionVersion.configurationSha256 = digest('different profile');
    },
    (s: FixtureSource) => {
      s.proposal.target = { ...s.proposal.target, startByte: 4 };
      s.run.startByte = 4;
    },
    (s: FixtureSource) => {
      s.inspection.manifestSha256 = digest('other manifest');
    },
    (s: FixtureSource) => {
      s.proposal.inputSetSha256 = digest('other inputs');
    },
  ]) {
    const f = fixture();
    mutate(f.source);
    assert.throws(() => buildCandidateComparison(f.source, f.extraction, sha256));
  }
});

test('comparison snapshots bind all warnings, parser code, full text and result claims', () => {
  const f = fixture(),
    original = buildCandidateComparison(f.source, f.extraction, sha256);
  for (const mutate of [
    (c: CandidateComparison) => {
      c.originalWarnings.push('COMMENTS_OMITTED');
    },
    (c: CandidateComparison) => {
      c.observedWarnings.push('HEADERS_AND_FOOTERS_OMITTED');
    },
    (c: CandidateComparison) => {
      c.extractor.sourceSha256 = digest('changed parser');
    },
    (c: CandidateComparison) => {
      c.observedText += ' unexpected';
    },
    (c: CandidateComparison) => {
      c.textMatches = false;
    },
    (c: CandidateComparison) => {
      c.binding.candidateId = randomUUID();
    },
  ]) {
    const changed = structuredClone(original);
    mutate(changed);
    assert.throws(() => validateCandidateComparison(changed, sha256));
  }
  const changed = buildCandidateComparison(
    f.source,
    { ...f.extraction, sourceSha256: digest('new parser') },
    sha256,
  );
  assert.notEqual(changed.binding.comparisonSha256, original.binding.comparisonSha256);
  assert.equal(changed.observedText, original.observedText);
});

test('saved observations bind historical exact versions with immutable attribution and stable retry arguments', () => {
  const f = fixture(),
    comparison = buildCandidateComparison(f.source, f.extraction, sha256);
  const command = input(comparison),
    reviewer = author();
  const record = createCandidateObservation(comparison, command, reviewer, sha256);
  assert.equal(record.createdByName, 'Synthetic reviewer');
  assert.equal(record.createdBy, reviewer.principalId);
  assert.deepEqual(validateCandidateObservation(comparison, record, sha256), record);
  assert.equal(
    candidateObservationSubmissionSha256({ ...command, operationId: randomUUID() }, sha256),
    record.submissionSha256,
  );
  assert.notEqual(
    candidateObservationSubmissionSha256({ ...command, notes: 'A later note' }, sha256),
    record.submissionSha256,
  );
  assert.throws(() =>
    createCandidateObservation(
      comparison,
      { ...command, binding: { ...command.binding, proposalVersionId: randomUUID() } },
      reviewer,
      sha256,
    ),
  );
  reviewer.createdByName = 'Later display name';
  assert.equal(record.createdByName, 'Synthetic reviewer');
  assert.throws(() =>
    validateCandidateObservation(comparison, { ...record, createdByName: '' }, sha256),
  );
  // A new exact version produces another identity. Existing observations remain bound to version 1.
  f.source.version.id = randomUUID();
  f.source.version.contentVersion = 2;
  f.source.run.proposalVersionId = f.source.version.id;
  f.source.run.proposalContentVersion = 2;
  const next = buildCandidateComparison(f.source, f.extraction, sha256);
  assert.equal(next.binding.proposalContentVersion, 2);
  assert.throws(() => validateCandidateObservation(next, record, sha256));
  assert.deepEqual(validateCandidateObservation(comparison, record, sha256), record);
});

test('comparison limits refuse malformed scalar text and over-limit UTF-8 independently of code-point count', () => {
  for (const normalizedText of ['unpaired \ud800', 'nul\0text', 'é'.repeat(1_048_577)]) {
    const f = fixture();
    assert.throws(() =>
      buildCandidateComparison(f.source, { ...f.extraction, normalizedText }, sha256),
    );
  }
});
