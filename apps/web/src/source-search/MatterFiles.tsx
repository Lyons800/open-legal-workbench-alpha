import type { ReactNode } from 'react';
import type { WorkspaceContract } from '@open-legal-workbench/contracts';
import { Icon } from '../icons.js';
import { Button } from '../ui/Button.js';
import { WorkspaceLink, type NavigateWorkspace } from '../WorkspaceLink.js';
import { matterLocation } from '../workspace-location.js';
type Row = WorkspaceContract<'document-summary-v2'>;
type Committed = Extract<Row, { kind: 'committed' }>;
export function ready(row: Row): row is Committed {
  return (
    row.kind === 'committed' &&
    row.representation.state !== 'unavailable' &&
    row.representation.textState === 'text-present'
  );
}
function status(row: Row) {
  if (row.kind === 'retained-intake') return row.job.status;
  if (row.representation.state === 'unavailable') return 'Unavailable';
  if (row.representation.textState !== 'text-present') return 'No text';
  return row.representation.state === 'pdf-page-text'
    ? row.representation.pageCount === 1
      ? '1 page'
      : row.representation.pageCount + ' pages'
    : '';
}
export function format(row: Row) {
  const media =
    row.kind === 'committed' ? row.original.documentVersion.mediaType : row.original.mediaType;
  return media === 'application/pdf' ? 'PDF' : media === 'text/plain' ? 'TXT' : 'DOCX';
}
export function id(row: Row) {
  return row.kind === 'committed' ? row.original.documentVersion.id : row.original.intakeId;
}
function created(row: Row) {
  return row.kind === 'committed' ? row.original.documentVersion.createdAt : row.job.createdAt;
}
const date = new Intl.DateTimeFormat('en-IE', { day: 'numeric', month: 'short', year: 'numeric' });

export function MatterFiles({
  matter,
  navigate,
  rows,
  readable,
  overview,
  upload,
  busy,
  query,
  change,
  search,
  results,
  notices,
  canAsk,
  type,
  setType,
  sort,
  setSort,
}: {
  type: string;
  setType: (value: string) => void;
  sort: string;
  setSort: (value: string) => void;
  matter: string;
  navigate: NavigateWorkspace;
  rows: Row[];
  readable: number;
  overview: boolean;
  upload: ReactNode;
  busy: boolean;
  query: string;
  change: (value: string) => void;
  search: () => void;
  results: ReactNode;
  notices: ReactNode;
  canAsk: boolean;
}) {
  const visible = rows
    .filter(
      (r) =>
        overview ||
        ((type === 'All types' || format(r) === type) &&
          r.filename.toLowerCase().includes(query.trim().toLowerCase())),
    )
    .sort((a, b) =>
      sort === 'Name A–Z'
        ? a.filename.localeCompare(b.filename)
        : Date.parse(created(b)) - Date.parse(created(a)),
    );
  const list = overview ? visible.slice(0, 4) : visible;
  return (
    <div className="combined-body">
      <div className="file-heading">
        <h2>{overview ? 'Matter overview' : 'Files'}</h2>
        {overview ? (
          <Button variant="primary" onClick={() => navigate(matterLocation(matter, 'assistant'))}>
            <Icon name="assistant" />
            {canAsk ? 'Ask assistant' : 'Assistant'}
          </Button>
        ) : (
          upload
        )}
      </div>
      {overview ? (
        <div className="file-summary">
          <strong>
            {rows.length} {rows.length === 1 ? 'file' : 'files'}
          </strong>
          <span>{readable} searchable</span>
          {['PDF', 'DOCX', 'TXT'].map((t) => {
            const count = rows.filter((r) => format(r) === t).length;
            return count ? (
              <span key={t}>
                {count} {t}
              </span>
            ) : null;
          })}
        </div>
      ) : (
        <p className="file-meta">
          {readable} of {rows.length} files with readable text
        </p>
      )}
      {notices}
      {!overview && (
        <form
          className="combined-form"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <label>
            <Icon name="search" />
            <input
              type="search"
              aria-label="Search all files"
              maxLength={200}
              placeholder="Name or contents"
              value={query}
              disabled={busy}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={busy || !query.trim() || !readable || rows.length > 64}>
            Search
          </Button>
        </form>
      )}
      {results ?? (
        <>
          <div className="file-options">
            {overview ? (
              <>
                <h3>Recently added</h3>
                <WorkspaceLink to={matterLocation(matter, 'sources')} navigate={navigate}>
                  View all files <Icon name="chevron" />
                </WorkspaceLink>
              </>
            ) : (
              <>
                <select
                  aria-label="Filter by file type"
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                >
                  {['All types', 'PDF', 'DOCX', 'TXT'].map((label) => (
                    <option key={label}>{label}</option>
                  ))}
                </select>
                <select
                  aria-label="Sort files"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option>Newest first</option>
                  <option>Name A–Z</option>
                </select>
              </>
            )}
          </div>
          {list.length ? (
            <ul className="combined-list">
              {list.map((item) => {
                const available =
                  item.kind === 'committed' && item.representation.state !== 'unavailable';
                const content = (
                  <>
                    <span className="combined-type" data-type={format(item)}>
                      {format(item)}
                    </span>
                    <strong>{item.filename}</strong>
                    <small>{status(item)}</small>
                    <time dateTime={created(item)}>{date.format(new Date(created(item)))}</time>
                    {available && <Icon name="chevron" />}
                  </>
                );
                return (
                  <li key={id(item)}>
                    {available ? (
                      <WorkspaceLink
                        to={{ ...matterLocation(matter, 'sources'), documentId: id(item) }}
                        navigate={navigate}
                      >
                        {content}
                      </WorkspaceLink>
                    ) : (
                      <div>{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="file-empty">
              {rows.length ? (
                <p>
                  No matching filenames.{' '}
                  {query.trim() && 'Choose Search to look inside all readable files.'}
                </p>
              ) : (
                <>
                  <Icon name="folder" />
                  <h3>No files yet</h3>
                  <p>Upload PDF, DOCX or TXT files up to 5 MiB each.</p>
                  {overview && upload}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
