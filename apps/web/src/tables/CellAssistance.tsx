import type {
  ReviewTableCell,
  ReviewTableCriterion,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import type { CellAssistanceState } from './use-cell-assistance.js';
import {
  assistanceStateName,
  assistanceValueLabel,
  pendingAssistance,
} from './assistance-model.js';

export function CellAssistance({
  assistance,
  cell,
  criterion,
  instructions,
  criteriaVersion,
  criteriaSha256,
  manualDirty,
  onHighlight,
}: {
  assistance: CellAssistanceState;
  cell: ReviewTableCell;
  criterion: ReviewTableCriterion;
  instructions: string;
  criteriaVersion: number;
  criteriaSha256: string;
  manualDirty: boolean;
  onHighlight: (span: SourceSpan) => void;
}) {
  const { snapshot, profile, pending, busy, draft } = assistance;
  const result = snapshot?.result;
  const activeRequest = snapshot?.runs.some(pendingAssistance) ?? false;
  const stale =
    result !== undefined && result !== null && result.expectedCellRevision !== cell.revision;
  const blocked =
    Boolean(pending) || assistance.externallyBlocked || cell.locked || cell.revision >= 100;
  const compact = Boolean(
    snapshot &&
    !snapshot.preflight.executionEnabled &&
    snapshot.runs.length === 0 &&
    !snapshot.run &&
    !result &&
    !draft &&
    !pending &&
    !busy &&
    !assistance.checking &&
    !assistance.error &&
    !assistance.notice,
  );
  return (
    <section
      className={`cell-assistance ${compact ? 'is-unavailable' : ''}`}
      aria-label="Cell assistance"
    >
      <h4>Assistance</h4>
      <p className="cell-assistance-intro">
        Request a suggestion for this question and exact row source. Your saved answer changes only
        when you explicitly save it.
      </p>
      {assistance.notice && (
        <div className="cell-assistance-notice" role="status">
          <p>{assistance.notice}</p>
          {pending && !busy && (
            <button type="button" className="button secondary" onClick={assistance.retry}>
              Retry same request
            </button>
          )}
        </div>
      )}
      {busy && (
        <p role="status">
          {pending?.kind === 'save'
            ? 'Saving reviewed answer…'
            : pending?.kind === 'cancel'
              ? 'Recording cancellation…'
              : 'Requesting assistance…'}
        </p>
      )}
      {assistance.checking ? (
        <div className="cell-assistance-loading" role="status">
          <p>Checking assistance and current source access…</p>
          <span />
          <span />
        </div>
      ) : assistance.error ? (
        <div className="cell-assistance-notice" role="alert">
          <p>{assistance.error}</p>
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={assistance.refresh}
          >
            Refresh assistance
          </button>
        </div>
      ) : snapshot ? (
        <>
          <div className="cell-assistance-request">
            <details className="cell-request-criteria">
              <summary>Question and criteria version</summary>
              <dl>
                <dt>Question</dt>
                <dd>{criterion.question}</dd>
                <dt>Answer type</dt>
                <dd>{criterion.answerType}</dd>
                {criterion.answerType === 'choice' && (
                  <>
                    <dt>Declared choices</dt>
                    <dd>{criterion.choices.join(' · ')}</dd>
                  </>
                )}
                <dt>Criteria instructions</dt>
                <dd className="cell-assistance-explanation">
                  {instructions || 'No additional instructions.'}
                </dd>
                <dt>Criteria version</dt>
                <dd>{criteriaVersion}</dd>
                <dt>Criteria SHA-256</dt>
                <dd>{criteriaSha256}</dd>
              </dl>
            </details>
            {!snapshot.preflight.executionEnabled ? (
              <p>
                Assistance is disabled on this installation. You can still inspect saved requests
                and review the cell manually.
              </p>
            ) : snapshot.preflight.profiles.length === 0 ? (
              <p>
                No processor is configured. Review the cell manually or ask your administrator to
                configure assistance.
              </p>
            ) : (
              <>
                <label>
                  Processor
                  <select
                    value={assistance.profileKey}
                    disabled={blocked || Boolean(draft)}
                    onChange={(event) => assistance.setProfileKey(event.target.value)}
                  >
                    <option value="">Inspect a processor</option>
                    {snapshot.preflight.profiles.map((item) => (
                      <option
                        key={`${item.id}:${item.configurationSha256}`}
                        value={`${item.id}:${item.configurationSha256}`}
                      >
                        {item.id} · {item.model}
                      </option>
                    ))}
                  </select>
                </label>
                {profile ? (
                  <div className="cell-processor-disclosure">
                    <p>
                      Operator-declared customer-controlled cloud processing. The selected source
                      text, question and criteria instructions are sent to this processor.
                    </p>
                    <dl>
                      <dt>Model</dt>
                      <dd>{profile.model}</dd>
                      <dt>Declared processing location</dt>
                      <dd>{profile.declaredProcessingLocation}</dd>
                      <dt>Data policy reference</dt>
                      <dd>{profile.dataPolicyReference}</dd>
                      <dt>Provider response storage</dt>
                      <dd>
                        Disabled in the request. This declaration does not independently verify
                        provider retention.
                      </dd>
                    </dl>
                    {!profile.available ? (
                      <p>This processor is unavailable. Saved requests remain inspectable.</p>
                    ) : !profile.processingAllowed ? (
                      <p>
                        Processing approval is required for this source or its criteria
                        dependencies. Reading access alone does not authorize processing.
                      </p>
                    ) : null}
                    <details>
                      <summary>Processor configuration</summary>
                      <p className="cell-binding">{profile.configurationSha256}</p>
                    </details>
                  </div>
                ) : assistance.profileKey ? (
                  <p>
                    The inspected configuration is no longer available. Inspect a current processor
                    before requesting again.
                  </p>
                ) : null}
                <button
                  type="button"
                  className="button secondary"
                  disabled={
                    blocked ||
                    activeRequest ||
                    Boolean(draft) ||
                    manualDirty ||
                    !profile?.available ||
                    !profile.processingAllowed
                  }
                  onClick={assistance.start}
                >
                  Request assistance
                </button>
                {activeRequest && (
                  <p>
                    A request is already queued or running for this cell. Inspect it below or cancel
                    it before starting another.
                  </p>
                )}
              </>
            )}
            {cell.locked && <p>Unlock this cell before requesting or saving assistance.</p>}
            {manualDirty && (
              <p>
                Save or discard your manual answer edits before requesting or using a suggestion.
              </p>
            )}
          </div>
          <div className="cell-assistance-history">
            <h5>Requests</h5>
            {snapshot.runs.length === 0 ? (
              <p>No assistance requested for this cell.</p>
            ) : (
              <>
                <label>
                  Request history
                  <select
                    value={snapshot.run?.id ?? ''}
                    disabled={Boolean(pending) || assistance.externallyBlocked || Boolean(draft)}
                    onChange={(event) => assistance.chooseRun(event.target.value)}
                  >
                    {snapshot.runs.map((run) => (
                      <option key={run.id} value={run.id}>
                        {new Date(run.createdAt).toLocaleString('en-GB')} ·{' '}
                        {assistanceStateName(run)}
                      </option>
                    ))}
                  </select>
                </label>
                {snapshot.runs.length === 100 && (
                  <p>Showing the first 100 requests returned for this cell.</p>
                )}
                {snapshot.run && (
                  <div className="cell-run-status">
                    <strong role="status">{assistanceStateName(snapshot.run)}</strong>
                    {snapshot.run.phase === 'unknown' && (
                      <p>
                        The processor may have received this request. It will not be sent again
                        automatically; cost may remain unsettled.
                      </p>
                    )}
                    {snapshot.run.status === 'cancelled' && (
                      <p>
                        Cancellation prevents this request from publishing a suggestion. It cannot
                        undo a submission already sent to the processor.
                      </p>
                    )}
                    {snapshot.run.status === 'failed' && snapshot.run.phase !== 'unknown' && (
                      <p>
                        The request did not publish a suggestion. Your saved answer is unchanged.
                        {snapshot.run.errorCode ? ` Reference: ${snapshot.run.errorCode}.` : ''}
                      </p>
                    )}
                    {pendingAssistance(snapshot.run) && (
                      <>
                        <p>Only the person who requested assistance can cancel it.</p>
                        <button
                          type="button"
                          className="button secondary"
                          disabled={Boolean(pending) || assistance.externallyBlocked}
                          onClick={assistance.cancel}
                        >
                          Cancel request
                        </button>
                      </>
                    )}
                    <details>
                      <summary>Request identity</summary>
                      <p className="cell-binding">{snapshot.run.id}</p>
                      <p>Updated {new Date(snapshot.run.updatedAt).toLocaleString('en-GB')}</p>
                    </details>
                  </div>
                )}
              </>
            )}
          </div>
          {result && (
            <section className="cell-assistance-result" aria-label="Assistance result">
              <h5>
                {result.outcome === 'suggested'
                  ? 'Suggested answer'
                  : 'No source-backed suggestion'}
              </h5>
              {result.outcome === 'suggested' ? (
                <p className="cell-suggested-value">{assistanceValueLabel(result.value)}</p>
              ) : (
                <p>
                  {result.reason === 'not-found'
                    ? 'The processor did not find an answer in this bounded source. This does not establish legal absence.'
                    : 'The processor reported insufficient evidence for an answer.'}
                </p>
              )}
              <p className="cell-assistance-explanation">{result.explanation}</p>
              {result.spans.length > 0 && (
                <ol className="cell-assistance-citations">
                  {result.spans.map((span, index) => (
                    <li key={span.id}>
                      <blockquote>{span.quote}</blockquote>
                      <button
                        type="button"
                        className="button text-button"
                        aria-label={`Show citation ${index + 1} in source`}
                        onClick={() => onHighlight(span)}
                      >
                        Show in source
                      </button>
                      <small>
                        UTF-8 bytes {span.startByte}–{span.endByte} · exact extraction
                      </small>
                    </li>
                  ))}
                </ol>
              )}
              <p>
                Citations verify where the quotation appears. Check whether it supports the answer.
              </p>
              {result.warnings.length > 0 && (
                <div className="cell-result-warnings">
                  <h5>Extraction warnings</h5>
                  <ul>
                    {result.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
              {result.limitations.length > 0 && (
                <div className="cell-result-limitations">
                  <h5>Reported limitations</h5>
                  <ul>
                    {result.limitations.map((limitation, index) => (
                      <li key={index}>{limitation}</li>
                    ))}
                  </ul>
                </div>
              )}
              <details className="cell-result-binding">
                <summary>Exact result and processor</summary>
                <dl>
                  <dt>Result</dt>
                  <dd>{result.id}</dd>
                  <dt>Result SHA-256</dt>
                  <dd>{result.contentSha256}</dd>
                  <dt>Bound cell revision</dt>
                  <dd>{result.expectedCellRevision}</dd>
                  <dt>Profile</dt>
                  <dd>{result.processor.profileId}</dd>
                  <dt>Requested model</dt>
                  <dd>{result.processor.requestedModel}</dd>
                  <dt>Returned model</dt>
                  <dd>{result.processor.returnedModel}</dd>
                  <dt>Configuration SHA-256</dt>
                  <dd>{result.processor.configurationSha256}</dd>
                  <dt>Manifest SHA-256</dt>
                  <dd>{result.manifestSha256}</dd>
                  <dt>Context SHA-256</dt>
                  <dd>{result.contextSha256}</dd>
                  <dt>Response SHA-256</dt>
                  <dd>{result.responseSha256}</dd>
                  <dt>Saved</dt>
                  <dd>{new Date(result.createdAt).toLocaleString('en-GB')}</dd>
                </dl>
              </details>
              {stale && (
                <p className="cell-assistance-notice">
                  This result is bound to cell revision {result.expectedCellRevision}. The current
                  revision is {cell.revision}; it remains inspectable and cannot overwrite this
                  cell.
                </p>
              )}
              {result.outcome === 'suggested' && !draft && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={blocked || stale || manualDirty}
                  onClick={assistance.beginDraft}
                >
                  Review suggestion for saving
                </button>
              )}
              {result.outcome === 'unassessed' && (
                <p>Record your own observation in the manual Answer form if needed.</p>
              )}
            </section>
          )}
          {draft && (
            <form
              className="table-form cell-assisted-answer"
              aria-label="Reviewed assistance answer"
              onSubmit={(event) => {
                event.preventDefault();
                assistance.save();
              }}
            >
              <fieldset disabled={blocked || stale}>
                <legend>Your reviewed answer</legend>
                <p>
                  Edit the value, check every cited passage and give your own review rationale.
                  Saving creates a human answer with the result's exact citations and provenance. It
                  does not accept the answer or approve a document.
                </p>
                <label>
                  {criterion.answerType === 'boolean'
                    ? 'Reviewed answer (yes or no)'
                    : 'Reviewed answer value'}
                  {criterion.answerType === 'text' ? (
                    <textarea
                      rows={3}
                      maxLength={4000}
                      required
                      value={draft.value}
                      onChange={(event) =>
                        assistance.setDraft({ ...draft, value: event.target.value })
                      }
                    />
                  ) : criterion.answerType === 'boolean' ? (
                    <select
                      value={draft.value}
                      required
                      onChange={(event) =>
                        assistance.setDraft({ ...draft, value: event.target.value })
                      }
                    >
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </select>
                  ) : criterion.answerType === 'date' ? (
                    <input
                      type="date"
                      required
                      value={draft.value}
                      onChange={(event) =>
                        assistance.setDraft({ ...draft, value: event.target.value })
                      }
                    />
                  ) : (
                    <select
                      required
                      value={draft.value}
                      onChange={(event) =>
                        assistance.setDraft({ ...draft, value: event.target.value })
                      }
                    >
                      {(criterion.answerType === 'choice' ? criterion.choices : []).map(
                        (choice) => (
                          <option key={choice}>{choice}</option>
                        ),
                      )}
                    </select>
                  )}
                </label>
                <label>
                  Your review rationale
                  <textarea
                    rows={3}
                    maxLength={4000}
                    required
                    value={draft.rationale}
                    onChange={(event) =>
                      assistance.setDraft({ ...draft, rationale: event.target.value })
                    }
                  />
                </label>
                <button className="button primary" disabled={!draft.rationale.trim()}>
                  Save reviewed answer
                </button>
              </fieldset>
              <button
                type="button"
                className="button text-button"
                disabled={Boolean(pending) || assistance.externallyBlocked}
                onClick={assistance.discardDraft}
              >
                Discard reviewed draft
              </button>
            </form>
          )}
          {snapshot.saves.length > 0 && (
            <details className="cell-assisted-saves">
              <summary>Saved assistance provenance ({snapshot.saves.length})</summary>
              <ol>
                {snapshot.saves.map((save) => (
                  <li key={save.id}>
                    <strong>
                      Answer version {save.answerVersion} · cell revision {save.appliedCellRevision}
                    </strong>
                    <p>{assistanceValueLabel(save.value)}</p>
                    <p>{save.rationale}</p>
                    <small>
                      Saved {new Date(save.savedAt).toLocaleString('en-GB')} · reviewer{' '}
                      {save.savedBy}
                    </small>
                    <details>
                      <summary>Bound result</summary>
                      <p className="cell-binding">{save.resultId}</p>
                      <p className="cell-binding">{save.resultContentSha256}</p>
                    </details>
                    {save.spans.map((span, index) => (
                      <button
                        type="button"
                        key={span.id}
                        className="button text-button"
                        onClick={() => onHighlight(span)}
                      >
                        Show saved citation {index + 1} in source
                      </button>
                    ))}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </>
      ) : null}
    </section>
  );
}
