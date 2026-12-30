import type { TableState } from './use-tables.js';
import type { TableAssistanceBatchState } from './use-table-assistance-batch.js';
import { answerLabel, cellKey } from './model.js';
import { assistanceStateName } from './assistance-model.js';
import { batchProfileKey, batchStatusLabel, maximumBatchCells } from './batch-assistance-model.js';

export function BatchAssistance({
  batch,
  state,
  principalId,
  onInspect,
  onStartSelection,
}: {
  batch: TableAssistanceBatchState;
  state: TableState;
  principalId: string;
  onInspect: (key: string, runId: string) => void;
  onStartSelection: () => void;
}) {
  const detail = state.detail!;
  const selected = batch.snapshot?.batch;
  const blocked = Boolean(state.pending) || state.assistanceBlocked;
  const preflights = batch.snapshot?.preflights ?? [];
  const disabled = preflights.length > 0 && preflights.some((item) => !item.executionEnabled);
  const activeCells = batch.snapshot?.activeCells ?? [];
  return (
    <section className="table-batch-assistance" aria-label="Selected-cell assistance">
      <div className="table-batch-heading">
        <div className="table-batch-intro">
          <div className="table-batch-title">
            <h4>Selected-cell assistance</h4>
            <span className="table-batch-checking" role="status">
              {!batch.error && batch.checking
                ? 'Checking saved batches and selected source access…'
                : ''}
            </span>
          </div>
          <p>
            Request up to {maximumBatchCells} individual suggestions. Review and save each answer
            separately.
          </p>
        </div>
        {!batch.selecting ? (
          <button
            type="button"
            className="button secondary"
            disabled={blocked || batch.draftBlocked}
            onClick={onStartSelection}
          >
            Select cells for assistance
          </button>
        ) : (
          <div className="table-action-row">
            <span className="table-batch-count" role="status">
              {batch.selectedCells.length} of {maximumBatchCells} cells selected
            </span>
            <button
              type="button"
              className="button text-button"
              disabled={blocked}
              onClick={batch.stopSelecting}
            >
              Clear selection
            </button>
          </div>
        )}
      </div>
      {batch.draftBlocked && (
        <p className="table-batch-note">
          Save or discard your answer edits before requesting a batch or inspecting another cell.
        </p>
      )}
      {batch.notice && (
        <div className="cell-assistance-notice" role="status">
          <p>{batch.notice}</p>
          {batch.pending && !batch.busy && (
            <button type="button" className="button secondary" onClick={batch.retry}>
              Retry same batch request
            </button>
          )}
        </div>
      )}
      {batch.busy && (
        <p role="status">
          {batch.pending?.kind === 'cancel'
            ? 'Recording batch cancellation…'
            : 'Recording selected-cell requests…'}
        </p>
      )}
      {batch.error && (
        <div className="cell-assistance-notice" role="alert">
          <p>{batch.error}</p>
          <button
            type="button"
            className="button secondary"
            disabled={batch.busy}
            onClick={batch.refresh}
          >
            Refresh batch assistance
          </button>
        </div>
      )}
      {batch.selecting && !batch.frozen && (
        <div className="table-batch-selection-actions">
          <p>Choose individual cells in the table. Locked cells cannot be selected.</p>
          <button
            type="button"
            className="button secondary"
            disabled={blocked || batch.draftBlocked || batch.selectedCells.length === 0}
            onClick={batch.reviewSelection}
          >
            Review selection
          </button>
        </div>
      )}
      {batch.frozen && (
        <div className="table-batch-confirmation" aria-label="Review selected cells">
          <div className="table-batch-heading">
            <h5>Review {batch.frozen.cells.length} selected cells</h5>
            <button
              type="button"
              className="button text-button"
              disabled={blocked}
              onClick={batch.changeSelection}
            >
              Change selection
            </button>
          </div>
          <p>
            The selection is fixed at these cell revisions. If any selected cell changes or becomes
            unavailable, the whole new request is refused.
          </p>
          <ol className="table-batch-cells">
            {batch.frozen.cells.map((item) => {
              const cell = detail.cells.find((candidate) => cellKey(candidate) === cellKey(item))!;
              const question = detail.criteriaVersion.criteria.find(
                (criterion) => criterion.id === item.criterionId,
              )!;
              return (
                <li key={cellKey(item)}>
                  <div>
                    <strong>
                      {state.sources.get(item.rowDocumentVersionId)?.document.filename}
                    </strong>
                    <span>{question.question}</span>
                    <small>
                      Cell revision {item.expectedCellRevision} · {answerLabel(cell.answer)}
                    </small>
                  </div>
                  {activeCells.includes(cellKey(item)) && (
                    <span className="table-batch-cell-state">Request already active</span>
                  )}
                </li>
              );
            })}
          </ol>
          {!batch.currentSelection ? (
            <p role="alert">
              A selected cell changed. Change the selection and review the current revisions before
              requesting.
            </p>
          ) : disabled ? (
            <p>
              Assistance is disabled on this installation. Your manual answers remain available.
            </p>
          ) : batch.snapshot && batch.profiles.length === 0 ? (
            <p>
              No matching processor configuration is available for every selected cell. Review
              manually or ask your administrator to check processing configuration.
            </p>
          ) : batch.profiles.length > 0 ? (
            <>
              <label>
                Batch processor
                <select
                  value={batch.profileKey}
                  disabled={blocked}
                  onChange={(event) => batch.setProfileKey(event.target.value)}
                >
                  <option value="">Inspect a processor for this selection</option>
                  {batch.profiles.map((profile) => (
                    <option key={batchProfileKey(profile)} value={batchProfileKey(profile)}>
                      {profile.id} · {profile.model}
                    </option>
                  ))}
                </select>
              </label>
              {batch.profile && (
                <div className="table-batch-processor">
                  <p>
                    Operator-declared customer-controlled cloud processing. Each selected row's
                    exact source text, question and criteria instructions are sent separately to
                    this processor.
                  </p>
                  <dl>
                    <dt>Model</dt>
                    <dd>{batch.profile.model}</dd>
                    <dt>Declared processing location</dt>
                    <dd>{batch.profile.declaredProcessingLocation}</dd>
                    <dt>Data policy reference</dt>
                    <dd>{batch.profile.dataPolicyReference}</dd>
                    <dt>Provider response storage</dt>
                    <dd>
                      Disabled in the request. This declaration does not independently verify
                      provider retention.
                    </dd>
                  </dl>
                  <details>
                    <summary>Exact selection and processor binding</summary>
                    <dl>
                      <dt>Table input SHA-256</dt>
                      <dd>{batch.frozen.inputSetSha256}</dd>
                      <dt>Criteria SHA-256</dt>
                      <dd>{batch.frozen.criteriaSha256}</dd>
                      <dt>Configuration SHA-256</dt>
                      <dd>{batch.profile.configurationSha256}</dd>
                    </dl>
                  </details>
                  {!batch.profile.available ? (
                    <p>This processor is unavailable.</p>
                  ) : !batch.profile.processingAllowed ? (
                    <p>
                      Processing approval is required for one or more selected sources or criteria
                      dependencies. Reading access alone does not authorize processing.
                    </p>
                  ) : null}
                </div>
              )}
            </>
          ) : null}
          {activeCells.length > 0 && (
            <p>
              At least one selected cell already has an active request. Inspect or cancel that
              request before starting this selection.
            </p>
          )}
          <p>
            Recording a batch does not reserve processor capacity or budget. Cells can finish with
            different outcomes. Unknown submissions are not automatically sent again.
          </p>
          <button
            type="button"
            className="button secondary"
            disabled={!batch.canStart}
            onClick={batch.start}
          >
            Request {batch.frozen.cells.length} suggestions
          </button>
        </div>
      )}
      {batch.snapshot && (batch.snapshot.batches.length > 0 || selected) && (
        <details className="table-batch-history" open={selected ? true : undefined}>
          <summary>
            Batch history · {batch.snapshot.batches.length} saved
            {batch.snapshot.batches.length === 100 ? ' (first 100)' : ''}
          </summary>
          {batch.snapshot.batches.length === 0 && !selected ? (
            <p>No selected-cell batches requested for this table.</p>
          ) : (
            <>
              <label>
                Inspect saved batch
                <select
                  value={selected?.id ?? ''}
                  disabled={blocked}
                  onChange={(event) => batch.chooseBatch(event.target.value)}
                >
                  <option value="">Choose a batch</option>
                  {batch.snapshot.batches.map((item) => (
                    <option key={item.id} value={item.id}>
                      {new Date(item.createdAt).toLocaleString('en-GB')} · {batchStatusLabel(item)}
                    </option>
                  ))}
                  {selected && !batch.snapshot.batches.some((item) => item.id === selected.id) && (
                    <option value={selected.id}>
                      {new Date(selected.createdAt).toLocaleString('en-GB')} ·{' '}
                      {batchStatusLabel(selected)}
                    </option>
                  )}
                </select>
              </label>
              {selected && (
                <section className="table-batch-progress" aria-label="Batch progress">
                  <p role="status">{batchStatusLabel(selected)}</p>
                  <dl className="table-batch-counts">
                    <div>
                      <dt>Queued</dt>
                      <dd>{selected.counts.queued}</dd>
                    </div>
                    <div>
                      <dt>Running</dt>
                      <dd>{selected.counts.running}</dd>
                    </div>
                    <div>
                      <dt>Results</dt>
                      <dd>{selected.counts.completed}</dd>
                    </div>
                    <div>
                      <dt>Failed</dt>
                      <dd>{selected.counts.failed}</dd>
                    </div>
                    <div>
                      <dt>Cancelled</dt>
                      <dd>{selected.counts.cancelled}</dd>
                    </div>
                  </dl>
                  {selected.counts.unknown > 0 && (
                    <p>
                      {selected.counts.unknown} failed{' '}
                      {selected.counts.unknown === 1 ? 'request has' : 'requests have'} an unknown
                      submission outcome. Do not assume the processor received nothing; no automatic
                      replacement is sent.
                    </p>
                  )}
                  <ol className="table-batch-cells">
                    {selected.cells.map((item) => {
                      const cell = detail.cells.find(
                        (candidate) => cellKey(candidate) === cellKey(item),
                      )!;
                      const criterion = detail.criteriaVersion.criteria.find(
                        (candidate) => candidate.id === item.criterionId,
                      )!;
                      return (
                        <li key={item.run.id}>
                          <div>
                            <strong>
                              {state.sources.get(item.rowDocumentVersionId)?.document.filename}
                            </strong>
                            <span>{criterion.question}</span>
                            <small>
                              {assistanceStateName(item.run)} · Requested cell revision{' '}
                              {item.expectedCellRevision}
                              {item.expectedCellRevision !== cell.revision
                                ? ` · Current revision ${cell.revision}`
                                : ''}
                            </small>
                            {item.run.errorCode && (
                              <small>
                                {item.run.errorCode.replaceAll('_', ' ').toLocaleLowerCase()}
                              </small>
                            )}
                          </div>
                          <button
                            type="button"
                            className="button text-button"
                            disabled={blocked || batch.draftBlocked}
                            onClick={() => onInspect(cellKey(item), item.run.id)}
                            aria-label={`Inspect ${criterion.question} in ${state.sources.get(item.rowDocumentVersionId)?.document.filename}`}
                          >
                            Inspect
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                  {selected.status === 'running' &&
                    !selected.cancelledAt &&
                    selected.requestedBy === principalId && (
                      <button
                        type="button"
                        className="button secondary"
                        disabled={blocked}
                        onClick={batch.cancel}
                      >
                        Cancel remaining requests
                      </button>
                    )}
                  {selected.cancelledAt && (
                    <p>
                      Batch cancellation recorded{' '}
                      {new Date(selected.cancelledAt).toLocaleString('en-GB')}. Completed results
                      remain inspectable.
                    </p>
                  )}
                  <details>
                    <summary>Exact batch binding</summary>
                    <dl>
                      <dt>Batch</dt>
                      <dd>{selected.id}</dd>
                      <dt>Requested by</dt>
                      <dd>{selected.requestedBy}</dd>
                      <dt>Processor</dt>
                      <dd>{selected.profileId}</dd>
                      <dt>Configuration SHA-256</dt>
                      <dd>{selected.configurationSha256}</dd>
                      <dt>Manifest SHA-256</dt>
                      <dd>{selected.manifestSha256}</dd>
                    </dl>
                  </details>
                  <p>
                    Results remain suggestions. Inspect each cell's exact citations and save a
                    reviewed answer deliberately; this batch records no review decisions.
                  </p>
                </section>
              )}
            </>
          )}
        </details>
      )}
    </section>
  );
}
