import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseContract,
  candidateComparisonHashPayload,
  candidateObservationHashPayload,
  type CandidateComparison,
  type CreateCandidateObservationInput,
} from './index.js';
import { parseContract as parseBrowser } from './browser.js';

const id = '10000000-0000-4000-8000-000000000001';
const sha = 'a'.repeat(64);
const binding = {
  matterId: id,
  reviewId: id,
  runId: id,
  candidateId: id,
  manifestSha256: sha,
  receiptSha256: sha,
  finalSha256: sha,
  finalByteLength: 100,
  proposalId: id,
  proposalVersionId: id,
  proposalContentVersion: 1,
  inputSetSha256: sha,
  documentVersionId: id,
  documentContentSha256: sha,
  extractionVersionId: id,
  extractionTextSha256: sha,
  selectedTextSha256: sha,
  replacementSha256: sha,
  startByte: 0,
  endByte: 2,
  comparisonSha256: sha,
};
const comparison: CandidateComparison = {
  schemaVersion: 1,
  binding,
  scope: 'normalized-text-only',
  approval: 'unapproved',
  originalText: 'Éire',
  originalPassage: 'É',
  replacementText: 'e\u0301',
  observedText: 'e\u0301ire',
  expectedTextSha256: sha,
  observedTextSha256: sha,
  textMatches: true,
  originalWarnings: [],
  observedWarnings: ['TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'],
  extractor: {
    id: 'open-legal-workbench-stdlib-text',
    version: '1.0.0',
    configurationSha256: sha,
    sourceSha256: sha,
  },
};
const command: CreateCandidateObservationInput = {
  operationId: id,
  binding,
  disposition: 'matches-proposal',
  notes: '',
};
const record = {
  ...command,
  schemaVersion: 1,
  id,
  createdBy: id,
  createdByName: 'Synthetic reviewer',
  createdAt: '2026-10-29T12:00:00Z',
  submissionSha256: sha,
  scope: 'normalized-text-only',
  approval: 'unapproved',
};

test('comparison and observation wire contracts are closed, bounded, exact and CSP-interpreter compatible', () => {
  for (const parse of [parseContract, parseBrowser]) {
    assert.deepEqual(
      parse('candidate-comparison-workspace-response', {
        workspace: { comparison, observations: [record] },
      }),
      { workspace: { comparison, observations: [record] } },
    );
    assert.deepEqual(parse('candidate-observation-response', { record }), { record });
    assert.deepEqual(parse('create-candidate-observation-input', command), command);
    for (const field of Object.keys(binding)) {
      const incomplete: Record<string, unknown> = { ...binding };
      delete incomplete[field];
      assert.throws(() =>
        parse('create-candidate-observation-input', { ...command, binding: incomplete }),
      );
    }
    for (const addition of [
      { finalBytes: 'private' },
      { receipt: {} },
      { approval: 'approved' },
      { scope: 'whole-document' },
      { originalText: 'x'.repeat(2_097_153) },
      { extractor: { ...comparison.extractor, directory: '/private' } },
    ])
      assert.throws(() => parse('candidate-comparison', { ...comparison, ...addition }));
    for (const addition of [
      { createdBy: id },
      { createdByName: 'Untrusted browser author' },
      { approval: 'approved' },
      { notes: '😀'.repeat(2_001) },
    ])
      assert.throws(() => parse('create-candidate-observation-input', { ...command, ...addition }));
    assert.equal(
      parse('create-candidate-observation-input', { ...command, notes: '😀'.repeat(2_000) }).notes
        .length,
      4_000,
    );
    assert.throws(() =>
      parse('candidate-comparison-workspace', {
        comparison,
        observations: Array(101).fill(record),
      }),
    );
  }
});

test('shared digest payloads preserve text and warning order while excluding only their explicit self or intent fields', () => {
  const payload = candidateComparisonHashPayload(comparison);
  const reordered = {
    ...comparison,
    binding: Object.fromEntries(Object.entries(binding).reverse()),
  } as CandidateComparison;
  assert.equal(candidateComparisonHashPayload(reordered), payload);
  assert.equal(
    candidateComparisonHashPayload({
      ...comparison,
      binding: { ...binding, comparisonSha256: 'b'.repeat(64) },
    }),
    payload,
  );
  for (const changed of [
    { ...comparison, observedText: 'éire' },
    { ...comparison, extractor: { ...comparison.extractor, sourceSha256: 'b'.repeat(64) } },
    { ...comparison, originalWarnings: ['COMMENTS_OMITTED'] },
    { ...comparison, binding: { ...binding, finalSha256: 'b'.repeat(64) } },
  ])
    assert.notEqual(candidateComparisonHashPayload(changed), payload);
  const retried = { ...command, operationId: '20000000-0000-4000-8000-000000000002' };
  assert.equal(candidateObservationHashPayload(retried), candidateObservationHashPayload(command));
  assert.notEqual(
    candidateObservationHashPayload({ ...command, notes: 'Changed note' }),
    candidateObservationHashPayload(command),
  );
  assert.notEqual(
    candidateObservationHashPayload({
      ...command,
      binding: { ...binding, comparisonSha256: 'b'.repeat(64) },
    }),
    candidateObservationHashPayload(command),
  );
});
