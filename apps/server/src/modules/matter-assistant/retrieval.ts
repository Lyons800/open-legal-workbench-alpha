import {
  assertContract,
  type MatterRetrievalPlan,
  type ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import type { ModelReviewSha256 } from '../model-review/index.js';
import { canonicalReviewTableJson } from '../review-tables/index.js';
export const MATTER_RETRIEVAL_PROFILE = 'pg-ranked-terms-v1' as const;
const stop = new Set(
  'a an the and or of to in on at by for from with as is are was were be been being do does did have has had what which who whom whose when where why how this that these those it its we our us you your they their them there'.split(
    ' ',
  ),
);
/** Input lexemes come from PostgreSQL simple tokenization; no hidden query-language operators. */
export const selectRetrievalTerms = (lexemes: readonly string[]) =>
  [...new Set(lexemes.filter((term) => !stop.has(term)))].sort();
const digest = (value: unknown, sha: ModelReviewSha256) =>
  sha(new TextEncoder().encode(canonicalReviewTableJson(value)));
export function retrievalPlanDigest(plan: MatterRetrievalPlan, sha: ModelReviewSha256) {
  const { planSha256: _, ...base } = plan;
  void _;
  return digest(base, sha);
}
export function retrievalDependencies(plan: MatterRetrievalPlan): ReviewInputDocument[] {
  return [...plan.scope, ...(plan.cappedSentinel ? [plan.cappedSentinel] : [])];
}
export function retrievalContextSources(plan: MatterRetrievalPlan): ReviewInputDocument[] {
  const ids = new Set(plan.passages.map((p) => p.documentVersionId));
  return plan.scope.filter((ref) => ids.has(ref.documentVersionId));
}
export function selectRetrievalPassages(candidates: MatterRetrievalPlan['candidates']) {
  const passages: MatterRetrievalPlan['passages'] = [];
  let selectedBytes = 0;
  for (const candidate of candidates) {
    const bytes = new TextEncoder().encode(candidate.quote).length;
    if (passages.length === 4 || selectedBytes + bytes > 8192) break;
    passages.push(candidate);
    selectedBytes += bytes;
  }
  return { passages, selectedBytes };
}
export function assertRetrievalPlan(plan: MatterRetrievalPlan, sha: ModelReviewSha256): void {
  assertContract('matter-retrieval-plan', plan);
  const ids = retrievalDependencies(plan).map((ref) => ref.documentVersionId);
  const { passages, selectedBytes } = selectRetrievalPassages(plan.candidates);
  const keys = plan.candidates.map(
    (hit) => `${hit.documentVersionId}:${hit.startByte}:${hit.endByte}`,
  );
  if (
    retrievalPlanDigest(plan, sha) !== plan.planSha256 ||
    new Set(ids).size !== ids.length ||
    ids.some((id, i) => i > 0 && ids[i - 1]! >= id) ||
    plan.coverage.total !== plan.scope.length ||
    plan.coverage.ready + plan.coverage.pending + plan.coverage.failed !== plan.scope.length ||
    plan.coverage.capped !== Boolean(plan.cappedSentinel) ||
    plan.selectedBytes !== selectedBytes ||
    new Set(keys).size !== keys.length ||
    canonicalReviewTableJson(passages) !== canonicalReviewTableJson(plan.passages) ||
    plan.terms.some((term, i) => i > 0 && plan.terms[i - 1]! >= term) ||
    plan.candidates.some((hit) => {
      const ref = plan.scope.find((s) => s.documentVersionId === hit.documentVersionId);
      return (
        !ref ||
        ref.extractionVersionId !== hit.extractionVersionId ||
        ref.documentContentSha256 !== hit.documentContentSha256 ||
        ref.extractionTextSha256 !== hit.extractionTextSha256 ||
        hit.endByte - hit.startByte > 4096 ||
        hit.endByte - hit.startByte !== new TextEncoder().encode(hit.quote).length ||
        sha(new TextEncoder().encode(hit.quote)) !== hit.quoteSha256
      );
    }) ||
    (plan.outcome === 'ready' &&
      (!plan.terms.length ||
        !plan.passages.length ||
        plan.coverage.capped ||
        plan.coverage.pending > 0 ||
        plan.coverage.failed > 0))
  )
    throw new Error('Invalid immutable retrieval plan.');
}
export function createRetrievalPlan(
  input: Omit<MatterRetrievalPlan, 'planSha256'>,
  sha: ModelReviewSha256,
): MatterRetrievalPlan {
  const plan = { ...input, planSha256: digest(input, sha) };
  assertRetrievalPlan(plan, sha);
  return plan;
}
