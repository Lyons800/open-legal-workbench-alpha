import { createHash } from 'node:crypto';
import { proposalBindingRequiresProjection } from '../../modules/reviews/index.js';
import { prepareUnapprovedCandidate } from '../../../../../services/document-candidates/index.mjs';
import {
  CandidatePreparationFailure,
  type CandidateAdapter,
} from '../../application/candidate-worker.js';

/** Only the explicit candidate-worker executable imports this experimental runtime. */
export const prepareConfinedCandidate: CandidateAdapter = async (work, profile, signal) => {
  const { manifest, snapshot } = work;
  if (
    !proposalBindingRequiresProjection(snapshot, (bytes) =>
      createHash('sha256').update(bytes).digest('hex'),
    )
  )
    throw new CandidatePreparationFailure('VALIDATION_FAILED', false);
  try {
    return await prepareUnapprovedCandidate(
      {
        manifest: { ...manifest },
        requestSha256: work.manifestSha256,
        profileConfigurationSha256: manifest.profile.configurationSha256,
        operationId: manifest.request.operationId,
        proposalVersionId: manifest.proposalVersionId,
        originalBytes: snapshot.originalBytes,
        originalVersionId: manifest.request.documentVersionId,
        originalSha256: manifest.request.documentContentSha256,
        normalizedText: snapshot.extractionVersion.normalizedText,
        extractionTextSha256: manifest.request.extractionTextSha256,
        extractorId: snapshot.extractionVersion.extractorId,
        extractorVersion: snapshot.extractionVersion.extractorVersion,
        extractionConfigurationSha256: snapshot.extractionVersion.configurationSha256,
        warnings: snapshot.warnings,
        startByte: manifest.startByte,
        endByte: manifest.endByte,
        selectedText: snapshot.proposal.target.quote,
        selectedTextSha256: manifest.selectedTextSha256,
        replacement: snapshot.version.replacementText,
        replacementSha256: manifest.request.replacementSha256,
      },
      profile,
      signal,
    );
  } catch (error) {
    // These fixed failures occur only after full process cleanup. Unavailable OS/runtime and
    // unknown outcomes remain bounded retries; deterministic protocol/preservation refusals do not.
    if (
      error instanceof Error &&
      (error.message === 'DOCX_CANDIDATE_PREPARATION_REFUSED' ||
        error.message === 'confined_candidate_protocol_invalid' ||
        error.message === 'confined_candidate_pipeline_invalid' ||
        (error.message === 'DOCX_CANDIDATE_VALIDATION_REFUSED' &&
          'reason' in error &&
          typeof error.reason === 'string' &&
          !['unavailable', 'aborted'].includes(error.reason)))
    )
      throw new CandidatePreparationFailure('VALIDATION_FAILED', false);
    throw error;
  }
};
