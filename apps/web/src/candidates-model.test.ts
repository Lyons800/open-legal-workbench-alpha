import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertContract,
  type CandidateInspection,
  type CandidateStatus,
  type EditProposalWorkspace,
  type ProposalSourceBindingInspection,
} from '@open-legal-workbench/contracts/browser';
import {
  activeRun,
  latestRun,
  preparationInput,
  validateAcknowledgement,
  validateCandidateWorkspace,
  validateInspection,
  validateRun,
} from './candidates/model.ts';

const id = (value: number) => `00000000-0000-4000-8000-${value.toString(16).padStart(12, '0')}`;
const digest = 'a'.repeat(64);
const createdAt = '2026-10-29T12:00:00Z';

/** Synthetic identities test browser relationships, not document or engine fidelity. */
function fixture() {
  const target = {
    schemaVersion: 1 as const,
    id: id(8),
    documentVersionId: id(3),
    documentContentSha256: digest,
    extractionVersionId: id(4),
    extractionTextSha256: digest,
    offsetUnit: 'utf8-byte' as const,
    startByte: 10,
    endByte: 15,
    quote: 'Éire',
    quoteSha256: digest,
    createdAt,
  };
  const workspace: EditProposalWorkspace = {
    review: {
      schemaVersion: 1,
      id: id(1),
      matterId: id(2),
      title: 'Owned candidate relationship fixture',
      inputDocuments: [
        {
          documentVersionId: id(3),
          documentContentSha256: digest,
          extractionVersionId: id(4),
          extractionTextSha256: digest,
        },
      ],
      inputSetSha256: digest,
      createdBy: id(5),
      createdAt,
      revision: 2,
    },
    proposals: [
      {
        schemaVersion: 1,
        id: id(6),
        reviewId: id(1),
        findingId: id(7),
        findingContentVersion: 1,
        inputSetSha256: digest,
        target,
        createdBy: id(5),
        createdAt,
        reviewRevision: 2,
      },
    ],
    versions: [
      {
        schemaVersion: 1,
        id: id(9),
        proposalId: id(6),
        reviewId: id(1),
        inputSetSha256: digest,
        contentVersion: 1,
        replacementText: 'Ireland',
        replacementSha256: digest,
        rationale: 'Owned fixture replacement.',
        createdBy: id(5),
        createdAt,
        reviewRevision: 2,
      },
    ],
    decisions: [],
  };
  const binding: ProposalSourceBindingInspection = {
    schemaVersion: 1,
    reviewId: id(1),
    reviewRevision: 2,
    proposalId: id(6),
    proposalVersionId: id(9),
    proposalContentVersion: 1,
    inputSetSha256: digest,
    sourceSpan: target,
    replacementSha256: digest,
    profileId: 'stdlib-main-single-run-v1',
    profileSha256: 'c49e995a15f7ff4ac74a91c6cbfa9dfc4a86bfc58bbe0a3ab0bb2980b1e6a1ea',
    status: 'resolved',
    target: {
      partUri: '/word/document.xml',
      path: ['document', 'body', 'p'].map((localName) => ({
        namespaceUri: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main' as const,
        localName: localName as 'document' | 'body' | 'p',
        sameNameIndex: 1,
      })),
      paragraphStartByte: 5,
      paragraphEndByte: 30,
      startByte: 5,
      endByte: 10,
      paragraphTextSha256: digest,
      nodeSha256: digest,
    },
  };
  const run: CandidateStatus = {
    id: id(10),
    matterId: id(2),
    reviewId: id(1),
    proposalId: id(6),
    proposalContentVersion: 1,
    status: 'queued',
    phase: 'queued',
    attempt: 0,
    createdAt,
    updatedAt: createdAt,
  };
  const inspection: CandidateInspection = {
    candidateId: id(11),
    runId: run.id,
    approval: 'unapproved',
    manifestSha256: digest,
    originalSha256: digest,
    rawSha256: digest,
    rawByteLength: 100,
    finalSha256: digest,
    finalByteLength: 101,
    receiptSha256: digest,
    createdAt,
  };
  return { workspace, binding, run, inspection };
}

test('candidate status requires exact review/proposal/version relationships and coherent terminal state', () => {
  const { workspace, run } = fixture();
  assertContract('edit-proposal-workspace', workspace);
  assertContract('candidate-status', run);
  validateRun(run, workspace);
  for (const changed of [
    { matterId: id(90) },
    { reviewId: id(90) },
    { proposalId: id(90) },
    { proposalContentVersion: 2 },
    { phase: 'committed' as const },
    { candidateId: id(11) },
    { updatedAt: '2026-10-28T12:00:00Z' },
    { status: 'completed' as const, phase: 'committed' as const },
  ]) {
    const foreign = { ...run, ...changed };
    assertContract('candidate-status', foreign);
    assert.throws(() => validateRun(foreign, workspace), /does not match/);
  }
  const retry: CandidateStatus = { ...run, attempt: 1, errorCode: 'PREPARATION_FAILED' };
  validateRun(retry, workspace);
  assert.equal(activeRun(retry), true, 'Actual retryable failure leaves the journal queued');
  const produced: CandidateStatus = { ...run, status: 'running', phase: 'produced', attempt: 1 };
  validateRun(produced, workspace);
  assert.equal(
    activeRun(produced),
    true,
    'A durable produced receipt is not yet a committed candidate',
  );
});

test('workspace refuses duplicate and foreign run rows, including otherwise valid wire payloads', () => {
  const { workspace, run } = fixture();
  validateCandidateWorkspace(
    { reviewId: workspace.review.id, executionEnabled: false, runs: [run] },
    workspace,
  );
  assert.throws(
    () =>
      validateCandidateWorkspace(
        { reviewId: id(90), executionEnabled: true, runs: [run] },
        workspace,
      ),
    /does not match/,
  );
  assert.throws(
    () =>
      validateCandidateWorkspace(
        { reviewId: workspace.review.id, executionEnabled: true, runs: [run, run] },
        workspace,
      ),
    /does not match/,
  );
});

test('resuming an oldest-first history selects the newest run for this exact proposal version', () => {
  const { run } = fixture();
  const newest = { ...run, id: id(22), createdAt: '2026-10-29T12:01:00Z' };
  const foreign = { ...newest, id: id(23), proposalId: id(90) };
  const otherVersion = { ...newest, id: id(24), proposalContentVersion: 2 };
  assert.equal(latestRun([run, newest, foreign, otherVersion], run.proposalId, 1)?.id, newest.id);
  assert.equal(
    latestRun([run, newest, foreign, otherVersion], run.proposalId, 2)?.id,
    otherVersion.id,
  );
  assert.equal(latestRun([foreign], run.proposalId, 1), undefined);
});

test('preparation freezes exact source and proposal identities only after a current resolved target', () => {
  const { workspace, binding } = fixture();
  assertContract('proposal-source-binding-inspection', binding);
  const proposal = workspace.proposals[0]!;
  const version = workspace.versions[0]!;
  const input = preparationInput(workspace, proposal, version, binding, id(12));
  assertContract('prepare-candidate-input', input);
  assert.equal(input.operationId, id(12));
  assert.equal(input.documentContentSha256, proposal.target.documentContentSha256);
  assert.equal(input.expectedReviewRevision, 2);
  const newer = structuredClone(workspace);
  newer.review.revision = 3;
  newer.versions.push({ ...version, id: id(13), contentVersion: 2, reviewRevision: 3 });
  assert.throws(
    () => preparationInput(newer, proposal, version, binding, id(12)),
    /does not match/,
  );
  assert.equal(
    input.proposalContentVersion,
    1,
    'A frozen uncertain request never retargets a newer version',
  );
  for (const changed of [
    { reviewRevision: 1 },
    { proposalVersionId: id(90) },
    { proposalContentVersion: 2 },
    { inputSetSha256: 'b'.repeat(64) },
    { replacementSha256: 'b'.repeat(64) },
    { sourceSpan: { ...proposal.target, extractionVersionId: id(90) } },
    { target: { ...(binding.status === 'resolved' ? binding.target : {}), startByte: 6 } },
  ]) {
    const foreign = { ...binding, ...changed } as ProposalSourceBindingInspection;
    assertContract('proposal-source-binding-inspection', foreign);
    assert.throws(
      () => preparationInput(workspace, proposal, version, foreign, id(12)),
      /does not match/,
    );
  }
  const unsupported = {
    ...binding,
    status: 'unsupported' as const,
    reason: 'unsupported_target' as const,
  };
  assert.throws(
    () => preparationInput(workspace, proposal, version, unsupported, id(12)),
    /does not match/,
  );
});

test('inspection binds committed candidate/run/original identities and cannot turn preparation into approval', () => {
  const { workspace, run, inspection, binding } = fixture();
  const complete: CandidateStatus = {
    ...run,
    status: 'completed',
    phase: 'committed',
    candidateId: inspection.candidateId,
    attempt: 1,
  };
  assertContract('candidate-inspection', inspection);
  validateRun(complete, workspace);
  validateInspection(inspection, complete, workspace.proposals[0]!);
  for (const changed of [
    { runId: id(90) },
    { candidateId: id(90) },
    { originalSha256: 'b'.repeat(64) },
  ]) {
    const foreign = { ...inspection, ...changed };
    assertContract('candidate-inspection', foreign);
    assert.throws(
      () => validateInspection(foreign, complete, workspace.proposals[0]!),
      /does not match/,
    );
  }
  assert.throws(
    () => validateInspection(inspection, run, workspace.proposals[0]!),
    /does not match/,
  );
  const input = preparationInput(
    workspace,
    workspace.proposals[0]!,
    workspace.versions[0]!,
    binding,
    id(12),
  );
  validateAcknowledgement(complete, input);
  assert.throws(
    () => validateAcknowledgement({ ...complete, proposalContentVersion: 2 }, input),
    /does not match/,
  );
});
