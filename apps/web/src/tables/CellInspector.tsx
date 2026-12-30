import { useEffect, useRef, useState } from 'react';
import type {
  ReviewTableCell,
  ReviewTableCriterion,
  ReviewTableCellEvent,
  ReviewTableValue,
  ChangeReviewTableCellInput,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import { api, ApiError, errorMessage } from '../api.js';
import { characterOffsets } from '../selection.js';
import type { TableState } from './use-tables.js';
import { answerLabel, equalJson, validateCell } from './model.js';
import { answerDraftChanged, cellDraft } from './cell-draft.js';
import type { CellDraft } from './cell-draft.js';
import { CellAssistance } from './CellAssistance.js';
import type { CellAssistanceState } from './use-cell-assistance.js';
export function CellInspector({
  state,
  cell,
  criterion,
  assistance,
  draft,
  onDraftChange,
  back,
}: {
  state: TableState;
  cell: ReviewTableCell;
  criterion: ReviewTableCriterion;
  assistance: CellAssistanceState;
  draft: CellDraft;
  onDraftChange: (draft: CellDraft) => void;
  back: () => void;
}) {
  const detail = state.detail!;
  const source = state.sources.get(cell.rowDocumentVersionId)!;
  const { basis, value, rationale, spanIds, disposition, note } = draft;
  const setBasis = (basis: CellDraft['basis']) => onDraftChange({ ...draft, basis });
  const setValue = (value: string) => onDraftChange({ ...draft, value });
  const setRationale = (rationale: string) => onDraftChange({ ...draft, rationale });
  const setSpanIds = (spanIds: string[]) => onDraftChange({ ...draft, spanIds });
  const setDisposition = (disposition: CellDraft['disposition']) =>
    onDraftChange({ ...draft, disposition });
  const setNote = (note: string) => onDraftChange({ ...draft, note });
  const dirty = answerDraftChanged(draft, cell);
  const [events, setEvents] = useState<ReviewTableCellEvent[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyChecking, setHistoryChecking] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<SourceSpan | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const passage = useRef<HTMLElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  useEffect(() => {
    if (highlighted) passage.current?.scrollIntoView({ block: 'nearest' });
  }, [highlighted]);
  useEffect(() => {
    const controller = new AbortController();
    setEvents([]);
    setHistoryError(null);
    setHistoryChecking(true);
    void api
      .tableCellHistory(
        detail.table.matterId,
        detail.table.id,
        cell.rowDocumentVersionId,
        cell.criterionId,
        controller.signal,
      )
      .then((history) => {
        if (controller.signal.aborted) return;
        if (
          history.tableId !== detail.table.id ||
          history.rowDocumentVersionId !== cell.rowDocumentVersionId ||
          history.criterionId !== cell.criterionId ||
          history.events.some(
            (event) =>
              event.tableId !== detail.table.id ||
              event.cell.rowDocumentVersionId !== cell.rowDocumentVersionId ||
              event.cell.criterionId !== cell.criterionId,
          )
        )
          throw new Error('This history does not match the selected cell.');
        history.events.forEach((event, index) => {
          validateCell(event.cell, criterion);
          if (
            event.cell.revision !== index + 1 ||
            event.cell.updatedBy !== event.createdBy ||
            event.cell.updatedAt !== event.createdAt ||
            (event.cell.revision === cell.revision && !equalJson(event.cell, cell))
          )
            throw new Error('This history does not match the current cell version.');
        });
        if (history.events.length < cell.revision)
          throw new Error('This cell history is incomplete. Refresh the table.');
        setEvents(history.events);
      })
      .catch((problem: unknown) => {
        if (controller.signal.aborted) return;
        if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) state.evict();
        else setHistoryError(errorMessage(problem));
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryChecking(false);
      });
    return () => controller.abort();
  }, [detail.table.id, cell.rowDocumentVersionId, cell.criterionId, cell.revision]);
  const locked =
    Boolean(state.pending) ||
    state.checking ||
    state.assistanceBlocked ||
    Boolean(assistance.draft);
  function change(input: ChangeReviewTableCellInput) {
    try {
      parseContract('change-review-table-cell-input', input);
    } catch {
      setMessage(
        'Check the answer, rationale and evidence. Source-backed answers need 1–8 saved passages; other observations need a rationale.',
      );
      return;
    }
    setMessage(null);
    void state.perform({
      kind: 'cell',
      tableId: detail.table.id,
      inputSetSha256: detail.table.inputSetSha256,
      rowId: cell.rowDocumentVersionId,
      criterionId: cell.criterionId,
      input,
    });
  }
  function saveAnswer() {
    const typed: ReviewTableValue =
      criterion.answerType === 'text'
        ? { type: 'text', text: value }
        : criterion.answerType === 'boolean'
          ? { type: 'boolean', boolean: value === 'true' }
          : criterion.answerType === 'date'
            ? { type: 'date', date: value }
            : { type: 'choice', choice: value };
    if (basis === 'answered' && !value) {
      setMessage('Enter an answer before saving.');
      return;
    }
    change({
      kind: 'answer',
      operationId: crypto.randomUUID(),
      expectedRevision: cell.revision,
      answer:
        basis === 'answered'
          ? { state: 'answered', value: typed, spanIds, rationale }
          : { state: basis, rationale },
    });
  }
  let offsets: { start: number; end: number } | null = null;
  if (highlighted) {
    try {
      offsets = characterOffsets(source.document.extractionVersion.normalizedText, highlighted);
    } catch {
      /* Never retarget a stale quote. */
    }
  }
  const text = source.document.extractionVersion.normalizedText;
  return (
    <section className="table-cell-inspector" aria-label="Cell inspection">
      <header className="cell-inspector-heading">
        <button className="button text-button cell-back" disabled={locked} onClick={back}>
          Back to table
        </button>
        <h3 ref={heading} tabIndex={-1}>
          {criterion.question}
        </h3>
        <p>
          {source.document.filename} · Cell revision {cell.revision} ·{' '}
          {cell.locked ? 'Locked' : 'Editable'}
        </p>
      </header>
      <div className="cell-inspection-columns">
        <div className="cell-authoring">
          <CellAssistance
            assistance={assistance}
            cell={cell}
            criterion={criterion}
            instructions={detail.criteriaVersion.instructions}
            criteriaVersion={detail.criteriaVersion.version}
            criteriaSha256={detail.criteriaVersion.sha256}
            manualDirty={dirty}
            onHighlight={setHighlighted}
          />
          {assistance.draft && (
            <p className="cell-manual-paused">
              Save or discard the reviewed draft above before editing the manual answer or recording
              a decision.
            </p>
          )}
          <form
            className="table-form"
            aria-label="Cell answer"
            onSubmit={(event) => {
              event.preventDefault();
              saveAnswer();
            }}
          >
            <fieldset disabled={locked || cell.locked}>
              <legend>Answer</legend>
              <label>
                Observation type
                <select
                  value={basis}
                  onChange={(event) => setBasis(event.target.value as typeof basis)}
                >
                  <option value="answered">Source-backed answer</option>
                  <option value="not-found">Not found in this source</option>
                  <option value="interpretation">Unsupported interpretation</option>
                </select>
              </label>
              {basis === 'answered' && (
                <label>
                  {criterion.answerType === 'boolean' ? 'Answer (yes or no)' : 'Answer value'}
                  {criterion.answerType === 'text' ? (
                    <textarea
                      value={value}
                      maxLength={4000}
                      rows={3}
                      onChange={(event) => setValue(event.target.value)}
                    />
                  ) : criterion.answerType === 'boolean' ? (
                    <select value={value} onChange={(event) => setValue(event.target.value)}>
                      <option value="">Choose an answer</option>
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </select>
                  ) : criterion.answerType === 'date' ? (
                    <input
                      type="date"
                      value={value}
                      onChange={(event) => setValue(event.target.value)}
                    />
                  ) : (
                    <select value={value} onChange={(event) => setValue(event.target.value)}>
                      <option value="">Choose an answer</option>
                      {(criterion.answerType === 'choice' ? criterion.choices : []).map(
                        (choice) => (
                          <option key={choice}>{choice}</option>
                        ),
                      )}
                    </select>
                  )}
                </label>
              )}
              <label>
                {basis === 'not-found' ? 'Inspection scope and rationale' : 'Rationale'}
                <textarea
                  value={rationale}
                  maxLength={4000}
                  required={basis !== 'answered'}
                  rows={3}
                  onChange={(event) => setRationale(event.target.value)}
                />
              </label>
              {basis === 'not-found' && (
                <p>This records what you inspected. It does not prove legal absence.</p>
              )}
              {basis === 'interpretation' && (
                <p>This observation is explicitly unsupported by an exact source passage.</p>
              )}
              {basis === 'answered' && (
                <fieldset className="cell-evidence">
                  <legend>Saved passages from this row</legend>
                  {source.spans.length ? (
                    source.spans.map((span) => (
                      <div key={span.id} className="cell-passage">
                        <label>
                          <input
                            type="checkbox"
                            data-span-id={span.id}
                            checked={spanIds.includes(span.id)}
                            disabled={!spanIds.includes(span.id) && spanIds.length >= 8}
                            onChange={(event) =>
                              setSpanIds(
                                event.target.checked
                                  ? [...spanIds, span.id]
                                  : spanIds.filter((id) => id !== span.id),
                              )
                            }
                          />
                          <span>{span.quote}</span>
                        </label>
                        <button
                          className="button text-button"
                          type="button"
                          onClick={() => setHighlighted(span)}
                        >
                          Show in source
                        </button>
                      </div>
                    ))
                  ) : (
                    <p>
                      No saved passages for this exact extraction. Save evidence in Files, then
                      refresh this table.
                    </p>
                  )}
                </fieldset>
              )}
            </fieldset>
            {message && (
              <p className="table-validation" role="alert">
                {message}
              </p>
            )}
            <div className="table-action-row">
              <button
                className="button primary"
                disabled={locked || cell.locked || cell.revision >= 100}
              >
                Save answer
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={
                  locked ||
                  cell.locked ||
                  cell.answer.state === 'unanswered' ||
                  cell.revision >= 100
                }
                onClick={() =>
                  change({
                    kind: 'clear',
                    operationId: crypto.randomUUID(),
                    expectedRevision: cell.revision,
                  })
                }
              >
                Clear answer
              </button>
            </div>
          </form>
          <form
            className="table-form cell-decision"
            aria-label="Cell review decision"
            onSubmit={(event) => {
              event.preventDefault();
              if (dirty) return;
              change({
                kind: 'decision',
                operationId: crypto.randomUUID(),
                expectedRevision: cell.revision,
                expectedAnswerVersion: cell.answerVersion,
                disposition,
                note,
              });
            }}
          >
            {dirty && (
              <div className="cell-draft-notice" role="status">
                <p>
                  Save or discard your answer edits before recording a decision or locking the saved
                  answer
                  {cell.answerVersion ? ` version ${cell.answerVersion}` : ''}.
                </p>
                <button
                  type="button"
                  className="button secondary"
                  disabled={locked}
                  onClick={() => {
                    const saved = cellDraft(cell);
                    onDraftChange({ ...saved, disposition, note });
                  }}
                >
                  Discard answer edits
                </button>
              </div>
            )}
            <fieldset
              disabled={
                locked ||
                cell.locked ||
                dirty ||
                cell.answer.state === 'unanswered' ||
                cell.revision >= 100
              }
            >
              <legend>Human review</legend>
              <p>
                {cell.decision
                  ? `Current decision: ${cell.decision.disposition} · answer version ${cell.decision.answerVersion}`
                  : 'No decision recorded for this answer.'}
              </p>
              <label>
                Decision
                <select
                  value={disposition}
                  onChange={(event) => setDisposition(event.target.value as typeof disposition)}
                >
                  <option value="needs-review">Needs review</option>
                  <option value="accepted">Accept answer</option>
                  <option value="rejected">Reject answer</option>
                </select>
              </label>
              <label>
                Reviewer note
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <button className="button secondary">Record decision</button>
            </fieldset>
          </form>
          <div className="cell-lock">
            <p>
              {cell.locked
                ? 'Unlock before changing this cell.'
                : 'Lock this cell to protect the current answer from further changes.'}
            </p>
            <button
              className="button secondary"
              disabled={locked || dirty || cell.revision >= 100}
              onClick={() =>
                change({
                  kind: 'lock',
                  operationId: crypto.randomUUID(),
                  expectedRevision: cell.revision,
                  locked: !cell.locked,
                })
              }
            >
              {cell.locked ? 'Unlock cell' : 'Lock cell'}
            </button>
            {cell.revision >= 100 && (
              <p>This cell reached its 100-event limit and remains readable.</p>
            )}
          </div>
          <details className="cell-history">
            <summary>Cell history ({events.length})</summary>
            {historyChecking ? (
              <p role="status">Checking history…</p>
            ) : historyError ? (
              <p role="alert">{historyError}</p>
            ) : events.length ? (
              <ol>
                {events.map((event) => (
                  <li key={event.id}>
                    <strong>
                      {event.kind === 'answer'
                        ? 'Answer saved'
                        : event.kind === 'clear'
                          ? 'Answer cleared'
                          : event.kind === 'decision'
                            ? 'Decision recorded'
                            : event.cell.locked
                              ? 'Cell locked'
                              : 'Cell unlocked'}
                    </strong>
                    <span>
                      Revision {event.cell.revision} ·{' '}
                      {new Date(event.createdAt).toLocaleString('en-GB')}
                    </span>
                    <p>{answerLabel(event.cell.answer)}</p>
                    {event.cell.answer.state !== 'unanswered' && event.cell.answer.rationale && (
                      <p>{event.cell.answer.rationale}</p>
                    )}
                    {event.cell.answer.state === 'answered' && (
                      <ul className="history-evidence">
                        {event.cell.answer.spanIds.map((id) => (
                          <li key={id}>
                            {source.spans.find((span) => span.id === id)?.quote ??
                              `Saved passage ${id}`}
                          </li>
                        ))}
                      </ul>
                    )}
                    {event.kind === 'decision' && event.cell.decision && (
                      <p>
                        {event.cell.decision.disposition} · answer version{' '}
                        {event.cell.decision.answerVersion}
                        {event.cell.decision.note ? ` · ${event.cell.decision.note}` : ''}
                      </p>
                    )}
                    <small>Author {event.createdBy}</small>
                  </li>
                ))}
              </ol>
            ) : (
              <p>No changes recorded.</p>
            )}
          </details>
        </div>
        <section className="cell-source" aria-label="Exact row source">
          <h4>Extracted source</h4>
          <p>Exact normalized text · Word layout is not represented.</p>
          {source.document.warnings.length > 0 && (
            <details className="cell-source-warnings">
              <summary>Extraction warnings ({source.document.warnings.length})</summary>
              <ul>
                {source.document.warnings.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="cell-source-text">
            {offsets ? (
              <>
                {text.slice(0, offsets.start)}
                <mark ref={passage}>{text.slice(offsets.start, offsets.end)}</mark>
                {text.slice(offsets.end)}
              </>
            ) : (
              text
            )}
          </div>
          <details>
            <summary>Version binding</summary>
            <dl>
              <dt>Document version</dt>
              <dd>{source.document.id}</dd>
              <dt>Original SHA-256</dt>
              <dd>{source.document.documentVersion.contentSha256}</dd>
              <dt>Extraction version</dt>
              <dd>{source.document.extractionVersion.id}</dd>
              <dt>Extraction SHA-256</dt>
              <dd>{source.document.extractionVersion.textSha256}</dd>
              <dt>Criteria version</dt>
              <dd>
                {detail.criteriaVersion.version} · {detail.criteriaVersion.sha256}
              </dd>
              <dt>Input manifest SHA-256</dt>
              <dd>{detail.table.inputSetSha256}</dd>
            </dl>
          </details>
        </section>
      </div>
    </section>
  );
}
