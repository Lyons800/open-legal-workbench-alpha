import type {
  EditProposal,
  EditProposalDecision,
  EditProposalVersion,
  EditProposalWorkspace,
  ReviewCase,
} from '@open-legal-workbench/contracts';

export const time = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
export const statusNames = { unreviewed: 'Unreviewed', accepted: 'Accepted', rejected: 'Rejected' };

export function latestVersion(workspace: EditProposalWorkspace, proposalId: string) {
  return workspace.versions
    .filter((version) => version.proposalId === proposalId)
    .reduce<EditProposalVersion | undefined>(
      (latest, version) =>
        !latest || version.contentVersion > latest.contentVersion ? version : latest,
      undefined,
    );
}
export function currentDecision(workspace: EditProposalWorkspace, version: EditProposalVersion) {
  return workspace.decisions
    .filter(
      (decision) =>
        decision.proposalId === version.proposalId &&
        decision.proposalContentVersion === version.contentVersion,
    )
    .reduce<EditProposalDecision | undefined>(
      (latest, decision) =>
        !latest || decision.reviewRevision > latest.reviewRevision ? decision : latest,
      undefined,
    );
}
const fail = () => {
  throw new Error(
    'The proposal history does not match this review. Refresh the review before continuing.',
  );
};

/** Wire shape validation precedes this review-scoped relationship and version check. */
export function validateWorkspace(workspace: EditProposalWorkspace, review: ReviewCase): void {
  if (
    workspace.review.id !== review.id ||
    workspace.review.matterId !== review.matterId ||
    workspace.review.inputSetSha256 !== review.inputSetSha256 ||
    workspace.review.revision < review.revision ||
    JSON.stringify(workspace.review.inputDocuments) !== JSON.stringify(review.inputDocuments)
  )
    fail();
  const proposals = new Map<string, EditProposal>();
  const versions = new Map<string, EditProposalVersion>();
  const ids = new Set<string>();
  for (const proposal of workspace.proposals) {
    const target = proposal.target;
    if (
      proposals.has(proposal.id) ||
      proposal.reviewId !== review.id ||
      proposal.inputSetSha256 !== review.inputSetSha256 ||
      proposal.reviewRevision > workspace.review.revision ||
      !review.inputDocuments.some(
        (input) =>
          input.documentVersionId === target.documentVersionId &&
          input.documentContentSha256 === target.documentContentSha256 &&
          input.extractionVersionId === target.extractionVersionId &&
          input.extractionTextSha256 === target.extractionTextSha256,
      )
    )
      fail();
    proposals.set(proposal.id, proposal);
  }
  for (const version of workspace.versions) {
    const proposal = proposals.get(version.proposalId);
    const key = `${version.proposalId}:${version.contentVersion}`;
    if (
      !proposal ||
      ids.has(version.id) ||
      versions.has(key) ||
      version.reviewId !== review.id ||
      version.inputSetSha256 !== review.inputSetSha256 ||
      version.reviewRevision < proposal.reviewRevision ||
      version.reviewRevision > workspace.review.revision
    )
      fail();
    ids.add(version.id);
    versions.set(key, version);
  }
  for (const proposal of workspace.proposals) {
    const latest = latestVersion(workspace, proposal.id);
    if (!latest) fail();
    for (let index = 1; index <= latest!.contentVersion; index += 1)
      if (!versions.has(`${proposal.id}:${index}`)) fail();
  }
  for (const decision of workspace.decisions) {
    const version = versions.get(`${decision.proposalId}:${decision.proposalContentVersion}`);
    if (
      !version ||
      ids.has(decision.id) ||
      decision.reviewId !== review.id ||
      decision.inputSetSha256 !== review.inputSetSha256 ||
      decision.reviewRevision <= version.reviewRevision ||
      decision.reviewRevision > workspace.review.revision
    )
      fail();
    ids.add(decision.id);
  }
}
