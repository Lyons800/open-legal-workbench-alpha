import { Activity, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  ReviewCase,
  ReviewDecision,
  ReviewDetail,
  ReviewDisposition,
  ReviewFinding,
  SourceSpan,
  PromoteAssessmentInput,
} from '@open-legal-workbench/contracts';
import { ApiError, api, errorMessage } from './api.js';
import type { DocumentDetail, DocumentSummary, Matter } from './api.js';
import { Icon } from './icons.js';
import './reviews.css';
import { AssessmentWorkspace, type PromotionOutcome } from './AssessmentWorkspace.js';
import { ProposalWorkspace } from './ProposalWorkspace.js';

type Props = {
  identityKey: string;
  principalId: string;
  matter: Matter;
  onAccessLost?: () => void;
  requestedReviewId?: string | null;
  selectReview?: (id: string | null) => void;
};
type PassageOption = { span: SourceSpan; filename: string };
type InputSource = { document: Pick<DocumentDetail, 'id' | 'filename'>; historical: boolean };
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const time = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const denied = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);

function Notice({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="review-notice" role="alert">
      <p>{message}</p>
      {retry && (
        <button type="button" className="button secondary" onClick={retry}>
          <Icon name="retry" />
          Refresh
        </button>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="loading-rows" role="status" aria-label="Loading reviews">
      <span />
      <span />
      <span />
    </div>
  );
}

export function ReviewWorkspace(props: Props) {
  return <MatterReviews key={props.matter.id} {...props} />;
}

function MatterReviews({
  identityKey,
  principalId,
  matter,
  onAccessLost,
  requestedReviewId,
  selectReview,
}: Props) {
  const [reviews, setReviews] = useState<ReviewCase[]>([]);
  const [activeId, setActiveId] = useState<string | null>(requestedReviewId ?? null);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const previousReviewTarget = useRef(requestedReviewId);
  useLayoutEffect(() => {
    if (requestedReviewId !== undefined && requestedReviewId !== previousReviewTarget.current) {
      previousReviewTarget.current = requestedReviewId;
      setActiveId(requestedReviewId);
      setCreating(false);
    }
  }, [requestedReviewId]);
  const listGeneration = useRef(0);
  const listRequest = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    setLoading(true);
  }, []);
  function accessLost() {
    ++listGeneration.current;
    listRequest.current?.abort();
    setLoading(false);
    setReviews([]);
    setError('Review access changed. Refresh the case list to check your current access.');
    onAccessLost?.();
  }
  useEffect(() => {
    const generation = ++listGeneration.current;
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true);
    setError(null);
    void api
      .reviews(matter.id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || generation !== listGeneration.current) return;
        setReviews(result.reviews);
      })
      .catch((problem: unknown) => {
        if (controller.signal.aborted || generation !== listGeneration.current) return;
        if (denied(problem)) {
          setReviews([]);
          setActiveId(null);
          setCreating(false);
        }
        setError(errorMessage(problem));
      })
      .finally(() => {
        if (!controller.signal.aborted && generation === listGeneration.current) setLoading(false);
      });
    return () => controller.abort();
  }, [matter.id, retry]);
  function update(review: ReviewCase) {
    ++listGeneration.current;
    listRequest.current?.abort();
    setLoading(false);
    setError(null);
    setReviews((current) => [review, ...current.filter((item) => item.id !== review.id)]);
  }
  function startCreating() {
    // A new unsaved form is not the saved case previously named by this URL.
    previousReviewTarget.current = null;
    selectReview?.(null);
    setCreating(true);
  }
  function created(detail: ReviewDetail) {
    update(detail.review);
    setActiveId(detail.review.id);
    selectReview?.(detail.review.id);
    setCreating(false);
  }
  const hasDetail = creating || Boolean(activeId);
  return (
    <section
      className={`reviews-area ${hasDetail ? 'has-detail' : ''}`}
      aria-label="Matter reviews"
    >
      <div className="reviews-subhead">
        <span>
          Reviews <span className="count">{reviews.length}</span>
        </span>
        <span className="reviews-subhead-note">Findings and source evidence, reviewed by you.</span>
      </div>
      <div className="reviews-layout">
        <aside className="review-list-pane" aria-label="Review cases">
          <div className="review-list-heading">
            <h2>Review cases</h2>
            <button
              className="icon-button"
              aria-label="Create a review"
              title="Create a review"
              disabled={loading || Boolean(error)}
              onClick={startCreating}
            >
              <Icon name="plus" />
            </button>
          </div>
          {loading ? (
            <Loading />
          ) : error ? (
            <Notice message={error} retry={() => setRetry((value) => value + 1)} />
          ) : reviews.length === 0 ? (
            <div className="review-list-empty">
              <p>No reviews yet.</p>
              <span>Bring sources and your findings together in a review.</span>
              <button className="button secondary" onClick={startCreating}>
                Create review
              </button>
            </div>
          ) : (
            <ul className="review-case-list">
              {reviews.map((review) => (
                <li key={review.id}>
                  <button
                    className={`review-case-link ${activeId === review.id && !creating ? 'is-active' : ''}`}
                    aria-current={activeId === review.id && !creating ? 'true' : undefined}
                    onClick={() => {
                      setActiveId(review.id);
                      selectReview?.(review.id);
                      setCreating(false);
                    }}
                  >
                    <strong>{review.title}</strong>
                    <span>
                      {review.inputDocuments.length}{' '}
                      {review.inputDocuments.length === 1 ? 'source' : 'sources'}
                      <span aria-hidden="true"> · </span>
                      {date.format(new Date(review.createdAt))}
                    </span>
                    <Icon name="chevron" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <div className="review-main">
          {hasDetail && (
            <button
              className="button text-button review-back"
              onClick={() => {
                setCreating(false);
                setActiveId(null);
                selectReview?.(null);
              }}
            >
              <Icon name="arrow" />
              All reviews
            </button>
          )}
          {creating ? (
            <CreateReview
              matterId={matter.id}
              created={created}
              refreshList={() => setRetry((value) => value + 1)}
              cancel={() => {
                setCreating(false);
                selectReview?.(activeId);
              }}
              onAccessLost={accessLost}
            />
          ) : activeId ? (
            <CaseReview
              key={activeId}
              identityKey={identityKey}
              principalId={principalId}
              matterId={matter.id}
              reviewId={activeId}
              updated={update}
              onAccessLost={accessLost}
            />
          ) : (
            <div className="review-welcome">
              <Icon name="quote" width="26" height="26" />
              <h2>Keep the reasoning with the source.</h2>
              <p>
                Create a review, choose its sources, then record findings backed by exact saved
                passages.
              </p>
              <button
                className="button primary"
                disabled={loading || Boolean(error)}
                onClick={startCreating}
              >
                <Icon name="plus" />
                Create review
              </button>
              <small>
                Manual review. Decisions are recorded without changing the source documents.
              </small>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function CreateReview({
  matterId,
  created,
  refreshList,
  cancel,
  onAccessLost,
}: {
  matterId: string;
  created: (detail: ReviewDetail) => void;
  refreshList: () => void;
  cancel: () => void;
  onAccessLost: () => void;
}) {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [playbook, setPlaybook] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const saving = useRef(false);
  const lifecycle = useRef(0);
  const [createdAlready, setCreatedAlready] = useState(false);
  useLayoutEffect(() => {
    setLoading(true);
  }, []);
  useEffect(() => {
    ++lifecycle.current;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void api
      .reviewSourceOptions(matterId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (
          result.documents.some((entry) => entry.matterId !== matterId) ||
          new Set(result.documents.map((entry) => entry.id)).size !== result.documents.length
        )
          throw new Error('The source options do not match this matter.');
        setDocuments(result.documents);
        setSelected((current) =>
          current.filter((id) => result.documents.some((item) => item.id === id)),
        );
      })
      .catch((problem: unknown) => {
        if (controller.signal.aborted) return;
        if (denied(problem)) {
          setDocuments([]);
          setSelected([]);
          setTitle('');
          setPlaybook('');
          onAccessLost();
        }
        setError(errorMessage(problem));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      ++lifecycle.current;
    };
  }, [matterId, retry]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (
      busy ||
      saving.current ||
      createdAlready ||
      loading ||
      Boolean(error) ||
      selected.length < 1 ||
      selected.length > 8 ||
      !title.trim()
    )
      return;
    saving.current = true;
    const operationGeneration = lifecycle.current;
    setBusy(true);
    setError(null);
    try {
      const result = await api.createReview(matterId, {
        title: title.trim(),
        documentIds: selected,
        ...(playbook.trim() ? { playbookText: playbook.trim() } : {}),
      });
      if (!form.isConnected) return;
      setCreatedAlready(true);
      refreshList();
      if (operationGeneration !== lifecycle.current) {
        const readGeneration = lifecycle.current;
        const fresh = await api.review(matterId, result.review.review.id);
        if (!form.isConnected) return;
        if (readGeneration !== lifecycle.current) {
          setError(
            'The review was created. Return to the review list and refresh it to check current access.',
          );
          return;
        }
        created(fresh.review);
      } else created(result.review);
    } catch (problem) {
      if (!form.isConnected) return;
      if (denied(problem)) {
        setDocuments([]);
        setSelected([]);
        setTitle('');
        setPlaybook('');
        onAccessLost();
      }
      setError(errorMessage(problem));
    } finally {
      saving.current = false;
      // Activity hides the form without removing its DOM or discarding state.
      setBusy(false);
    }
  }
  return (
    <div className="review-content review-create">
      <header className="review-content-heading">
        <h2>Create a review</h2>
        <p>
          Choose the exact sources for this piece of work. The review keeps their versions together.
        </p>
      </header>
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <fieldset disabled={busy} className="review-fieldset">
          <label className="field">
            Review name
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={180}
              required
              autoFocus
              placeholder="e.g. Notice provisions"
            />
          </label>
          <fieldset className="review-source-picker" disabled={loading}>
            <legend>
              Sources <span>{selected.length} of 8 selected</span>
            </legend>
            <p>Choose one to eight DOCX or TXT documents.</p>
            {loading ? (
              <Loading />
            ) : documents.length === 0 ? (
              <p className="review-empty-note">
                No DOCX or TXT documents are available. Add a supported source in Sources, then
                refresh.
              </p>
            ) : (
              documents.map((document) => (
                <label className="review-source-option" key={document.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(document.id)}
                    disabled={selected.length >= 8 && !selected.includes(document.id)}
                    onChange={(event) =>
                      setSelected((current) =>
                        event.target.checked
                          ? [...current, document.id]
                          : current.filter((id) => id !== document.id),
                      )
                    }
                  />
                  <span>
                    <strong>{document.filename}</strong>
                    <small>
                      {date.format(new Date(document.createdAt))} · Original source preserved
                    </small>
                  </span>
                </label>
              ))
            )}
          </fieldset>
          <button
            type="button"
            className="button text-button review-refresh-sources"
            disabled={loading}
            onClick={() => setRetry((value) => value + 1)}
          >
            <Icon name="retry" />
            Refresh sources
          </button>
          <label className="field">
            Review instructions <span className="review-optional">Optional</span>
            <textarea
              value={playbook}
              onChange={(event) => setPlaybook(event.target.value)}
              maxLength={12000}
              rows={4}
              placeholder="Record the questions or playbook for this review."
            />
          </label>
          {error && <Notice message={error} retry={() => setRetry((value) => value + 1)} />}
          <div className="review-form-actions">
            <button
              className="button primary"
              disabled={
                createdAlready ||
                loading ||
                !title.trim() ||
                selected.length === 0 ||
                Boolean(error)
              }
            >
              {busy ? 'Creating…' : 'Create review'}
            </button>
            <button type="button" className="button secondary" onClick={cancel}>
              Cancel
            </button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}

function CaseReview({
  identityKey,
  principalId,
  matterId,
  reviewId,
  updated,
  onAccessLost,
}: {
  identityKey: string;
  principalId: string;
  matterId: string;
  reviewId: string;
  updated: (review: ReviewCase) => void;
  onAccessLost: () => void;
}) {
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [view, setView] = useState<'findings' | 'assessments' | 'proposals'>('findings');
  const [proposalEntry, setProposalEntry] = useState<{ findingId: string; serial: number } | null>(
    null,
  );
  const [sources, setSources] = useState<InputSource[]>([]);
  const [passages, setPassages] = useState<PassageOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [capacityCode, setCapacityCode] = useState<'FINDING_LIMIT' | 'DECISION_LIMIT' | null>(null);
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const scope = useRef<HTMLElement | null>(null);
  const mutating = useRef(false);
  const pendingFinding = useRef<string | null>(null);
  const lost = useRef(onAccessLost);
  useLayoutEffect(() => {
    setLoading(true);
  }, [view]);
  useEffect(() => {
    lost.current = onAccessLost;
  }, [onAccessLost]);
  useEffect(() => {
    return () => {
      request.current?.abort();
      ++generation.current;
    };
  }, []);
  function evict() {
    ++generation.current;
    request.current?.abort();
    setLoading(false);
    setDetail(null);
    setSources([]);
    setPassages([]);
    setTitle('');
    setDetails('');
    setSelected([]);
    setAdding(false);
    setNotice(null);
    lost.current();
    setCapacityCode(null);
    pendingFinding.current = null;
  }
  function navigateView(next: 'findings' | 'assessments' | 'proposals', findingId?: string) {
    if (next === view && !findingId) return;
    ++generation.current;
    request.current?.abort();
    setLoading(true);
    pendingFinding.current = findingId ?? null;
    setView(next);
    if (next === view) setRetry((value) => value + 1);
  }
  useEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    void (async () => {
      try {
        const response = await api.review(matterId, reviewId, controller.signal);
        const loaded = await Promise.all(
          response.review.review.inputDocuments.map(async (input) => {
            const [source, evidence] = await Promise.all([
              api.document(matterId, input.documentVersionId, controller.signal),
              api.evidence(matterId, input.documentVersionId, controller.signal),
            ]);
            const document = source.document;
            if (
              document.id !== input.documentVersionId ||
              document.documentVersion.id !== input.documentVersionId ||
              document.documentVersion.contentSha256 !== input.documentContentSha256
            )
              throw new Error(
                'A source version does not match this review. Refresh or ask your workspace administrator to check the source.',
              );
            const exact = evidence.spans.filter(
              (span) =>
                span.documentVersionId === input.documentVersionId &&
                span.documentContentSha256 === input.documentContentSha256 &&
                span.extractionVersionId === input.extractionVersionId &&
                span.extractionTextSha256 === input.extractionTextSha256,
            );
            return {
              source: {
                document: { id: document.id, filename: document.filename },
                historical:
                  document.extractionVersion.id !== input.extractionVersionId ||
                  document.extractionVersion.textSha256 !== input.extractionTextSha256,
              },
              passages: exact.map((span) => ({ span, filename: document.filename })),
            };
          }),
        );
        if (controller.signal.aborted || current !== generation.current) return;
        setDetail(response.review);
        setSources(loaded.map((item) => item.source));
        setPassages(loaded.flatMap((item) => item.passages));
        setError(null);
        setCapacityCode(null);
      } catch (problem) {
        if (controller.signal.aborted || current !== generation.current) return;
        if (denied(problem)) evict();
        else {
          setSources([]);
          setPassages([]);
        }
        setError(
          denied(problem)
            ? 'This review is no longer available. Its sources and findings have been cleared.'
            : errorMessage(problem),
        );
      } finally {
        if (!controller.signal.aborted && current === generation.current) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [matterId, reviewId, retry, view]);
  useEffect(() => {
    if (loading || error || !detail || view !== 'findings' || !pendingFinding.current) return;
    const heading = document.getElementById(`finding-${pendingFinding.current}`);
    if (heading) {
      heading.scrollIntoView({ block: 'center' });
      heading.focus({ preventScroll: true });
      pendingFinding.current = null;
    }
  }, [loading, error, detail, view]);

  async function mutate<T extends { review: ReviewDetail }>(
    operation: () => Promise<T>,
    fresh?: (receipt: T) => void,
    rejected?: (problem: unknown) => void,
  ): Promise<boolean> {
    if (busy || mutating.current || loading || error || !detail) return false;
    mutating.current = true;
    const operationGeneration = ++generation.current;
    request.current?.abort();
    setBusy(true);
    setNotice(null);
    try {
      const result = await operation();
      if (!scope.current?.isConnected) return false;
      if (operationGeneration !== generation.current) {
        // A hidden/reopened view or newer read supersedes this response snapshot.
        // The write succeeded, but only a fresh authorized read may publish its state.
        setRetry((value) => value + 1);
        return true;
      }
      setDetail(result.review);
      updated(result.review.review);
      setError(null);
      fresh?.(result);
      return true;
    } catch (problem) {
      if (!scope.current?.isConnected) return false;
      rejected?.(problem);
      if (denied(problem)) {
        evict();
        setError('This review is no longer available. Its sources and findings have been cleared.');
      } else if (problem instanceof ApiError && problem.code === 'REVISION_CONFLICT') {
        setNotice(
          'The review could not accept this change. Refreshing its latest state; your draft has been kept. Check it before saving again.',
        );
        setRetry((value) => value + 1);
      } else if (
        problem instanceof ApiError &&
        (problem.code === 'FINDING_LIMIT' || problem.code === 'DECISION_LIMIT')
      ) {
        setCapacityCode(problem.code);
      } else setError(errorMessage(problem));
      return false;
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  }
  async function promote(
    resultId: string,
    input: PromoteAssessmentInput,
  ): Promise<PromotionOutcome> {
    let outcome: PromotionOutcome = { kind: 'unconfirmed' };
    const committed = await mutate(
      () => api.promoteAssessment(matterId, reviewId, resultId, input),
      (receipt) => {
        outcome = { kind: 'recorded', receipt };
      },
      (problem) => {
        outcome =
          problem instanceof ApiError && problem.code === 'REVISION_CONFLICT'
            ? { kind: 'conflict' }
            : problem instanceof ApiError && problem.status < 500
              ? { kind: 'rejected' }
              : { kind: 'unconfirmed' };
      },
    );
    if (committed && outcome.kind === 'unconfirmed') outcome = { kind: 'acknowledged' };
    // A promoted finding introduces canonical machine spans. Re-read their complete current
    // authority before manual decisions; a superseded snapshot never leaves this delegate.
    setRetry((value) => value + 1);
    return outcome;
  }
  async function addFinding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !detail ||
      !title.trim() ||
      !details.trim() ||
      selected.length < 1 ||
      selected.some((id) => !passages.some((item) => item.span.id === id))
    )
      return;
    const success = await mutate(() =>
      api.createFinding(matterId, reviewId, {
        title: title.trim(),
        details: details.trim(),
        spanIds: selected,
        expectedRevision: detail.review.revision,
      }),
    );
    if (success) {
      setTitle('');
      setDetails('');
      setSelected([]);
      setAdding(false);
      setNotice('Finding saved with its exact source passages.');
    }
  }
  async function decide(findingId: string, disposition: ReviewDisposition, note: string) {
    if (!detail) return false;
    const success = await mutate(() =>
      api.decideFinding(matterId, reviewId, findingId, {
        expectedRevision: detail.review.revision,
        disposition,
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    );
    if (success) setNotice('Review decision recorded.');
    return success;
  }
  if (loading && !detail) return <Loading />;
  if (!detail)
    return error ? <Notice message={error} retry={() => setRetry((value) => value + 1)} /> : null;
  const blocked = loading || busy || Boolean(error);
  const findingLimit = capacityCode === 'FINDING_LIMIT' || detail.findings.length >= 200;
  const decisionLimit = capacityCode === 'DECISION_LIMIT' || detail.decisions.length >= 1000;
  const validSelection =
    selected.length > 0 &&
    selected.length <= 8 &&
    selected.every((id) => passages.some((item) => item.span.id === id));
  return (
    <article
      ref={(node) => {
        // Activity detaches React refs while keeping hidden DOM connected. Retain
        // the last node so a completed write can distinguish hiding from unmounting.
        if (node) scope.current = node;
      }}
      className="review-content"
      aria-busy={loading || busy}
    >
      {loading && (
        <p className="review-refreshing" role="status">
          Checking review and source access…
        </p>
      )}
      <div hidden={loading}>
        <header className="review-content-heading">
          <div className="review-title-line">
            <h2>{detail.review.title}</h2>
            <button
              className="button text-button"
              disabled={loading || busy}
              onClick={() => setRetry((value) => value + 1)}
            >
              <Icon name="retry" />
              Refresh
            </button>
          </div>
          <p>
            Manual findings against {detail.review.inputDocuments.length} fixed source{' '}
            {detail.review.inputDocuments.length === 1 ? 'version' : 'versions'}. Retaining a
            finding records your review decision.
          </p>
        </header>
        {error && <Notice message={error} retry={() => setRetry((value) => value + 1)} />}
        {notice && (
          <p className="review-feedback" role="status">
            {notice}
          </p>
        )}
        {findingLimit && (
          <Notice message="This review has reached 200 findings. Start a separate review to add more. Your draft has been kept." />
        )}
        {decisionLimit && (
          <Notice message="This review has reached 1,000 decisions. Start a separate review to continue recording decisions. Your draft and notes have been kept." />
        )}
        {loading && (
          <p className="review-refreshing" role="status">
            Refreshing review and source access…
          </p>
        )}
        <details className="review-inputs">
          <summary>
            Sources and review instructions{' '}
            <span>
              {detail.review.inputDocuments.length}{' '}
              {detail.review.inputDocuments.length === 1 ? 'source' : 'sources'}
            </span>
          </summary>
          <div className="review-inputs-content">
            {sources.map(({ document, historical }) => (
              <div className="review-input-row" key={document.id}>
                <Icon name="file" />
                <div>
                  <strong>{document.filename}</strong>
                  {historical && (
                    <p>
                      This review uses an earlier extraction. Its saved passages remain tied to that
                      version.
                    </p>
                  )}
                  <details className="review-provenance">
                    <summary>Version details</summary>
                    <dl>
                      {detail.review.inputDocuments
                        .filter((input) => input.documentVersionId === document.id)
                        .map((input) => (
                          <div key={input.extractionVersionId}>
                            <dt>Document version</dt>
                            <dd>{input.documentVersionId}</dd>
                            <dt>Original SHA-256</dt>
                            <dd>{input.documentContentSha256}</dd>
                            <dt>Extraction version</dt>
                            <dd>{input.extractionVersionId}</dd>
                            <dt>Extraction SHA-256</dt>
                            <dd>{input.extractionTextSha256}</dd>
                          </div>
                        ))}
                    </dl>
                  </details>
                </div>
              </div>
            ))}
            {detail.review.playbookText ? (
              <div className="review-playbook">
                <h3>Review instructions</h3>
                <p>{detail.review.playbookText}</p>
              </div>
            ) : (
              <p className="review-empty-note">No review instructions were recorded.</p>
            )}
          </div>
        </details>
        <nav className="review-work-views" aria-label="Review work">
          <button
            type="button"
            className={view === 'findings' ? 'is-current' : ''}
            aria-current={view === 'findings' ? 'page' : undefined}
            onClick={() => navigateView('findings')}
          >
            Findings
          </button>
          <button
            type="button"
            className={view === 'proposals' ? 'is-current' : ''}
            aria-current={view === 'proposals' ? 'page' : undefined}
            onClick={() => navigateView('proposals')}
          >
            Edit proposals
          </button>
          <button
            type="button"
            className={view === 'assessments' ? 'is-current' : ''}
            aria-current={view === 'assessments' ? 'page' : undefined}
            onClick={() => navigateView('assessments')}
          >
            AI assessments
          </button>
        </nav>
        <Activity mode={view === 'findings' ? 'visible' : 'hidden'}>
          <section className="review-findings" aria-labelledby="review-findings-heading">
            <div className="review-section-heading">
              <h3 id="review-findings-heading">
                Findings <span className="count">{detail.findings.length}</span>
              </h3>
              <button
                className="button secondary"
                disabled={blocked || findingLimit}
                onClick={() => setAdding(true)}
              >
                <Icon name="plus" />
                Add finding
              </button>
            </div>
            {adding && (
              <form
                className="review-finding-form"
                onSubmit={(event) => {
                  void addFinding(event);
                }}
              >
                <fieldset className="review-fieldset" disabled={blocked}>
                  <h4>New finding</h4>
                  <label className="field">
                    Finding title
                    <input
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      maxLength={180}
                      required
                      autoFocus
                    />
                  </label>
                  <label className="field">
                    Your finding
                    <textarea
                      value={details}
                      onChange={(event) => setDetails(event.target.value)}
                      maxLength={12000}
                      rows={4}
                      required
                      placeholder="Explain what matters and why."
                    />
                  </label>
                  <fieldset className="review-passage-picker">
                    <legend>
                      Source passages <span>{selected.length} of 8 selected</span>
                    </legend>
                    <p>Choose saved passages from this review’s exact source versions.</p>
                    {passages.length === 0 ? (
                      <p className="review-empty-note">
                        No saved passages match these versions. Save a passage in Sources, then
                        refresh. If the source has been re-extracted, create a new review using its
                        current version.
                      </p>
                    ) : (
                      passages.map((item) => (
                        <label className="review-passage-option" key={item.span.id}>
                          <input
                            type="checkbox"
                            checked={selected.includes(item.span.id)}
                            disabled={selected.length >= 8 && !selected.includes(item.span.id)}
                            onChange={(event) =>
                              setSelected((current) =>
                                event.target.checked
                                  ? [...current, item.span.id]
                                  : current.filter((id) => id !== item.span.id),
                              )
                            }
                          />
                          <span>
                            <small>{item.filename}</small>
                            <q>{item.span.quote}</q>
                            <span className="review-passage-offset">
                              Bytes {item.span.startByte}–{item.span.endByte} · Exact saved passage
                            </span>
                          </span>
                        </label>
                      ))
                    )}
                  </fieldset>
                  <div className="review-form-actions">
                    <button
                      className="button primary"
                      disabled={!title.trim() || !details.trim() || !validSelection || findingLimit}
                    >
                      {busy ? 'Saving…' : 'Save finding'}
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => setAdding(false)}
                    >
                      Close draft
                    </button>
                  </div>
                </fieldset>
              </form>
            )}
            {detail.findings.length === 0 ? (
              !adding && (
                <div className="review-no-findings">
                  <h4>No findings recorded.</h4>
                  <p>
                    Add a finding and select the saved passages that support it. The source
                    documents stay unchanged.
                  </p>
                </div>
              )
            ) : (
              <div className="review-finding-list">
                {detail.findings.map((finding) => (
                  <Finding
                    key={finding.id}
                    finding={finding}
                    decisions={detail.decisions.filter(
                      (decision) => decision.findingId === finding.id,
                    )}
                    passages={passages}
                    disabled={blocked}
                    decisionLimit={decisionLimit}
                    decide={decide}
                    propose={() => {
                      setProposalEntry((current) => ({
                        findingId: finding.id,
                        serial: (current?.serial ?? 0) + 1,
                      }));
                      navigateView('proposals');
                    }}
                  />
                ))}
              </div>
            )}
          </section>
        </Activity>
        <Activity mode={view === 'proposals' ? 'visible' : 'hidden'}>
          <ProposalWorkspace
            identityKey={identityKey}
            principalId={principalId}
            matterId={matterId}
            review={detail.review}
            findings={detail.findings}
            passages={passages}
            entry={proposalEntry}
            blocked={blocked}
            onAccessLost={() => {
              evict();
              setError(
                'This review is no longer available. Its sources and findings have been cleared.',
              );
            }}
            onReviewChanged={(review) => {
              setDetail((current) =>
                current &&
                current.review.id === review.id &&
                current.review.revision <= review.revision
                  ? { ...current, review }
                  : current,
              );
              updated(review);
            }}
          />
        </Activity>
        <Activity mode={view === 'assessments' ? 'visible' : 'hidden'}>
          <AssessmentWorkspace
            matterId={matterId}
            review={detail}
            sources={sources.map((source) => ({
              ...source.document,
              historical: source.historical,
            }))}
            blocked={blocked}
            onAccessLost={() => {
              evict();
              setError(
                'This review is no longer available. Its sources and findings have been cleared.',
              );
            }}
            promote={promote}
            showFinding={(findingId) => navigateView('findings', findingId)}
          />
        </Activity>
      </div>
    </article>
  );
}

function Finding({
  finding,
  decisions,
  passages,
  disabled,
  decisionLimit,
  decide,
  propose,
}: {
  finding: ReviewFinding;
  decisions: ReviewDecision[];
  passages: PassageOption[];
  disabled: boolean;
  decisionLimit: boolean;
  decide: (id: string, disposition: ReviewDisposition, note: string) => Promise<boolean>;
  propose: () => void;
}) {
  const [note, setNote] = useState('');
  const latest = decisions.reduce<ReviewDecision | undefined>(
    (current, item) => (!current || item.reviewRevision > current.reviewRevision ? item : current),
    undefined,
  );
  const disposition = latest?.disposition ?? 'unreviewed';
  async function record(value: ReviewDisposition) {
    if (await decide(finding.id, value, note)) setNote('');
  }
  return (
    <section className="review-finding" aria-labelledby={`finding-${finding.id}`}>
      <div className="review-finding-top">
        <h4 id={`finding-${finding.id}`} tabIndex={-1}>
          {finding.title}
        </h4>
        <span className={`review-disposition disposition-${disposition}`}>
          {disposition === 'retained'
            ? 'Retained'
            : disposition === 'dismissed'
              ? 'Dismissed'
              : 'Unreviewed'}
        </span>
      </div>
      <p className="review-finding-details">{finding.details}</p>
      <div className="review-finding-passages">
        {finding.spanIds.map((id) => {
          const item = passages.find((entry) => entry.span.id === id);
          return item ? (
            <figure key={id}>
              <figcaption>
                <Icon name="quote" />
                {item.filename}
              </figcaption>
              <blockquote>{item.span.quote}</blockquote>
              <details className="review-provenance">
                <summary>Passage details</summary>
                <dl>
                  <dt>Extraction version</dt>
                  <dd>{item.span.extractionVersionId}</dd>
                  <dt>UTF-8 bytes</dt>
                  <dd>
                    {item.span.startByte}–{item.span.endByte}, end excluded
                  </dd>
                  <dt>Quote SHA-256</dt>
                  <dd>{item.span.quoteSha256}</dd>
                </dl>
              </details>
            </figure>
          ) : (
            <p className="review-empty-note" key={id}>
              The exact saved passage could not be loaded. Refresh this review to check its source
              access.
            </p>
          );
        })}
      </div>
      <div className="proposal-finding-entry">
        <button
          className="button secondary"
          disabled={
            disabled || !finding.spanIds.some((id) => passages.some((item) => item.span.id === id))
          }
          onClick={propose}
        >
          Propose edit
        </button>
      </div>
      <fieldset className="review-fieldset review-decision-form" disabled={disabled}>
        <label className="field">
          Decision note <span className="review-optional">Optional</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
            rows={2}
            placeholder="Record the reason for your decision."
          />
        </label>
        <div className="review-decision-actions">
          <button
            className="button secondary"
            disabled={disposition === 'retained' || decisionLimit}
            onClick={() => {
              void record('retained');
            }}
          >
            <Icon name="check" />
            Retain finding
          </button>
          <button
            className="button secondary"
            disabled={disposition === 'dismissed' || decisionLimit}
            onClick={() => {
              void record('dismissed');
            }}
          >
            Dismiss finding
          </button>
          {disposition !== 'unreviewed' && (
            <button
              className="button text-button"
              disabled={decisionLimit}
              onClick={() => {
                void record('unreviewed');
              }}
            >
              Mark unreviewed
            </button>
          )}
        </div>
      </fieldset>
      {decisions.length > 0 && (
        <details className="review-history">
          <summary>
            Decision history <span>{decisions.length}</span>
          </summary>
          <ol>
            {[...decisions]
              .sort((a, b) => b.reviewRevision - a.reviewRevision)
              .map((decision) => (
                <li key={decision.id}>
                  <div>
                    <strong>
                      {decision.disposition === 'retained'
                        ? 'Retained'
                        : decision.disposition === 'dismissed'
                          ? 'Dismissed'
                          : 'Marked unreviewed'}
                    </strong>
                    <time dateTime={decision.createdAt}>
                      {time.format(new Date(decision.createdAt))}
                    </time>
                  </div>
                  {decision.note && <p>{decision.note}</p>}
                  <details className="review-provenance">
                    <summary>Decision details</summary>
                    <dl>
                      <dt>Recorded by principal</dt>
                      <dd>{decision.createdBy}</dd>
                      <dt>Review revision</dt>
                      <dd>{decision.reviewRevision}</dd>
                    </dl>
                  </details>
                </li>
              ))}
          </ol>
        </details>
      )}
    </section>
  );
}
