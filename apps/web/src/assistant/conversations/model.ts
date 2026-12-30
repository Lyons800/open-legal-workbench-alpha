import type {
  MatterConversation,
  MatterConversationContextTurn,
  MatterConversationPlan,
  MatterConversationResult,
  MatterConversationRunStatus,
  MatterConversationSummary,
  MatterRetrievalPlan,
  ReviewInputDocument,
  SourceSearchHit,
  SourceSpan,
  WorkspaceContract,
} from '@open-legal-workbench/contracts';
import { canonical, equalJson } from '../../tables/model.ts';
import {
  sameSources,
  textDigest,
  validatePreflight,
  validateRun,
  validateSource,
} from '../model.ts';
import { validateRetrievalPlan } from '../retrieval-model.ts';

export type ConversationDetail = WorkspaceContract<'matter-conversation-detail'>;
export type ConversationTurnSnapshot = ConversationDetail['turns'][number];
type ContextRow = Pick<ConversationTurnSnapshot, 'turn' | 'run' | 'result' | 'retrieval'>;
export const conversationLimits = Object.freeze({
  attempts: 8,
  dependencySources: 500,
  contextSources: 32,
  passageBytes: 32768,
  transcriptBytes: 65536,
  wireBytes: 131072,
});

const invalid = (): never => {
  throw new Error(
    'This conversation, context preview or exact source could not be verified. Refresh before continuing.',
  );
};
const encoder = new TextEncoder();
const sourceRef = (value: ReviewInputDocument): ReviewInputDocument => ({
  documentVersionId: value.documentVersionId,
  documentContentSha256: value.documentContentSha256,
  extractionVersionId: value.extractionVersionId,
  extractionTextSha256: value.extractionTextSha256,
});
export function conversationSourceUnion(values: readonly ReviewInputDocument[]) {
  const sources = new Map<string, ReviewInputDocument>();
  for (const value of values) {
    const ref = sourceRef(value),
      previous = sources.get(value.documentVersionId);
    if (previous && !equalJson(previous, ref)) invalid();
    sources.set(value.documentVersionId, ref);
  }
  return [...sources.values()].sort((a, b) =>
    a.documentVersionId.localeCompare(b.documentVersionId),
  );
}
const dependencies = (retrieval: MatterRetrievalPlan) => [
  ...retrieval.scope,
  ...(retrieval.cappedSentinel ? [retrieval.cappedSentinel] : []),
];
export function conversationPassages(
  history: readonly ContextRow[],
  retrieval?: MatterRetrievalPlan,
) {
  const passages = new Map<string, SourceSearchHit>();
  const selected = [
    ...history
      .filter((row) => row.run.status === 'completed')
      .flatMap((row) => row.retrieval.passages),
    ...(retrieval?.passages ?? []),
  ];
  for (const passage of selected) {
    const key = `${passage.documentVersionId}:${passage.extractionVersionId}:${passage.startByte}:${passage.endByte}`;
    const previous = passages.get(key);
    if (previous && !equalJson(previous, passage)) invalid();
    if (!previous) passages.set(key, passage);
  }
  return [...passages.values()];
}
/** This is the disclosed transcript protocol, not arbitrary saved result metadata. */
export function conversationTranscript(history: readonly ContextRow[]) {
  return history
    .filter((row) => row.run.status === 'completed')
    .map((row) => {
      const result = row.result ?? invalid();
      return {
        turnNumber: row.turn.number,
        question: result.question,
        outcome: result.outcome,
        reason: result.outcome === 'unassessed' ? result.reason : null,
        answer: result.answer,
        explanation: result.explanation,
        limitations: [...result.limitations],
      };
    });
}
export function conversationContinuation(
  runs: readonly MatterConversationRunStatus[],
): MatterConversation['continuation'] {
  if (runs.some((run) => run.phase === 'unknown')) return { allowed: false, reason: 'unknown' };
  if (runs.some((run) => run.status === 'queued' || run.status === 'running'))
    return { allowed: false, reason: 'pending' };
  if (runs.length >= 8) return { allowed: false, reason: 'attempt-limit' };
  return { allowed: true, reason: 'ready' };
}
export function validateConversationIdentity(
  conversation: MatterConversation | MatterConversationSummary,
  matterId: string,
  principalId: string,
  conversationId?: string,
) {
  if (
    conversation.matterId !== matterId ||
    conversation.createdBy !== principalId ||
    (conversationId !== undefined && conversation.id !== conversationId) ||
    (conversation.revision === 0) !== (conversation.headTurnId === null) ||
    conversation.continuation.allowed !== (conversation.continuation.reason === 'ready') ||
    (conversation.continuation.allowed && conversation.revision >= 8)
  )
    invalid();
  if (
    'firstQuestion' in conversation &&
    (conversation.revision === 0) !== (conversation.firstQuestion === null)
  )
    invalid();
  if (
    'dependencies' in conversation &&
    !equalJson(conversation.dependencies, conversationSourceUnion(conversation.dependencies))
  )
    invalid();
}
export function validateConversationList(
  list: WorkspaceContract<'matter-conversation-list'>,
  matterId: string,
  principalId: string,
) {
  if (
    list.matterId !== matterId ||
    new Set(list.conversations.map((value) => value.id)).size !== list.conversations.length
  )
    invalid();
  for (const conversation of list.conversations)
    validateConversationIdentity(conversation, matterId, principalId);
}
async function validatePassageCitations(
  spans: readonly SourceSpan[],
  passages: readonly SourceSearchHit[],
) {
  if (new Set(spans.map((span) => span.id)).size !== spans.length) invalid();
  for (const span of spans) {
    const passage =
      passages.find(
        (value) =>
          equalJson(sourceRef(value), sourceRef(span)) &&
          value.startByte <= span.startByte &&
          value.endByte >= span.endByte,
      ) ?? invalid();
    if (span.offsetUnit !== 'utf8-byte' || span.startByte >= span.endByte) invalid();
    const bytes = encoder
      .encode(passage.quote)
      .subarray(span.startByte - passage.startByte, span.endByte - passage.startByte);
    let quote: string;
    try {
      quote = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      return invalid();
    }
    if (quote !== span.quote || (await textDigest(quote)) !== span.quoteSha256) invalid();
  }
}
export async function validateConversationResult(
  result: MatterConversationResult,
  run: MatterConversationRunStatus,
  passages: readonly SourceSearchHit[],
) {
  validateRun(run, result.matterId, result.runId);
  const { contentSha256, ...base } = result;
  if (
    run.status !== 'completed' ||
    result.question !== run.question ||
    result.manifestSha256 !== run.manifestSha256 ||
    result.processor.profileId !== run.profileId ||
    result.processor.configurationSha256 !== run.configurationSha256 ||
    !sameSources(result.sources, run.sources) ||
    (await textDigest(canonical(base))) !== contentSha256
  )
    invalid();
  await validatePassageCitations(result.spans, passages);
}
async function validateRows(
  rows: readonly ContextRow[],
  matterId: string,
  principalId: string,
  conversationId: string,
) {
  const turns = new Set<string>(),
    runs = new Set<string>(),
    plans = new Set<string>();
  for (const [index, row] of rows.entries()) {
    await validateRetrievalPlan(row.retrieval, matterId, row.turn.planId);
    validateRun(row.run, matterId, row.turn.runId);
    const passages = conversationPassages(rows.slice(0, index), row.retrieval);
    if (
      row.turn.number !== index + 1 ||
      row.turn.conversationId !== conversationId ||
      row.turn.createdBy !== principalId ||
      row.run.requestedBy !== principalId ||
      row.retrieval.requestedBy !== principalId ||
      row.run.question !== row.retrieval.question ||
      !['ready', 'no-matches', 'no-searchable-terms'].includes(row.retrieval.outcome) ||
      !passages.length ||
      !sameSources(row.run.sources, conversationSourceUnion(passages)) ||
      turns.has(row.turn.id) ||
      runs.has(row.run.id) ||
      plans.has(row.turn.planId) ||
      (index < rows.length - 1 &&
        (row.run.phase === 'unknown' ||
          row.run.status === 'queued' ||
          row.run.status === 'running'))
    )
      invalid();
    turns.add(row.turn.id);
    runs.add(row.run.id);
    plans.add(row.turn.planId);
    if (row.run.status === 'completed')
      await validateConversationResult(row.result ?? invalid(), row.run, passages);
    else if (row.result !== null) invalid();
  }
}
export async function validateConversationDetail(
  detail: ConversationDetail,
  matterId: string,
  principalId: string,
  conversationId: string,
) {
  validateConversationIdentity(detail.conversation, matterId, principalId, conversationId);
  await validateRows(detail.turns, matterId, principalId, conversationId);
  if (
    detail.conversation.revision !== detail.turns.length ||
    detail.conversation.headTurnId !== (detail.turns.at(-1)?.turn.id ?? null) ||
    !equalJson(
      detail.conversation.continuation,
      conversationContinuation(detail.turns.map((row) => row.run)),
    ) ||
    !sameSources(
      detail.conversation.dependencies,
      conversationSourceUnion(detail.turns.flatMap((row) => dependencies(row.retrieval))),
    )
  )
    invalid();
}
export async function validateConversationPlan(
  plan: MatterConversationPlan,
  matterId: string,
  principalId: string,
  conversationId: string,
  planId?: string,
) {
  const { planSha256, ...base } = plan;
  await validateRetrievalPlan(plan.retrieval, matterId, plan.id);
  await validateRows(plan.history, matterId, principalId, conversationId);
  if (
    plan.matterId !== matterId ||
    plan.conversationId !== conversationId ||
    plan.requestedBy !== principalId ||
    plan.retrieval.requestedBy !== principalId ||
    plan.question !== plan.retrieval.question ||
    (planId !== undefined && plan.id !== planId) ||
    plan.expectedRevision !== plan.history.length ||
    plan.expectedHeadTurnId !== (plan.history.at(-1)?.turn.id ?? null) ||
    !conversationContinuation(plan.history.map((row) => row.run)).allowed ||
    (await textDigest(canonical(base))) !== planSha256
  )
    invalid();
  for (const row of plan.history) {
    const expected: MatterConversationContextTurn['contextDisposition'] =
      row.run.status === 'completed'
        ? 'included'
        : row.run.status === 'failed'
          ? 'excluded-failed'
          : row.run.status === 'cancelled'
            ? 'excluded-cancelled'
            : invalid();
    if (row.contextDisposition !== expected) invalid();
  }
  const passages = conversationPassages(plan.history, plan.retrieval),
    scope = conversationSourceUnion([
      ...plan.history.flatMap((row) => dependencies(row.retrieval)),
      ...dependencies(plan.retrieval),
    ]),
    transcriptBytes = encoder.encode(canonical(conversationTranscript(plan.history))).length,
    passageBytes = passages.reduce((total, value) => total + encoder.encode(value.quote).length, 0);
  const retrievalOutcome = plan.retrieval.outcome;
  const outcome = !['ready', 'no-matches', 'no-searchable-terms'].includes(retrievalOutcome)
    ? retrievalOutcome
    : transcriptBytes > 65536 || passageBytes > 32768
      ? 'context-limit'
      : passages.length
        ? 'ready'
        : retrievalOutcome === 'ready'
          ? 'no-matches'
          : retrievalOutcome;
  if (
    !equalJson(plan.budgets, conversationLimits) ||
    !equalJson(plan.passages, passages) ||
    !equalJson(plan.dependencies, scope) ||
    !equalJson(plan.contextSources, conversationSourceUnion(passages)) ||
    scope.length > 500 ||
    conversationSourceUnion(passages).length > 32 ||
    plan.transcriptBytes !== transcriptBytes ||
    plan.passageBytes !== passageBytes ||
    plan.outcome !== outcome
  )
    invalid();
}
export function conversationPlanIsCurrent(
  plan: MatterConversationPlan,
  conversation: MatterConversation,
) {
  return (
    plan.conversationId === conversation.id &&
    plan.expectedRevision === conversation.revision &&
    plan.expectedHeadTurnId === conversation.headTurnId
  );
}
/** Bind a self-consistent plan to the immutable chronological prefix already inspected. */
export function validateConversationPlanHistory(
  plan: MatterConversationPlan,
  turns: readonly ConversationTurnSnapshot[],
) {
  if (plan.expectedRevision > turns.length) invalid();
  for (const [index, row] of plan.history.entries()) {
    const snapshot = { turn: row.turn, run: row.run, result: row.result, retrieval: row.retrieval };
    if (!equalJson(snapshot, turns[index])) invalid();
  }
}
export async function validateConversationPreflight(
  value: WorkspaceContract<'matter-conversation-preflight'>,
  plan: MatterConversationPlan,
  matterId: string,
  principalId: string,
) {
  validateConversationIdentity(value.conversation, matterId, principalId, plan.conversationId);
  await validateConversationPlan(value.plan, matterId, principalId, plan.conversationId, plan.id);
  if (
    !equalJson(value.plan, plan) ||
    plan.outcome !== 'ready' ||
    !conversationPlanIsCurrent(plan, value.conversation)
  )
    invalid();
  validatePreflight(value.preflight, matterId, plan.contextSources);
}
export async function validateConversationTurnResponse(
  value: WorkspaceContract<'matter-conversation-turn-response'>,
  matterId: string,
  principalId: string,
  conversationId: string,
  turnId?: string,
) {
  validateConversationIdentity(value.conversation, matterId, principalId, conversationId);
  await validateConversationPlan(
    value.plan,
    matterId,
    principalId,
    conversationId,
    value.turn.planId,
  );
  validateRun(value.run, matterId, value.turn.runId);
  if (
    value.turn.conversationId !== conversationId ||
    value.turn.createdBy !== principalId ||
    value.run.requestedBy !== principalId ||
    (turnId !== undefined && value.turn.id !== turnId) ||
    value.turn.planSha256 !== value.plan.planSha256 ||
    value.turn.number !== value.plan.expectedRevision + 1 ||
    value.plan.outcome !== 'ready' ||
    value.run.question !== value.plan.question ||
    !sameSources(value.run.sources, value.plan.contextSources) ||
    value.conversation.revision < value.turn.number ||
    (value.conversation.revision === value.turn.number &&
      value.conversation.headTurnId !== value.turn.id) ||
    value.plan.dependencies.some(
      (source) => !value.conversation.dependencies.some((ref) => equalJson(ref, source)),
    )
  )
    invalid();
}
export async function validateConversationSource(
  value: WorkspaceContract<'matter-conversation-source-envelope'>,
  row: ConversationTurnSnapshot,
  matterId: string,
  documentId: string,
  contextSources: readonly ReviewInputDocument[],
) {
  if (
    value.conversationId !== row.turn.conversationId ||
    value.turnId !== row.turn.id ||
    value.planSha256 !== row.turn.planSha256
  )
    invalid();
  await validateSource(value.source, matterId, row.run.id, contextSources, documentId);
}
