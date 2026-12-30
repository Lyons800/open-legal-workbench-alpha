import type {
  CandidateInspection,
  CandidateStatus,
  CandidateWorkspace,
  EditProposal,
  EditProposalVersion,
  EditProposalWorkspace,
  PrepareCandidateInput,
  ProposalSourceBindingInspection,
} from '@open-legal-workbench/contracts';

const invalid = () => {
  throw new Error('The candidate record does not match this proposal. Refresh before continuing.');
};
export const activeRun = (run: CandidateStatus) =>
  run.status === 'queued' || run.status === 'running';
/** The repository returns oldest first; resuming chooses the newest run for the displayed version. */
export const latestRun = (
  runs: readonly CandidateStatus[],
  proposalId: string,
  contentVersion: number,
) =>
  runs.findLast(
    (run) => run.proposalId === proposalId && run.proposalContentVersion === contentVersion,
  );

/** Closed wire schemas precede these cross-record and state-machine checks. */
export function validateRun(run: CandidateStatus, workspace: EditProposalWorkspace): void {
  if (
    run.matterId !== workspace.review.matterId ||
    run.reviewId !== workspace.review.id ||
    !workspace.proposals.some((proposal) => proposal.id === run.proposalId) ||
    !workspace.versions.some(
      (version) =>
        version.proposalId === run.proposalId &&
        version.contentVersion === run.proposalContentVersion,
    ) ||
    Date.parse(run.updatedAt) < Date.parse(run.createdAt) ||
    (run.status === 'queued' && !['queued', 'produced'].includes(run.phase)) ||
    (run.status === 'running' && !['preparing', 'produced'].includes(run.phase)) ||
    (run.status === 'completed' && run.phase !== 'committed') ||
    (run.status === 'failed' && run.phase !== 'failed') ||
    (run.status === 'cancelled' && run.phase !== 'cancelled') ||
    (run.status === 'completed') !== (run.candidateId !== undefined) ||
    (!['failed', 'queued'].includes(run.status) && run.errorCode !== undefined)
  )
    invalid();
}
export function validateCandidateWorkspace(
  candidates: CandidateWorkspace,
  proposals: EditProposalWorkspace,
): void {
  if (candidates.reviewId !== proposals.review.id) invalid();
  const ids = new Set<string>();
  for (const run of candidates.runs) {
    validateRun(run, proposals);
    if (ids.has(run.id)) invalid();
    ids.add(run.id);
  }
}
export function validateInspection(
  inspection: CandidateInspection,
  run: CandidateStatus,
  proposal: EditProposal,
): void {
  if (
    run.status !== 'completed' ||
    run.phase !== 'committed' ||
    run.proposalId !== proposal.id ||
    inspection.runId !== run.id ||
    inspection.candidateId !== run.candidateId ||
    inspection.originalSha256 !== proposal.target.documentContentSha256 ||
    Date.parse(inspection.createdAt) < Date.parse(run.createdAt)
  )
    invalid();
}
/** Build once from a fresh, exact resolved target. Never retarget a saved request. */
export function preparationInput(
  workspace: EditProposalWorkspace,
  proposal: EditProposal,
  version: EditProposalVersion,
  binding: ProposalSourceBindingInspection,
  operationId: string,
): PrepareCandidateInput {
  const span = binding.sourceSpan;
  const target = proposal.target;
  if (
    binding.status !== 'resolved' ||
    binding.reviewId !== workspace.review.id ||
    binding.reviewRevision !== workspace.review.revision ||
    binding.inputSetSha256 !== workspace.review.inputSetSha256 ||
    binding.proposalId !== proposal.id ||
    binding.proposalVersionId !== version.id ||
    binding.proposalContentVersion !== version.contentVersion ||
    binding.replacementSha256 !== version.replacementSha256 ||
    version.proposalId !== proposal.id ||
    !workspace.versions.some((item) => item.id === version.id) ||
    workspace.versions.some(
      (item) => item.proposalId === proposal.id && item.contentVersion > version.contentVersion,
    ) ||
    Object.keys(span).length !== Object.keys(target).length ||
    !Object.keys(target).every(
      (field) => span[field as keyof typeof span] === target[field as keyof typeof target],
    ) ||
    binding.target.paragraphEndByte <= binding.target.paragraphStartByte ||
    binding.target.path.some(
      (step, index) =>
        step.localName !== ['document', 'body', 'p'][index] ||
        (index < 2 && step.sameNameIndex !== 1),
    ) ||
    binding.target.paragraphStartByte + binding.target.startByte !== target.startByte ||
    binding.target.paragraphStartByte + binding.target.endByte !== target.endByte ||
    binding.target.startByte >= binding.target.endByte ||
    target.endByte > binding.target.paragraphEndByte
  )
    invalid();
  return {
    operationId,
    proposalId: proposal.id,
    proposalContentVersion: version.contentVersion,
    expectedReviewRevision: workspace.review.revision,
    inputSetSha256: workspace.review.inputSetSha256,
    documentVersionId: target.documentVersionId,
    documentContentSha256: target.documentContentSha256,
    extractionVersionId: target.extractionVersionId,
    extractionTextSha256: target.extractionTextSha256,
    replacementSha256: version.replacementSha256,
  };
}
export function validateAcknowledgement(run: CandidateStatus, input: PrepareCandidateInput): void {
  if (
    run.proposalId !== input.proposalId ||
    run.proposalContentVersion !== input.proposalContentVersion
  )
    invalid();
}
