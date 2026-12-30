import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  assertContract,
  type CandidateComparisonWorkspace,
  type CandidateObservation,
} from '@open-legal-workbench/contracts/browser';
import {
  comparisonSha256,
  observationInput,
  textSha256,
  validateComparisonWorkspace,
  validateObservationAcknowledgement,
  type ComparisonContext,
} from './candidate-comparisons/model.ts';

const id = (value: number) => `00000000-0000-4000-8000-${value.toString(16).padStart(12, '0')}`;
const digest = 'a'.repeat(64);
const createdAt = '2026-10-29T12:00:00Z';
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null)
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
async function fixture() {
  const originalText = 'Party Éire shall pay.\n';
  const originalPassage = 'Éire';
  const replacementText = 'Ireland';
  const observedText = 'Party Ireland shall pay.\n';
  const target = {
    schemaVersion: 1 as const,
    id: id(8),
    documentVersionId: id(3),
    documentContentSha256: digest,
    extractionVersionId: id(4),
    extractionTextSha256: await textSha256(originalText),
    offsetUnit: 'utf8-byte' as const,
    startByte: 6,
    endByte: 11,
    quote: originalPassage,
    quoteSha256: await textSha256(originalPassage),
    createdAt,
  };
  const proposal = {
    schemaVersion: 1 as const,
    id: id(6),
    reviewId: id(1),
    findingId: id(7),
    findingContentVersion: 1 as const,
    inputSetSha256: digest,
    target,
    createdBy: id(5),
    createdAt,
    reviewRevision: 2,
  };
  const version = {
    schemaVersion: 1 as const,
    id: id(9),
    proposalId: id(6),
    reviewId: id(1),
    inputSetSha256: digest,
    contentVersion: 1,
    replacementText,
    replacementSha256: await textSha256(replacementText),
    rationale: 'Owned fixture replacement.',
    createdBy: id(5),
    createdAt,
    reviewRevision: 2,
  };
  const context: ComparisonContext = {
    proposals: {
      review: {
        schemaVersion: 1,
        id: id(1),
        matterId: id(2),
        title: 'Owned comparison relationship fixture',
        inputDocuments: [
          {
            documentVersionId: target.documentVersionId,
            documentContentSha256: digest,
            extractionVersionId: target.extractionVersionId,
            extractionTextSha256: target.extractionTextSha256,
          },
        ],
        inputSetSha256: digest,
        createdBy: id(5),
        createdAt,
        revision: 2,
      },
      proposals: [proposal],
      versions: [version],
      decisions: [],
    },
    proposal,
    version,
    run: {
      id: id(10),
      matterId: id(2),
      reviewId: id(1),
      proposalId: id(6),
      proposalContentVersion: 1,
      status: 'completed',
      phase: 'committed',
      attempt: 1,
      candidateId: id(11),
      createdAt,
      updatedAt: createdAt,
    },
  };
  const workspace: CandidateComparisonWorkspace = {
    comparison: {
      schemaVersion: 1,
      binding: {
        matterId: id(2),
        reviewId: id(1),
        runId: id(10),
        candidateId: id(11),
        manifestSha256: digest,
        receiptSha256: digest,
        finalSha256: digest,
        finalByteLength: 100,
        proposalId: id(6),
        proposalVersionId: id(9),
        proposalContentVersion: 1,
        inputSetSha256: digest,
        documentVersionId: target.documentVersionId,
        documentContentSha256: digest,
        extractionVersionId: target.extractionVersionId,
        extractionTextSha256: target.extractionTextSha256,
        selectedTextSha256: target.quoteSha256,
        replacementSha256: version.replacementSha256,
        startByte: 6,
        endByte: 11,
        comparisonSha256: digest,
      },
      scope: 'normalized-text-only',
      approval: 'unapproved',
      originalText,
      originalPassage,
      replacementText,
      observedText,
      expectedTextSha256: await textSha256(observedText),
      observedTextSha256: await textSha256(observedText),
      textMatches: true,
      originalWarnings: [],
      observedWarnings: ['DRAWINGS_OMITTED'],
      extractor: {
        id: 'open-legal-workbench-stdlib-text',
        version: '1.0.0',
        sourceSha256: digest,
        configurationSha256: await textSha256(
          JSON.stringify({
            schemaVersion: 1,
            mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            representation: 'accepted-main-body-text',
            lineEndings: 'lf',
          }),
        ),
      },
    },
    observations: [],
  };
  workspace.comparison.binding.comparisonSha256 = await comparisonSha256(workspace.comparison);
  return { context, workspace };
}
function record(input: ReturnType<typeof observationInput>): CandidateObservation {
  return {
    schemaVersion: 1,
    id: id(20),
    operationId: input.operationId,
    createdBy: id(5),
    createdByName: 'Owned fixture reviewer',
    createdAt,
    binding: input.binding,
    disposition: input.disposition,
    notes: input.notes,
    scope: 'normalized-text-only',
    approval: 'unapproved',
    submissionSha256: createHash('sha256')
      .update(
        canonical({ binding: input.binding, disposition: input.disposition, notes: input.notes }),
      )
      .digest('hex'),
  };
}

test('comparison verifies Unicode byte anchors, whole text and frozen identities without dropping warnings', async () => {
  const { context, workspace } = await fixture();
  assertContract('candidate-comparison-workspace', workspace);
  await validateComparisonWorkspace(workspace, context);
  assert.deepEqual(workspace.comparison.observedWarnings, ['DRAWINGS_OMITTED']);
  const historical = structuredClone(context);
  historical.proposals.versions.push({ ...context.version, id: id(40), contentVersion: 2 });
  await validateComparisonWorkspace(workspace, historical);
});

test('well-formed foreign identities and altered full text or comparison digests fail closed', async () => {
  const { context, workspace } = await fixture();
  for (const patch of [
    { matterId: id(90) },
    { reviewId: id(90) },
    { runId: id(90) },
    { candidateId: id(90) },
    { proposalVersionId: id(90) },
    { proposalContentVersion: 2 },
    { finalSha256: 'b'.repeat(64) },
    { extractionTextSha256: 'b'.repeat(64) },
    { startByte: 7 },
    { comparisonSha256: 'b'.repeat(64) },
  ]) {
    const changed = structuredClone(workspace);
    Object.assign(changed.comparison.binding, patch);
    assertContract('candidate-comparison-workspace', changed);
    await assert.rejects(validateComparisonWorkspace(changed, context), /does not match/);
  }
  for (const patch of [
    { originalText: 'Party Eire shall pay.\n' },
    { observedText: 'Party Ireland will pay.\n' },
    { expectedTextSha256: 'b'.repeat(64) },
    { textMatches: false },
    { observedWarnings: [] },
    { replacementText: 'United Kingdom' },
  ]) {
    const changed = structuredClone(workspace);
    Object.assign(changed.comparison, patch);
    assertContract('candidate-comparison-workspace', changed);
    await assert.rejects(validateComparisonWorkspace(changed, context));
  }
});

test('a coherent text mismatch stays inspectable but permits only a described attention observation', async () => {
  const { context, workspace } = await fixture();
  workspace.comparison.observedText = 'Party Ireland will pay.\n';
  workspace.comparison.observedTextSha256 = await textSha256(workspace.comparison.observedText);
  workspace.comparison.textMatches = false;
  workspace.comparison.binding.comparisonSha256 = await comparisonSha256(workspace.comparison);
  await validateComparisonWorkspace(workspace, context);
  assert.throws(() => observationInput(workspace, 'matches-proposal', '', id(21)), /differs/);
  assert.throws(() => observationInput(workspace, 'needs-attention', '  ', id(21)), /Describe/);
  const input = observationInput(
    workspace,
    'needs-attention',
    'The verb changed outside the selected passage.',
    id(21),
  );
  workspace.observations.push(record(input));
  await validateComparisonWorkspace(workspace, context);
});

test('history and acknowledgement bind exact submission, authenticated actor and candidate version', async () => {
  const { context, workspace } = await fixture();
  const input = observationInput(
    workspace,
    'matches-proposal',
    'Compared the full extracted text.',
    id(21),
  );
  const saved = record(input);
  assertContract('candidate-observation', saved);
  await validateObservationAcknowledgement(saved, input, id(5));
  workspace.observations = [saved];
  await validateComparisonWorkspace(workspace, context);
  for (const patch of [
    { operationId: id(90) },
    { createdBy: id(90) },
    { createdByName: '\ud800' },
    { notes: 'Different notes' },
    { disposition: 'needs-attention' as const },
    { submissionSha256: 'b'.repeat(64) },
    { binding: { ...input.binding, finalSha256: 'b'.repeat(64) } },
  ])
    await assert.rejects(
      validateObservationAcknowledgement({ ...saved, ...patch }, input, id(5)),
      /does not match/,
    );
  workspace.observations.push(saved);
  await assert.rejects(validateComparisonWorkspace(workspace, context), /does not match/);
  workspace.observations = [{ ...saved, binding: { ...saved.binding, proposalVersionId: id(90) } }];
  await assert.rejects(validateComparisonWorkspace(workspace, context), /does not match/);
});

test('malformed Unicode, null text and byte-over-limit multibyte responses are refused', async () => {
  const { context, workspace } = await fixture();
  for (const text of ['\ud800', '\0', 'É'.repeat(1_048_577)]) {
    const changed = structuredClone(workspace);
    changed.comparison.observedText = text;
    await assert.rejects(validateComparisonWorkspace(changed, context));
  }
  assert.throws(() => observationInput(workspace, 'needs-attention', '\0', id(21)), /valid text/);
});
