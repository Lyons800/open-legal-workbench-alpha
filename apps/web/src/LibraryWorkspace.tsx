import { Button } from './ui/Button.js';
import { PageHeader } from './ui/PageHeader.js';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons.js';
import { WorkspaceLink, type NavigateWorkspace } from './WorkspaceLink.js';
import {
  allMattersLocation,
  libraryCriteriaLocation,
  libraryLocation,
  matterLocation,
  firmCriteriaLocation,
} from './workspace-location.js';
import { useLibrary } from './library/use-library.js';
import './library/library.css';
import { FirmCriteriaWorkspace } from './library/FirmCriteriaWorkspace.js';
import { LibraryNavigation } from './library/LibraryNavigation.js';

type Props = {
  identityKey: string;
  requestedCriteriaId: string | null;
  requestedVersion: number | null;
  navigate: NavigateWorkspace;
  libraryScope?: 'firm' | undefined;
  requestedItemId: string | null;
  firmId: string;
  principalId: string;
  onBlockingChange: (blocked: boolean) => void;
};
export function LibraryWorkspace(props: Props) {
  return props.libraryScope === 'firm' ? (
    <FirmCriteriaWorkspace {...props} />
  ) : (
    <MatterCriteriaWorkspace {...props} />
  );
}
function MatterCriteriaWorkspace(props: Props) {
  const state = useLibrary(
    props.identityKey,
    props.requestedCriteriaId,
    props.requestedVersion,
    props.firmId,
  );
  const [query, setQuery] = useState('');
  const [matterFilter, setMatterFilter] = useState('');
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const restoreId = useRef<string | null>(null);
  const focusedSelection = useRef<string | null>(null);
  const scope = useRef<HTMLElement>(null);
  const list = state.snapshot?.list;
  const detail = state.snapshot?.detail;
  const selected = detail?.criteria.versions.find(
    (version) => version.version === props.requestedVersion,
  );
  const items = list?.items;
  const matters = useMemo(
    () =>
      [...new Map((items ?? []).map((item) => [item.matterId, item.matterTitle])).entries()].sort(
        (a, b) => a[1].localeCompare(b[1]),
      ),
    [items],
  );
  const visible = (items ?? []).filter(
    (item) =>
      (!matterFilter || item.matterId === matterFilter) &&
      `${item.title} ${item.matterTitle}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  useLayoutEffect(() => {
    const selection = `${props.requestedCriteriaId ?? ''}:${props.requestedVersion ?? ''}`;
    if (selected && focusedSelection.current !== selection) {
      detailHeading.current?.focus({ preventScroll: true });
      focusedSelection.current = selection;
    } else if (!props.requestedCriteriaId && list) {
      focusedSelection.current = null;
      if (restoreId.current) {
        scope.current
          ?.querySelector<HTMLElement>(`[data-criteria-id="${restoreId.current}"]`)
          ?.focus({ preventScroll: true });
        restoreId.current = null;
      }
    }
  }, [selected, list, props.requestedCriteriaId, props.requestedVersion]);
  const back = () => {
    restoreId.current = props.requestedCriteriaId;
    props.navigate(libraryLocation);
  };
  return (
    <section
      className={`library-workspace ${props.requestedCriteriaId ? 'has-library-inspector' : ''}`}
      aria-label="Library"
      ref={scope}
    >
      <PageHeader
        className="library-heading"
        title="Library"
        description="Review criteria across the matters you can access."
        actions={
          <Button
            variant="secondary"
            aria-label="Refresh Library"
            disabled={!state.snapshot && !state.error}
            onClick={state.refresh}
          >
            <Icon name="retry" />
            <span>Refresh</span>
          </Button>
        }
      />
      <LibraryNavigation scope="matter" navigate={props.navigate} />
      {state.error ? (
        <div className="library-load-state" role="alert">
          <h2>Library unavailable</h2>
          <p>{state.error}</p>
          <div className="library-actions">
            <Button variant="secondary" onClick={state.refresh}>
              Try again
            </Button>
            {props.requestedCriteriaId && (
              <Button variant="secondary" onClick={back}>
                Back to Library
              </Button>
            )}
          </div>
        </div>
      ) : !list ? (
        <div className="library-load-state" role="status">
          <p>Checking current criteria and source access…</p>
          <div className="loading-rows">
            <span />
            <span />
            <span />
          </div>
        </div>
      ) : (
        <div className="library-columns">
          <section className="library-ledger" aria-label="Criteria list">
            <div className="library-filters">
              <label className="library-search">
                <span>Find criteria</span>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search titles and matters"
                />
              </label>
              <label>
                <span>Filter by matter</span>
                <select
                  value={matterFilter}
                  onChange={(event) => setMatterFilter(event.target.value)}
                >
                  <option value="">All loaded matters</option>
                  {matters.map(([id, title]) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="library-list-summary" role="status">
              {visible.length} {visible.length === 1 ? 'criteria set' : 'criteria sets'} shown
              {list.hasMore
                ? ' · Filters apply to the first 100 authorized sets. Open a matter to find older criteria.'
                : ''}
            </p>
            {visible.length ? (
              <ul className="library-list">
                {visible.map((item) => (
                  <li key={item.criteriaSetId}>
                    <WorkspaceLink
                      to={libraryCriteriaLocation(item.criteriaSetId, item.version)}
                      navigate={props.navigate}
                      className={`library-row ${item.criteriaSetId === props.requestedCriteriaId ? 'is-selected' : ''}`}
                      data-criteria-id={item.criteriaSetId}
                      aria-current={
                        item.criteriaSetId === props.requestedCriteriaId ? 'page' : undefined
                      }
                      aria-label={item.title}
                      aria-describedby={`library-matter-${item.criteriaSetId} library-counts-${item.criteriaSetId} library-version-${item.criteriaSetId}`}
                    >
                      <span>
                        <strong>{item.title}</strong>
                        <small id={`library-matter-${item.criteriaSetId}`}>
                          {item.matterTitle}
                        </small>
                        <small id={`library-counts-${item.criteriaSetId}`}>
                          {item.questionCount} {item.questionCount === 1 ? 'question' : 'questions'}{' '}
                          · {item.sourceCount} contributing{' '}
                          {item.sourceCount === 1 ? 'source' : 'sources'}
                        </small>
                      </span>
                      <span
                        className="library-row-version"
                        id={`library-version-${item.criteriaSetId}`}
                      >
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
                  {items?.length ? 'No criteria match this view' : 'Your criteria, easy to find'}
                </h2>
                <p>
                  {items?.length
                    ? 'Change your search or matter filter to find the criteria you need.'
                    : 'Create criteria in a matter’s Reviews workspace. Criteria you can access will appear here with their original matter and version history.'}
                </p>
                {items?.length ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setQuery('');
                      setMatterFilter('');
                    }}
                  >
                    Clear filters
                  </Button>
                ) : (
                  <WorkspaceLink
                    className="button secondary"
                    to={allMattersLocation}
                    navigate={props.navigate}
                  >
                    Open matters
                  </WorkspaceLink>
                )}
              </div>
            )}
            <p className="library-scope-note">
              Criteria remain in their source matter. Library discovery does not publish them for
              firm-wide reuse.
            </p>
          </section>
          {detail && selected && (
            <section className="library-inspector" aria-label="Criteria version">
              <Button variant="ghost" className="library-back" onClick={back}>
                <Icon name="arrow" />
                Back to Library
              </Button>
              <header>
                <h2 ref={detailHeading} tabIndex={-1}>
                  {selected.title}
                </h2>
                <p>{detail.matterTitle}</p>
              </header>
              <label className="library-version-picker">
                Criteria version
                <select
                  value={selected.version}
                  onChange={(event) =>
                    props.navigate(
                      libraryCriteriaLocation(detail.criteria.set.id, Number(event.target.value)),
                    )
                  }
                >
                  {detail.criteria.versions.map((version) => (
                    <option key={version.version} value={version.version}>
                      Version {version.version}
                      {version.version === detail.criteria.set.latestVersion ? ' · latest' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div className="library-version-meta">
                Viewing version {selected.version} of {detail.criteria.set.latestVersion}. Saved{' '}
                <time dateTime={selected.createdAt}>
                  {new Date(selected.createdAt).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </time>
                .
              </div>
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
                <h3>Provenance</h3>
                <p className="library-authored-text">{selected.provenance}</p>
                <p className="library-scope-note">
                  Authored provenance is a statement by its author, not verified rights or legal
                  approval.
                </p>
              </section>
              {state.snapshot?.origin && (
                <section aria-label="Library adoption origin">
                  <h3>Library origin</h3>
                  <p>
                    Adopted from firm criteria version {state.snapshot.origin.itemVersion}. Matter
                    criteria version 1 retains the exact original content.
                  </p>
                  {selected.version > 1 && (
                    <p>This later matter-local version may differ from the adopted version.</p>
                  )}
                  <WorkspaceLink
                    to={firmCriteriaLocation(
                      state.snapshot.origin.itemId,
                      state.snapshot.origin.itemVersion,
                    )}
                    navigate={props.navigate}
                  >
                    Inspect published origin
                  </WorkspaceLink>
                  <details className="library-provenance">
                    <summary>Adoption identities</summary>
                    <dl>
                      <dt>Firm version SHA-256</dt>
                      <dd>
                        <code>{state.snapshot.origin.itemSha256}</code>
                      </dd>
                      <dt>Matter version SHA-256</dt>
                      <dd>
                        <code>{state.snapshot.origin.criteriaSha256}</code>
                      </dd>
                    </dl>
                  </details>
                </section>
              )}
              <details className="library-provenance">
                <summary>Version identity and contributing sources</summary>
                <dl>
                  <dt>Criteria set</dt>
                  <dd>
                    <code>{selected.setId}</code>
                  </dd>
                  <dt>SHA-256</dt>
                  <dd>
                    <code>{selected.sha256}</code>
                  </dd>
                </dl>
                {selected.sourceDocuments.length ? (
                  <ul>
                    {selected.sourceDocuments.map((source, index) => (
                      <li key={source.documentVersionId}>
                        <WorkspaceLink
                          to={{
                            ...matterLocation(detail.matterId, 'sources'),
                            documentId: source.documentVersionId,
                          }}
                          navigate={props.navigate}
                        >
                          Open contributing source {index + 1}
                        </WorkspaceLink>
                        <code>{source.documentContentSha256}</code>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No contributing sources are declared for this criteria set.</p>
                )}
              </details>
              <WorkspaceLink
                className="button secondary"
                to={matterLocation(detail.matterId, 'reviews')}
                navigate={props.navigate}
              >
                Open source matter
              </WorkspaceLink>
            </section>
          )}
          {!props.requestedCriteriaId && Boolean(items?.length) && (
            <aside className="library-selection-hint">
              <Icon name="quote" />
              <h2>Inspect before you reuse</h2>
              <p>
                Choose criteria to read their questions, instructions and exact version history.
                Continue working with them inside their source matter.
              </p>
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
