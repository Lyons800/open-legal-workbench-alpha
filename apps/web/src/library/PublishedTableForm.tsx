import { useLayoutEffect, useRef, useState } from 'react';
import type {
  FirmCriteriaVersion,
  Matter,
  ReviewTableInputList,
} from '@open-legal-workbench/contracts';
import { api, errorMessage } from '../api.js';
import { Icon } from '../icons.js';
import { equalJson } from '../tables/model.js';
import {
  orderedInputs,
  selectedInputsAvailable,
  validateTableInputs,
  type PublishedTableDraft,
} from './published-table-model.js';

export function PublishedTableForm(props: {
  identityKey: string;
  source: FirmCriteriaVersion;
  matters: Matter[];
  draft: PublishedTableDraft;
  change: (draft: PublishedTableDraft) => void;
  blocked: boolean;
  submit: () => void;
  cancel: () => void;
}) {
  const latest = useRef(props);
  latest.current = props;
  const heading = useRef<HTMLHeadingElement>(null);
  const [inputs, setInputs] = useState<{ key: string; list: ReviewTableInputList } | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  const key = `${props.identityKey}:${props.draft.key}:${props.draft.matterId}`;
  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);
  useLayoutEffect(() => {
    const controller = new AbortController();
    setInputs(null);
    setError(null);
    setSelectionNotice(null);
    const matterId = props.draft.matterId;
    if (matterId)
      void api
        .reviewTableInputs(matterId, controller.signal)
        .then((list) => {
          validateTableInputs(list, matterId);
          if (controller.signal.aborted) return;
          const current = latest.current;
          if (current.draft.matterId !== matterId || current.draft.key !== props.draft.key) return;
          if (!selectedInputsAvailable(current.draft.inputDocuments, list)) {
            current.change({ ...current.draft, inputDocuments: [] });
            setSelectionNotice(
              'The available document versions changed. Choose the readable versions again.',
            );
          }
          setInputs({ key, list });
        })
        .catch((problem: unknown) => {
          if (controller.signal.aborted) return;
          setInputs(null);
          latest.current.change({ ...latest.current.draft, inputDocuments: [] });
          setError({ key, message: errorMessage(problem) });
        });
    return () => controller.abort();
  }, [key, props.draft.key, props.draft.matterId, revision]);
  const list = inputs?.key === key ? inputs.list : null;
  const message = error?.key === key ? error.message : null;
  const chosen =
    list && selectedInputsAvailable(props.draft.inputDocuments, list)
      ? props.draft.inputDocuments
      : [];
  const rows = chosen.length;
  const questions = props.source.criteria.length;
  const destination = props.matters.find((matter) => matter.id === props.draft.matterId);
  const shown = (list?.items ?? []).filter(({ document }) =>
    document.filename.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const changeMatter = (matterId: string) => {
    setInputs(null);
    setError(null);
    setQuery('');
    props.change({ ...props.draft, matterId, inputDocuments: [] });
  };
  return (
    <form
      className="published-table-form"
      aria-label="Create table from published criteria"
      onSubmit={(event) => {
        event.preventDefault();
        if (list && rows && props.draft.title.trim() && !props.blocked) props.submit();
      }}
    >
      <header>
        <h2 ref={heading} tabIndex={-1}>
          Create review table
        </h2>
        <p>
          {props.source.title} · Published version {props.source.version}
        </p>
      </header>
      <p>
        Save an independent criteria copy and a table together. Choose the document versions you
        want to review.
      </p>
      <details className="published-table-criteria">
        <summary>Inspect criteria version {props.source.version}</summary>
        <p className="library-authored-text">
          {props.source.instructions || 'No additional instructions.'}
        </p>
        <ol>
          {props.source.criteria.map((criterion) => (
            <li key={criterion.id}>{criterion.question}</li>
          ))}
        </ol>
        <dl>
          <dt>Published version SHA-256</dt>
          <dd>
            <code>{props.source.sha256}</code>
          </dd>
        </dl>
      </details>
      <fieldset disabled={props.blocked}>
        <legend className="visually-hidden">Table and destination</legend>
        <label>
          Destination matter
          <select
            required
            aria-describedby={destination ? 'published-table-matter' : undefined}
            value={props.draft.matterId}
            onChange={(event) => changeMatter(event.target.value)}
          >
            <option value="">Choose a matter</option>
            {props.matters.map((matter) => (
              <option key={matter.id} value={matter.id}>
                {matter.reference} · {matter.title}
              </option>
            ))}
          </select>
        </label>
        {destination && (
          <p id="published-table-matter" className="published-table-matter">
            {destination.title}
          </p>
        )}
        <label>
          Table title
          <input
            required
            maxLength={200}
            value={props.draft.title}
            onChange={(event) => props.change({ ...props.draft, title: event.target.value })}
          />
        </label>
      </fieldset>
      <section aria-label="Document selection">
        <div className="published-table-documents-heading">
          <h3>Documents</h3>
          {props.draft.matterId && (
            <button
              type="button"
              className="button text-button"
              disabled={props.blocked || (!list && !message)}
              onClick={() => setRevision((value) => value + 1)}
            >
              <Icon name="retry" />
              Refresh documents
            </button>
          )}
        </div>
        {!props.draft.matterId ? (
          <p>Choose a matter to see its readable DOCX and TXT versions.</p>
        ) : message ? (
          <div role="alert">
            <p>{message}</p>
            <button
              type="button"
              className="button secondary"
              disabled={props.blocked}
              onClick={() => setRevision((value) => value + 1)}
            >
              Try documents again
            </button>
          </div>
        ) : !list ? (
          <p role="status">Checking current access to document versions…</p>
        ) : !list.items.length ? (
          <p>
            No ready DOCX or TXT documents are available. Add a supported document from Files, then
            return here.
          </p>
        ) : (
          <>
            <p>
              Select 1–8 DOCX or TXT documents. Each row binds the displayed original and
              extraction. Answers start empty.
            </p>
            {selectionNotice && <p role="status">{selectionNotice}</p>}
            <label className="published-table-search">
              Find documents
              <input
                type="search"
                value={query}
                disabled={props.blocked}
                placeholder="Search loaded filenames"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <p className="library-scope-note" role="status">
              {shown.length} of {list.items.length} loaded documents shown · {rows} selected
            </p>
            <fieldset className="published-table-source-list" disabled={props.blocked}>
              <legend className="visually-hidden">Select exact document versions</legend>
              {shown.map(({ document, input }) => {
                const selected = chosen.some((row) => equalJson(row, input));
                return (
                  <div className="published-table-source" key={document.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selected}
                        aria-label={document.filename}
                        aria-describedby={`published-input-${document.id}`}
                        disabled={!selected && rows >= 8}
                        onChange={(event) =>
                          props.change({
                            ...props.draft,
                            inputDocuments: event.target.checked
                              ? orderedInputs([...chosen, input])
                              : chosen.filter(
                                  (row) => row.documentVersionId !== input.documentVersionId,
                                ),
                          })
                        }
                      />
                      <span>
                        <strong>{document.filename}</strong>
                        <small>
                          {new Date(document.createdAt).toLocaleString('en-GB')} ·{' '}
                          {document.byteLength.toLocaleString('en-GB')} bytes
                        </small>
                        <small id={`published-input-${document.id}`}>
                          Document version <code>{input.documentVersionId}</code>
                        </small>
                      </span>
                    </label>
                    {document.warnings.length > 0 && (
                      <ul className="published-table-warnings">
                        {document.warnings.map((warning, index) => (
                          <li key={index}>{warning}</li>
                        ))}
                      </ul>
                    )}
                    <details>
                      <summary>Exact document and extraction</summary>
                      <dl>
                        <dt>Document version</dt>
                        <dd>
                          <code>{input.documentVersionId}</code>
                        </dd>
                        <dt>Original SHA-256</dt>
                        <dd>
                          <code>{input.documentContentSha256}</code>
                        </dd>
                        <dt>Extraction version</dt>
                        <dd>
                          <code>{input.extractionVersionId}</code>
                        </dd>
                        <dt>Extracted text SHA-256</dt>
                        <dd>
                          <code>{input.extractionTextSha256}</code>
                        </dd>
                      </dl>
                    </details>
                  </div>
                );
              })}
            </fieldset>
            {!shown.length && (
              <p>No loaded filenames match. Clear the search to see the other documents.</p>
            )}
            {list.hasMore && (
              <p className="library-scope-note">
                Showing the first 100 accessible DOCX and TXT versions.
              </p>
            )}
          </>
        )}
      </section>
      <section className="published-table-summary" aria-label="Review table summary">
        <h3>Ready for manual review</h3>
        {destination && <p>{destination.title}</p>}
        <p>
          {rows} {rows === 1 ? 'document' : 'documents'} × {questions}{' '}
          {questions === 1 ? 'question' : 'questions'} · {rows * questions} unanswered cells
        </p>
        <p>
          Criteria version {props.source.version} will be saved as a new matter-local version 1 with
          its Library origin. Later publications leave this table unchanged.
        </p>
      </section>
      <div className="library-actions">
        <button
          className="button primary"
          disabled={props.blocked || !list || !rows || !props.draft.title.trim()}
        >
          Create table
        </button>
        <button
          type="button"
          className="button text-button"
          disabled={props.blocked}
          onClick={props.cancel}
        >
          Cancel table creation
        </button>
      </div>
    </form>
  );
}
