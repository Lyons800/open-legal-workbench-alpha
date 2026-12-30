import type { MatterAssistantResult, SourceSpan } from '@open-legal-workbench/contracts';
import { Icon } from '../icons.js';
import { Button } from '../ui/Button.js';
import type { AssistantState } from './use-assistant.js';
import { Citations } from './SourceEvidence.js';

export function SuggestedAnswer({
  result,
  state,
  show,
}: {
  result: MatterAssistantResult;
  state: AssistantState;
  show: (span: SourceSpan, trigger: HTMLButtonElement) => void;
}) {
  return (
    <section className="assistant-answer" aria-label="Suggested answer">
      <div className="assistant-answer-heading">
        <span className="assistant-answer-mark" aria-hidden="true">
          <Icon name="quote" />
        </span>
        <h3>
          {result.outcome === 'answered' ? 'Suggested answer' : 'No supported answer returned'}
        </h3>
      </div>
      {result.outcome === 'answered' && <p className="assistant-prose">{result.answer}</p>}
      <p className="assistant-prose">{result.explanation}</p>
      {result.limitations.length > 0 && (
        <>
          <h4>Limitations</h4>
          <ul>
            {result.limitations.map((value, index) => (
              <li key={index}>{value}</li>
            ))}
          </ul>
        </>
      )}
      {result.warnings.length > 0 && (
        <>
          <h4>Source warnings</h4>
          <ul>
            {result.warnings.map((value, index) => (
              <li key={index}>{value}</li>
            ))}
          </ul>
        </>
      )}
      {result.spans.length > 0 && (
        <Citations spans={result.spans} inputs={state.snapshot?.inputs ?? null} show={show} />
      )}
      <details>
        <summary>Result and processor provenance</summary>
        <dl>
          <dt>Result</dt>
          <dd>{result.id}</dd>
          <dt>Content SHA-256</dt>
          <dd>{result.contentSha256}</dd>
          <dt>Manifest SHA-256</dt>
          <dd>{result.manifestSha256}</dd>
          <dt>Model</dt>
          <dd>{result.processor.returnedModel}</dd>
        </dl>
      </details>
      {result.outcome === 'answered' && (
        <div className="assistant-actions">
          <Button
            variant="primary"
            disabled={Boolean(state.pending) || state.dirty}
            onClick={() => state.beginNote(result)}
          >
            Save as note
          </Button>
          <p className="assistant-muted">
            Inspect, edit and save deliberately. A suggestion does not update your notes.
          </p>
        </div>
      )}
    </section>
  );
}
