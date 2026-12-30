// Explicit experimental local adapter. No uploads, approvals, download or engine adoption implied.
import { createHash } from 'node:crypto';
import { buildBundle } from './confined-runtime-proof/bundle.mjs';
import { buildCandidateBundle } from './confined-candidate-proof/bundle.mjs';
import {
  reproduceCandidateSource,
  validationIdentity,
} from './confined-candidate-proof/validation.mjs';
import { prepareCandidateBytes } from './confined-candidate-proof/pipeline.mjs';
import { canonicalSha } from './confined-candidate-proof/protocol.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const refuse = () => {
  throw new Error('DOCX_CANDIDATE_PREPARATION_REFUSED');
};
export async function prepareUnapprovedCandidate(input, profile, signal) {
  // Snapshot all caller-owned data and bytes before the first await.
  const captured = globalThis.structuredClone(input);
  captured.originalBytes = new Uint8Array(input.originalBytes);
  const configuration = globalThis.structuredClone(profile);
  if (
    signal?.aborted ||
    captured.originalSha256 !== hash(captured.originalBytes) ||
    captured.requestSha256 !== canonicalSha(captured.manifest) ||
    captured.profileConfigurationSha256 !== configuration.configurationSha256 ||
    captured.extractionTextSha256 !== hash(captured.normalizedText) ||
    captured.selectedTextSha256 !== hash(captured.selectedText) ||
    captured.replacementSha256 !== hash(captured.replacement) ||
    captured.originalBytes.length > 5 * 1024 * 1024
  )
    refuse();
  const identity = await validationIdentity();
  if (identity.sourceSha256 !== configuration.validatorSourceSha256) refuse();
  const source = await reproduceCandidateSource({
    originalBytes: captured.originalBytes,
    originalVersionId: captured.originalVersionId,
    extractionTextSha256: captured.extractionTextSha256,
    extractorId: captured.extractorId,
    extractorVersion: captured.extractorVersion,
    extractionConfigurationSha256: captured.extractionConfigurationSha256,
    warnings: captured.warnings,
    startByte: captured.startByte,
    endByte: captured.endByte,
    selectedTextSha256: captured.selectedTextSha256,
    replacement: captured.replacement,
    signal,
  });
  if (
    source.edit.expectedText !== captured.selectedText ||
    source.validatorIdentity.sourceSha256 !== configuration.validatorSourceSha256 ||
    signal?.aborted
  )
    refuse();
  const result = await prepareCandidateBytes(
    {
      id: captured.operationId,
      control: {
        bytes: captured.originalBytes,
        fixture: { id: captured.operationId, sha256: captured.originalSha256 },
        projection: source.projection,
      },
      operation: 'literal-edit',
      edit: source.edit,
    },
    {
      candidateBundle: {
        bundleDirectory: configuration.candidateBundleDirectory,
        manifestSha256: configuration.candidateManifestSha256,
      },
      readonlyBundle: {
        bundleDirectory: configuration.readonlyBundleDirectory,
        manifestSha256: configuration.readonlyManifestSha256,
      },
    },
    { signal },
  );
  if (
    signal?.aborted ||
    result.receipt.validatorIdentity.sourceSha256 !== configuration.validatorSourceSha256
  )
    refuse();
  return {
    rawBytes: result.rawBytes,
    finalBytes: result.finalBytes,
    receipt: {
      schemaVersion: 1,
      adapter: 'confined-literal-candidate-v1',
      requestSha256: captured.requestSha256,
      profileConfigurationSha256: configuration.configurationSha256,
      originalSha256: captured.originalSha256,
      rawSha256: hash(result.rawBytes),
      rawByteLength: result.rawBytes.length,
      finalSha256: hash(result.finalBytes),
      finalByteLength: result.finalBytes.length,
      sourceProjectionSha256: canonicalSha(source.projection),
      extractionTextSha256: captured.extractionTextSha256,
      proposalVersionId: captured.proposalVersionId,
      validatorSourceSha256: configuration.validatorSourceSha256,
      proof: { status: 'validated', sourcePreparation: source.confinement, ...result.receipt },
    },
  };
}

/** Explicit trusted operator/test staging. Never invoked by the API or a queued request. */
export async function stageCandidateRuntime(outputDirectory) {
  const candidate = await buildCandidateBundle({ outputDirectory: `${outputDirectory}/candidate` });
  const readonly = await buildBundle({ outputDirectory: `${outputDirectory}/readonly` });
  const validator = await validationIdentity();
  return {
    id: 'experimental-confined-literal-v1',
    candidateBundleDirectory: candidate.bundleDirectory,
    candidateManifestSha256: candidate.manifestSha256,
    readonlyBundleDirectory: readonly.bundleDirectory,
    readonlyManifestSha256: readonly.manifestSha256,
    validatorSourceSha256: validator.sourceSha256,
  };
}
