import { useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  AssessmentPromotion,
  AssessmentResult,
  AssessmentRow,
  PromoteAssessmentInput,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { Icon } from '../icons.js';
import type { Source, Props } from './types.js';
import { time, Notice } from './shared.js';
export function AssessmentCriterion({
  row,
  result,
  spans,
  sources,
  promotion,
  reviewRevision,
  blocked,
  promote,
  onRecorded,
  showFinding,
}: {
  row: AssessmentRow;
  result: AssessmentResult;
  spans: readonly SourceSpan[];
  sources: readonly Source[];
  promotion: AssessmentPromotion | undefined;
  reviewRevision: number;
  blocked: boolean;
  promote: Props['promote'];
  onRecorded: () => void;
  showFinding: Props['showFinding'];
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(row.suggestion?.title ?? '');
  const [details, setDetails] = useState(row.suggestion?.details ?? '');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<PromoteAssessmentInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scope = useRef<HTMLElement | null>(null);
  const generation = useRef(0);
  const mutating = useRef(false);
  useLayoutEffect(() => {
    ++generation.current;
    return () => {
      ++generation.current;
    };
  }, []);
  const eligible =
    row.outcome !== 'unassessed' && row.suggestion !== null && row.spanIds.length > 0;
  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      blocked ||
      busy ||
      mutating.current ||
      promotion ||
      !eligible ||
      !title.trim() ||
      !details.trim()
    )
      return;
    mutating.current = true;
    const input = attempt ?? {
      criterionId: row.criterionId,
      title: title.trim(),
      details: details.trim(),
      expectedReviewRevision: reviewRevision,
      idempotencyKey: crypto.randomUUID(),
    };
    Object.freeze(input);
    setAttempt(input);
    setBusy(true);
    setError(null);
    const current = generation.current;
    try {
      const outcome = await promote(result.id, input);
      if (!scope.current?.isConnected) return;
      if (outcome.kind === 'recorded' || outcome.kind === 'acknowledged') {
        setEditing(false);
        setAttempt(null);
        setTitle(row.suggestion?.title ?? '');
        setDetails(row.suggestion?.details ?? '');
        // A current parent-authorized receipt may update the workspace. A superseded view
        // reconciles from its persisted promotion list when visible again.
        if (current === generation.current) onRecorded();
      } else if (outcome.kind === 'conflict') {
        setAttempt(null);
        setError(
          'The review changed. Your edited annotation has been kept. Check the refreshed review, then record it again.',
        );
      } else if (outcome.kind === 'rejected') {
        setAttempt(null);
        setError(
          'The finding could not be recorded. Check the review notice above; your edited annotation has been kept.',
        );
      } else {
        setError(
          'The record could not be confirmed here. Your exact request has been kept. Refresh its saved status or retry the same request.',
        );
        if (current === generation.current) onRecorded();
      }
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      ref={(node) => {
        if (node) scope.current = node;
      }}
      className="assessment-criterion"
      aria-labelledby={`assessment-${result.id}-${row.criterionId}`}
    >
      <div className="assessment-criterion-heading">
        <h4 id={`assessment-${result.id}-${row.criterionId}`}>{row.criterionText}</h4>
        <span className={`assessment-outcome outcome-${row.outcome}`}>
          {row.outcome === 'evidenced-issue'
            ? 'Evidenced issue'
            : row.outcome === 'evidenced-nonissue'
              ? 'Evidenced non-issue'
              : 'Unassessed'}
        </span>
      </div>
      <p className="assessment-explanation">{row.explanation}</p>
      {row.limitations.length > 0 && (
        <div className="assessment-limitations">
          <h5>Limitations</h5>
          <ul>
            {row.limitations.map((limitation, index) => (
              <li key={index}>{limitation}</li>
            ))}
          </ul>
        </div>
      )}
      {row.spanIds.length > 0 && (
        <div className="assessment-evidence">
          {row.spanIds.map((id) => {
            const span = spans.find((item) => item.id === id);
            if (!span) return null;
            return (
              <figure key={span.id}>
                <figcaption>
                  <Icon name="quote" />
                  {sources.find((source) => source.id === span.documentVersionId)?.filename ??
                    'Fixed source version'}
                </figcaption>
                <blockquote>{span.quote}</blockquote>
                <details className="review-provenance">
                  <summary>Exact passage details</summary>
                  <dl>
                    <dt>Document version</dt>
                    <dd>{span.documentVersionId}</dd>
                    <dt>Extraction version</dt>
                    <dd>{span.extractionVersionId}</dd>
                    <dt>UTF-8 bytes</dt>
                    <dd>
                      {span.startByte}–{span.endByte}, end excluded
                    </dd>
                    <dt>Quote SHA-256</dt>
                    <dd>{span.quoteSha256}</dd>
                  </dl>
                </details>
              </figure>
            );
          })}
        </div>
      )}
      {promotion ? (
        <div className="assessment-recorded" role="status">
          <Icon name="check" />
          <div>
            <strong>Recorded as a finding</strong>
            <p>
              {time.format(new Date(promotion.createdAt))}. The original assessment remains
              unchanged.
            </p>
            <button
              type="button"
              className="button text-button"
              onClick={() => showFinding(promotion.findingId)}
            >
              View finding
              <Icon name="chevron" />
            </button>
            <details className="review-provenance">
              <summary>Promotion provenance</summary>
              <dl>
                <dt>Finding</dt>
                <dd>{promotion.findingId}</dd>
                <dt>Recorded by principal</dt>
                <dd>{promotion.createdBy}</dd>
                <dt>Source assessment</dt>
                <dd>{promotion.resultId}</dd>
                <dt>Criterion</dt>
                <dd>{promotion.criterionId}</dd>
              </dl>
            </details>
          </div>
        </div>
      ) : editing ? (
        <form
          className="assessment-promotion-form"
          aria-label="Record assessment finding"
          onSubmit={(event) => {
            void record(event);
          }}
        >
          <h5>Your annotation</h5>
          <p>
            Edit the suggested title and finding before recording it. This records an annotation; it
            does not apply document edits or approve the legal conclusion.
          </p>
          <fieldset className="review-fieldset" disabled={blocked || busy || Boolean(attempt)}>
            <label className="field">
              Finding title
              <input
                value={title}
                maxLength={180}
                required
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label className="field">
              Your finding
              <textarea
                value={details}
                maxLength={12000}
                required
                rows={5}
                onChange={(event) => setDetails(event.target.value)}
              />
            </label>
          </fieldset>
          {error && <Notice>{error}</Notice>}
          <div className="assessment-form-actions">
            <button
              type="submit"
              className="button primary"
              disabled={blocked || busy || !title.trim() || !details.trim()}
            >
              {busy ? 'Recording…' : attempt ? 'Retry same record' : 'Record finding'}
            </button>
            {attempt ? (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={onRecorded}
              >
                Refresh saved status
              </button>
            ) : (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                Keep as draft
              </button>
            )}
          </div>
        </form>
      ) : eligible ? (
        <div className="assessment-suggestion">
          <h5>{row.suggestion!.title}</h5>
          <p>{row.suggestion!.details}</p>
          <button
            type="button"
            className="button secondary"
            disabled={blocked}
            onClick={() => setEditing(true)}
          >
            Review suggestion
            <Icon name="chevron" />
          </button>
        </div>
      ) : (
        <p className="assessment-meta">
          {row.outcome === 'unassessed'
            ? 'No finding can be recorded from an unassessed criterion.'
            : 'No suggested annotation was supplied for this criterion.'}
        </p>
      )}
    </section>
  );
}
