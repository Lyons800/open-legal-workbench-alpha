import type { ReviewTableInputList, SourceSpan } from '@open-legal-workbench/contracts';
import { Button } from '../ui/Button.js';
import { SourceIdentity } from './SourceEvidence.js';
import { assistantSourceLabel } from './model.js';
import type { AssistantState } from './use-assistant.js';

function EvidenceIdentity({
  span,
  inputs,
}: {
  span: SourceSpan;
  inputs: ReviewTableInputList | null;
}) {
  return (
    <>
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
      <span className="assistant-evidence-range">
        Bytes {span.startByte}–{span.endByte} · end excluded
      </span>
    </>
  );
}

export function NoteEvidencePicker({
  state,
  returnToBody,
}: {
  state: AssistantState;
  returnToBody: () => void;
}) {
  const draft = state.draft;
  if (!draft || draft.base || draft.result) return null;
  const disabled = Boolean(state.pending) || state.busy || state.evidenceChecking;
  if (state.evidenceFormatError)
    return (
      <section className="assistant-evidence-picker" aria-label="Unavailable attachments">
        <p role="alert">{state.evidenceFormatError}</p>
        <p>
          Your prose is kept. Remove the attachments before saving or choosing different evidence.
        </p>
        <Button
          disabled={disabled}
          onClick={() => {
            state.detachUnavailableEvidence();
            returnToBody();
          }}
        >
          Remove attached evidence
        </Button>
      </section>
    );
  return (
    <section className="assistant-evidence-picker" aria-label="Attach saved evidence">
      <details>
        <summary>
          Attach saved evidence
          {draft.evidence.length > 0 ? ` (${draft.evidence.length} selected)` : ''}
        </summary>
        <p className="assistant-muted">
          Choose quotations you have already captured in Files. You can attach up to 16 quotations
          across four complete source versions, with up to 64 KiB of quotation text. The selection
          stays unchanged after saving.
        </p>
        <label className="field">
          Evidence source
          <select
            value={state.evidenceDocumentId}
            disabled={disabled}
            onChange={(event) => state.setEvidenceDocumentId(event.target.value)}
          >
            <option value="">Choose a source</option>
            {state.snapshot?.inputs.items.map((item) => (
              <option key={item.document.id} value={item.document.id}>
                {item.document.filename} · {item.document.id.slice(0, 8)} ·{' '}
                {item.input.extractionVersionId.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        {state.evidenceChecking && (
          <p role="status">Checking saved evidence and complete source access…</p>
        )}
        {state.evidenceError && <p role="alert">{state.evidenceError}</p>}
        {state.evidenceDocumentId &&
          !state.evidenceChecking &&
          !state.evidenceError &&
          state.evidenceChoices.length === 0 && (
            <p>
              No saved evidence is available for this exact source. Capture a passage in Files
              first.
            </p>
          )}
        <ul className="assistant-evidence-choices" aria-label="Saved evidence choices">
          {state.evidenceChoices.map((span) => (
            <li key={span.id}>
              <label className="assistant-evidence-choice">
                <input
                  type="checkbox"
                  data-evidence-id={span.id}
                  aria-label={`Attach quotation at bytes ${span.startByte}–${span.endByte}`}
                  checked={(
                    state.pendingEvidenceIds ?? draft.evidence.map((item) => item.id)
                  ).includes(span.id)}
                  disabled={
                    disabled ||
                    (draft.evidence.length >= 16 &&
                      !draft.evidence.some((item) => item.id === span.id))
                  }
                  onChange={(event) => void state.selectEvidence(span, event.target.checked)}
                />
                <span>
                  <EvidenceIdentity span={span} inputs={state.snapshot?.inputs ?? null} />
                  <blockquote>{span.quote}</blockquote>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </details>
      {draft.evidence.length > 0 && (
        <section aria-label="Selected evidence" className="assistant-selected-evidence">
          <h4>Selected evidence · {draft.evidence.length}</h4>
          <p className="assistant-muted">
            {draft.sources.length} complete source{' '}
            {draft.sources.length === 1 ? 'version' : 'versions'}, including inherited restrictions.
            These quotations remain separate from your prose.
          </p>
          <ul>
            {draft.evidence.map((span) => (
              <li key={span.id}>
                <EvidenceIdentity span={span} inputs={state.snapshot?.inputs ?? null} />
                <blockquote>{span.quote}</blockquote>
                <Button
                  size="compact"
                  disabled={disabled}
                  onClick={() => void state.selectEvidence(span, false)}
                >
                  Remove quotation
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

export function HumanSelectedEvidence({
  spans,
  inputs,
  show,
}: {
  spans: readonly SourceSpan[];
  inputs: ReviewTableInputList | null;
  show: (span: SourceSpan, trigger: HTMLButtonElement) => void;
}) {
  return (
    <section className="assistant-human-evidence" aria-label="Human-selected evidence">
      <h4>Human-selected evidence</h4>
      <p className="assistant-muted">
        Saved quotations, preserved exactly. Check whether they support your note; later prose edits
        do not change this selection.
      </p>
      <ul>
        {spans.map((span) => (
          <li key={span.id} data-evidence-id={span.id}>
            <EvidenceIdentity span={span} inputs={inputs} />
            <blockquote>{span.quote}</blockquote>
            <Button size="compact" onClick={(event) => show(span, event.currentTarget)}>
              Show in source
            </Button>
            <details>
              <summary>Saved evidence identity</summary>
              <dl>
                <dt>Evidence</dt>
                <dd>{span.id}</dd>
                <dt>Quotation SHA-256</dt>
                <dd>{span.quoteSha256}</dd>
                <dt>Captured at</dt>
                <dd>{span.createdAt}</dd>
              </dl>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
