import type { FirmCriteriaDetail } from '@open-legal-workbench/contracts';
import { CriteriaFields } from '../tables/CriteriaFields.js';
import type { CriteriaDraft } from '../tables/criteria-draft.js';
import '../tables/tables.css';

export type FirmCriteriaDraft = {
  epoch: number;
  before: FirmCriteriaDetail | null;
  basedOn: number | null;
  draft: CriteriaDraft;
  permissionStatement: string;
  attested: boolean;
};
export function FirmCriteriaForm({
  editor,
  change,
  locked,
  submit,
  cancel,
  message,
}: {
  editor: FirmCriteriaDraft;
  change: (editor: FirmCriteriaDraft) => void;
  locked: boolean;
  submit: () => void;
  cancel: () => void;
  message: string | null;
}) {
  return (
    <form
      className="table-form firm-publish-form"
      aria-label={editor.before ? 'Publish new criteria version' : 'Publish firm criteria'}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="table-form-heading">
        <h2 tabIndex={-1} data-firm-editor-heading>
          {editor.before ? 'Publish a new version' : 'Publish firm criteria'}
        </h2>
        <button type="button" className="button text-button" disabled={locked} onClick={cancel}>
          Cancel
        </button>
      </div>
      <p>
        Publication makes these criteria visible to your firm and available for adoption into
        matters.
      </p>
      {editor.before && (
        <p>
          Starting from version {editor.basedOn}, at publication revision{' '}
          {editor.before.item.revision}. Existing versions and matter copies stay unchanged.
        </p>
      )}
      <CriteriaFields
        draft={editor.draft}
        setDraft={(draft) => change({ ...editor, draft })}
        locked={locked}
      />
      <fieldset disabled={locked}>
        <label>
          Permission statement
          <textarea
            required
            maxLength={2000}
            rows={3}
            value={editor.permissionStatement}
            onChange={(event) => change({ ...editor, permissionStatement: event.target.value })}
            placeholder="Explain your authority to share and reuse these independently authored criteria within the firm."
          />
        </label>
        <label className="firm-authorship-attestation">
          <input
            type="checkbox"
            required
            checked={editor.attested}
            onChange={(event) => change({ ...editor, attested: event.target.checked })}
          />
          <span>
            I attest that these criteria are independently authored and source-free, and I have
            permission to publish them for firm reuse.
          </span>
        </label>
      </fieldset>
      <p className="library-scope-note">
        Do not include client passages, restricted matter information or third-party material
        requiring source restrictions. This statement records your attestation; it does not verify
        rights or legal quality.
      </p>
      {message && <p role="alert">{message}</p>}
      <button className="button primary" disabled={locked || !editor.attested}>
        {locked
          ? 'Saving publication…'
          : editor.before
            ? 'Publish new version'
            : 'Publish criteria'}
      </button>
    </form>
  );
}
