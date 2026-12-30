import {
  assertContract,
  type CreateMatterAssistantInput,
  type ReviewInputDocument,
  type DocumentVersion,
  type ExtractionVersion,
  type AssessmentProcessor,
  type MatterRetrievalPlan,
  type MatterConversationPlan,
} from '@open-legal-workbench/contracts';
import { assertRetrievalPlan, retrievalContextSources } from './retrieval.js';
import { canonicalReviewTableJson } from '../review-tables/index.js';
import {
  type ModelReviewBudget,
  type ModelReviewSha256,
  type ModelResponseMetadata,
} from '../model-review/index.js';
import type { ProcessingProfileIdentity } from '../processing/index.js';
export interface MatterConversationManifestBinding {
  readonly turnId: string;
  readonly turnNumber: number;
  readonly plan: MatterConversationPlan;
}
export interface MatterAssistantSource {
  readonly document: DocumentVersion;
  readonly extraction: ExtractionVersion;
  readonly warnings: readonly string[];
}
export interface CreateMatterAssistantManifest {
  readonly id: string;
  readonly firmId: string;
  readonly matterId: string;
  readonly principalId: string;
  readonly question: string;
  readonly sources: readonly ReviewInputDocument[];
  readonly policyRevision: number;
  readonly processor: ProcessingProfileIdentity;
  readonly budget: ModelReviewBudget;
  readonly retrieval?: MatterRetrievalPlan;
  readonly conversation?: MatterConversationManifestBinding;
}
export interface MatterAssistantManifest extends CreateMatterAssistantManifest {
  readonly schemaVersion: 1 | 2 | 3;
  readonly workflow: 'matter-assistant';
  readonly promptVersion:
    'matter-segments-v1' | 'matter-retrieved-passages-v1' | 'matter-conversation-passages-v1';
  readonly responseSchemaVersion: 'matter-answer-v1';
  readonly manifestSha256: string;
}
export interface MatterAssistantSegment extends ReviewInputDocument {
  readonly id: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly text: string;
  readonly textSha256: string;
}
export interface MatterAssistantContext {
  readonly schemaVersion: 1;
  readonly segmentPolicyVersion:
    'matter-segments-v1' | 'matter-retrieved-passages-v1' | 'matter-conversation-passages-v1';
  readonly baseManifestSha256: string;
  readonly segments: readonly MatterAssistantSegment[];
  readonly warnings: readonly string[];
  readonly contextSha256: string;
}
export interface MatterAssistantResultAuthor {
  readonly id: string;
  readonly invocationId: string;
  readonly responseSha256: string;
  readonly createdAt: string;
  readonly processor: AssessmentProcessor;
  readonly providerResponseId: string;
  readonly providerRequestId?: string;
  readonly usage?: ModelResponseMetadata['usage'];
  readonly newSpanId: () => string;
}
export class MatterAssistantDomainError extends Error {
  constructor(
    readonly code:
      | 'INVALID_MANIFEST'
      | 'INVALID_CONTEXT'
      | 'INVALID_RESULT'
      | 'INVALID_EVIDENCE'
      | 'INVALID_HASH_ADAPTER',
  ) {
    super(code);
    this.name = 'MatterAssistantDomainError';
  }
}
const fail = (code: MatterAssistantDomainError['code']): never => {
  throw new MatterAssistantDomainError(code);
};
const encoder = new TextEncoder();
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digest = /^[a-f0-9]{64}$/;
export const sameMatterAssistantValue = (a: unknown, b: unknown) =>
  canonicalReviewTableJson(a) === canonicalReviewTableJson(b);
export function hashBytes(bytes: Uint8Array, sha: ModelReviewSha256) {
  const value = sha(bytes);
  if (!digest.test(value)) return fail('INVALID_HASH_ADAPTER');
  return value;
}
export const matterAssistantDigest = (value: unknown, sha: ModelReviewSha256) =>
  hashBytes(encoder.encode(canonicalReviewTableJson(value)), sha);
export function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
export function wellFormed(value: unknown): boolean {
  return typeof value === 'string'
    ? value.isWellFormed() && !value.includes('\u0000')
    : Array.isArray(value)
      ? value.every(wellFormed)
      : typeof value === 'object' && value !== null
        ? Object.values(value).every(wellFormed)
        : true;
}
export function normalizeMatterAssistantSources(
  sources: readonly ReviewInputDocument[],
): ReviewInputDocument[] {
  const result = sources
    .map((source) => ({
      ...source,
      documentVersionId: source.documentVersionId.toLowerCase(),
      extractionVersionId: source.extractionVersionId.toLowerCase(),
    }))
    .sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId));
  if (new Set(result.map((s) => s.documentVersionId)).size !== result.length)
    return fail('INVALID_MANIFEST');
  return result;
}
export function normalizeCreateMatterAssistantInput(
  input: CreateMatterAssistantInput,
): CreateMatterAssistantInput {
  assertContract('create-matter-assistant-input', input);
  return {
    ...input,
    runId: input.runId.toLowerCase(),
    operationId: input.operationId.toLowerCase(),
    sources: normalizeMatterAssistantSources(input.sources),
  };
}
export function createMatterAssistantManifestCore(
  input: CreateMatterAssistantManifest,
  sha: ModelReviewSha256,
  assertMatterConversationManifestBinding: (
    binding: MatterConversationManifestBinding,
    sha: ModelReviewSha256,
  ) => void,
): MatterAssistantManifest {
  try {
    if (input.conversation) {
      assertMatterConversationManifestBinding(input.conversation, sha);
      if (
        input.retrieval ||
        input.question !== input.conversation.plan.question ||
        input.matterId !== input.conversation.plan.matterId ||
        input.principalId !== input.conversation.plan.requestedBy ||
        !sameMatterAssistantValue(input.sources, input.conversation.plan.contextSources) ||
        !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(input.processor.profileId) ||
        input.processor.profileId.length > 64 ||
        !digest.test(input.processor.configurationSha256)
      )
        return fail('INVALID_MANIFEST');
    } else
      assertContract('create-matter-assistant-input', {
        runId: input.id,
        operationId: input.id,
        profileId: input.processor.profileId,
        configurationSha256: input.processor.configurationSha256,
        question: input.question,
        sources: input.sources,
      });
    if (
      ![input.id, input.firmId, input.matterId, input.principalId].every((v) => uuid.test(v)) ||
      !sameMatterAssistantValue(input.sources, normalizeMatterAssistantSources(input.sources)) ||
      !Number.isSafeInteger(input.policyRevision) ||
      input.policyRevision < 0 ||
      !['EUR', 'GBP', 'USD'].includes(input.budget.currency) ||
      ![
        input.budget.reservationMicros,
        input.budget.maxOutstandingMicros,
        input.budget.maxConcurrentInvocations,
      ].every((v) => Number.isSafeInteger(v) && v > 0) ||
      input.budget.reservationMicros > input.budget.maxOutstandingMicros ||
      input.budget.maxConcurrentInvocations > 16 ||
      !wellFormed(input)
    )
      return fail('INVALID_MANIFEST');
    const base = {
      schemaVersion: input.conversation
        ? (3 as const)
        : input.retrieval
          ? (2 as const)
          : (1 as const),
      workflow: 'matter-assistant' as const,
      id: input.id,
      firmId: input.firmId,
      matterId: input.matterId,
      principalId: input.principalId,
      question: input.question,
      sources: structuredClone([...input.sources]),
      policyRevision: input.policyRevision,
      processor: structuredClone(input.processor),
      budget: structuredClone(input.budget),
      ...(input.retrieval ? { retrieval: structuredClone(input.retrieval) } : {}),
      ...(input.conversation ? { conversation: structuredClone(input.conversation) } : {}),
      promptVersion: input.conversation
        ? ('matter-conversation-passages-v1' as const)
        : input.retrieval
          ? ('matter-retrieved-passages-v1' as const)
          : ('matter-segments-v1' as const),
      responseSchemaVersion: 'matter-answer-v1' as const,
    };
    if (input.retrieval) {
      assertRetrievalPlan(input.retrieval, sha);
      if (
        input.retrieval.outcome !== 'ready' ||
        input.retrieval.matterId !== input.matterId ||
        input.retrieval.requestedBy !== input.principalId ||
        input.retrieval.question !== input.question ||
        !sameMatterAssistantValue(input.sources, retrievalContextSources(input.retrieval))
      )
        return fail('INVALID_MANIFEST');
    }
    return freeze({ ...base, manifestSha256: matterAssistantDigest(base, sha) });
  } catch (e) {
    if (e instanceof MatterAssistantDomainError) throw e;
    return fail('INVALID_MANIFEST');
  }
}
