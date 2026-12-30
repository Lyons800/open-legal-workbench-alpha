import { Button } from '../ui/Button.js';
import { PageHeader } from '../ui/PageHeader.js';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import { Icon } from '../icons.js';
import { errorMessage } from '../api.js';
import { WorkspaceLink } from '../WorkspaceLink.js';
import {
  firmCriteriaLocation,
  firmLibraryLocation,
  libraryCriteriaLocation,
  matterLocation,
  tableLocation,
} from '../workspace-location.js';
import { authoredCriteria, blankCriteria, criteriaDraft } from '../tables/criteria-draft.js';
import { FirmCriteriaForm, type FirmCriteriaDraft } from './FirmCriteriaForm.js';
import { FirmCriteriaInspector } from './FirmCriteriaInspector.js';
import { LibraryNavigation } from './LibraryNavigation.js';
import { PublishedTableForm } from './PublishedTableForm.js';
import { orderedInputs, type PublishedTableDraft } from './published-table-model.js';
import { useFirmLibrary, type FirmLibraryProps } from './use-firm-library.js';

export function FirmCriteriaWorkspace(props: FirmLibraryProps) {
  const state = useFirmLibrary(props);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [editor, setEditor] = useState<(FirmCriteriaDraft & { key: string }) | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [adoptingMatter, setAdoptingMatter] = useState('');
  const [withdrawalNote, setWithdrawalNote] = useState('');
  const [withdrawalOpen, setWithdrawalOpen] = useState(false);
  const [workflow, setWorkflow] = useState<(PublishedTableDraft & { epoch: number }) | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useRef<string | null>(null);
  const restoreId = useRef<string | null>(null);
  const key = `${props.identityKey}:${props.requestedItemId ?? ''}:${props.requestedVersion ?? ''}`;
  const resetScope = useRef(key);
  const resetAuthority = useRef(state.authorizationEpoch);
  const list = state.snapshot?.list;
  const detail = state.snapshot?.detail;
  const selected = detail?.versions.find((version) => version.version === props.requestedVersion);
  const canPublish = Boolean(list?.canPublish && (!detail || detail.canPublish));
  const visibleWorkflow =
    workflow?.key === key &&
    workflow.epoch === state.workflowEpoch &&
    selected &&
    detail?.publications.find((event) => event.version === selected.version)?.status === 'published'
      ? workflow
      : null;
  const visibleEditor =
    canPublish && editor?.key === key && editor.epoch === state.authorizationEpoch ? editor : null;
  const blocked = Boolean(state.pending);
  const filtered = useMemo(
    () =>
      (list?.items ?? []).filter(
        (item) =>
          (!status || item.status === status) &&
          item.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
      ),
    [list, query, status],
  );
  useLayoutEffect(() => {
    if (selected && focused.current !== key) {
      heading.current?.focus({ preventScroll: true });
      focused.current = key;
    } else if (!props.requestedItemId && list) {
      focused.current = null;
      if (restoreId.current) {
        state.scope.current
          ?.querySelector<HTMLElement>(`[data-firm-item="${restoreId.current}"]`)
          ?.focus({ preventScroll: true });
        restoreId.current = null;
      }
    }
  }, [key, selected, list, props.requestedItemId, state.scope, visibleWorkflow]);
  const editorFocusKey = visibleEditor
    ? `${visibleEditor.key}:${visibleEditor.before?.item.revision ?? 'new'}`
    : null;
  useLayoutEffect(() => {
    if (editorFocusKey)
      state.scope.current?.querySelector<HTMLElement>('[data-firm-editor-heading]')?.focus();
  }, [editorFocusKey, state.scope]);
  useLayoutEffect(() => {
    if (resetScope.current === key) return;
    resetScope.current = key;
    setWithdrawalOpen(false);
    setWithdrawalNote('');
    setAdoptingMatter('');
    setEditor(null);
    setWorkflow(null);
    setFormError(null);
  }, [key]);
  useLayoutEffect(() => {
    if (resetAuthority.current === state.authorizationEpoch) return;
    resetAuthority.current = state.authorizationEpoch;
    setWithdrawalOpen(false);
    setWithdrawalNote('');
    setEditor(null);
    setFormError(null);
  }, [state.authorizationEpoch]);
  useLayoutEffect(() => {
    if (!workflow || !state.snapshot) return;
    if (
      workflow.epoch !== state.workflowEpoch ||
      state.error ||
      (workflow.matterId &&
        !state.snapshot.matters.some((matter) => matter.id === workflow.matterId)) ||
      detail?.publications.find((event) => event.version === props.requestedVersion)?.status !==
        'published'
    )
      setWorkflow(null);
  }, [workflow, state.snapshot, state.workflowEpoch, state.error, detail, props.requestedVersion]);
  useLayoutEffect(() => {
    if (withdrawalOpen)
      state.scope.current
        ?.querySelector<HTMLTextAreaElement>('.firm-withdraw-form textarea')
        ?.focus();
  }, [withdrawalOpen, state.scope]);
  const back = () => {
    restoreId.current = props.requestedItemId;
    props.navigate(firmLibraryLocation);
  };
  const openEditor = (revision: boolean) => {
    if (!canPublish || blocked || (revision && (!detail || !selected))) return;
    setFormError(null);
    setWorkflow(null);
    setEditor({
      key,
      epoch: state.authorizationEpoch,
      before: revision ? detail! : null,
      basedOn: revision ? selected!.version : null,
      draft: revision ? criteriaDraft(selected!) : blankCriteria(),
      permissionStatement: revision ? selected!.permissionStatement : '',
      attested: false,
    });
  };
  const publish = () => {
    if (!visibleEditor || !visibleEditor.attested) return;
    try {
      const content = {
        ...authoredCriteria(visibleEditor.draft),
        permissionStatement: visibleEditor.permissionStatement,
        authorshipAttested: true as const,
      };
      const command = visibleEditor.before
        ? {
            kind: 'revise' as const,
            itemId: visibleEditor.before.item.id,
            before: visibleEditor.before,
            input: parseContract('publish-firm-criteria-version-input', {
              operationId: crypto.randomUUID(),
              expectedRevision: visibleEditor.before.item.revision,
              ...content,
            }),
          }
        : {
            kind: 'publish' as const,
            input: parseContract('publish-firm-criteria-input', {
              itemId: crypto.randomUUID(),
              operationId: crypto.randomUUID(),
              ...content,
            }),
          };
      setFormError(null);
      void state.perform(command);
    } catch (problem) {
      setFormError(errorMessage(problem));
    }
  };
  return (
    <section
      className={`library-workspace ${props.requestedItemId || visibleEditor ? 'has-library-inspector' : ''}`}
      aria-label="Library"
      ref={state.scope}
    >
      <PageHeader
        className="library-heading"
        title="Library"
        description="Published firm criteria, ready for exact-version reuse."
        actions={
          <div className="library-actions">
            {canPublish && !visibleEditor && (
              <Button variant="primary" disabled={blocked} onClick={() => openEditor(false)}>
                Publish criteria
              </Button>
            )}
            <Button
              variant="secondary"
              aria-label="Refresh Library"
              disabled={state.busy}
              onClick={state.refresh}
            >
              <Icon name="retry" />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />
      <LibraryNavigation scope="firm" navigate={props.navigate} blocked={blocked} />
      {state.notice && (
        <div className="firm-operation-notice" role={state.pending ? 'alert' : 'status'}>
          <p>{state.notice}</p>
          {state.pending && !state.busy && (
            <Button variant="secondary" disabled={!state.snapshot} onClick={state.retry}>
              Retry saved request
            </Button>
          )}
        </div>
      )}
      {state.busy && <p role="status">Saving the exact request…</p>}
      {state.recoveryTable && state.snapshot && (
        <div className="firm-operation-notice">
          <WorkspaceLink
            className="button secondary"
            to={tableLocation(state.recoveryTable.matterId, state.recoveryTable.tableId)}
            navigate={props.navigate}
          >
            Check requested table
          </WorkspaceLink>
        </div>
      )}
      {state.adopted &&
        state.snapshot?.matters.some((matter) => matter.id === state.adopted!.matterId) &&
        state.adopted.itemId === props.requestedItemId && (
          <div className="firm-operation-notice" role="status">
            <p>
              Version {state.adopted.itemVersion} adopted into{' '}
              {
                state.snapshot.matters.find((matter) => matter.id === state.adopted!.matterId)!
                  .title
              }
              . The saved criteria retain their exact Library origin.
            </p>
            <div className="library-actions">
              <WorkspaceLink
                className="button secondary"
                to={libraryCriteriaLocation(state.adopted.criteriaSetId, 1)}
                navigate={props.navigate}
              >
                Inspect matter copy
              </WorkspaceLink>
              <WorkspaceLink
                className="button secondary"
                to={matterLocation(state.adopted.matterId, 'reviews')}
                navigate={props.navigate}
              >
                Open matter reviews
              </WorkspaceLink>
            </div>
          </div>
        )}
      {state.error ? (
        <div className="library-load-state" role="alert">
          <h2>Firm criteria unavailable</h2>
          <p>{state.error}</p>
          <Button variant="secondary" onClick={state.refresh}>
            Try again
          </Button>
        </div>
      ) : !list ? (
        <div className="library-load-state" role="status">
          <p>Checking firm criteria and publication authority…</p>
          <div className="loading-rows">
            <span />
            <span />
            <span />
          </div>
        </div>
      ) : (
        <div className="library-columns">
          <section className="library-ledger" aria-label="Firm criteria list">
            <div className="library-filters">
              <label>
                <span>Find firm criteria</span>
                <input
                  type="search"
                  disabled={blocked}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search titles"
                />
              </label>
              {canPublish && (
                <label>
                  <span>Publication state</span>
                  <select
                    disabled={blocked}
                    value={status}
                    onChange={(event) => setStatus(event.target.value)}
                  >
                    <option value="">All loaded criteria</option>
                    <option value="published">Published</option>
                    <option value="withdrawn">Withdrawn</option>
                  </select>
                </label>
              )}
            </div>
            <p className="library-list-summary" role="status">
              {filtered.length}{' '}
              {filtered.length === 1 ? 'firm criteria item' : 'firm criteria items'} shown
              {list.hasMore
                ? ' · Search filters the first 100 authorized items. Exact links remain available.'
                : ''}
            </p>
            {filtered.length ? (
              <ul className="library-list">
                {filtered.map((item) => (
                  <li key={item.itemId}>
                    <WorkspaceLink
                      to={firmCriteriaLocation(item.itemId, item.version)}
                      navigate={props.navigate}
                      className={`library-row ${item.itemId === props.requestedItemId ? 'is-selected' : ''}`}
                      data-firm-item={item.itemId}
                      aria-current={item.itemId === props.requestedItemId ? 'page' : undefined}
                      aria-disabled={blocked}
                      onClick={(event) => {
                        if (blocked) event.preventDefault();
                      }}
                      aria-label={item.title}
                      aria-describedby={`firm-state-${item.itemId}`}
                    >
                      <span>
                        <strong>{item.title}</strong>
                        <small id={`firm-state-${item.itemId}`}>
                          {item.status === 'published'
                            ? 'Published for adoption'
                            : 'Withdrawn from adoption'}
                        </small>
                      </span>
                      <span className="library-row-version">
                        v{item.version}
                        <Icon name="chevron" />
                      </span>
                    </WorkspaceLink>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="library-empty">
                <h2>
                  {list.items.length
                    ? 'No firm criteria match this view'
                    : 'Firm knowledge, ready to reuse'}
                </h2>
                <p>
                  {list.items.length
                    ? 'Change your search or publication filter.'
                    : canPublish
                      ? 'Publish independently authored criteria so lawyers can inspect and adopt an exact version into their matters.'
                      : 'A firm knowledge publisher can publish criteria here. Matter criteria remain available in the other collection.'}
                </p>
                {list.items.length > 0 && (
                  <Button
                    variant="secondary"
                    disabled={blocked}
                    onClick={() => {
                      setQuery('');
                      setStatus('');
                    }}
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            )}
            <p className="library-scope-note">
              Each adoption creates an independent matter copy. Publishing or withdrawing a Library
              version never silently updates existing work.
            </p>
          </section>
          {visibleEditor ? (
            <section className="library-inspector" aria-label="Criteria publication editor">
              <Button
                variant="ghost"
                className="library-back"
                disabled={blocked}
                onClick={() => {
                  setEditor(null);
                  back();
                }}
              >
                <Icon name="arrow" />
                Back to Library
              </Button>
              <FirmCriteriaForm
                editor={visibleEditor}
                change={(next) => setEditor({ ...next, key })}
                locked={blocked}
                submit={publish}
                cancel={() => setEditor(null)}
                message={formError}
              />
            </section>
          ) : detail && selected ? (
            <section className="library-inspector" aria-label="Firm criteria version">
              <Button variant="ghost" className="library-back" disabled={blocked} onClick={back}>
                <Icon name="arrow" />
                Back to Library
              </Button>
              {visibleWorkflow ? (
                <PublishedTableForm
                  identityKey={props.identityKey}
                  source={selected}
                  matters={state.snapshot!.matters}
                  draft={visibleWorkflow}
                  blocked={blocked}
                  change={(draft) => setWorkflow({ ...draft, epoch: state.workflowEpoch })}
                  cancel={() => {
                    focused.current = null;
                    setWorkflow(null);
                  }}
                  submit={() => {
                    void state.perform({
                      kind: 'published-table',
                      matterId: visibleWorkflow.matterId,
                      source: selected,
                      input: {
                        operationId: crypto.randomUUID(),
                        adoptionOperationId: crypto.randomUUID(),
                        tableId: crypto.randomUUID(),
                        criteriaSetId: crypto.randomUUID(),
                        title: visibleWorkflow.title.trim(),
                        itemId: selected.itemId,
                        itemVersion: selected.version,
                        itemSha256: selected.sha256,
                        inputDocuments: orderedInputs(visibleWorkflow.inputDocuments),
                      },
                    });
                  }}
                />
              ) : (
                <FirmCriteriaInspector
                  detail={detail}
                  selected={selected}
                  heading={heading}
                  selectVersion={(version) =>
                    props.navigate(firmCriteriaLocation(detail.item.id, version))
                  }
                  canPublish={canPublish}
                  blocked={blocked}
                  revise={() => openEditor(true)}
                  withdrawalOpen={withdrawalOpen}
                  setWithdrawalOpen={setWithdrawalOpen}
                  withdrawalNote={withdrawalNote}
                  setWithdrawalNote={setWithdrawalNote}
                  withdraw={() => {
                    void state.perform({
                      kind: 'withdraw',
                      itemId: detail.item.id,
                      before: detail,
                      input: {
                        operationId: crypto.randomUUID(),
                        expectedRevision: detail.item.revision,
                        version: selected.version,
                        sha256: selected.sha256,
                        note: withdrawalNote,
                      },
                    });
                  }}
                  adoptingMatter={adoptingMatter}
                  setAdoptingMatter={setAdoptingMatter}
                  matters={state.snapshot!.matters}
                  adopt={() => {
                    if (!state.snapshot?.matters.some((matter) => matter.id === adoptingMatter))
                      return;
                    void state.perform({
                      kind: 'adopt',
                      matterId: adoptingMatter,
                      source: selected,
                      input: {
                        setId: crypto.randomUUID(),
                        operationId: crypto.randomUUID(),
                        itemId: detail.item.id,
                        version: selected.version,
                        sha256: selected.sha256,
                      },
                    });
                  }}
                  createTable={() => {
                    setWorkflow({
                      key,
                      epoch: state.workflowEpoch,
                      matterId: state.snapshot!.matters.some(
                        (matter) => matter.id === adoptingMatter,
                      )
                        ? adoptingMatter
                        : '',
                      title: selected.title,
                      inputDocuments: [],
                    });
                  }}
                />
              )}
            </section>
          ) : (
            !props.requestedItemId && (
              <aside className="library-selection-hint">
                <Icon name="quote" />
                <h2>Inspect an exact version</h2>
                <p>
                  Read the questions, instructions and publication history, then adopt the version
                  you choose into a matter.
                </p>
              </aside>
            )
          )}
        </div>
      )}
    </section>
  );
}
