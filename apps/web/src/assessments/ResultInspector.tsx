import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  AssessmentPromotion,
  AssessmentResult,
  ReviewDetail,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { api, errorMessage } from '../api.js';
import { extractionNote } from '../extraction-notes.js';
import type { Source, Props } from './types.js';
import { time, denied, Notice, Loading } from './shared.js';
import { AssessmentCriterion } from './AssessmentCriterion.js';
export function ResultInspector({
  matterId,
  review,
  resultId,
  sources,
  promotions,
  blocked,
  onAccessLost,
  promote,
  onRecorded,
  showFinding,
}: {
  matterId: string;
  review: ReviewDetail;
  resultId: string;
  sources: readonly Source[];
  promotions: readonly AssessmentPromotion[];
  blocked: boolean;
  onAccessLost: () => void;
  promote: Props['promote'];
  onRecorded: () => void;
  showFinding: Props['showFinding'];
}) {
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [spans, setSpans] = useState<SourceSpan[]>([]);
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  const lost = useRef(onAccessLost);
  lost.current = onAccessLost;
  useLayoutEffect(() => {
    setAuthorized(false);
  }, []);
  useEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    setAuthorized(false);
    setError(null);
    void (async () => {
      try {
        const response = await api.assessmentResult(
          matterId,
          review.review.id,
          resultId,
          controller.signal,
        );
        if (response.result.reviewId !== review.review.id || response.result.matterId !== matterId)
          throw new Error('The assessment does not belong to this review.');
        const evidence = await Promise.all(
          review.review.inputDocuments.map(async (input) => {
            const saved = await api.evidence(matterId, input.documentVersionId, controller.signal);
            return saved.spans.filter(
              (span) =>
                span.documentVersionId === input.documentVersionId &&
                span.documentContentSha256 === input.documentContentSha256 &&
                span.extractionVersionId === input.extractionVersionId &&
                span.extractionTextSha256 === input.extractionTextSha256,
            );
          }),
        );
        if (controller.signal.aborted || current !== generation.current) return;
        const all = evidence.flat();
        if (
          response.result.assessments.some((row) =>
            row.spanIds.some((id) => !all.some((span) => span.id === id)),
          )
        )
          throw new Error(
            'The exact assessment evidence could not be loaded. Refresh to check its source access.',
          );
        setResult(response.result);
        setSpans(all);
        setAuthorized(true);
      } catch (problem) {
        if (controller.signal.aborted || current !== generation.current) return;
        if (denied(problem)) {
          ++generation.current;
          controller.abort();
          setResult(null);
          setSpans([]);
          lost.current();
        } else setError(errorMessage(problem));
      }
    })();
    return () => {
      ++generation.current;
      controller.abort();
    };
  }, [matterId, review.review.id, review.review.inputSetSha256, resultId, retry]);
  const warningCount =
    result?.warnings.reduce((sum, source) => sum + source.warnings.length, 0) ?? 0;
  return (
    <section className="assessment-result" aria-label="Published assessment">
      {!authorized && !error && <Loading>Checking assessment and exact evidence…</Loading>}
      {error && <Notice retry={() => setRetry((value) => value + 1)}>{error}</Notice>}
      <div hidden={!authorized}>
        {result && (
          <>
            <header className="assessment-result-heading">
              <h4>Published assessment</h4>
              <p>
                {result.processor.requestedModel} · {time.format(new Date(result.createdAt))}
              </p>
              <p>
                Model-generated reasoning, mechanically checked against exact evidence. Assess its
                conclusions before recording a finding.
              </p>
            </header>
            {warningCount > 0 && (
              <details className="assessment-source-warnings">
                <summary>
                  {warningCount} source extraction {warningCount === 1 ? 'warning' : 'warnings'}
                </summary>
                {result.warnings.map((source) => (
                  <div key={source.documentVersionId}>
                    <strong>
                      {sources.find((entry) => entry.id === source.documentVersionId)?.filename ??
                        'Fixed source version'}
                    </strong>
                    {source.warnings.length ? (
                      <ul>
                        {source.warnings.map((warning, index) => (
                          <li key={index}>{extractionNote(warning)}</li>
                        ))}
                      </ul>
                    ) : (
                      <p>No extraction warnings recorded.</p>
                    )}
                  </div>
                ))}
              </details>
            )}
            <div className="assessment-rows">
              {result.assessments.map((row) => (
                <AssessmentCriterion
                  key={row.criterionId}
                  row={row}
                  result={result}
                  spans={spans}
                  sources={sources}
                  promotion={promotions.find(
                    (promotion) =>
                      promotion.resultId === result.id && promotion.criterionId === row.criterionId,
                  )}
                  reviewRevision={review.review.revision}
                  blocked={blocked}
                  promote={promote}
                  onRecorded={onRecorded}
                  showFinding={showFinding}
                />
              ))}
            </div>
            <details className="review-provenance assessment-result-provenance">
              <summary>Assessment provenance</summary>
              <dl>
                <dt>Processor profile</dt>
                <dd>{result.processor.profileId}</dd>
                <dt>Requested model</dt>
                <dd>{result.processor.requestedModel}</dd>
                <dt>Returned model</dt>
                <dd>{result.processor.returnedModel}</dd>
                <dt>Adapter version</dt>
                <dd>{result.processor.adapterVersion}</dd>
                <dt>Provider response ID</dt>
                <dd>{result.providerResponseId}</dd>
                <dt>Provider request trace ID</dt>
                <dd>{result.providerRequestId ?? 'Not supplied'}</dd>
                <dt>Input / output tokens</dt>
                <dd>
                  {result.usage
                    ? `${result.usage.inputTokens} / ${result.usage.outputTokens}`
                    : 'Not supplied'}
                </dd>
                <dt>Result</dt>
                <dd>{result.id}</dd>
                <dt>Run</dt>
                <dd>{result.runId}</dd>
                <dt>Manifest SHA-256</dt>
                <dd>{result.manifestSha256}</dd>
                <dt>Context SHA-256</dt>
                <dd>{result.contextSha256}</dd>
                <dt>Response SHA-256</dt>
                <dd>{result.responseSha256}</dd>
                <dt>Content SHA-256</dt>
                <dd>{result.contentSha256}</dd>
                <dt>Configuration SHA-256</dt>
                <dd>{result.processor.configurationSha256}</dd>
              </dl>
            </details>
          </>
        )}
      </div>
    </section>
  );
}
