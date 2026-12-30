import { useId, useState } from 'react';
import { Button } from '../ui/Button.js';
import { Popover, PopoverTrigger, PopoverContent } from '../ui/Popover.js';
import { Icon } from '../icons.js';
import type { AssistantState } from './use-assistant.js';
import { SourceBindings } from './SourceEvidence.js';

export function QuestionForm({
  state,
  compact = false,
}: {
  state: AssistantState;
  compact?: boolean;
}) {
  const questionId = useId();
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [processorOpen, setProcessorOpen] = useState(false);
  const profile = state.preflight?.profiles.find(
    (value) => `${value.id}:${value.configurationSha256}` === state.profileKey,
  );
  const locked = Boolean(state.pending) || state.busy;
  return (
    <form
      className={`assistant-question ${compact ? 'is-followup' : ''}`}
      onSubmit={(event) => {
        event.preventDefault();
        state.start();
      }}
    >
      {!compact && (
        <div className="assistant-welcome">
          <div className="assistant-welcome-mark" aria-hidden="true">
            <Icon name="quote" />
          </div>
          <h3>How can I help with this matter?</h3>
          <p>Ask a question, inspect the sources, and keep what matters.</p>
        </div>
      )}
      <div className="assistant-composer">
        <label className="assistant-question-label" htmlFor={questionId}>
          Question
        </label>
        <textarea
          id={questionId}
          value={state.question}
          onChange={(event) => state.setQuestion(event.target.value)}
          maxLength={2000}
          rows={3}
          required
          disabled={locked}
          placeholder="Ask a question about your documents…"
        />
        <div className="assistant-composer-toolbar">
          <Popover open={documentsOpen} onOpenChange={setDocumentsOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                className="assistant-composer-control"
                aria-label="Choose documents"
                disabled={locked}
              >
                <Icon name="file" />
                Documents
                <span className="assistant-control-count">{state.selectedSources.length}</span>
                <Icon name="chevron" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              className="assistant-composer-panel"
              aria-label="Choose documents"
            >
              <fieldset disabled={locked}>
                <legend>
                  Selected documents
                  <span className="assistant-selection-count">
                    {state.selectedSources.length} / 4
                  </span>
                </legend>
                <p className="assistant-muted">Choose DOCX or TXT documents for this question.</p>
                {state.snapshot?.inputs.items.length === 0 ? (
                  <p>
                    No extracted DOCX or TXT documents are available. Add a supported file in Files
                    first.
                  </p>
                ) : (
                  state.snapshot?.inputs.items.map(({ document, input }) => (
                    <label className="assistant-document-choice" key={document.id}>
                      <input
                        type="checkbox"
                        data-document-id={input.documentVersionId}
                        checked={state.selectedSources.some(
                          (source) => source.documentVersionId === input.documentVersionId,
                        )}
                        disabled={
                          locked ||
                          (!state.selectedSources.some(
                            (source) => source.documentVersionId === input.documentVersionId,
                          ) &&
                            state.selectedSources.length >= 4)
                        }
                        onChange={(event) =>
                          state.setSelectedSources(
                            event.target.checked
                              ? [...state.selectedSources, input]
                              : state.selectedSources.filter(
                                  (source) => source.documentVersionId !== input.documentVersionId,
                                ),
                          )
                        }
                      />
                      <span>
                        <strong>{document.filename}</strong>
                        <small>
                          Document {input.documentVersionId.slice(0, 8)} · Extraction{' '}
                          {input.extractionVersionId.slice(0, 8)}
                        </small>
                      </span>
                    </label>
                  ))
                )}
              </fieldset>
              {state.selectedSources.length > 0 && (
                <SourceBindings sources={state.selectedSources} />
              )}
              <details className="assistant-question-scope">
                <summary>Question scope and limits</summary>
                <p className="assistant-muted">
                  Choose up to four documents. The complete selected extractions must total at most
                  64 KiB. Sources are never silently truncated.
                </p>
              </details>
              {state.snapshot?.inputs.hasMore && (
                <p className="assistant-muted">
                  Showing the first 100 accessible DOCX and TXT documents.
                </p>
              )}
            </PopoverContent>
          </Popover>
          {state.preflight &&
            state.preflight.executionEnabled &&
            state.preflight.profiles.length > 0 && (
              <Popover open={processorOpen} onOpenChange={setProcessorOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    className="assistant-composer-control"
                    aria-label="Choose processor"
                    disabled={locked}
                  >
                    <Icon name="tasks" />
                    {profile?.id ?? 'Processor'}
                    <Icon name="chevron" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  side="top"
                  className="assistant-composer-panel assistant-processor-panel"
                  aria-label="Choose processor"
                >
                  <label className="field">
                    Processor
                    <select
                      value={state.profileKey}
                      disabled={locked}
                      onChange={(event) => state.setProfileKey(event.target.value)}
                    >
                      <option value="">Inspect a processor</option>
                      {state.preflight.profiles.map((option) => (
                        <option
                          key={`${option.id}:${option.configurationSha256}`}
                          value={`${option.id}:${option.configurationSha256}`}
                        >
                          {option.id} · {option.model}
                        </option>
                      ))}
                    </select>
                  </label>
                  {profile && (
                    <div className="assistant-disclosure">
                      <p>
                        Operator-declared customer-controlled cloud processing. Your question and
                        complete selected source text are sent to this processor.
                      </p>
                      <dl>
                        <dt>Model</dt>
                        <dd>{profile.model}</dd>
                        <dt>Declared processing location</dt>
                        <dd>{profile.declaredProcessingLocation}</dd>
                        <dt>Data policy reference</dt>
                        <dd>{profile.dataPolicyReference}</dd>
                        <dt>Provider response storage</dt>
                        <dd>
                          Disabled in the request. This does not independently verify provider
                          retention.
                        </dd>
                      </dl>
                      {!profile.available ? (
                        <p>This processor is unavailable.</p>
                      ) : (
                        !profile.processingAllowed && (
                          <p>
                            Processing approval is required for every selected source. Reading
                            access does not authorize processing.
                          </p>
                        )
                      )}
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            )}
          <div className="assistant-composer-submit">
            <Button
              type="submit"
              variant="primary"
              busy={state.busy && state.pending?.kind === 'start'}
              disabled={
                locked ||
                !state.question.trim() ||
                !profile?.available ||
                !profile.processingAllowed ||
                !state.preflight?.executionEnabled ||
                state.preflightChecking
              }
            >
              Request answer
              <Icon name="upload" />
            </Button>
          </div>
        </div>
      </div>
      <p className="assistant-composer-hint">
        Each question is independent. Previous questions and notes are not included.
      </p>

      {state.preflightChecking && (
        <p role="status">Checking selected source access and processors…</p>
      )}
      {state.preflightError && <p role="alert">{state.preflightError}</p>}
      {state.preflight && !state.preflight.executionEnabled ? (
        <p className="assistant-availability">
          Assistance is disabled on this installation. You can still write manual notes and inspect
          saved work.
        </p>
      ) : state.preflight && state.preflight.profiles.length === 0 ? (
        <p>No processor is configured. Manual notes remain available.</p>
      ) : null}
      {profile && !profile.available && <p role="status">This processor is unavailable.</p>}
      {profile?.available && !profile.processingAllowed && (
        <p role="status">Processing approval is required for every selected source.</p>
      )}
      {profile?.available && profile.processingAllowed && (
        <p className="assistant-processing-summary">
          Your question and {state.selectedSources.length} complete{' '}
          {state.selectedSources.length === 1 ? 'extraction' : 'extractions'} will be sent to{' '}
          {profile.id}.
        </p>
      )}
      <div className="assistant-actions">
        {state.dirty && (
          <Button onClick={state.discard} disabled={locked}>
            Discard question
          </Button>
        )}
      </div>
    </form>
  );
}
