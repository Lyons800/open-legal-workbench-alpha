import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertContract,
  type EditProposalWorkspace,
  type ReviewCase,
} from '@open-legal-workbench/contracts/browser';
import { currentDecision, latestVersion, validateWorkspace } from './proposals/model.ts';

const id = (value: number) => `00000000-0000-4000-8000-${value.toString(16).padStart(12, '0')}`;
const createdAt = '2026-10-28T12:00:00Z';
const digest = 'a'.repeat(64);

/** Synthetic wire identities exercise relationship validation, not source-byte/hash verification. */
function fixture(): EditProposalWorkspace {
  const review: ReviewCase = {
    schemaVersion: 1,
    id: id(1),
    matterId: id(2),
    title: 'Owned synthetic proposal relationships',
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
    revision: 4,
  };
  return {
    review,
    proposals: [
      {
        schemaVersion: 1,
        id: id(6),
        reviewId: review.id,
        findingId: id(7),
        findingContentVersion: 1,
        inputSetSha256: digest,
        target: {
          schemaVersion: 1,
          id: id(8),
          documentVersionId: id(3),
          documentContentSha256: digest,
          extractionVersionId: id(4),
          extractionTextSha256: digest,
          offsetUnit: 'utf8-byte',
          startByte: 10,
          endByte: 15,
          quote: 'Éire',
          quoteSha256: digest,
          createdAt,
        },
        createdBy: id(5),
        createdAt,
        reviewRevision: 2,
      },
    ],
    // Deliberately reverse transport order: latest means content version, not array position.
    versions: [
      {
        schemaVersion: 1,
        id: id(10),
        proposalId: id(6),
        reviewId: review.id,
        inputSetSha256: digest,
        contentVersion: 2,
        replacementText: '',
        replacementSha256: digest,
        rationale: 'Propose deleting the exact passage instead.',
        createdBy: id(5),
        createdAt,
        reviewRevision: 4,
      },
      {
        schemaVersion: 1,
        id: id(9),
        proposalId: id(6),
        reviewId: review.id,
        inputSetSha256: digest,
        contentVersion: 1,
        replacementText: '  Éire e\u0301 😀\n',
        replacementSha256: digest,
        rationale: 'An earlier owned replacement.',
        createdBy: id(5),
        createdAt,
        reviewRevision: 2,
      },
    ],
    decisions: [
      {
        schemaVersion: 1,
        id: id(11),
        proposalId: id(6),
        reviewId: review.id,
        inputSetSha256: digest,
        proposalContentVersion: 1,
        disposition: 'accepted',
        createdBy: id(5),
        createdAt,
        reviewRevision: 3,
      },
    ],
  };
}
function rejectsRelationship(workspace: EditProposalWorkspace, parent: ReviewCase, reason: string) {
  assertContract('edit-proposal-workspace', workspace);
  assert.throws(() => validateWorkspace(workspace, parent), /does not match this review/, reason);
}

test('schema-valid foreign review or source identities cannot enter a proposal workspace', () => {
  const current = fixture();
  assertContract('edit-proposal-workspace', current);
  assert.doesNotThrow(() => validateWorkspace(current, current.review));
  for (const change of [
    (value: EditProposalWorkspace) => {
      value.review.id = id(90);
    },
    (value: EditProposalWorkspace) => {
      value.proposals[0]!.reviewId = id(90);
    },
    (value: EditProposalWorkspace) => {
      value.proposals[0]!.target.documentVersionId = id(90);
    },
    (value: EditProposalWorkspace) => {
      value.proposals[0]!.target.extractionVersionId = id(90);
    },
    (value: EditProposalWorkspace) => {
      value.proposals[0]!.target.documentContentSha256 = 'b'.repeat(64);
    },
    (value: EditProposalWorkspace) => {
      value.proposals[0]!.target.extractionTextSha256 = 'b'.repeat(64);
    },
    (value: EditProposalWorkspace) => {
      value.decisions[0]!.inputSetSha256 = 'b'.repeat(64);
    },
  ]) {
    const foreign = fixture();
    change(foreign);
    rejectsRelationship(
      foreign,
      current.review,
      'Wire-valid foreign identities must fail relationship validation',
    );
  }
});

test('schema-valid incomplete or duplicate proposal history cannot be interpreted as a complete workspace', () => {
  const parent = fixture().review;
  for (const change of [
    (value: EditProposalWorkspace) => {
      value.versions = value.versions.filter((item) => item.contentVersion !== 1);
    },
    (value: EditProposalWorkspace) => {
      value.versions.push({ ...value.versions[1]!, id: id(91) });
    },
    (value: EditProposalWorkspace) => {
      value.versions[0]!.id = value.versions[1]!.id;
    },
    (value: EditProposalWorkspace) => {
      value.decisions[0]!.proposalContentVersion = 3;
    },
    (value: EditProposalWorkspace) => {
      value.proposals.push({ ...value.proposals[0]! });
    },
  ]) {
    const incomplete = fixture();
    change(incomplete);
    rejectsRelationship(
      incomplete,
      parent,
      'A bounded complete history cannot contain gaps or duplicate identities',
    );
  }
});

test('acceptance of an older version never decides a newly revised or deletion proposal', () => {
  const workspace = fixture();
  validateWorkspace(workspace, workspace.review);
  const current = latestVersion(workspace, id(6));
  assert.ok(current);
  assert.equal(current.contentVersion, 2);
  assert.equal(current.replacementText, '');
  assert.equal(currentDecision(workspace, workspace.versions[1]!)?.disposition, 'accepted');
  assert.equal(currentDecision(workspace, current), undefined, 'Version two starts unreviewed');
  const decided = structuredClone(workspace);
  decided.review.revision = 5;
  decided.decisions.unshift({
    ...decided.decisions[0]!,
    id: id(12),
    proposalContentVersion: 2,
    disposition: 'rejected',
    reviewRevision: 5,
  });
  validateWorkspace(decided, workspace.review);
  assert.equal(currentDecision(decided, current)?.disposition, 'rejected');
  assert.equal(currentDecision(decided, workspace.versions[1]!)?.disposition, 'accepted');
});

test('a replay workspace may advance beyond a frozen command but cannot replace a newer authorized parent snapshot', () => {
  const workspace = fixture();
  const frozenCommandReview = { ...workspace.review, revision: 1 };
  assert.doesNotThrow(() => validateWorkspace(workspace, frozenCommandReview));
  assert.doesNotThrow(() => validateWorkspace(workspace, workspace.review));
  const newerParent = { ...workspace.review, revision: 5 };
  rejectsRelationship(workspace, newerParent, 'A late response must not roll a newer parent back');
  const changedInput = structuredClone(frozenCommandReview);
  changedInput.inputDocuments[0]!.extractionVersionId = id(90);
  rejectsRelationship(
    workspace,
    changedInput,
    'A lower revision does not authorize a different frozen input set',
  );
});
