import {
  assertContract,
  assertSourceSpan,
  type MatterConversation,
  type MatterConversationTurn,
  type MatterConversationPlan,
  type MatterConversationResult,
  type MatterConversationRunStatus,
  type MatterConversationNoteOrigin,
  type MatterConversationNoteVersion,
  type ReviewInputDocument,
  type SourceSpan,
} from '@open-legal-workbench/contracts';
import type { ModelReviewSha256 } from '../model-review/index.js';
import { resolveEvidence } from '../evidence/index.js';
import { assertMatterConversationPlan } from './conversations.js';
import { validateMatterNoteSources } from './domain.js';
import {
  freeze,
  hashBytes,
  matterAssistantDigest,
  normalizeMatterAssistantSources,
  sameMatterAssistantValue,
  wellFormed,
  type MatterAssistantSource,
} from './manifest.js';

export class MatterConversationNoteDomainError extends Error {
  override readonly name = 'MatterConversationNoteDomainError';
  constructor(readonly code: 'INVALID_CONVERSATION_NOTE' | 'INVALID_CONVERSATION_NOTE_EVIDENCE') {
    super(code);
  }
}
const fail = (code: MatterConversationNoteDomainError['code']): never => {
  throw new MatterConversationNoteDomainError(code);
};
const ref = (span: SourceSpan): ReviewInputDocument => ({
  documentVersionId: span.documentVersionId,
  documentContentSha256: span.documentContentSha256,
  extractionVersionId: span.extractionVersionId,
  extractionTextSha256: span.extractionTextSha256,
});
const contains = (sources: readonly ReviewInputDocument[], source: ReviewInputDocument) =>
  sources.some((candidate) => sameMatterAssistantValue(candidate, source));

/** Capture only a selected, validated answer. The caller holds the complete current thread lock
 * and creator/matter/source authority, and proves this exact turn was admitted to that journal. */
export function createMatterConversationNoteOrigin(
  input: {
    readonly conversation: MatterConversation;
    readonly turn: MatterConversationTurn;
    readonly plan: MatterConversationPlan;
    readonly run: MatterConversationRunStatus;
    readonly result: MatterConversationResult;
  },
  sha: ModelReviewSha256,
): MatterConversationNoteOrigin {
  const { conversation, turn, plan, run, result } = input;
  assertContract('matter-conversation', conversation);
  assertContract('matter-conversation-turn', turn);
  assertContract('matter-conversation-run-status', run);
  assertMatterConversationPlan(plan, sha);
  assertContract('matter-conversation-result', result);
  const { contentSha256, ...resultBody } = result;
  if (
    !wellFormed(input) ||
    result.outcome !== 'answered' ||
    matterAssistantDigest(resultBody, sha) !== contentSha256 ||
    !conversation.headTurnId ||
    conversation.revision < turn.number ||
    conversation.matterId !== plan.matterId ||
    conversation.id !== turn.conversationId ||
    conversation.id !== plan.conversationId ||
    conversation.createdBy !== turn.createdBy ||
    conversation.createdBy !== plan.requestedBy ||
    turn.planId !== plan.id ||
    turn.planSha256 !== plan.planSha256 ||
    turn.number !== plan.expectedRevision + 1 ||
    (conversation.revision === turn.number && conversation.headTurnId !== turn.id) ||
    result.runId !== turn.runId ||
    run.id !== turn.runId ||
    run.status !== 'completed' ||
    run.requestedBy !== conversation.createdBy ||
    run.matterId !== conversation.matterId ||
    run.question !== result.question ||
    run.manifestSha256 !== result.manifestSha256 ||
    run.profileId !== result.processor.profileId ||
    run.configurationSha256 !== result.processor.configurationSha256 ||
    !sameMatterAssistantValue(run.sources, result.sources) ||
    result.matterId !== conversation.matterId ||
    result.question !== plan.question ||
    !sameMatterAssistantValue(result.sources, plan.contextSources) ||
    !sameMatterAssistantValue(
      conversation.dependencies,
      normalizeMatterAssistantSources(conversation.dependencies),
    ) ||
    plan.dependencies.some((source) => !contains(conversation.dependencies, source))
  )
    return fail('INVALID_CONVERSATION_NOTE');
  const origin = {
    kind: 'conversation-answer' as const,
    conversationId: conversation.id,
    savedRevision: conversation.revision,
    savedHeadTurnId: conversation.headTurnId,
    turnId: turn.id,
    turnNumber: turn.number,
    runId: result.runId,
    resultId: result.id,
    resultContentSha256: result.contentSha256,
    planSha256: plan.planSha256,
    manifestSha256: result.manifestSha256,
    contextSha256: result.contextSha256,
    question: result.question,
    answer: result.answer,
    explanation: result.explanation,
    limitations: structuredClone(result.limitations),
    warnings: structuredClone(result.warnings),
    processor: structuredClone(result.processor),
    contextSources: structuredClone(result.sources),
    spans: structuredClone(result.spans),
  };
  assertContract('matter-conversation-note-origin', origin);
  assertMatterConversationNoteSelection(conversation.dependencies, origin, sha);
  return freeze(origin);
}

/** Human prose may change; the full disclosure union and selected answer remain immutable. */
export function createMatterConversationNoteVersion(
  input: Omit<MatterConversationNoteVersion, 'schemaVersion' | 'contentSha256'>,
  sha: ModelReviewSha256,
): MatterConversationNoteVersion {
  if (!wellFormed(input)) return fail('INVALID_CONVERSATION_NOTE');
  const sources = normalizeMatterAssistantSources(input.sources);
  assertMatterConversationNoteSelection(sources, input.origin, sha);
  const base = { ...structuredClone(input), schemaVersion: 3 as const, sources };
  const result = { ...base, contentSha256: matterAssistantDigest(base, sha) };
  assertContract('matter-conversation-note-version', result);
  return freeze(result);
}

export function assertMatterConversationNoteSelection(
  sources: readonly ReviewInputDocument[],
  origin: MatterConversationNoteOrigin,
  sha: ModelReviewSha256,
): void {
  assertContract('matter-conversation-note-origin', origin);
  if (
    !wellFormed({ sources, origin }) ||
    sources.length < 1 ||
    sources.length > 500 ||
    !sameMatterAssistantValue(sources, normalizeMatterAssistantSources(sources)) ||
    !sameMatterAssistantValue(
      origin.contextSources,
      normalizeMatterAssistantSources(origin.contextSources),
    ) ||
    origin.turnNumber > origin.savedRevision ||
    (origin.turnNumber === origin.savedRevision && origin.turnId !== origin.savedHeadTurnId) ||
    origin.contextSources.some((source) => !contains(sources, source)) ||
    new Set(origin.spans.map((span) => span.id)).size !== origin.spans.length
  )
    return fail('INVALID_CONVERSATION_NOTE');
  for (const span of origin.spans) {
    assertSourceSpan(span);
    const quote = new TextEncoder().encode(span.quote);
    if (
      !contains(origin.contextSources, ref(span)) ||
      span.endByte - span.startByte !== quote.length ||
      hashBytes(quote, sha) !== span.quoteSha256
    )
      return fail('INVALID_CONVERSATION_NOTE_EVIDENCE');
  }
}

/** Resolve one genuine immutable extraction at a time, after full-union authorization.
 * Keep the existing 5 MiB extraction ceiling without loading 500 full source bodies. */
export function validateMatterConversationNoteSource(
  matter: string,
  sourceRef: ReviewInputDocument,
  source: MatterAssistantSource,
  spans: readonly SourceSpan[],
  sha: ModelReviewSha256,
): void {
  validateMatterNoteSources(matter, [sourceRef], [source], sha);
  for (const span of spans) {
    if (!sameMatterAssistantValue(sourceRef, ref(span)))
      return fail('INVALID_CONVERSATION_NOTE_EVIDENCE');
    resolveEvidence(
      { documentVersion: source.document, extractionVersion: source.extraction, span },
      sha,
    );
  }
}
