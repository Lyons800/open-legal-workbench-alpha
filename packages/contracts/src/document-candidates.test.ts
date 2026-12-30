import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContract } from './index.js';
import { parseContract as parseBrowser } from './browser.js';

const id = '10000000-0000-4000-8000-000000000001';
const hash = 'a'.repeat(64);
const input = {
  operationId: id,
  proposalId: id,
  proposalContentVersion: 1,
  expectedReviewRevision: 2,
  inputSetSha256: hash,
  documentVersionId: id,
  documentContentSha256: hash,
  extractionVersionId: id,
  extractionTextSha256: hash,
  replacementSha256: hash,
};
const candidate = {
  candidateId: id,
  runId: id,
  approval: 'unapproved',
  manifestSha256: hash,
  originalSha256: hash,
  rawSha256: hash,
  rawByteLength: 100,
  finalSha256: hash,
  finalByteLength: 100,
  receiptSha256: hash,
  createdAt: '2026-10-29T00:00:00Z',
};
test('candidate contracts require exact request identities and metadata-only unapproved inspection', () => {
  for (const parse of [parseContract, parseBrowser]) {
    assert.deepEqual(parse('prepare-candidate-input', input), input);
    assert.deepEqual(parse('candidate-inspection-response', { candidate }), { candidate });
    const workspace = { reviewId: id, executionEnabled: false, runs: [] };
    assert.deepEqual(parse('candidate-workspace-response', { workspace }), { workspace });
    for (const addition of [
      { profile: { directory: '/private' } },
      { workerHealthy: true },
      { executionEnabled: 'true' },
      { runs: Array(101).fill({}) },
    ])
      assert.throws(() =>
        parse('candidate-workspace-response', { workspace: { ...workspace, ...addition } }),
      );
    for (const field of Object.keys(input)) {
      const invalid: Record<string, unknown> = { ...input };
      delete invalid[field];
      assert.throws(() => parse('prepare-candidate-input', invalid));
    }
    for (const addition of [
      { originalBytes: 'private' },
      { profileId: 'caller-selected' },
      { candidateBundleDirectory: '/private' },
    ])
      assert.throws(() => parse('prepare-candidate-input', { ...input, ...addition }));
    for (const addition of [
      { receipt: {} },
      { finalBytes: 'private' },
      { approval: 'approved' },
      { rawByteLength: 524289 },
    ])
      assert.throws(() =>
        parse('candidate-inspection-response', { candidate: { ...candidate, ...addition } }),
      );
    assert.throws(() =>
      parse('prepare-candidate-input', { ...input, proposalContentVersion: 501 }),
    );
    assert.throws(() => parse('candidate-run-list', { runs: Array(101).fill({}) }));
  }
});
