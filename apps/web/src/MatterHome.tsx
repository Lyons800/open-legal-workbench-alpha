import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MatterHome as Snapshot } from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from './api.js';
import { Icon } from './icons.js';
import { WorkspaceLink } from './WorkspaceLink.js';
import type { NavigateWorkspace } from './WorkspaceLink.js';
import { matterLocation } from './workspace-location.js';
import { Button } from './ui/Button.js';
import { PageHeader } from './ui/PageHeader.js';

const observed = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const jobNames = {
  queued: 'Queued',
  running: 'Extracting',
  succeeded: 'Ready',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export function MatterHome({
  matterId,
  navigate,
  accessLost,
}: {
  matterId: string;
  navigate: NavigateWorkspace;
  accessLost: () => void;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const generation = useRef(0);
  const lost = useRef(accessLost);
  lost.current = accessLost;
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState !== 'hidden') {
        ++generation.current;
        setChecking(true);
        setSnapshot(null);
        setVersion((value) => value + 1);
      }
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);
  useLayoutEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    setChecking(true);
    setSnapshot(null);
    setError(null);
    void api
      .matterHome(matterId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || current !== generation.current) return;
        if (result.matter.id !== matterId)
          throw new Error('The overview does not match this matter. Refresh to check access.');
        setSnapshot(result);
      })
      .catch((problem: unknown) => {
        if (controller.signal.aborted || current !== generation.current) return;
        setError(errorMessage(problem));
        if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) lost.current();
      })
      .finally(() => {
        if (!controller.signal.aborted && current === generation.current) setChecking(false);
      });
    return () => {
      ++generation.current;
      controller.abort();
    };
  }, [matterId, version]);
  return (
    <section className="matter-overview" aria-label="Matter overview">
      <PageHeader
        className="overview-heading"
        level={2}
        title="Overview"
        description="Pick up the work in this matter."
        actions={
          <Button
            variant="secondary"
            disabled={checking}
            onClick={() => setVersion((value) => value + 1)}
          >
            <Icon name="retry" />
            Refresh overview
          </Button>
        }
      />
      {checking ? (
        <div className="overview-loading" role="status">
          Checking current matter and source access…
        </div>
      ) : error ? (
        <div className="error-notice" role="alert">
          <p>{error}</p>
          <button className="button secondary" onClick={() => setVersion((value) => value + 1)}>
            Try again
          </button>
        </div>
      ) : (
        snapshot && (
          <>
            <div className="overview-resources">
              <section className="overview-resource" aria-label="Files">
                <header>
                  <h3>
                    Files <span className="count">{snapshot.files.total}</span>
                  </h3>
                  <WorkspaceLink to={matterLocation(matterId, 'sources')} navigate={navigate}>
                    View files
                    <Icon name="chevron" />
                  </WorkspaceLink>
                </header>
                <p>Original sources and their extracted text.</p>
                {snapshot.files.items.length ? (
                  <ul>
                    {snapshot.files.items.map((file) => (
                      <li key={file.id}>
                        <WorkspaceLink
                          aria-label={file.filename}
                          to={{ ...matterLocation(matterId, 'sources'), documentId: file.id }}
                          navigate={navigate}
                        >
                          <Icon name="file" />
                          <span>
                            <strong>{file.filename}</strong>
                            <small>
                              {file.mediaType === 'text/plain' ? 'Text source' : 'DOCX source'}
                              {file.warnings.length
                                ? ` · ${file.warnings.length} extraction ${file.warnings.length === 1 ? 'note' : 'notes'}`
                                : ''}
                            </small>
                          </span>
                          <Icon name="chevron" />
                        </WorkspaceLink>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="overview-empty">
                    <p>No readable files yet.</p>
                    <WorkspaceLink
                      className="button secondary"
                      to={matterLocation(matterId, 'sources')}
                      navigate={navigate}
                    >
                      Add a source file
                    </WorkspaceLink>
                  </div>
                )}
              </section>
              <section className="overview-resource" aria-label="Reviews">
                <header>
                  <h3>
                    Reviews <span className="count">{snapshot.reviews.total}</span>
                  </h3>
                  <WorkspaceLink to={matterLocation(matterId, 'reviews')} navigate={navigate}>
                    View reviews
                    <Icon name="chevron" />
                  </WorkspaceLink>
                </header>
                <p>Findings, criteria and source-backed decisions.</p>
                {snapshot.reviews.items.length ? (
                  <ul>
                    {snapshot.reviews.items.map((review) => (
                      <li key={review.id}>
                        <WorkspaceLink
                          aria-label={review.title}
                          to={{ ...matterLocation(matterId, 'reviews'), reviewId: review.id }}
                          navigate={navigate}
                        >
                          <Icon name="quote" />
                          <span>
                            <strong>{review.title}</strong>
                            <small>
                              {review.inputDocuments.length}{' '}
                              {review.inputDocuments.length === 1 ? 'source' : 'sources'} · Revision{' '}
                              {review.revision}
                            </small>
                          </span>
                          <Icon name="chevron" />
                        </WorkspaceLink>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="overview-empty">
                    <p>No readable reviews yet.</p>
                    <WorkspaceLink
                      className="button secondary"
                      to={matterLocation(matterId, 'reviews')}
                      navigate={navigate}
                    >
                      Start a review
                    </WorkspaceLink>
                  </div>
                )}
              </section>
            </div>
            <section className="overview-ingestions" aria-label="Source processing">
              <header>
                <div>
                  <h3>
                    Source processing <span className="count">{snapshot.ingestions.total}</span>
                  </h3>
                  <p>Your recent uploads in this matter.</p>
                </div>
                <WorkspaceLink to={matterLocation(matterId, 'sources')} navigate={navigate}>
                  Open files
                  <Icon name="chevron" />
                </WorkspaceLink>
              </header>
              {snapshot.ingestions.items.length ? (
                <ul>
                  {snapshot.ingestions.items.map((job) => (
                    <li key={job.id}>
                      <span>
                        <strong>{job.filename}</strong>
                        <small>{observed.format(new Date(job.updatedAt))}</small>
                      </span>
                      <span className={`ingestion-state is-${job.status}`}>
                        {jobNames[job.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="overview-empty">No visible upload jobs.</p>
              )}
            </section>
            <p className="overview-observed">
              Observed {observed.format(new Date(snapshot.observedAt))}. Counts include only work
              you can read; each list shows up to {snapshot.limit} recent records.
            </p>
          </>
        )
      )}
    </section>
  );
}
