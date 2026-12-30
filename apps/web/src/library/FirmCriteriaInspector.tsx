import type {
  FirmCriteriaDetail,
  FirmCriteriaVersion,
  Matter,
} from '@open-legal-workbench/contracts';
import type { Ref } from 'react';

export function FirmCriteriaInspector({
  detail,
  selected,
  heading,
  selectVersion,
  canPublish,
  blocked,
  revise,
  withdraw,
  adoptingMatter,
  setAdoptingMatter,
  matters,
  adopt,
  createTable,
  withdrawalNote,
  setWithdrawalNote,
  withdrawalOpen,
  setWithdrawalOpen,
}: {
  detail: FirmCriteriaDetail;
  selected: FirmCriteriaVersion;
  heading: Ref<HTMLHeadingElement>;
  selectVersion: (version: number) => void;
  canPublish: boolean;
  blocked: boolean;
  revise: () => void;
  withdraw: () => void;
  adoptingMatter: string;
  setAdoptingMatter: (id: string) => void;
  matters: Matter[];
  adopt: () => void;
  createTable: () => void;
  withdrawalNote: string;
  setWithdrawalNote: (note: string) => void;
  withdrawalOpen: boolean;
  setWithdrawalOpen: (open: boolean) => void;
}) {
  const publication = detail.publications.find((event) => event.version === selected.version)!;
  return (
    <>
      <header>
        <h2 ref={heading} tabIndex={-1}>
          {selected.title}
        </h2>
        <p>Firm criteria · {publication.status === 'published' ? 'Published' : 'Withdrawn'}</p>
      </header>
      <label className="library-version-picker">
        Firm criteria version
        <select
          disabled={blocked}
          value={selected.version}
          onChange={(event) => selectVersion(Number(event.target.value))}
        >
          {detail.versions.map((version) => (
            <option key={version.version} value={version.version}>
              Version {version.version} ·{' '}
              {detail.publications.find((event) => event.version === version.version)!.status}
            </option>
          ))}
        </select>
      </label>
      <p className="library-version-meta">
        Viewing exact version {selected.version}. Published{' '}
        <time dateTime={selected.createdAt}>
          {new Date(selected.createdAt).toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}
        </time>
        .
      </p>
      <section>
        <h3>Instructions</h3>
        <p className="library-authored-text">
          {selected.instructions || 'No additional instructions.'}
        </p>
      </section>
      <section>
        <h3>Questions</h3>
        <ol className="library-questions">
          {selected.criteria.map((criterion) => (
            <li key={criterion.id}>
              <p>{criterion.question}</p>
              <small>
                {criterion.answerType === 'boolean'
                  ? 'Yes / No'
                  : criterion.answerType === 'date'
                    ? 'Date'
                    : criterion.answerType === 'choice'
                      ? 'Single choice'
                      : 'Text'}
              </small>
              {criterion.answerType === 'choice' && (
                <ul>
                  {criterion.choices.map((choice) => (
                    <li key={choice}>{choice}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h3>Provenance and permission</h3>
        <p className="library-authored-text">{selected.provenance}</p>
        <p className="library-authored-text firm-permission-text">{selected.permissionStatement}</p>
        <p className="library-scope-note">
          The publisher attested to independent, source-free authorship and permission for firm
          reuse. These are recorded statements, not verified rights or legal approval.
        </p>
      </section>
      <section className="firm-adoption" aria-label="Adopt exact criteria version">
        <h3>Use in a matter</h3>
        {publication.status === 'published' ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              adopt();
            }}
          >
            <p>
              Adopt version {selected.version} as a new matter-local criteria set. Later
              publications cannot change the saved copy.
            </p>
            <label>
              Destination matter
              <select
                required
                value={adoptingMatter}
                disabled={blocked}
                onChange={(event) => setAdoptingMatter(event.target.value)}
              >
                <option value="">Choose a matter</option>
                {matters.map((matter) => (
                  <option key={matter.id} value={matter.id}>
                    {matter.reference} · {matter.title}
                  </option>
                ))}
              </select>
            </label>
            {!matters.length && (
              <p>No accessible matters are available. Create or open a matter from All matters.</p>
            )}
            <div className="library-actions">
              <button
                type="button"
                className="button primary"
                disabled={blocked}
                onClick={createTable}
              >
                Create review table
              </button>
              <button
                className="button secondary"
                disabled={blocked || !matters.some((matter) => matter.id === adoptingMatter)}
              >
                Adopt version {selected.version}
              </button>
            </div>
          </form>
        ) : (
          <p>
            This version has been withdrawn. New adoption is unavailable; existing matter copies
            retain their exact origin and content. Withdrawal does not recall those copies.
          </p>
        )}
      </section>
      {canPublish && (
        <section aria-label="Manage publication">
          <h3>Manage publication</h3>
          <div className="library-actions">
            <button
              className="button secondary"
              disabled={blocked || detail.versions.length >= 30 || detail.item.revision >= 100}
              onClick={revise}
            >
              Publish new version
            </button>
            {publication.status === 'published' && !withdrawalOpen && (
              <button
                className="button secondary"
                disabled={blocked || detail.item.revision >= 100}
                onClick={() => setWithdrawalOpen(true)}
              >
                Withdraw version {selected.version}
              </button>
            )}
          </div>
          {withdrawalOpen && publication.status === 'published' && (
            <form
              className="firm-withdraw-form"
              onSubmit={(event) => {
                event.preventDefault();
                withdraw();
              }}
            >
              <p>
                Withdraw version {selected.version} from new adoption. Existing matter copies and
                this history remain available.
              </p>
              <label>
                Withdrawal reason
                <textarea
                  required
                  rows={3}
                  maxLength={2000}
                  disabled={blocked}
                  value={withdrawalNote}
                  onChange={(event) => setWithdrawalNote(event.target.value)}
                />
              </label>
              <div className="library-actions">
                <button className="button secondary" disabled={blocked || !withdrawalNote.trim()}>
                  Confirm withdrawal
                </button>
                <button
                  type="button"
                  className="button text-button"
                  disabled={blocked}
                  onClick={() => setWithdrawalOpen(false)}
                >
                  Cancel withdrawal
                </button>
              </div>
            </form>
          )}
        </section>
      )}
      <details className="library-provenance">
        <summary>Version identity and publication history</summary>
        <dl>
          <dt>Firm criteria item</dt>
          <dd>
            <code>{selected.itemId}</code>
          </dd>
          <dt>Version SHA-256</dt>
          <dd>
            <code>{selected.sha256}</code>
          </dd>
          <dt>Publisher</dt>
          <dd>
            <code>{selected.createdBy}</code>
          </dd>
        </dl>
        <ol className="firm-publication-history">
          {detail.history.map((event) => (
            <li key={event.revision}>
              Version {event.version} {event.status} · revision {event.revision}
              <br />
              <time dateTime={event.createdAt}>
                {new Date(event.createdAt).toLocaleString('en-GB')}
              </time>
              <code>{event.createdBy}</code>
              {event.note && <p className="library-authored-text">{event.note}</p>}
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
