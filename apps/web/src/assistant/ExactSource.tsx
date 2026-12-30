import { useLayoutEffect, useRef } from 'react';
import type { MatterAssistantSourceResponse, SourceSpan } from '@open-legal-workbench/contracts';
import { characterOffsets } from '../selection.js';
import { Button } from '../ui/Button.js';
import { SourceIdentity } from './SourceEvidence.js';
import type { AssistantSourceLabel } from './model.js';
import { ExtractionNotes } from '../source-reader/ExtractionNotes.js';

export function ExactSource({
  source,
  span,
  label,
  close,
}: {
  source: MatterAssistantSourceResponse;
  span: SourceSpan | null;
  label: AssistantSourceLabel;
  close: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null),
    mark = useRef<HTMLElement>(null);
  const text = source.extraction.normalizedText,
    offsets = span ? characterOffsets(text, span) : null;
  useLayoutEffect(() => {
    heading.current?.focus();
    mark.current?.scrollIntoView({ block: 'nearest' });
  }, [source.document.id, span?.id]);
  return (
    <aside className="assistant-source" aria-label="Exact source">
      <header>
        <h3 tabIndex={-1} ref={heading}>
          Exact source
        </h3>
        <Button variant="ghost" onClick={close}>
          Back to work
        </Button>
      </header>
      <SourceIdentity label={label} showVersion={false} />
      <p className="assistant-muted">
        Extracted text, preserved exactly. This view does not reproduce Word layout.
      </p>
      <details>
        <summary>Document and extraction versions</summary>
        <dl>
          <dt>Document version</dt>
          <dd>{source.document.id}</dd>
          <dt>Original SHA-256</dt>
          <dd>{source.document.contentSha256}</dd>
          <dt>Extraction version</dt>
          <dd>{source.extraction.id}</dd>
          <dt>Text SHA-256</dt>
          <dd>{source.extraction.textSha256}</dd>
          <dt>Extractor</dt>
          <dd>
            {source.extraction.extractorId} · {source.extraction.extractorVersion}
          </dd>
          {source.warnings.length > 0 && (
            <>
              <dt>Parser notes</dt>
              <dd>{source.warnings.join(', ')}</dd>
            </>
          )}
          {span && (
            <>
              <dt>UTF-8 byte interval</dt>
              <dd>
                {span.startByte}–{span.endByte} (end excluded)
              </dd>
              <dt>Quotation SHA-256</dt>
              <dd>{span.quoteSha256}</dd>
            </>
          )}
        </dl>
      </details>
      <ExtractionNotes warnings={source.warnings} />
      <div className="assistant-source-text" tabIndex={0} aria-label="Exact extracted text">
        {offsets ? (
          <>
            {text.slice(0, offsets.start)}
            <mark ref={mark}>{text.slice(offsets.start, offsets.end)}</mark>
            {text.slice(offsets.end)}
          </>
        ) : (
          text
        )}
      </div>
    </aside>
  );
}
