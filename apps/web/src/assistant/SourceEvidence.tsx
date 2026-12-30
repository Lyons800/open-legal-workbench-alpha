import type {
  ReviewInputDocument,
  ReviewTableInputList,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { Button } from '../ui/Button.js';
import { assistantSourceLabel } from './model.js';
import type { AssistantSourceLabel } from './model.js';

export function SourceIdentity({
  label,
  showVersion = true,
}: {
  label: AssistantSourceLabel;
  showVersion?: boolean;
}) {
  return (
    <div
      className="assistant-source-identity"
      data-document-version-id={label.documentVersionId}
      data-extraction-version-id={label.extractionVersionId}
    >
      <strong>{label.name}</strong>
      {showVersion && (
        <details className="assistant-source-version">
          <summary>Exact version</summary>
          <span>{label.versions}</span>
        </details>
      )}
    </div>
  );
}

export function SourceBindings({
  sources,
  inspect,
}: {
  sources: readonly ReviewInputDocument[];
  inspect?: (id: string, trigger: HTMLButtonElement) => void;
}) {
  return (
    <details className="assistant-bindings">
      <summary>
        {sources.length} exact source {sources.length === 1 ? 'version' : 'versions'}
      </summary>
      {sources.length === 0 ? (
        <p>No document sources are attached to this manual note.</p>
      ) : (
        <ul>
          {sources.map((source) => (
            <li key={source.documentVersionId}>
              <dl>
                <dt>Document version</dt>
                <dd>{source.documentVersionId}</dd>
                <dt>Original SHA-256</dt>
                <dd>{source.documentContentSha256}</dd>
                <dt>Extraction version</dt>
                <dd>{source.extractionVersionId}</dd>
                <dt>Text SHA-256</dt>
                <dd>{source.extractionTextSha256}</dd>
              </dl>
              {inspect && (
                <Button
                  size="compact"
                  onClick={(event) => inspect(source.documentVersionId, event.currentTarget)}
                >
                  Inspect source
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
export function Citations({
  spans,
  inputs,
  show,
}: {
  spans: readonly SourceSpan[];
  inputs: ReviewTableInputList | null;
  show: (span: SourceSpan, trigger: HTMLButtonElement) => void;
}) {
  return (
    <section className="assistant-citations" aria-label="Citations">
      <h4>Citations</h4>
      <p className="assistant-muted">
        Literal locations are verified against these extraction versions. Check whether they support
        the answer.
      </p>
      <ol>
        {spans.map((span) => (
          <li key={span.id}>
            <SourceIdentity
              label={assistantSourceLabel(
                {
                  documentVersionId: span.documentVersionId,
                  documentContentSha256: span.documentContentSha256,
                  extractionVersionId: span.extractionVersionId,
                  extractionTextSha256: span.extractionTextSha256,
                },
                inputs,
              )}
            />
            <blockquote>{span.quote}</blockquote>
            <Button size="compact" onClick={(event) => show(span, event.currentTarget)}>
              Show in source
            </Button>
          </li>
        ))}
      </ol>
    </section>
  );
}
