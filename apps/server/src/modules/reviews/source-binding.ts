import {
  assertContract,
  type DocumentVersion,
  type ExtractionVersion,
  type EditProposalWorkspace,
  type EditProposal,
  type EditProposalVersion,
  type ProposalBindingProjection,
  type ProposalSourceBindingResponse,
  type ProposalBindingUnsupportedReason,
} from '@open-legal-workbench/contracts';
import { resolveEvidence } from '../evidence/index.js';

export type ProposalBindingProjectionResult = ProposalBindingProjection;
export interface ProposalBindingInput {
  readonly workspace: EditProposalWorkspace;
  readonly proposal: EditProposal;
  readonly version: EditProposalVersion;
  readonly documentVersion: DocumentVersion;
  readonly extractionVersion: ExtractionVersion;
  readonly warnings: readonly string[];
  readonly originalBytes: Uint8Array;
}
export class ProposalBindingError extends Error {
  constructor() {
    super('INVALID_SOURCE_BINDING');
    this.name = 'ProposalBindingError';
  }
}
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf8', { fatal: true, ignoreBOM: true });
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const profile = {
  profileId: 'stdlib-main-single-run-v1' as const,
  profileSha256: 'c49e995a15f7ff4ac74a91c6cbfa9dfc4a86bfc58bbe0a3ab0bb2980b1e6a1ea' as const,
};
const fail = (): never => {
  throw new ProposalBindingError();
};
function bytes(text: string): Uint8Array {
  const value = encoder.encode(text);
  if (decoder.decode(value) !== text) fail();
  return value;
}
function hash(value: Uint8Array, sha256: (value: Uint8Array) => string): string {
  const result = sha256(value);
  if (!/^[a-f0-9]{64}$/.test(result)) fail();
  return result;
}
function earlyReason(
  input: ProposalBindingInput,
  sha256: (value: Uint8Array) => string,
): ProposalBindingUnsupportedReason | undefined {
  if (input.documentVersion.mediaType !== DOCX) return 'non_docx';
  if (
    input.extractionVersion.extractorId !== 'open-legal-workbench-stdlib-text' ||
    input.extractionVersion.extractorVersion !== '1.0.0'
  )
    return 'unsupported_extractor';
  const config = JSON.stringify({
    schemaVersion: 1,
    mediaType: DOCX,
    representation: 'accepted-main-body-text',
    lineEndings: 'lf',
  });
  if (input.extractionVersion.configurationSha256 !== hash(bytes(config), sha256))
    return 'unsupported_extractor';
  const value = input.version.replacementText;
  if (
    !value ||
    !value.isWellFormed() ||
    encoder.encode(value).length > 16_384 ||
    [...value].some(
      (scalar) =>
        scalar.codePointAt(0)! < 32 ||
        scalar.codePointAt(0) === 127 ||
        ['\ufffe', '\uffff'].includes(scalar),
    )
  )
    return 'unsupported_replacement';
  return undefined;
}
export function proposalBindingRequiresProjection(
  input: ProposalBindingInput,
  sha256: (value: Uint8Array) => string,
): boolean {
  return earlyReason(input, sha256) === undefined;
}

/** Validate an authorized source snapshot and separately computed parser observation, without IO. */
export function inspectProposalBinding(
  input: ProposalBindingInput,
  projection: ProposalBindingProjectionResult | undefined,
  sha256: (value: Uint8Array) => string,
): ProposalSourceBindingResponse {
  const { workspace, proposal, version, documentVersion: d, extractionVersion: e } = input;
  assertContract('review-case', workspace.review);
  assertContract('edit-proposal', proposal);
  assertContract('edit-proposal-version', version);
  resolveEvidence({ documentVersion: d, extractionVersion: e, span: proposal.target }, sha256);
  const head = workspace.versions
    .filter((item) => item.proposalId === proposal.id)
    .sort((a, b) => b.contentVersion - a.contentVersion)[0];
  if (
    d.matterId !== workspace.review.matterId ||
    proposal.reviewId !== workspace.review.id ||
    version.reviewId !== workspace.review.id ||
    version.proposalId !== proposal.id ||
    proposal.inputSetSha256 !== workspace.review.inputSetSha256 ||
    version.inputSetSha256 !== workspace.review.inputSetSha256 ||
    !workspace.proposals.some((item) => JSON.stringify(item) === JSON.stringify(proposal)) ||
    !head ||
    JSON.stringify(head) !== JSON.stringify(version) ||
    !workspace.review.inputDocuments.some(
      (item) =>
        item.documentVersionId === d.id &&
        item.documentContentSha256 === d.contentSha256 &&
        item.extractionVersionId === e.id &&
        item.extractionTextSha256 === e.textSha256,
    ) ||
    d.byteLength !== input.originalBytes.byteLength ||
    hash(input.originalBytes, sha256) !== d.contentSha256 ||
    hash(bytes(version.replacementText), sha256) !== version.replacementSha256
  )
    fail();
  const common = {
    schemaVersion: 1 as const,
    reviewId: workspace.review.id,
    reviewRevision: workspace.review.revision,
    proposalId: proposal.id,
    proposalVersionId: version.id,
    proposalContentVersion: version.contentVersion,
    inputSetSha256: workspace.review.inputSetSha256,
    sourceSpan: { ...proposal.target },
    replacementSha256: version.replacementSha256,
    ...profile,
  };
  const unsupported = (reason: ProposalBindingUnsupportedReason): ProposalSourceBindingResponse => {
    const response = { inspection: { ...common, status: 'unsupported' as const, reason } };
    assertContract('proposal-source-binding-response', response);
    return response;
  };
  const early = earlyReason(input, sha256);
  if (early) return unsupported(early);
  if (projection === undefined) return fail();
  assertContract('proposal-binding-projection', projection);
  if (projection.inputSha256 !== d.contentSha256) return fail();
  const reproduced = projection.extraction;
  if (
    bytes(reproduced.normalizedText).length > 2_097_152 ||
    reproduced.normalizedText !== e.normalizedText ||
    hash(bytes(reproduced.normalizedText), sha256) !== e.textSha256 ||
    reproduced.extractorId !== e.extractorId ||
    reproduced.extractorVersion !== e.extractorVersion ||
    JSON.stringify(reproduced.warnings) !== JSON.stringify(input.warnings)
  )
    return unsupported('extraction_reproduction_mismatch');
  const selected = projection.selection;
  if (selected.status === 'unsupported') return unsupported(selected.reason);
  const { target, paragraphText } = selected;
  const paragraph = bytes(paragraphText);
  const all = bytes(e.normalizedText);
  if (
    target.path[0]?.localName !== 'document' ||
    target.path[0].sameNameIndex !== 1 ||
    target.path[1]?.localName !== 'body' ||
    target.path[1].sameNameIndex !== 1 ||
    target.path[2]?.localName !== 'p' ||
    target.path.some((step) => step.namespaceUri !== W) ||
    target.paragraphEndByte - target.paragraphStartByte !== paragraph.length ||
    target.paragraphEndByte > all.length ||
    target.startByte >= target.endByte ||
    target.endByte > paragraph.length ||
    target.paragraphStartByte + target.startByte !== proposal.target.startByte ||
    target.paragraphStartByte + target.endByte !== proposal.target.endByte ||
    decoder.decode(all.slice(target.paragraphStartByte, target.paragraphEndByte)) !==
      paragraphText ||
    decoder.decode(paragraph.slice(target.startByte, target.endByte)) !== proposal.target.quote ||
    hash(paragraph, sha256) !== target.paragraphTextSha256
  )
    return fail();
  // The current literal engine API needs a unique needle within this already located paragraph.
  const first = paragraphText.indexOf(proposal.target.quote);
  if (first < 0 || paragraphText.indexOf(proposal.target.quote, first + 1) >= 0)
    return unsupported('unsupported_target');
  const response: ProposalSourceBindingResponse = {
    inspection: {
      ...common,
      status: 'resolved',
      target: { ...target, path: target.path.map((step) => ({ ...step })) },
    },
  };
  assertContract('proposal-source-binding-response', response);
  return response;
}
