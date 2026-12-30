import type {
  MatterRetrievalPlan,
  MatterAssistantRunStatus,
  MatterAssistantResult,
  ReviewInputDocument,
  SourceSearchHit,
  WorkspaceContract,
} from '@open-legal-workbench/contracts';
import { equalJson, canonical } from '../tables/model.ts';
import { sameSources, textDigest, validateRun, validatePreflight } from './model.ts';
const invalid = (): never => {
  throw new Error(
    'This retrieval plan, answer or exact source could not be verified. Refresh before continuing.',
  );
};
export const retrievalContextSources = (plan: MatterRetrievalPlan): ReviewInputDocument[] => {
  const ids = new Set(plan.passages.map((p) => p.documentVersionId));
  return plan.scope.filter((s) => ids.has(s.documentVersionId));
};
const sameRef = (a: ReviewInputDocument, b: ReviewInputDocument) =>
  a.documentVersionId === b.documentVersionId &&
  a.documentContentSha256 === b.documentContentSha256 &&
  a.extractionVersionId === b.extractionVersionId &&
  a.extractionTextSha256 === b.extractionTextSha256;
export async function validateRetrievalPlan(
  plan: MatterRetrievalPlan,
  matterId: string,
  planId?: string,
) {
  const { planSha256, ...base } = plan;
  const dependencies = [...plan.scope, ...(plan.cappedSentinel ? [plan.cappedSentinel] : [])];
  const ids = dependencies.map((s) => s.documentVersionId);
  if (
    plan.matterId !== matterId ||
    (planId !== undefined && plan.id !== planId) ||
    (await textDigest(canonical(base))) !== planSha256 ||
    new Set(ids).size !== ids.length ||
    ids.some((id, i) => i > 0 && ids[i - 1]! >= id) ||
    plan.coverage.total !== plan.scope.length ||
    plan.coverage.total !== plan.coverage.ready + plan.coverage.pending + plan.coverage.failed ||
    plan.coverage.capped !== Boolean(plan.cappedSentinel) ||
    plan.terms.some((term, i) => i > 0 && plan.terms[i - 1]! >= term)
  )
    invalid();
  const seen = new Set<string>();
  for (const hit of plan.candidates) {
    const binding = plan.scope.find((s) => s.documentVersionId === hit.documentVersionId),
      key = `${hit.documentVersionId}:${hit.startByte}:${hit.endByte}`;
    if (
      !binding ||
      !sameRef(binding, hit) ||
      seen.has(key) ||
      hit.endByte <= hit.startByte ||
      hit.endByte - hit.startByte > 4096 ||
      hit.endByte - hit.startByte !== new TextEncoder().encode(hit.quote).byteLength ||
      (await textDigest(hit.quote)) !== hit.quoteSha256
    )
      invalid();
    seen.add(key);
  }
  const selected: SourceSearchHit[] = [];
  let bytes = 0;
  for (const candidate of plan.candidates) {
    const length = new TextEncoder().encode(candidate.quote).byteLength;
    if (selected.length === 4 || bytes + length > 8192) break;
    selected.push(candidate);
    bytes += length;
  }
  if (!equalJson(selected, plan.passages) || bytes !== plan.selectedBytes) invalid();
  if (
    plan.outcome === 'ready' &&
    (!plan.terms.length ||
      !plan.passages.length ||
      plan.coverage.capped ||
      plan.coverage.pending ||
      plan.coverage.failed)
  )
    invalid();
  if (
    plan.outcome !== 'ready' &&
    (plan.candidates.length || plan.passages.length || plan.selectedBytes)
  )
    invalid();
}
export function validateRetrievalRun(
  run: MatterAssistantRunStatus,
  plan: MatterRetrievalPlan,
  matterId: string,
  runId?: string,
) {
  validateRun(run, matterId, runId);
  if (
    plan.outcome !== 'ready' ||
    plan.matterId !== matterId ||
    run.question !== plan.question ||
    run.requestedBy !== plan.requestedBy ||
    !sameSources(run.sources, retrievalContextSources(plan))
  )
    invalid();
}
export async function validateRetrievalPreflight(
  value: WorkspaceContract<'matter-retrieval-preflight'>,
  plan: MatterRetrievalPlan,
  matterId: string,
) {
  await validateRetrievalPlan(value.plan, matterId, plan.id);
  if (!equalJson(value.plan, plan) || plan.outcome !== 'ready') invalid();
  validatePreflight(value.preflight, matterId, retrievalContextSources(plan));
}
/** A citation must lie inside a sent literal passage, never elsewhere in a scoped extraction. */
export async function validateRetrievalResult(
  result: MatterAssistantResult,
  run: MatterAssistantRunStatus,
  plan: MatterRetrievalPlan,
) {
  validateRetrievalRun(run, plan, plan.matterId, result.runId);
  const { contentSha256, ...base } = result;
  if (
    run.status !== 'completed' ||
    result.matterId !== plan.matterId ||
    result.question !== plan.question ||
    result.manifestSha256 !== run.manifestSha256 ||
    result.processor.profileId !== run.profileId ||
    result.processor.configurationSha256 !== run.configurationSha256 ||
    !sameSources(result.sources, run.sources) ||
    (await textDigest(canonical(base))) !== contentSha256 ||
    new Set(result.spans.map((s) => s.id)).size !== result.spans.length
  )
    invalid();
  for (const span of result.spans) {
    const passage =
      plan.passages.find(
        (p) => sameRef(p, span) && p.startByte <= span.startByte && p.endByte >= span.endByte,
      ) ?? invalid();
    if (span.offsetUnit !== 'utf8-byte' || span.startByte >= span.endByte) invalid();
    const selected = new TextEncoder()
      .encode(passage.quote)
      .subarray(span.startByte - passage.startByte, span.endByte - passage.startByte);
    let quote = '';
    try {
      quote = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(selected);
    } catch {
      invalid();
    }
    if (quote !== span.quote || (await textDigest(quote)) !== span.quoteSha256) invalid();
  }
}
export function validateRetrievalHistory(
  history: WorkspaceContract<'matter-retrieval-run-list'>,
  matterId: string,
) {
  if (
    history.matterId !== matterId ||
    new Set(history.items.map((i) => i.run.id)).size !== history.items.length
  )
    invalid();
  for (const item of history.items) {
    validateRun(item.run, matterId);
    if (
      item.plan.scopeCount < item.run.sources.length ||
      item.plan.passageCount < 1 ||
      item.plan.passageCount < item.run.sources.length
    )
      invalid();
  }
}
