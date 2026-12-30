import { useLayoutEffect, useRef, useState } from 'react';
import type { SourceSearchHit } from '@open-legal-workbench/contracts';
import { Button } from '../ui/Button.js';
import { SearchField } from '../ui/SearchField.js';
import { hitKey } from './model.js';
import type { SourceSearchState } from './use-source-search.js';

function PassagePreview({ hit }: { hit: SourceSearchHit }) {
  const quote = useRef<HTMLQuoteElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const [toggleFocused, setToggleFocused] = useState(false);
  const id = `search-quote-${hitKey(hit)}`;

  useLayoutEffect(() => {
    const element = quote.current;
    if (!element || expanded) return;
    const measure = () => {
      // Search remains mounted while the phone reader hides the result list.
      if (!element.getClientRects().length) return;
      setOverflowing(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, hit.quote]);

  return (
    <div className="source-search-preview">
      {(overflowing || expanded || toggleFocused) && (
        <Button
          variant="ghost"
          size="compact"
          className="source-search-preview-toggle"
          aria-expanded={expanded}
          aria-controls={id}
          onFocus={() => setToggleFocused(true)}
          onBlur={() => setToggleFocused(false)}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Collapse preview' : 'Show full preview'}
        </Button>
      )}
      <blockquote ref={quote} id={id} className={expanded ? undefined : 'is-collapsed'}>
        {hit.quote}
      </blockquote>
    </div>
  );
}

export function SourceSearch({
  search,
  open,
}: {
  search: SourceSearchState;
  open: (hit: SourceSearchHit, button: HTMLButtonElement) => void;
}) {
  const { page } = search;
  return (
    <div className="source-search">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          search.submit();
        }}
        className="source-search-form"
      >
        <h2>Search file content</h2>
        <div className="source-search-field">
          <SearchField
            id="source-content-query"
            label="Search file content"
            value={search.query}
            onChange={(event) => search.edit(event.target.value)}
            aria-invalid={Boolean(search.problem)}
            aria-describedby="source-search-help source-search-validation"
            autoComplete="off"
            spellCheck={false}
          />
          <Button type="submit" variant="primary">
            Search
          </Button>
        </div>
        <p id="source-search-help">
          DOCX and TXT in this matter. Finds passages containing every word; no phrase or operator
          syntax.
        </p>
        <p
          id="source-search-validation"
          className="source-search-validation"
          role={search.problem ? 'alert' : undefined}
        >
          {search.problem}
        </p>
      </form>
      <div className="source-search-summary" role="status" aria-live="polite">
        {search.loading ? (
          'Searching current accessible sources…'
        ) : search.changedAccess ? (
          'Access changed. Search again to check the sources you can currently read.'
        ) : search.error ? (
          'Search could not complete. Your query is kept for retry.'
        ) : search.sourceError ? (
          'Search again to check current sources and exact versions.'
        ) : page ? (
          <>
            <p>
              {page.coverage.ready} of {page.coverage.total} accessible ready sources searchable.
            </p>
            {(page.coverage.pending > 0 || page.coverage.failed > 0 || page.coverage.capped) && (
              <p className="source-search-coverage">
                Partial coverage.{' '}
                {page.coverage.pending > 0 && `${page.coverage.pending} awaiting indexing. `}
                {page.coverage.failed > 0 && `${page.coverage.failed} could not be indexed. `}
                {page.coverage.capped && 'Limited to the first 500 accessible ready sources. '}
                Search again to check for updates.
              </p>
            )}
            <p>
              {page.items.length
                ? `${page.items.length} passages on this page${page.next ? '; more available' : ''}.`
                : 'No matching passages in the searched sources.'}
            </p>
          </>
        ) : (
          'Enter words to find exact passages across this matter’s ready sources.'
        )}
      </div>
      {search.error && (
        <div className="source-search-message" role="alert">
          <p>{search.error}</p>
          <Button onClick={search.retry}>Try search again</Button>
        </div>
      )}
      {page && (
        <>
          <ul className="source-search-results" aria-label="Search results">
            {page.items.map((hit) => (
              <li
                key={hitKey(hit)}
                className={
                  search.selection && hitKey(search.selection.target) === hitKey(hit)
                    ? 'is-selected'
                    : ''
                }
              >
                <div className="source-search-hit">
                  <strong>{hit.filename}</strong>
                  <PassagePreview hit={hit} />
                  <span id={`search-identity-${hitKey(hit)}`}>
                    Extraction {hit.extractionVersionId.slice(0, 8)} · Bytes {hit.startByte}–
                    {hit.endByte}
                  </span>
                  <Button
                    variant="ghost"
                    size="compact"
                    className="source-search-open"
                    data-source-hit-key={hitKey(hit)}
                    onClick={(event) => open(hit, event.currentTarget)}
                    aria-label={`Open passage in ${hit.filename}`}
                    aria-describedby={`search-identity-${hitKey(hit)}`}
                    aria-current={
                      search.selection && hitKey(search.selection.target) === hitKey(hit)
                        ? 'true'
                        : undefined
                    }
                  >
                    Open passage
                  </Button>
                </div>
                <details className="source-search-identity">
                  <summary>Exact version details</summary>
                  <dl>
                    <dt>Source version</dt>
                    <dd>{hit.documentVersionId}</dd>
                    <dt>Original SHA-256</dt>
                    <dd>{hit.documentContentSha256}</dd>
                    <dt>Extraction version</dt>
                    <dd>{hit.extractionVersionId}</dd>
                    <dt>Text SHA-256</dt>
                    <dd>{hit.extractionTextSha256}</dd>
                    <dt>Quotation SHA-256</dt>
                    <dd>{hit.quoteSha256}</dd>
                    <dt>UTF-8 byte interval</dt>
                    <dd>
                      {hit.startByte}–{hit.endByte} (end excluded)
                    </dd>
                  </dl>
                </details>
              </li>
            ))}
          </ul>
          {(search.hasPrevious || page.next) && (
            <div className="source-search-pagination">
              <Button disabled={!search.hasPrevious || search.loading} onClick={search.first}>
                First page
              </Button>
              <Button disabled={!page.next || search.loading} onClick={search.next}>
                Next page
              </Button>
            </div>
          )}
          <p className="source-search-footnote">
            Up to 20 passages per page, ordered by source and position. Pages reflect current access
            and index coverage; search again after sources change.
          </p>
        </>
      )}
    </div>
  );
}
