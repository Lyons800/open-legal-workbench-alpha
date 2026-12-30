import { useId, useLayoutEffect, useState } from 'react';
import { Button } from '../../ui/Button.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover.js';
import { Icon } from '../../icons.js';
import { ContextPreview, contextOutcome } from './ContextPreview.js';
import type { ConversationState } from './use-conversation.js';

export function ConversationComposer({ state }: { state: ConversationState }) {
  const id = useId(),
    [contextOpen, setContextOpen] = useState(false),
    [processorOpen, setProcessorOpen] = useState(false);
  useLayoutEffect(() => {
    if (state.checking) {
      setContextOpen(false);
      setProcessorOpen(false);
    }
  }, [state.checking]);
  const locked = Boolean(state.pending) || state.busy,
    plan = state.plan,
    profile = state.preflight?.profiles.find(
      (value) => `${value.id}:${value.configurationSha256}` === state.profileKey,
    ),
    continuation = state.detail?.conversation.continuation;
  const blocked = continuation && !continuation.allowed;
  const sendable = Boolean(state.currentPlan && plan?.outcome === 'ready');
  const reason =
    continuation?.reason === 'unknown'
      ? 'The last request has an unknown outcome. It will not be resent. Start a new conversation to continue.'
      : continuation?.reason === 'attempt-limit'
        ? 'This conversation has reached eight attempts. Start a new conversation to continue.'
        : continuation?.reason === 'pending'
          ? 'Your answer is being prepared. You can follow up when this request is resolved.'
          : null;
  return (
    <form
      className={`assistant-question conversation-composer ${state.detail?.turns.length ? 'is-followup' : ''}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (sendable) state.start();
        else state.preview();
      }}
    >
      {!state.detail?.turns.length && (
        <div className="assistant-welcome">
          <div className="assistant-welcome-mark" aria-hidden="true">
            <Icon name="quote" />
          </div>
          <h3>Work through this matter.</h3>
          <p>Ask, inspect the evidence, and keep the conversation going.</p>
        </div>
      )}
      <div className="assistant-composer">
        <label className="assistant-question-label" htmlFor={id}>
          {state.detail?.turns.length ? 'Follow-up question' : 'Question'}
        </label>
        <textarea
          id={id}
          data-conversation-editor="question"
          rows={3}
          maxLength={2000}
          value={state.question}
          onChange={(event) => state.setQuestion(event.target.value)}
          disabled={locked || Boolean(blocked)}
          placeholder={
            state.detail?.turns.length
              ? 'Ask a follow-up about this matter…'
              : 'Ask a question about this matter…'
          }
        />
        <div className="assistant-composer-toolbar">
          <Popover open={contextOpen} onOpenChange={setContextOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                className="assistant-composer-control"
                disabled={!plan || locked}
                aria-label="Inspect conversation context"
              >
                <Icon name="file" />
                Context
                {plan && <span className="assistant-control-count">{plan.passages.length}</span>}
                <Icon name="chevron" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              className="assistant-composer-panel conversation-context-panel"
              aria-label="Conversation context preview"
            >
              {plan && (
                <>
                  <h3>Context preview</h3>
                  <p className="conversation-preview-question">{plan.question}</p>
                  <ContextPreview plan={plan} />
                </>
              )}
            </PopoverContent>
          </Popover>
          {sendable && state.preflight && (
            <Popover open={processorOpen} onOpenChange={setProcessorOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  className="assistant-composer-control"
                  disabled={locked}
                  aria-label="Choose conversation processor"
                >
                  <Icon name="tasks" />
                  {profile?.id ?? 'Processor'}
                  <Icon name="chevron" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                className="assistant-composer-panel assistant-processor-panel"
                aria-label="Choose conversation processor"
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
                      Operator-declared customer-controlled cloud processing. The new question,
                      included earlier messages, selected exact passages and source extraction
                      warnings are sent to this processor.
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
                  </div>
                )}
              </PopoverContent>
            </Popover>
          )}
          {state.dirty && (
            <Button variant="ghost" size="compact" disabled={locked} onClick={state.discard}>
              Discard question
            </Button>
          )}
          <div className="assistant-composer-submit">
            <Button
              variant="primary"
              type="submit"
              busy={state.busy}
              disabled={
                locked ||
                Boolean(blocked) ||
                !state.question.trim() ||
                (sendable &&
                  (!profile?.available ||
                    !profile.processingAllowed ||
                    !state.preflight?.executionEnabled ||
                    state.preflightChecking))
              }
            >
              {sendable ? 'Request answer' : 'Preview context'}
              <Icon name={sendable ? 'arrow-up' : 'search'} />
            </Button>
          </div>
        </div>
      </div>
      {reason && (
        <p className="assistant-composer-hint" role="status">
          {reason}
        </p>
      )}
      {plan && !state.currentPlan && (
        <p role="status">The conversation has moved on. Preview context again before sending.</p>
      )}
      {plan && contextOutcome(plan) && <p role="status">{contextOutcome(plan)}</p>}
      {state.preflightChecking && (
        <p role="status">Checking processors against every source restriction…</p>
      )}
      {state.preflightError && <p role="alert">{state.preflightError}</p>}
      {sendable && state.preflight && !state.preflight.executionEnabled && (
        <p role="status">Assistance is disabled on this installation.</p>
      )}
      {sendable && state.preflight?.executionEnabled && !state.preflight.profiles.length && (
        <p role="status">No processor is configured.</p>
      )}
      {profile && !profile.available && <p role="status">This processor is unavailable.</p>}
      {profile?.available && !profile.processingAllowed && (
        <p role="status">Processing approval is required for every source in this conversation.</p>
      )}
      {sendable && profile?.available && profile.processingAllowed && (
        <p className="assistant-processing-summary">
          Your question,{' '}
          {plan?.history.filter((row) => row.contextDisposition === 'included').length ?? 0} earlier
          turns and {plan?.passages.length ?? 0} exact passages, with extraction warnings, will be
          sent to {profile.id}.
        </p>
      )}
      {!plan && !reason && (
        <p className="assistant-composer-hint">
          Preview the exact context before anything is sent.
        </p>
      )}
    </form>
  );
}
