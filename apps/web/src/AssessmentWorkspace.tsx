import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  AssessmentRunRequestSummary,
  AssessmentRunStatus,
  AssessmentWorkspace as Workspace,
} from '@open-legal-workbench/contracts';
import { api, errorMessage } from './api.js';
import { Icon } from './icons.js';
import type { Props } from './assessments/types.js';
export type { PromotionOutcome } from './assessments/types.js';
import { time, denied, pending, stateName, Notice, Loading } from './assessments/shared.js';
import { NewAssessment } from './assessments/NewAssessment.js';
import { RunInspector } from './assessments/RunInspector.js';
import { ResultInspector } from './assessments/ResultInspector.js';
import './assessments.css';
type Selection = { kind: 'new' } | { kind: 'run' | 'result'; id: string };
type Snapshot = { workspace: Workspace; runs: AssessmentRunStatus[] };
/** Owns assessment reads only. The parent retains the shared manual-review mutation authority. */
export function AssessmentWorkspace({
  matterId,
  review,
  sources,
  blocked,
  onAccessLost,
  promote,
  showFinding,
}: Props) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [selection, setSelection] = useState<Selection>({ kind: 'new' });
  const [repeat, setRepeat] = useState<AssessmentRunRequestSummary | null>(null);
  const [uncertainRepeat, setUncertainRepeat] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [operationBusy, setOperationBusy] = useState(false);
  const initialized = useRef(false);
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const lost = useRef(onAccessLost);
  lost.current = onAccessLost;
  useLayoutEffect(() => {
    setAuthorized(false);
    setChecking(true);
  }, []);
  useEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    request.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setAuthorized(false);
    setChecking(true);
    setError(null);
    async function read(first: boolean) {
      try {
        const [workspace, runs] = await Promise.all([
          api.assessmentWorkspace(matterId, review.review.id, controller.signal),
          api.assessmentRuns(matterId, review.review.id, controller.signal),
        ]);
        if (controller.signal.aborted || current !== generation.current) return;
        if (
          workspace.workspace.reviewId !== review.review.id ||
          workspace.workspace.inputSetSha256 !== review.review.inputSetSha256
        )
          throw new Error(
            'The assessment workspace does not match this review. Refresh to check its exact inputs.',
          );
        setSnapshot({ workspace: workspace.workspace, runs: runs.runs });
        setAuthorized(true);
        setChecking(false);
        setError(null);
        if (!initialized.current) {
          initialized.current = true;
          const active = runs.runs.find(pending);
          const published = workspace.workspace.results[0];
          if (active) setSelection({ kind: 'run', id: active.id });
          else if (published) setSelection({ kind: 'result', id: published.id });
        }
        if (runs.runs.some(pending))
          timer = setTimeout(() => {
            void read(false);
          }, 2000);
      } catch (problem) {
        if (controller.signal.aborted || current !== generation.current) return;
        setChecking(false);
        if (denied(problem)) {
          accessLost();
        } else {
          setError(errorMessage(problem));
          // A failed re-entry cannot uncover a previously authorized snapshot.
          if (first) setAuthorized(false);
        }
      }
    }
    void read(true);
    return () => {
      ++generation.current;
      controller.abort();
      clearTimeout(timer);
    };
  }, [matterId, review.review.id, review.review.inputSetSha256, review.review.revision, retry]);
  function accessLost() {
    ++generation.current;
    request.current?.abort();
    setSnapshot(null);
    setAuthorized(false);
    setRepeat(null);
    lost.current();
  }
  function refresh() {
    ++generation.current;
    request.current?.abort();
    setRetry((value) => value + 1);
  }
  function newAssessment(previous?: AssessmentRunRequestSummary, unknown = false) {
    setRepeat(previous ?? null);
    setUncertainRepeat(unknown);
    setSelection({ kind: 'new' });
  }
  const history = snapshot
    ? [
        ...snapshot.workspace.results.map((result) => ({
          kind: 'result' as const,
          id: result.id,
          createdAt: result.createdAt,
          label: 'Published',
          model: result.requestedModel,
          count: result.criterionCount,
        })),
        ...snapshot.runs
          .filter((run) => !snapshot.workspace.results.some((result) => result.runId === run.id))
          .map((run) => ({
            kind: 'run' as const,
            id: run.id,
            createdAt: run.createdAt,
            label: stateName(run),
            model: '',
            count: null,
          })),
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : [];
  return (
    <section className="assessment-workspace" aria-label="AI assessments" aria-busy={checking}>
      <div className="assessment-section-heading">
        <div>
          <h3>AI assessments</h3>
          <p>Review a processor’s answer against the exact sources before recording a finding.</p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={blocked || !authorized || operationBusy}
          onClick={() => newAssessment()}
        >
          <Icon name="plus" />
          New assessment
        </button>
      </div>
      {checking && <Loading>Checking assessment and source access…</Loading>}
      {error && <Notice retry={refresh}>{error}</Notice>}
      <div hidden={!authorized}>
        {snapshot && (
          <div className="assessment-layout">
            <aside className="assessment-history" aria-label="Assessment history">
              <div className="assessment-history-heading">
                <h4>Recent work</h4>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Refresh assessments"
                  onClick={refresh}
                >
                  <Icon name="retry" />
                </button>
              </div>
              {history.length === 0 ? (
                <p className="assessment-empty">
                  No assessments have been started for this review.
                </p>
              ) : (
                <ul>
                  {(expanded ? history : history.slice(0, 6)).map((item) => (
                    <li key={`${item.kind}-${item.id}`}>
                      <button
                        type="button"
                        className={
                          selection.kind === item.kind && selection.id === item.id
                            ? 'is-selected'
                            : ''
                        }
                        aria-current={
                          selection.kind === item.kind && selection.id === item.id
                            ? 'true'
                            : undefined
                        }
                        aria-label={`${item.label} assessment ${item.id}`}
                        disabled={operationBusy}
                        onClick={() => setSelection({ kind: item.kind, id: item.id })}
                      >
                        <strong>{item.label}</strong>
                        <time dateTime={item.createdAt}>
                          {time.format(new Date(item.createdAt))}
                        </time>
                        {item.model && <span>{item.model}</span>}
                        {item.count !== null && (
                          <span>
                            {item.count} {item.count === 1 ? 'criterion' : 'criteria'}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {history.length > 6 && (
                <button
                  type="button"
                  className="button text-button"
                  onClick={() => setExpanded((value) => !value)}
                >
                  {expanded ? 'Show recent only' : 'Show older assessments'}
                </button>
              )}
              {snapshot.workspace.resultsTruncated && (
                <p className="assessment-meta">The latest 200 published assessments are shown.</p>
              )}
              <p className="assessment-history-note">
                Run progress is private to its initiator. Published assessments are shared with
                people who can read every input.
              </p>
            </aside>
            <div className="assessment-main">
              {selection.kind === 'new' ? (
                <NewAssessment
                  key={repeat?.runId ?? 'new'}
                  matterId={matterId}
                  review={review}
                  sources={sources}
                  workspace={snapshot.workspace}
                  blocked={blocked || checking}
                  previous={repeat}
                  uncertain={uncertainRepeat}
                  onBusy={setOperationBusy}
                  onAccessLost={accessLost}
                  onStarted={(runId) => {
                    setSelection({ kind: 'run', id: runId });
                    refresh();
                  }}
                  refresh={refresh}
                />
              ) : selection.kind === 'run' ? (
                <RunInspector
                  key={selection.id}
                  matterId={matterId}
                  reviewId={review.review.id}
                  runId={selection.id}
                  inputSetSha256={review.review.inputSetSha256}
                  sources={sources}
                  onBusy={setOperationBusy}
                  blocked={blocked}
                  onAccessLost={accessLost}
                  openResult={(id) => {
                    setSelection({ kind: 'result', id });
                    refresh();
                  }}
                  onTerminal={(resultId) => {
                    if (resultId) setSelection({ kind: 'result', id: resultId });
                    refresh();
                  }}
                  newAssessment={newAssessment}
                />
              ) : (
                <ResultInspector
                  key={selection.id}
                  matterId={matterId}
                  review={review}
                  resultId={selection.id}
                  sources={sources}
                  promotions={snapshot.workspace.promotions}
                  blocked={blocked || checking}
                  onAccessLost={accessLost}
                  promote={promote}
                  onRecorded={refresh}
                  showFinding={showFinding}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
