import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  AssessmentRunRequestSummary,
  AssessmentRunStatus,
} from '@open-legal-workbench/contracts';
import { api, errorMessage } from '../api.js';
import type { Source } from './types.js';
import { time, denied, pending, stateName, Notice, Loading } from './shared.js';
const failureMessage = (run: AssessmentRunStatus): string => {
  switch (run.errorCode) {
    case 'DISPATCH_OUTCOME_UNKNOWN':
      return 'The processor may have received this request. Its outcome is unknown. It will not be sent again automatically; another assessment is a new request and may incur another charge.';
    case 'PROVIDER_REFUSAL':
      return 'The processor declined the request. Its response was retained; no assessment was published.';
    case 'RESPONSE_INCOMPLETE':
      return 'The processor returned an incomplete answer. No assessment was published.';
    case 'PROVIDER_ERROR':
      return 'The processor returned an error. No assessment was published.';
    case 'INVALID_EVIDENCE':
      return 'The answer did not resolve to exact, unambiguous source evidence. The entire assessment was rejected.';
    case 'INVALID_ASSESSMENT':
    case 'RESPONSE_INVALID':
    case 'VALIDATION_FAILED':
      return 'The answer could not pass assessment validation. No result was published.';
    case 'RESPONSE_LIMIT':
      return 'The processor response exceeded the configured limit. No assessment was published.';
    case 'PROCESSING_DENIED':
      return 'Processing approval changed. This assessment cannot continue.';
    case 'PROCESSOR_UNAVAILABLE':
      return 'The pinned processor configuration is unavailable. This assessment cannot continue.';
    case 'BUDGET_UNAVAILABLE':
      return 'The configured processing reservation is unavailable. Ask your workspace operator to check capacity.';
    case 'ACCESS_REVOKED':
      return 'Source access changed. This assessment cannot continue.';
    default:
      return 'This assessment could not finish. Check its saved status before starting another request.';
  }
};
export function RunInspector({
  matterId,
  reviewId,
  runId,
  inputSetSha256,
  sources,
  blocked,
  onAccessLost,
  openResult,
  onTerminal,
  newAssessment,
  onBusy,
}: {
  matterId: string;
  reviewId: string;
  runId: string;
  inputSetSha256: string;
  sources: readonly Source[];
  blocked: boolean;
  onAccessLost: () => void;
  openResult: (id: string) => void;
  onTerminal: (resultId?: string) => void;
  onBusy: (busy: boolean) => void;
  newAssessment: (previous?: AssessmentRunRequestSummary, unknown?: boolean) => void;
}) {
  const [run, setRun] = useState<AssessmentRunStatus | null>(null);
  const [summary, setSummary] = useState<AssessmentRunRequestSummary | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  const mutating = useRef(false);
  const request = useRef<AbortController | null>(null);
  const scope = useRef<HTMLElement | null>(null);
  const callbacks = useRef({ onAccessLost, openResult, onTerminal });
  callbacks.current = { onAccessLost, openResult, onTerminal };
  useLayoutEffect(() => {
    setAuthorized(false);
  }, []);
  useEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    request.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setAuthorized(false);
    setError(null);
    let lastPending = false;
    async function read(first: boolean) {
      try {
        const result = await api.assessmentRun(matterId, reviewId, runId, controller.signal);
        const submitted = first
          ? await api.assessmentRunRequest(matterId, reviewId, runId, controller.signal)
          : null;
        if (controller.signal.aborted || current !== generation.current) return;
        if (
          result.run.id !== runId ||
          result.run.reviewId !== reviewId ||
          result.run.matterId !== matterId ||
          (submitted &&
            (submitted.request.runId !== runId ||
              submitted.request.reviewId !== reviewId ||
              submitted.request.matterId !== matterId ||
              submitted.request.inputSetSha256 !== inputSetSha256))
        )
          throw new Error(
            'The saved run does not match this review and its fixed inputs. Refresh to check it.',
          );
        setRun(result.run);
        if (submitted) setSummary(submitted.request);
        setAuthorized(true);
        setError(null);
        if (pending(result.run)) {
          lastPending = true;
          timer = setTimeout(() => {
            void read(false);
          }, 2000);
        } else if (lastPending) callbacks.current.onTerminal(result.run.resultId);
      } catch (problem) {
        if (controller.signal.aborted || current !== generation.current) return;
        if (denied(problem)) {
          ++generation.current;
          controller.abort();
          setRun(null);
          setSummary(null);
          setAuthorized(false);
          callbacks.current.onAccessLost();
        } else setError(errorMessage(problem));
      }
    }
    void read(true);
    return () => {
      ++generation.current;
      controller.abort();
      clearTimeout(timer);
    };
  }, [matterId, reviewId, runId, inputSetSha256, retry]);
  async function cancel() {
    if (busy || mutating.current || blocked || !run || !pending(run)) return;
    mutating.current = true;
    ++generation.current;
    request.current?.abort();
    setBusy(true);
    onBusy(true);
    setError(null);
    try {
      await api.cancelAssessment(matterId, reviewId, runId);
    } catch (problem) {
      if (scope.current?.isConnected) {
        if (denied(problem)) callbacks.current.onAccessLost();
        else setError(errorMessage(problem));
      }
    } finally {
      mutating.current = false;
      setBusy(false);
      onBusy(false);
      if (scope.current?.isConnected) setRetry((value) => value + 1);
    }
  }
  return (
    <section
      ref={(node) => {
        if (node) scope.current = node;
      }}
      className="assessment-run"
      aria-label="Assessment run"
    >
      {!authorized && !error && <Loading>Checking saved assessment progress…</Loading>}
      {error && <Notice retry={() => setRetry((value) => value + 1)}>{error}</Notice>}
      <div hidden={!authorized}>
        {run && (
          <>
            <div className="assessment-run-title">
              <h4>{stateName(run)}</h4>
              {pending(run) && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={blocked || busy}
                  onClick={() => {
                    void cancel();
                  }}
                >
                  {busy ? 'Cancelling…' : 'Cancel assessment'}
                </button>
              )}
            </div>
            <p className="assessment-meta">Started {time.format(new Date(run.createdAt))} </p>
            <p className="assessment-run-explanation">
              {run.status === 'completed'
                ? 'The complete answer passed mechanical validation. Review its reasoning and source evidence before recording a finding.'
                : run.status === 'failed'
                  ? failureMessage(run)
                  : run.status === 'cancelled'
                    ? 'This run is cancelled. Cancellation cannot recall source text already received remotely or establish that no charge was incurred.'
                    : run.phase === 'response-recorded'
                      ? 'The untrusted response is saved. Evidence validation continues from these retained bytes without another inference call.'
                      : run.phase === 'validating'
                        ? 'Checking every criterion and exact evidence before publication.'
                        : run.phase === 'dispatching'
                          ? 'The request is in progress with the selected processor. Cancelling cannot recall already disclosed text.'
                          : 'Waiting for an assessment worker. No progress percentage or completion time is available.'}
            </p>
            {run.resultId && (
              <button
                type="button"
                className="button primary"
                onClick={() => callbacks.current.openResult(run.resultId!)}
              >
                Open published assessment
              </button>
            )}
            {!pending(run) && summary && (
              <button
                type="button"
                className="button secondary"
                disabled={blocked}
                onClick={() => newAssessment(summary, run.errorCode === 'DISPATCH_OUTCOME_UNKNOWN')}
              >
                Start a new assessment
              </button>
            )}
            {summary && (
              <details className="assessment-request" open>
                <summary>Submitted criteria and sources</summary>
                <dl>
                  <dt>Processor profile</dt>
                  <dd>{summary.profileId}</dd>
                  <dt>Requested model</dt>
                  <dd>{summary.requestedModel}</dd>
                </dl>
                <ul>
                  {summary.inputs.map((input) => (
                    <li key={input.documentVersionId}>
                      <strong>{input.role === 'contract' ? 'Contract' : 'Amendment'}</strong>
                      <span>
                        {sources.find((source) => source.id === input.documentVersionId)
                          ?.filename ?? input.documentVersionId}
                      </span>
                    </li>
                  ))}
                </ul>
                <ol>
                  {summary.criteria.map((criterion) => (
                    <li key={criterion.id}>{criterion.text}</li>
                  ))}
                </ol>
                <p className="assessment-meta">
                  These are the persisted submission criteria. A new request creates a new immutable
                  manifest.
                </p>
              </details>
            )}
            <details className="review-provenance">
              <summary>Run details</summary>
              <dl>
                <dt>Run</dt>
                <dd>{run.id}</dd>
                <dt>Worker lease claims</dt>
                <dd>{run.attempt}; this is not the model submission count.</dd>
                {summary && (
                  <>
                    <dt>Input set SHA-256</dt>
                    <dd>{summary.inputSetSha256}</dd>
                    <dt>Configuration SHA-256</dt>
                    <dd>{summary.configurationSha256}</dd>
                    <dt>Submitted review revision</dt>
                    <dd>{summary.reviewRevision}</dd>
                  </>
                )}
              </dl>
            </details>
          </>
        )}
      </div>
    </section>
  );
}
