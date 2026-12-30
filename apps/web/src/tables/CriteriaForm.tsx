import { CriteriaFields } from './CriteriaFields.js';
import type { CriteriaDraft } from './criteria-draft.js';
export { authoredCriteria, blankCriteria, criteriaDraft } from './criteria-draft.js';
export type { CriteriaDraft } from './criteria-draft.js';
import type { TableState } from './use-tables.js';
export function SourceChoices({
  state,
  disabled,
  legend,
}: {
  state: TableState;
  disabled: boolean;
  legend: string;
}) {
  return (
    <fieldset className="table-source-choices" disabled={disabled}>
      <legend>{legend}</legend>
      <p>
        Choose up to eight readable DOCX or TXT documents. Saved work inherits their restrictions.
      </p>
      {state.documents.length ? (
        state.documents.map((doc) => (
          <label key={doc.id}>
            <input
              type="checkbox"
              value={doc.id}
              checked={state.sourceIds.includes(doc.id)}
              disabled={!state.sourceIds.includes(doc.id) && state.sourceIds.length >= 8}
              onChange={(event) =>
                state.setSourceIds(
                  event.target.checked
                    ? [...state.sourceIds, doc.id]
                    : state.sourceIds.filter((id) => id !== doc.id),
                )
              }
            />
            <span>{doc.filename}</span>
          </label>
        ))
      ) : (
        <p>No readable DOCX or TXT documents. Add a supported file in Files.</p>
      )}
    </fieldset>
  );
}
export function CriteriaForm({
  state,
  draft,
  setDraft,
  save,
  message,
}: {
  state: TableState;
  draft: CriteriaDraft;
  setDraft: (draft: CriteriaDraft) => void;
  save: () => void;
  message: string | null;
}) {
  const locked = Boolean(state.pending) || state.checking;
  return (
    <form
      className="criteria-editor table-form"
      aria-label={state.editingCriteria ? 'New criteria version' : 'New criteria set'}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="table-form-heading">
        <h3>{state.editingCriteria ? 'New criteria version' : 'New criteria set'}</h3>
        <button
          type="button"
          className="button text-button"
          disabled={locked}
          onClick={state.cancel}
        >
          Cancel
        </button>
      </div>
      <p>
        Questions are saved together as an exact version. Tables already using an earlier version
        stay unchanged.
      </p>
      <CriteriaFields draft={draft} setDraft={setDraft} locked={locked} />
      {!state.editingCriteria && (
        <SourceChoices state={state} disabled={locked} legend="Contributing sources (optional)" />
      )}
      {state.editingCriteria && (
        <p>
          Contributing sources are fixed for this criteria set. Create another set to change them.
        </p>
      )}
      {message && (
        <p role="alert" className="table-validation">
          {message}
        </p>
      )}
      <button className="button primary" disabled={locked}>
        {state.editingCriteria ? 'Save new version' : 'Save criteria set'}
      </button>
    </form>
  );
}
