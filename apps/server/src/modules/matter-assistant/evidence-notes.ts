import {
  assertContract,
  assertSourceSpan,
  type MatterEvidenceNoteVersion,
  type ReviewInputDocument,
  type SourceSpan,
} from '@open-legal-workbench/contracts';
import type { ModelReviewSha256 } from '../model-review/index.js';
import {
  matterAssistantDigest,
  normalizeMatterAssistantSources,
  sameMatterAssistantValue,
} from './domain.js';
/** Human prose and immutable selected quotations have independent meanings. No machine origin is invented. */
export function createMatterEvidenceNoteVersion(
  input: Omit<MatterEvidenceNoteVersion, 'schemaVersion' | 'contentSha256' | 'origin'>,
  sha: ModelReviewSha256,
): MatterEvidenceNoteVersion {
  const sources = normalizeMatterAssistantSources(input.sources);
  const evidence = structuredClone(input.evidence).sort((a, b) => a.id.localeCompare(b.id));
  assertMatterEvidenceSelection(sources, evidence);
  const base = {
    ...structuredClone(input),
    schemaVersion: 2 as const,
    origin: null,
    sources,
    evidence,
  };
  const result = { ...base, contentSha256: matterAssistantDigest(base, sha) };
  assertContract('matter-evidence-note-version', result);
  return freeze(result);
}
export function assertMatterEvidenceSelection(
  sources: readonly ReviewInputDocument[],
  evidence: readonly SourceSpan[],
) {
  if (
    sources.length < 1 ||
    sources.length > 4 ||
    evidence.length < 1 ||
    evidence.length > 16 ||
    new Set(evidence.map((s) => s.id.toLowerCase())).size !== evidence.length
  )
    throw new Error('Invalid human evidence selection');
  if (
    evidence.reduce((total, span) => total + new TextEncoder().encode(span.quote).byteLength, 0) >
    65536
  )
    throw new Error('Human evidence quotation limit exceeded');
  for (const span of evidence) {
    assertSourceSpan(span);
    if (
      !sources.some((s) =>
        sameMatterAssistantValue(s, {
          documentVersionId: span.documentVersionId,
          documentContentSha256: span.documentContentSha256,
          extractionVersionId: span.extractionVersionId,
          extractionTextSha256: span.extractionTextSha256,
        }),
      )
    )
      throw new Error('Evidence does not bind the complete note source manifest');
  }
}

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
