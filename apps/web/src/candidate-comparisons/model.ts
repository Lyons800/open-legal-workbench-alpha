import type {
  CandidateComparisonBinding,
  CandidateComparison,
  CandidateComparisonWorkspace,
  CandidateObservation,
  CandidateStatus,
  CreateCandidateObservationInput,
  EditProposal,
  EditProposalVersion,
  EditProposalWorkspace,
} from '@open-legal-workbench/contracts';
import {
  candidateComparisonHashPayload,
  candidateObservationHashPayload,
} from '@open-legal-workbench/contracts/browser';
import { validateRun } from '../candidates/model.ts';
import { characterOffsets } from '../selection.ts';

const LIMIT = 2_097_152;
const invalid = () => {
  throw new Error('The comparison does not match this candidate. Refresh before continuing.');
};
export const sameBinding = (left: CandidateComparisonBinding, right: CandidateComparisonBinding) =>
  (Object.keys(left) as (keyof CandidateComparisonBinding)[]).every(
    (key) => left[key] === right[key],
  );

export async function textSha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
export function comparisonSha256(comparison: CandidateComparison): Promise<string> {
  return textSha256(candidateComparisonHashPayload(comparison));
}
function submissionSha256(input: CreateCandidateObservationInput): Promise<string> {
  return textSha256(candidateObservationHashPayload(input));
}

export interface ComparisonContext {
  proposals: EditProposalWorkspace;
  proposal: EditProposal;
  version: EditProposalVersion;
  run: CandidateStatus;
}

/** Closed schemas precede exact identities, Unicode byte boundaries and independent text checks. */
export async function validateComparisonWorkspace(
  workspace: CandidateComparisonWorkspace,
  context: ComparisonContext,
): Promise<void> {
  const { proposals, proposal, version, run } = context;
  validateRun(run, proposals);
  const { comparison, observations } = workspace;
  const binding = comparison.binding;
  const target = proposal.target;
  if (
    run.status !== 'completed' ||
    run.proposalId !== proposal.id ||
    run.proposalContentVersion !== version.contentVersion ||
    version.proposalId !== proposal.id ||
    !proposals.versions.some((item) => item.id === version.id) ||
    binding.matterId !== proposals.review.matterId ||
    binding.reviewId !== proposals.review.id ||
    binding.runId !== run.id ||
    binding.candidateId !== run.candidateId ||
    binding.proposalId !== proposal.id ||
    binding.proposalVersionId !== version.id ||
    binding.proposalContentVersion !== version.contentVersion ||
    binding.inputSetSha256 !== proposals.review.inputSetSha256 ||
    binding.documentVersionId !== target.documentVersionId ||
    binding.documentContentSha256 !== target.documentContentSha256 ||
    binding.extractionVersionId !== target.extractionVersionId ||
    binding.extractionTextSha256 !== target.extractionTextSha256 ||
    binding.selectedTextSha256 !== target.quoteSha256 ||
    binding.replacementSha256 !== version.replacementSha256 ||
    binding.startByte !== target.startByte ||
    binding.endByte !== target.endByte ||
    comparison.originalPassage !== target.quote ||
    comparison.replacementText !== version.replacementText
  )
    invalid();
  const encoder = new TextEncoder();
  if (
    !comparison.originalText.isWellFormed() ||
    !comparison.observedText.isWellFormed() ||
    !comparison.originalPassage.isWellFormed() ||
    !comparison.replacementText.isWellFormed() ||
    [
      comparison.originalText,
      comparison.observedText,
      comparison.originalPassage,
      comparison.replacementText,
    ].some((text) => text.includes('\0')) ||
    encoder.encode(comparison.originalText).byteLength > LIMIT ||
    encoder.encode(comparison.observedText).byteLength > LIMIT
  )
    invalid();
  const offsets = characterOffsets(comparison.originalText, target);
  const expected =
    comparison.originalText.slice(0, offsets.start) +
    comparison.replacementText +
    comparison.originalText.slice(offsets.end);
  if (encoder.encode(expected).byteLength > LIMIT) invalid();
  const [
    originalSha,
    selectedSha,
    replacementSha,
    expectedSha,
    observedSha,
    comparisonSha,
    configurationSha,
  ] = await Promise.all([
    textSha256(comparison.originalText),
    textSha256(comparison.originalPassage),
    textSha256(comparison.replacementText),
    textSha256(expected),
    textSha256(comparison.observedText),
    comparisonSha256(comparison),
    textSha256(
      JSON.stringify({
        schemaVersion: 1,
        mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        representation: 'accepted-main-body-text',
        lineEndings: 'lf',
      }),
    ),
  ]);
  if (
    originalSha !== binding.extractionTextSha256 ||
    selectedSha !== binding.selectedTextSha256 ||
    replacementSha !== binding.replacementSha256 ||
    expectedSha !== comparison.expectedTextSha256 ||
    observedSha !== comparison.observedTextSha256 ||
    comparisonSha !== binding.comparisonSha256 ||
    configurationSha !== comparison.extractor.configurationSha256 ||
    comparison.textMatches !== (expected === comparison.observedText)
  )
    invalid();
  const ids = new Set<string>();
  const operations = new Set<string>();
  for (const record of observations) {
    const operation = `${record.createdBy}:${record.operationId}`;
    if (
      !sameBinding(record.binding, binding) ||
      !record.createdByName.isWellFormed() ||
      record.createdByName.includes('\0') ||
      ids.has(record.id) ||
      operations.has(operation) ||
      (record.disposition === 'matches-proposal' && !comparison.textMatches) ||
      (record.disposition === 'needs-attention' && !record.notes.trim()) ||
      !record.notes.isWellFormed() ||
      record.notes.includes('\0') ||
      record.submissionSha256 !== (await submissionSha256(record))
    )
      invalid();
    ids.add(record.id);
    operations.add(operation);
  }
}

export function observationInput(
  workspace: CandidateComparisonWorkspace,
  disposition: CandidateObservation['disposition'],
  notes: string,
  operationId: string,
): CreateCandidateObservationInput {
  if (disposition === 'matches-proposal' && !workspace.comparison.textMatches)
    throw new Error(
      'The extracted candidate text differs from the proposal. Record needs attention.',
    );
  if (disposition === 'needs-attention' && !notes.trim())
    throw new Error('Describe what needs attention before saving your observation.');
  if (!notes.isWellFormed() || notes.includes('\0'))
    throw new Error('Use valid text without null characters in your observation.');
  return { operationId, binding: workspace.comparison.binding, disposition, notes };
}

export async function validateObservationAcknowledgement(
  record: CandidateObservation,
  input: CreateCandidateObservationInput,
  principalId: string,
): Promise<void> {
  if (
    record.operationId !== input.operationId ||
    record.createdBy !== principalId ||
    !record.createdByName.isWellFormed() ||
    record.createdByName.includes('\0') ||
    !sameBinding(record.binding, input.binding) ||
    record.disposition !== input.disposition ||
    record.notes !== input.notes ||
    record.submissionSha256 !== (await submissionSha256(input))
  )
    throw new Error(
      'The saved observation does not match the request. Retry the saved observation.',
    );
}
