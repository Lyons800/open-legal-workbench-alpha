import { useMemo, useState } from 'react';
import { api, uploadInput, type Matter } from './api.js';
import { sampleFiles, sampleNames } from './sample-files.js';
import { Icon } from './icons.js';
import { WorkspaceLink } from './WorkspaceLink.js';
import type { NavigateWorkspace } from './WorkspaceLink.js';
import { matterLocation } from './workspace-location.js';
import { Button } from './ui/Button.js';
import { PageHeader } from './ui/PageHeader.js';
import { SearchField } from './ui/SearchField.js';

export const jurisdictionNames: Record<Matter['jurisdiction'], string> = {
  'england-wales': 'England and Wales',
  scotland: 'Scotland',
  'northern-ireland': 'Northern Ireland',
  ireland: 'Republic of Ireland',
};
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

type SampleControls = {
  reference: string;
  busy: boolean;
  block: (active: boolean) => void;
  isCurrent: () => boolean;
};

function SampleMatter({
  controls,
  navigate,
}: {
  controls: SampleControls;
  navigate: NavigateWorkspace;
}) {
  const [failure, setFailure] = useState('');
  async function add() {
    if (controls.busy || !controls.isCurrent()) return;
    controls.block(true);
    let id: string | undefined;
    try {
      const inputs = await Promise.all((await sampleFiles()).map(uploadInput));
      if (!controls.isCurrent()) return;
      // The reference is unique per firm. Never append files to an existing matter on conflict.
      const { matter } = await api.createMatter({
        title: 'Harbour Studio (sample)',
        reference: controls.reference,
        jurisdiction: 'ireland',
      });
      id = matter.id;
      for (const input of inputs) {
        if (!controls.isCurrent()) return;
        await api.upload(id, input);
      }
    } catch {
      setFailure(
        id
          ? 'The sample matter was saved. Check Files to see which uploads arrived.'
          : 'Could not confirm creation. Refresh the list to check for an existing sample.',
      );
      return;
    } finally {
      controls.block(false);
    }
    navigate(matterLocation(id, 'sources'));
  }
  return (
    <div className="sample-matter">
      <h2>Explore a sample matter</h2>
      <p>
        Add two fictional files to your workspace. Search for <strong>notice</strong> in Files to
        see how Harbour Studio’s terms changed.
      </p>
      <ul>
        {sampleNames.map((name) => (
          <li key={name}>
            <Icon name="file" />
            {name}
          </li>
        ))}
      </ul>
      {failure ? (
        <p role="alert">
          {failure} <a href="/">Refresh matters</a>
        </p>
      ) : (
        <Button busy={controls.busy} onClick={() => void add()}>
          {controls.busy ? 'Adding sample…' : 'Add sample matter'}
        </Button>
      )}
    </div>
  );
}

export function MattersHome({
  matters,
  navigate,
  create,
  unavailable,
  sample,
}: {
  matters: Matter[];
  navigate: NavigateWorkspace;
  create: () => void;
  unavailable: boolean;
  sample: SampleControls | null;
}) {
  const [query, setQuery] = useState('');
  const ordered = useMemo(
    () =>
      [...matters].sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
      ),
    [matters],
  );
  const visible = ordered.filter((matter) =>
    `${matter.title} ${matter.reference} ${jurisdictionNames[matter.jurisdiction]}`
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase()),
  );
  const firstRun = sample && matters.length === 0;
  return (
    <section className="matters-home" aria-label="All matters">
      <PageHeader
        className="directory-heading"
        title="All matters"
        description={
          firstRun
            ? 'Create a matter for your own fictional files or try the sample.'
            : 'Sources, reviews and the work they belong to.'
        }
        actions={
          <Button variant="primary" disabled={sample?.busy} onClick={create}>
            <Icon name="plus" />
            Create a matter
          </Button>
        }
      />
      {unavailable && (
        <p className="error-notice" role="alert">
          This matter is unavailable in your workspace. Choose a matter you can access.
        </p>
      )}
      {!firstRun && (
        <div className="directory-toolbar">
          <SearchField
            label="Filter matters"
            className="directory-search"
            placeholder="Filter by matter, reference or jurisdiction"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <span className="muted" role="status">
            {visible.length} {visible.length === 1 ? 'matter' : 'matters'}
          </span>
        </div>
      )}
      {firstRun ? (
        <SampleMatter controls={sample} navigate={navigate} />
      ) : visible.length ? (
        <div className="matter-directory">
          <div className="matter-directory-labels" aria-hidden="true">
            <span>Matter</span>
            <span>Jurisdiction</span>
            <span>Created</span>
          </div>
          <ul>
            {visible.map((matter) => (
              <li key={matter.id}>
                <WorkspaceLink
                  className="directory-row"
                  to={matterLocation(matter.id)}
                  navigate={navigate}
                >
                  <span className="directory-identity">
                    <Icon name="folder" />
                    <span>
                      <strong title={matter.title}>{matter.title}</strong>
                      <small title={matter.reference}>{matter.reference}</small>
                    </span>
                  </span>
                  <span className="directory-jurisdiction">
                    {jurisdictionNames[matter.jurisdiction]}
                  </span>
                  <time dateTime={matter.createdAt}>{date.format(new Date(matter.createdAt))}</time>
                  <Icon name="chevron" />
                </WorkspaceLink>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="directory-empty">
          <h2>{matters.length ? 'No matching matters' : 'Your work starts with a matter'}</h2>
          <p>
            {matters.length
              ? 'Try a different name, reference or jurisdiction.'
              : 'Create a matter, add the source files and keep your review alongside the evidence.'}
          </p>
          {matters.length > 0 && (
            <Button variant="secondary" onClick={() => setQuery('')}>
              Clear filter
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
