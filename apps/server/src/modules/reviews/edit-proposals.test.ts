import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { SourceSpan } from '@open-legal-workbench/contracts';
import { createReviewCase, addReviewFinding, ReviewError } from './domain.js';
import {
  createEditProposal,
  reviseEditProposal,
  decideEditProposal,
  currentEditProposalDisposition,
  EditProposalError,
} from './edit-proposals.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = sha256(Buffer.from('original'));
const createdAt = '2026-10-28T12:00:00Z';
const createdBy = randomUUID();
function fixture() {
  const span: SourceSpan = {
    schemaVersion: 1,
    id: randomUUID(),
    documentVersionId: randomUUID(),
    documentContentSha256: digest,
    extractionVersionId: randomUUID(),
    extractionTextSha256: digest,
    offsetUnit: 'utf8-byte',
    startByte: 11,
    endByte: 25,
    quote: 'Éire e\u0301 😀',
    quoteSha256: sha256(Buffer.from('Éire e\u0301 😀')),
    createdAt,
  };
  const review = createReviewCase(
    {
      id: randomUUID(),
      matterId: randomUUID(),
      title: 'Synthetic proposal',
      inputDocuments: [
        {
          documentVersionId: span.documentVersionId,
          documentContentSha256: digest,
          extractionVersionId: span.extractionVersionId,
          extractionTextSha256: digest,
        },
      ],
      createdBy,
      createdAt,
    },
    sha256,
  );
  const found = addReviewFinding(
    review,
    {
      id: randomUUID(),
      expectedRevision: 0,
      title: 'Owned finding',
      details: 'Synthetic explanation',
      spanIds: [span.id],
      createdBy,
      createdAt,
    },
    [span],
  );
  const input = {
    operationId: randomUUID(),
    expectedRevision: 1,
    findingId: found.finding.id,
    spanId: span.id,
    replacementText: '  Éire e\u0301 😀\r\n',
    rationale: '  Preserve exact authorship.\r\n',
    id: randomUUID(),
    versionId: randomUUID(),
    createdBy,
    createdAt,
  };
  return { span, ...found, input };
}
test('edit proposal preserves exact Unicode, byte interval and immutable content; empty replacement means deletion', () => {
  const f = fixture();
  const first = createEditProposal(f.review, f.finding, f.span, f.input, sha256);
  assert.equal(first.version.replacementText, f.input.replacementText);
  assert.equal(first.version.rationale, f.input.rationale);
  assert.equal(first.version.replacementSha256, sha256(Buffer.from(f.input.replacementText)));
  assert.deepEqual(first.proposal.target, f.span);
  assert.ok(Object.isFrozen(first.proposal.target));
  const deletion = reviseEditProposal(
    first.review,
    first.proposal,
    first.version,
    {
      operationId: randomUUID(),
      expectedRevision: 2,
      expectedContentVersion: 1,
      replacementText: '',
      rationale: 'Delete the whole selected text.',
      id: randomUUID(),
      createdBy,
      createdAt,
    },
    sha256,
  );
  assert.equal(deletion.version.replacementText, '');
  assert.equal(deletion.version.replacementSha256, sha256(Buffer.from('')));
  assert.equal(first.version.contentVersion, 1);
  assert.equal(deletion.version.contentVersion, 2);
});
test('proposal versions reopen decisions and retain exact-version history; stale case or version cannot decide', () => {
  const f = fixture();
  const first = createEditProposal(f.review, f.finding, f.span, f.input, sha256);
  const input = {
    operationId: randomUUID(),
    expectedRevision: 2,
    proposalContentVersion: 1,
    disposition: 'accepted' as const,
    id: randomUUID(),
    createdBy,
    createdAt,
  };
  const accepted = decideEditProposal(first.review, first.proposal, first.version, input);
  assert.equal(currentEditProposalDisposition(first.version, [accepted.decision]), 'accepted');
  const second = reviseEditProposal(
    accepted.review,
    first.proposal,
    first.version,
    {
      operationId: randomUUID(),
      expectedRevision: 3,
      expectedContentVersion: 1,
      replacementText: 'é',
      rationale: 'Different exact content.',
      id: randomUUID(),
      createdBy,
      createdAt,
    },
    sha256,
  );
  assert.equal(currentEditProposalDisposition(second.version, [accepted.decision]), 'unreviewed');
  assert.throws(
    () =>
      decideEditProposal(second.review, first.proposal, second.version, {
        ...input,
        expectedRevision: 4,
      }),
    (e: unknown) => e instanceof EditProposalError && e.code === 'PROPOSAL_VERSION_CONFLICT',
  );
  assert.throws(
    () =>
      decideEditProposal(second.review, first.proposal, second.version, {
        ...input,
        proposalContentVersion: 2,
      }),
    (e: unknown) => e instanceof ReviewError && e.code === 'REVISION_CONFLICT',
  );
});
test('proposals reject no-op, malformed Unicode, unrelated source identity and altered targets', () => {
  const f = fixture();
  for (const replacementText of [f.span.quote, '\ud800', '\udc00', 'a\u0000b'])
    assert.throws(
      () =>
        createEditProposal(f.review, f.finding, f.span, { ...f.input, replacementText }, sha256),
      EditProposalError,
    );
  assert.throws(
    () =>
      createEditProposal(
        f.review,
        f.finding,
        { ...f.span, startByte: 12, documentContentSha256: '0'.repeat(64) },
        f.input,
        sha256,
      ),
    EditProposalError,
  );
  assert.throws(
    () =>
      createEditProposal(
        f.review,
        { ...f.finding, spanIds: [randomUUID()] },
        f.span,
        f.input,
        sha256,
      ),
    EditProposalError,
  );
});
