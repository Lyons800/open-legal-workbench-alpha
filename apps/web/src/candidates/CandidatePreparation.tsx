import type {
  CandidateFailureCode,
  CandidateStatus,
  EditProposalVersion,
  ProposalBindingUnsupportedReason,
} from '@open-legal-workbench/contracts';
import type { useCandidates } from './use-candidates.js';
import './candidates.css';

type State = ReturnType<typeof useCandidates>;
const time = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const unsupported: Record<ProposalBindingUnsupportedReason, string> = {
  non_docx: 'This source is text. A candidate needs an original DOCX.',
  unsupported_extractor: 'This extraction is not supported for candidate preparation.',
  extraction_reproduction_mismatch:
    'The saved text could not be reproduced from the original DOCX. No preparation was started.',
  protected_document: 'The original DOCX is protected. This target cannot be prepared.',
  unsupported_target: 'This DOCX target is not supported for candidate preparation yet.',
  generated_boundary:
    'This passage crosses an extraction boundary. Choose a passage within one supported DOCX target.',
  unsupported_replacement: 'This replacement is not supported for candidate preparation yet.',
};
const failures: Record<CandidateFailureCode, string> = {
  ACCESS_REVOKED: 'Access changed during preparation. No candidate was published.',
  INPUT_CHANGED:
    'The review or proposal changed during preparation. Refresh the review before starting a new request.',
  PROFILE_CHANGED: 'The preparation configuration changed. No candidate was published.',
  PREPARATION_FAILED: 'The candidate could not be prepared. A new preparation uses a new request.',
  VALIDATION_FAILED: 'The document checks did not pass. No candidate was published.',
  ATTEMPTS_EXHAUSTED: 'Preparation stopped after its retry limit. No candidate was published.',
};
function label(run: CandidateStatus) {
  switch (run.phase) {
    case 'queued':
      return run.attempt > 0 ? 'Queued for retry' : 'Queued';
    case 'preparing':
      return 'Preparing candidate';
    case 'produced':
      return 'Verifying publication';
    case 'committed':
      return 'Candidate ready';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
  }
}
function explanation(run: CandidateStatus) {
  switch (run.phase) {
    case 'queued':
      return run.attempt
        ? 'The worker will retry this saved request. Its source and proposal version stay fixed.'
        : 'Waiting for a document worker. You can leave this view and return to the saved progress.';
    case 'preparing':
      return 'Checking the original, preparing the replacement and verifying the resulting document.';
    case 'produced':
      return 'The prepared output is saved privately. Checking current access and versions before publication.';
    case 'committed':
      return 'A private, unapproved candidate is ready. Inspect its validation record below.';
    case 'failed':
      return run.errorCode
        ? failures[run.errorCode]
        : 'Preparation did not complete. No candidate was published.';
    case 'cancelled':
      return 'This request is cancelled. Its worker may still be stopping; it cannot publish a candidate.';
  }
}
export function CandidatePreparation({
  state,
  version,
  current,
}: {
  state: State;
  version: EditProposalVersion;
  current: boolean;
}) {
  const run = state.authorized ? state.selectedRun : null;
  const history = state.authorized ? state.runs : [];
  const pending = state.pending;
  const status =
    state.stage === 'checking-target'
      ? 'Checking the original DOCX target…'
      : state.stage === 'submitting'
        ? pending?.kind === 'cancel'
          ? 'Cancelling preparation…'
          : 'Submitting preparation…'
        : state.checking
          ? 'Checking preparation access…'
          : state.inspecting
            ? 'Checking candidate access and validation…'
            : run
              ? label(run)
              : null;
  return (
    <section className="candidate-preparation" aria-label="Candidate preparation" ref={state.scope}>
      <header className="candidate-heading">
        <div>
          <h4>Candidate preparation</h4>
          <p>Prepare a separate DOCX from this saved replacement.</p>
        </div>
        <button
          type="button"
          className="button primary"
          disabled={!state.canPrepare}
          onClick={state.prepare}
        >
          Prepare candidate
        </button>
      </header>
      <p className="candidate-boundary">
        The original stays unchanged. Prepared candidates are private and unapproved.
      </p>
      {(status || state.notice || state.unsupportedReason) && (
        <div role="status" aria-live="polite" aria-atomic="true">
          {status && (
            <p className="candidate-state" data-phase={run?.phase}>
              {status}
            </p>
          )}
          {state.notice && <p className="candidate-note">{state.notice}</p>}
          {state.unsupportedReason && (
            <p className="candidate-note">{unsupported[state.unsupportedReason]}</p>
          )}
        </div>
      )}
      {state.authorized && !state.executionEnabled && (
        <p className="candidate-note">
          Candidate preparation is not configured for this workspace. Saved preparation history is
          still available.
        </p>
      )}
      {state.authorized && !current && (
        <p className="candidate-note">
          Choose the current proposal version to prepare a new candidate. Saved preparations for
          this version remain available.
        </p>
      )}
      {state.error && (
        <div className="candidate-error" role="alert">
          <p>{state.error}</p>
          {!pending && (
            <button type="button" className="button secondary" onClick={state.refresh}>
              Refresh preparation
            </button>
          )}
        </div>
      )}
      {pending && !state.busy && (
        <p className="candidate-note">
          The saved request remains bound to proposal version{' '}
          {pending.kind === 'prepare'
            ? pending.input.proposalContentVersion
            : pending.run.proposalContentVersion}
          .
        </p>
      )}
      {pending && !state.busy && (
        <button
          type="button"
          className="button secondary"
          disabled={!state.authorized || state.checking}
          onClick={state.retrySaved}
        >
          {pending.kind === 'prepare' ? 'Retry saved preparation' : 'Retry cancellation'}
        </button>
      )}
      {run && (
        <div className="candidate-current">
          <p className="candidate-note">{explanation(run)}</p>
          {(run.status === 'queued' || run.status === 'running') && (
            <p className="candidate-boundary">
              Changing this proposal or review stops this preparation.
            </p>
          )}
          <div className="candidate-run-meta">
            <span>Proposal version {run.proposalContentVersion}</span>
            <time dateTime={run.createdAt}>{time.format(new Date(run.createdAt))}</time>
            {run.attempt > 0 && <span>Attempt {run.attempt} of 3</span>}
          </div>
          <div className="candidate-actions">
            {(run.status === 'queued' || run.status === 'running') && (
              <button
                type="button"
                className="button secondary"
                disabled={
                  state.busy ||
                  !!pending ||
                  state.checking ||
                  state.inspecting ||
                  state.interactionBlocked
                }
                onClick={() => state.cancel(run.id)}
              >
                Cancel preparation
              </button>
            )}
            {run.status === 'completed' && (
              <button
                type="button"
                className="button secondary"
                disabled={
                  state.busy ||
                  !!pending ||
                  state.checking ||
                  state.inspecting ||
                  state.interactionBlocked
                }
                onClick={() => state.inspect(run.id)}
              >
                Inspect candidate
              </button>
            )}
          </div>
        </div>
      )}
      {state.authorized &&
        !history.length &&
        !state.unsupportedReason &&
        state.executionEnabled &&
        !pending && (
          <p className="candidate-note">
            No preparations for version {version.contentVersion}. Preparation first checks its exact
            target in the original DOCX.
          </p>
        )}
      {state.inspection && (
        <section className="candidate-inspection" aria-label="Candidate inspection">
          <div className="candidate-inspection-heading">
            <h5>Candidate inspection</h5>
            <span className="candidate-approval">Unapproved</span>
          </div>
          <p>
            The prepared document passed the configured document checks. This record does not
            approve its legal content or verify its appearance in Word.
          </p>
          <dl className="candidate-summary">
            <div>
              <dt>Proposal version</dt>
              <dd>{run?.proposalContentVersion}</dd>
            </div>
            <div>
              <dt>Prepared document</dt>
              <dd>{state.inspection.finalByteLength.toLocaleString('en-GB')} bytes</dd>
            </div>
            <div>
              <dt>Prepared</dt>
              <dd>
                <time dateTime={state.inspection.createdAt}>
                  {time.format(new Date(state.inspection.createdAt))}
                </time>
              </dd>
            </div>
          </dl>
          <details className="review-provenance candidate-validation">
            <summary>Validation details</summary>
            <dl>
              <dt>Preparation</dt>
              <dd>{state.inspection.runId}</dd>
              <dt>Candidate</dt>
              <dd>{state.inspection.candidateId}</dd>
              <dt>Request manifest SHA-256</dt>
              <dd>{state.inspection.manifestSha256}</dd>
              <dt>Original SHA-256</dt>
              <dd>{state.inspection.originalSha256}</dd>
              <dt>Raw output SHA-256</dt>
              <dd>{state.inspection.rawSha256}</dd>
              <dt>Raw output size</dt>
              <dd>{state.inspection.rawByteLength.toLocaleString('en-GB')} bytes</dd>
              <dt>Prepared document SHA-256</dt>
              <dd>{state.inspection.finalSha256}</dd>
              <dt>Validation receipt SHA-256</dt>
              <dd>{state.inspection.receiptSha256}</dd>
            </dl>
          </details>
        </section>
      )}
      {history.length > 0 && (
        <details className="candidate-history">
          <summary>
            Preparation history <span>{history.length}</span>
          </summary>
          <ol>
            {[...history].reverse().map((item, index) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="candidate-history-row"
                  aria-label={`View preparation ${history.length - index}`}
                  aria-current={run?.id === item.id ? 'true' : undefined}
                  disabled={state.busy || !!pending || state.inspecting || state.interactionBlocked}
                  onClick={() => state.select(item.id)}
                >
                  <span>
                    <strong>{label(item)}</strong>
                    <span>
                      Version {item.proposalContentVersion} ·{' '}
                      {time.format(new Date(item.createdAt))}
                    </span>
                  </span>
                  <span aria-hidden="true">View</span>
                </button>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
