import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import { WorkspaceLink } from './WorkspaceLink.js';
import { matterLocation, tableLocation } from './workspace-location.js';
import { Icon } from './icons.js';
import { Button } from './ui/Button.js';
import { useTables } from './tables/use-tables.js';
import type { TablesProps } from './tables/use-tables.js';
import { answerLabel, cellKey, equalJson } from './tables/model.js';
import {
  authoredCriteria,
  blankCriteria,
  criteriaDraft,
  CriteriaForm,
  SourceChoices,
} from './tables/CriteriaForm.js';
import { CellInspector } from './tables/CellInspector.js';
import { cellDraft, sameCellDraftIdentity } from './tables/cell-draft.js';
import type { BoundCellDraft, CellDraftIdentity } from './tables/cell-draft.js';
import { useCellAssistance } from './tables/use-cell-assistance.js';
import { useTableAssistanceBatch } from './tables/use-table-assistance-batch.js';
import { BatchAssistance } from './tables/BatchAssistance.js';
import { maximumBatchCells } from './tables/batch-assistance-model.js';
import './tables/tables.css';

export function ReviewTablesWorkspace(props: TablesProps) {
  const state = useTables(props);
  const [draft, setDraft] = useState(blankCriteria);
  const [tableTitle, setTableTitle] = useState('');
  const [criteriaBaseVersion, setCriteriaBaseVersion] = useState<number | null>(null);
  const [validation, setValidation] = useState<string | null>(null);
  const [batchInspection, setBatchInspection] = useState<{
    cell: string;
    runId: string;
    requestId: string;
  } | null>(null);
  const [selectedCell, setSelectedCell] = useState<string | null>(null);
  const [gridFocus, setGridFocus] = useState(0);
  const [boundCellDraft, setBoundCellDraft] = useState<BoundCellDraft | null>(null);
  const [query, setQuery] = useState('');
  const assistance = useCellAssistance({
    state,
    identityKey: props.identityKey,
    principalId: props.principalId,
    selectedCell,
    matterId: props.matter.id,
    tableId: props.requestedTableId,
    inspection: batchInspection,
  });
  const batch = useTableAssistanceBatch({
    state,
    identityKey: props.identityKey,
    principalId: props.principalId,
    matterId: props.matter.id,
    tableId: props.requestedTableId,
    manualDirty: Boolean(
      boundCellDraft &&
      state.detail?.cells.some(
        (cell) =>
          cellKey(cell) === selectedCell &&
          boundCellDraft.identity.revision === cell.revision &&
          !equalJson(boundCellDraft.draft, cellDraft(cell)),
      ),
    ),
    reviewedDraft: Boolean(assistance.draft),
  });
  const grid = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const locked = Boolean(state.pending) || state.assistanceBlocked;
  const previousContext = useRef<string | null>(null);
  useEffect(() => {
    // Activity reconnects effects after access checks even when this exact context is unchanged.
    // Retain the selection and its bound draft until authority or actual identity changes.
    const context = `${props.identityKey}:${props.matter.id}:${props.requestedTableId ?? ''}`;
    if (previousContext.current === context) return;
    previousContext.current = context;
    setSelectedCell(null);
    setBatchInspection(null);
    setBoundCellDraft(null);
    setGridFocus(0);
    setValidation(null);
  }, [props.identityKey, props.matter.id, props.requestedTableId]);
  useEffect(() => {
    if (state.error) {
      setDraft(blankCriteria());
      setTableTitle('');
      setSelectedCell(null);
      setBatchInspection(null);
      setBoundCellDraft(null);
      setQuery('');
    }
  }, [state.error]);
  function saveCriteria() {
    const authored = authoredCriteria(draft);
    if (state.editingCriteria && state.criteria) {
      if (criteriaBaseVersion !== state.criteria.set.latestVersion) {
        setValidation(
          'The criteria set changed while you were editing. Cancel and start a new version from the current set.',
        );
        return;
      }
      const input = {
        ...authored,
        operationId: crypto.randomUUID(),
        expectedVersion: criteriaBaseVersion,
      };
      try {
        parseContract('revise-review-criteria-input', input);
      } catch {
        setValidation(
          'Check the title, provenance and 1–10 questions. Choice questions need 2–20 distinct choices.',
        );
        return;
      }
      void state.perform({ kind: 'criteria-revise', setId: state.criteria.set.id, input });
    } else {
      const input = {
        ...authored,
        setId: crypto.randomUUID(),
        operationId: crypto.randomUUID(),
        sourceDocumentIds: [...state.sourceIds].sort(),
      };
      try {
        parseContract('create-review-criteria-input', input);
      } catch {
        setValidation(
          'Check the title, provenance and 1–10 questions. Choice questions need 2–20 distinct choices.',
        );
        return;
      }
      void state.perform({ kind: 'criteria-create', input });
    }
    setValidation(null);
  }
  function createTable() {
    const version = state.criteria?.versions.find((item) => item.version === state.selectedVersion);
    if (!version) {
      setValidation('Choose a saved criteria version.');
      return;
    }
    const input = {
      tableId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      title: tableTitle.trim(),
      criteriaSetId: version.setId,
      criteriaVersion: version.version,
      documentIds: [...state.sourceIds].sort(),
    };
    try {
      parseContract('create-review-table-input', input);
    } catch {
      setValidation(
        'Enter a table title, choose an exact criteria version and select 1–8 source documents.',
      );
      return;
    }
    setValidation(null);
    void state.perform({ kind: 'table-create', criteriaSha256: version.sha256, input });
  }
  const detail = state.detail;
  const activeCell = detail?.cells.find((cell) => cellKey(cell) === selectedCell);
  const activeCriterion = detail?.criteriaVersion.criteria.find(
    (item) => item.id === activeCell?.criterionId,
  );
  const activeDraftIdentity: CellDraftIdentity | null =
    detail && activeCell
      ? {
          identityKey: props.identityKey,
          matterId: props.matter.id,
          tableId: detail.table.id,
          inputSetSha256: detail.table.inputSetSha256,
          rowDocumentVersionId: activeCell.rowDocumentVersionId,
          criterionId: activeCell.criterionId,
          revision: activeCell.revision,
        }
      : null;
  useEffect(() => {
    if (
      boundCellDraft &&
      activeDraftIdentity &&
      !sameCellDraftIdentity(boundCellDraft.identity, activeDraftIdentity)
    )
      setBoundCellDraft(null);
  }, [
    activeDraftIdentity?.identityKey,
    activeDraftIdentity?.matterId,
    activeDraftIdentity?.tableId,
    activeDraftIdentity?.inputSetSha256,
    activeDraftIdentity?.rowDocumentVersionId,
    activeDraftIdentity?.criterionId,
    activeDraftIdentity?.revision,
  ]);

  const visibleTables =
    state.tables?.tables.filter((table) =>
      table.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    ) ?? [];
  const visibleSets =
    state.criteriaList?.sets.filter((set) =>
      set.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    ) ?? [];
  function gridKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!detail) return;
    const columns = detail.criteriaVersion.criteria.length;
    const next =
      event.key === 'ArrowRight'
        ? index + 1
        : event.key === 'ArrowLeft'
          ? index - 1
          : event.key === 'ArrowDown'
            ? index + columns
            : event.key === 'ArrowUp'
              ? index - columns
              : event.key === 'Home'
                ? index - (index % columns)
                : event.key === 'End'
                  ? index - (index % columns) + columns - 1
                  : null;
    if (next === null) return;
    event.preventDefault();
    const buttons = grid.current?.querySelectorAll<HTMLButtonElement>('[data-grid-cell]');
    const clamped = Math.max(0, Math.min((buttons?.length ?? 1) - 1, next));
    setGridFocus(clamped);
    buttons?.[clamped]?.focus();
  }
  return (
    <section
      ref={state.scope}
      className={`review-tables ${activeCell ? 'has-cell' : ''}`}
      aria-label={props.mode === 'criteria' ? 'Matter criteria library' : 'Matter review tables'}
    >
      <header
        className={`table-workspace-heading ${detail && !state.checking && !state.error && !state.creatingTable && props.mode !== 'criteria' ? 'is-table-detail' : ''}`}
      >
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {props.mode === 'criteria' ? 'Criteria library' : 'Review tables'}
          </h2>
          <p>
            {props.mode === 'criteria'
              ? 'Versioned questions, instructions and source context for this matter.'
              : 'Compare sources, inspect evidence and record your review cell by cell.'}
          </p>
        </div>
        <div className="table-action-row">
          <Button disabled={state.checking || locked} onClick={state.refresh}>
            <Icon name="retry" />
            Refresh
          </Button>
          <Button
            variant="primary"
            disabled={state.checking || Boolean(state.error) || locked}
            onClick={() => {
              setValidation(null);
              if (props.mode === 'criteria') {
                setDraft(blankCriteria());
                state.startCriteria();
              } else {
                setTableTitle('');
                state.startTable();
              }
            }}
          >
            <Icon name="plus" />
            {props.mode === 'criteria' ? 'New criteria set' : 'New table'}
          </Button>
        </div>
      </header>
      {state.pending && (
        <div className="table-save-notice" role="status">
          <p>
            {state.busy
              ? 'Saving your work. Wait before another action.'
              : 'The save outcome is unconfirmed. This tab has kept your exact request; confirm it before continuing.'}
          </p>
          {!state.busy && (
            <button
              className="button secondary"
              disabled={state.checking || Boolean(state.error)}
              onClick={state.retry}
            >
              Retry same operation
            </button>
          )}
        </div>
      )}
      {!state.pending && state.notice && (
        <div className="table-save-notice" role="status">
          <p>{state.notice}</p>
        </div>
      )}
      {state.checking ? (
        <div className="table-loading" role="status" aria-label="Checking review table access">
          <p>Checking current matter and source access…</p>
          <div className="loading-rows">
            <span />
            <span />
            <span />
          </div>
        </div>
      ) : state.error ? (
        <div className="table-empty" role="alert">
          <h3>Review work is unavailable</h3>
          <p>{state.error}</p>
          <button className="button secondary" onClick={state.refresh}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {props.mode === 'criteria' ? (
            <div className="criteria-layout">
              <aside className="criteria-ledger" aria-label="Saved criteria sets">
                <label className="table-filter">
                  Find criteria
                  <input
                    value={query}
                    disabled={locked}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Filter loaded criteria"
                  />
                </label>
                {state.criteriaList?.hasMore && (
                  <p className="table-list-note">
                    Showing the first 100 authorized sets. Filters apply to these rows.
                  </p>
                )}
                {visibleSets.length ? (
                  <ul>
                    {visibleSets.map((set) => (
                      <li key={set.id}>
                        <button
                          className={state.selectedSetId === set.id ? 'is-selected' : ''}
                          disabled={locked}
                          onClick={() => {
                            state.selectSet(set.id);
                            setValidation(null);
                          }}
                        >
                          <strong>{set.title}</strong>
                          <span>
                            Version {set.latestVersion} · {set.sourceDocuments.length} contributing
                            sources
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="table-empty">
                    <h3>{query ? 'No criteria match' : 'Save the questions you review by'}</h3>
                    <p>
                      Create a matter-scoped set, then reuse an exact version in any table in this
                      matter.
                    </p>
                  </div>
                )}
              </aside>
              <div className="criteria-working">
                {state.creatingCriteria || state.editingCriteria ? (
                  <CriteriaForm
                    state={state}
                    draft={draft}
                    setDraft={setDraft}
                    save={saveCriteria}
                    message={validation}
                  />
                ) : state.criteria ? (
                  <section className="criteria-detail" aria-label="Saved criteria inspection">
                    <div className="table-form-heading">
                      <h3>
                        {state.criteria.versions.find(
                          (item) => item.version === state.selectedVersion,
                        )?.title ?? state.criteria.set.title}
                      </h3>
                      <button
                        className="button secondary"
                        disabled={locked || state.criteria.set.latestVersion >= 30}
                        onClick={() => {
                          const latest = state.criteria!.versions.at(-1)!;
                          setDraft(criteriaDraft(latest));
                          setCriteriaBaseVersion(latest.version);
                          state.editCriteria();
                        }}
                      >
                        New version
                      </button>
                    </div>
                    <label>
                      Inspect criteria version
                      <select
                        value={state.selectedVersion}
                        disabled={locked}
                        onChange={(event) => state.setSelectedVersion(Number(event.target.value))}
                      >
                        {state.criteria.versions.map((version) => (
                          <option key={version.version} value={version.version}>
                            Version {version.version}
                            {version.version === state.criteria!.set.latestVersion
                              ? ' · latest'
                              : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    {state.criteria.versions
                      .filter((version) => version.version === state.selectedVersion)
                      .map((version) => (
                        <div key={version.version}>
                          <p className="criteria-instructions">
                            {version.instructions || 'No additional instructions.'}
                          </p>
                          <ol className="saved-criteria-questions">
                            {version.criteria.map((criterion) => (
                              <li key={criterion.id}>
                                <strong>{criterion.question}</strong>
                                <span>
                                  {criterion.answerType === 'boolean'
                                    ? 'Yes or no'
                                    : criterion.answerType === 'choice'
                                      ? `Choice: ${criterion.choices.join(', ')}`
                                      : criterion.answerType === 'date'
                                        ? 'Date'
                                        : 'Text'}
                                </span>
                              </li>
                            ))}
                          </ol>
                          <h4>Provenance</h4>
                          <p className="criteria-provenance">{version.provenance}</p>
                          <p>
                            {version.sourceDocuments.length} contributing sources · Saved{' '}
                            {new Date(version.createdAt).toLocaleString('en-GB')}
                          </p>
                          <details>
                            <summary>Exact criteria binding</summary>
                            <dl>
                              <dt>Set</dt>
                              <dd>{version.setId}</dd>
                              <dt>Version SHA-256</dt>
                              <dd>{version.sha256}</dd>
                              <dt>Author</dt>
                              <dd>{version.createdBy}</dd>
                            </dl>
                          </details>
                        </div>
                      ))}
                    {state.criteria.set.latestVersion >= 30 && (
                      <p>This set reached its 30-version limit. Earlier versions remain usable.</p>
                    )}
                  </section>
                ) : (
                  <div className="table-empty">
                    <h3>Inspect or create criteria</h3>
                    <p>
                      Select a saved set to inspect its versions and questions. Source dependencies
                      stay fixed across versions.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : state.creatingTable ? (
            <form
              className="table-form table-create"
              aria-label="New review table"
              onSubmit={(event) => {
                event.preventDefault();
                createTable();
              }}
            >
              <div className="table-form-heading">
                <h3>New review table</h3>
                <button
                  type="button"
                  className="button text-button"
                  disabled={locked}
                  onClick={state.cancel}
                >
                  Cancel
                </button>
              </div>
              <fieldset disabled={locked}>
                <label>
                  Table title
                  <input
                    required
                    maxLength={200}
                    value={tableTitle}
                    onChange={(event) => setTableTitle(event.target.value)}
                  />
                </label>
                <label>
                  Criteria set
                  <select
                    required
                    value={state.selectedSetId}
                    onChange={(event) => state.selectSet(event.target.value)}
                  >
                    <option value="">Choose saved criteria</option>
                    {state.criteriaList?.sets.map((set) => (
                      <option key={set.id} value={set.id}>
                        {set.title}
                      </option>
                    ))}
                  </select>
                </label>
                {state.criteria && (
                  <label>
                    Criteria version
                    <select
                      value={state.selectedVersion}
                      onChange={(event) => state.setSelectedVersion(Number(event.target.value))}
                    >
                      {state.criteria.versions.map((version) => (
                        <option key={version.version} value={version.version}>
                          Version {version.version} · {version.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </fieldset>
              {!state.criteriaList?.sets.length && (
                <p>Save a criteria set in the Criteria library first.</p>
              )}
              <SourceChoices state={state} disabled={locked} legend="Document rows" />
              <p>
                Inputs and criteria are frozen when the table is created. Choose 1–8 documents and
                up to 10 questions. Optional assistance is requested separately for individual cells
                or an explicit selection; this table does not approve a document.
              </p>
              {validation && (
                <p className="table-validation" role="alert">
                  {validation}
                </p>
              )}
              <button className="button primary" disabled={locked || !state.criteria}>
                Create table
              </button>
            </form>
          ) : detail ? (
            <>
              <header className="table-detail-heading">
                <button
                  className="button text-button"
                  disabled={locked}
                  onClick={() => props.navigate(matterLocation(props.matter.id, 'reviews'))}
                >
                  All review tables
                </button>
                <h3>{detail.table.title}</h3>
                <p>
                  {detail.table.inputDocuments.length} documents ·{' '}
                  {detail.criteriaVersion.criteria.length} questions · Criteria version{' '}
                  {detail.criteriaVersion.version} · Human review
                </p>
              </header>
              <BatchAssistance
                batch={batch}
                state={state}
                principalId={props.principalId}
                onStartSelection={() => {
                  if (locked || batch.draftBlocked) return;
                  setSelectedCell(null);
                  setBatchInspection(null);
                  setBoundCellDraft(null);
                  batch.startSelecting();
                }}
                onInspect={(key, runId) => {
                  if (locked || batch.draftBlocked) return;
                  setBoundCellDraft(null);
                  setSelectedCell(key);
                  setBatchInspection({ cell: key, runId, requestId: crypto.randomUUID() });
                  requestAnimationFrame(() =>
                    state.scope.current
                      ?.querySelector<HTMLHeadingElement>('.cell-inspector-heading h3')
                      ?.focus(),
                  );
                }}
              />
              <div className="table-and-inspector">
                <section className="table-grid-section" aria-label="Review table cells">
                  <div className="table-grid-scroll" ref={grid}>
                    <table className="review-grid">
                      <caption className="visually-hidden">
                        {detail.table.title}. Use arrow keys between cells; Enter opens the answer
                        inspector.
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Document</th>
                          {detail.criteriaVersion.criteria.map((criterion) => (
                            <th key={criterion.id} scope="col">
                              {criterion.question}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {detail.table.inputDocuments.map((row, rowIndex) => (
                          <tr key={row.documentVersionId}>
                            <th scope="row">
                              {state.sources.get(row.documentVersionId)?.document.filename}
                            </th>
                            {detail.criteriaVersion.criteria.map((criterion, columnIndex) => {
                              const cell = detail.cells.find(
                                (item) =>
                                  item.rowDocumentVersionId === row.documentVersionId &&
                                  item.criterionId === criterion.id,
                              )!;
                              const index =
                                rowIndex * detail.criteriaVersion.criteria.length + columnIndex;
                              return (
                                <td
                                  key={criterion.id}
                                  className={batch.selecting ? 'has-batch-selector' : ''}
                                >
                                  {batch.selecting && (
                                    <label className="table-batch-selector">
                                      <input
                                        type="checkbox"
                                        checked={batch.selectedCells.includes(cellKey(cell))}
                                        disabled={
                                          locked ||
                                          Boolean(batch.frozen) ||
                                          ((cell.locked || cell.revision >= 100) &&
                                            !batch.selectedCells.includes(cellKey(cell))) ||
                                          (!batch.selectedCells.includes(cellKey(cell)) &&
                                            batch.selectedCells.length >= maximumBatchCells)
                                        }
                                        aria-label={`Select ${criterion.question} in ${state.sources.get(row.documentVersionId)?.document.filename} for assistance`}
                                        onChange={() => batch.toggle(cellKey(cell))}
                                      />
                                      <span>Select</span>
                                    </label>
                                  )}
                                  <button
                                    data-grid-cell
                                    data-row-id={cell.rowDocumentVersionId}
                                    data-criterion-id={cell.criterionId}
                                    data-cell-key={cellKey(cell)}
                                    className={selectedCell === cellKey(cell) ? 'is-selected' : ''}
                                    tabIndex={index === gridFocus ? 0 : -1}
                                    disabled={locked}
                                    onFocus={() => setGridFocus(index)}
                                    onKeyDown={(event) => gridKey(event, index)}
                                    onClick={() => {
                                      if (selectedCell !== cellKey(cell)) setBoundCellDraft(null);
                                      setBatchInspection(null);
                                      setSelectedCell(cellKey(cell));
                                    }}
                                    aria-label={`${state.sources.get(row.documentVersionId)?.document.filename}: ${criterion.question}: ${answerLabel(cell.answer)}`}
                                  >
                                    <span
                                      className={`table-cell-value ${cell.answer.state === 'unanswered' ? 'is-empty' : ''}`}
                                    >
                                      {answerLabel(cell.answer)}
                                    </span>
                                    <small>
                                      {cell.locked
                                        ? 'Locked'
                                        : cell.decision
                                          ? cell.decision.disposition === 'accepted'
                                            ? 'Accepted'
                                            : cell.decision.disposition === 'rejected'
                                              ? 'Rejected'
                                              : 'Needs review'
                                          : cell.answer.state === 'unanswered'
                                            ? 'Add an answer'
                                            : 'Awaiting review'}
                                    </small>
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="table-phone-rows">
                    {detail.table.inputDocuments.map((row) => (
                      <section key={row.documentVersionId}>
                        <h4>{state.sources.get(row.documentVersionId)?.document.filename}</h4>
                        {detail.criteriaVersion.criteria.map((criterion) => {
                          const cell = detail.cells.find(
                            (item) =>
                              item.rowDocumentVersionId === row.documentVersionId &&
                              item.criterionId === criterion.id,
                          )!;
                          return (
                            <div
                              key={criterion.id}
                              className={
                                batch.selecting
                                  ? 'table-phone-cell has-batch-selector'
                                  : 'table-phone-cell'
                              }
                            >
                              {batch.selecting && (
                                <label className="table-batch-selector">
                                  <input
                                    type="checkbox"
                                    checked={batch.selectedCells.includes(cellKey(cell))}
                                    disabled={
                                      locked ||
                                      Boolean(batch.frozen) ||
                                      ((cell.locked || cell.revision >= 100) &&
                                        !batch.selectedCells.includes(cellKey(cell))) ||
                                      (!batch.selectedCells.includes(cellKey(cell)) &&
                                        batch.selectedCells.length >= maximumBatchCells)
                                    }
                                    aria-label={`Select ${criterion.question} in ${state.sources.get(row.documentVersionId)?.document.filename} for assistance`}
                                    onChange={() => batch.toggle(cellKey(cell))}
                                  />
                                  <span>Select for assistance</span>
                                </label>
                              )}
                              <button
                                disabled={locked}
                                data-row-id={cell.rowDocumentVersionId}
                                data-criterion-id={cell.criterionId}
                                data-cell-key={cellKey(cell)}
                                onClick={() => {
                                  if (selectedCell !== cellKey(cell)) setBoundCellDraft(null);
                                  setBatchInspection(null);
                                  setSelectedCell(cellKey(cell));
                                }}
                              >
                                <strong>{criterion.question}</strong>
                                <span>{answerLabel(cell.answer)}</span>
                                <small>
                                  {cell.locked
                                    ? 'Locked'
                                    : (cell.decision?.disposition ?? 'No decision')}
                                </small>
                              </button>
                            </div>
                          );
                        })}
                      </section>
                    ))}
                  </div>
                </section>
                {activeCell && activeCriterion ? (
                  <CellInspector
                    key={`${detail.table.id}:${cellKey(activeCell)}:${activeCell.revision}`}
                    state={state}
                    cell={activeCell}
                    criterion={activeCriterion}
                    assistance={assistance}
                    draft={
                      boundCellDraft &&
                      activeDraftIdentity &&
                      sameCellDraftIdentity(boundCellDraft.identity, activeDraftIdentity)
                        ? boundCellDraft.draft
                        : cellDraft(activeCell)
                    }
                    onDraftChange={(draft) => {
                      if (activeDraftIdentity)
                        setBoundCellDraft({ identity: activeDraftIdentity, draft });
                    }}
                    back={() => {
                      setSelectedCell(null);
                      setBoundCellDraft(null);
                      requestAnimationFrame(() => {
                        Array.from(
                          state.scope.current?.querySelectorAll<HTMLButtonElement>(
                            `[data-cell-key="${cellKey(activeCell)}"]`,
                          ) ?? [],
                        )
                          .find((button) => button.getClientRects().length > 0)
                          ?.focus();
                      });
                    }}
                  />
                ) : (
                  <aside className="table-inspector-empty">
                    <h3>Inspect an answer</h3>
                    <p>
                      Select a cell to read its exact source, save an evidence-backed answer and
                      record a human review.
                    </p>
                    <p>
                      Unanswered, not found and unsupported interpretation remain distinct. A cell
                      decision never approves a document.
                    </p>
                  </aside>
                )}
              </div>
            </>
          ) : (
            <section className="table-ledger" aria-label="Saved review tables">
              <label className="table-filter">
                Find a table
                <input
                  value={query}
                  disabled={locked}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Filter loaded tables"
                />
              </label>
              {state.tables?.hasMore && (
                <p className="table-list-note">
                  Showing the first 100 authorized tables. Filters apply to these rows.
                </p>
              )}
              {visibleTables.length ? (
                <ul>
                  {visibleTables.map((table) => (
                    <li key={table.id}>
                      <WorkspaceLink
                        to={tableLocation(props.matter.id, table.id)}
                        navigate={props.navigate}
                        aria-disabled={locked}
                        data-table-id={table.id}
                        onClick={(event) => {
                          if (locked) event.preventDefault();
                        }}
                      >
                        <span>
                          <strong>{table.title}</strong>
                          <small>
                            {table.inputDocuments.length} documents · Criteria version{' '}
                            {table.criteriaVersion}
                          </small>
                        </span>
                        <time dateTime={table.createdAt}>
                          {new Date(table.createdAt).toLocaleDateString('en-GB')}
                        </time>
                        <Icon name="chevron" />
                      </WorkspaceLink>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="table-empty">
                  <h3>
                    {query
                      ? 'No tables match'
                      : 'Review documents against a shared set of questions'}
                  </h3>
                  <p>
                    Save criteria, choose source documents and answer cells with inspectable
                    evidence. Your work persists without a model account.
                  </p>
                  <button
                    className="button secondary"
                    disabled={locked}
                    onClick={props.showCriteria}
                  >
                    Open criteria library
                  </button>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
