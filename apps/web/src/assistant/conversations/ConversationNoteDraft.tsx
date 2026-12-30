import { useLayoutEffect, useRef } from 'react';
import type {
  MatterConversationResult,
  ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import { Button } from '../../ui/Button.js';
import { SourceBindings } from '../SourceEvidence.js';

export type ConversationNoteDraftValue = {
  title: string;
  body: string;
  turnId: string;
  turnNumber: number;
  result: MatterConversationResult;
  sources: ReviewInputDocument[];
  expectedRevision: number;
  expectedHeadTurnId: string;
};

export function ConversationNoteDraft({
  draft,
  locked,
  busy,
  stale,
  change,
  save,
  discard,
  inspect,
  rebind,
  focusHeading,
}: {
  draft: ConversationNoteDraftValue;
  locked: boolean;
  busy: boolean;
  stale: boolean;
  change: (value: ConversationNoteDraftValue) => void;
  save: () => void;
  discard: () => void;
  inspect: (trigger: HTMLButtonElement) => void;
  rebind: () => void;
  focusHeading: (heading: HTMLHeadingElement | null) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null),
    form = useRef<HTMLFormElement>(null),
    previousBinding = useRef(`${draft.expectedRevision}:${draft.expectedHeadTurnId}`);
  useLayoutEffect(() => {
    const key = `${draft.expectedRevision}:${draft.expectedHeadTurnId}`;
    if (previousBinding.current === key) return;
    previousBinding.current = key;
    const disclosure = form.current?.querySelector<HTMLDetailsElement>('.assistant-bindings');
    if (disclosure) {
      disclosure.open = true;
      disclosure.querySelector('summary')?.focus();
    }
  }, [draft.expectedRevision, draft.expectedHeadTurnId]);
  useLayoutEffect(() => focusHeading(heading.current), [draft.turnId, focusHeading]);
  return (
    <form
      ref={form}
      data-conversation-editor-scroll="note-form"
      className="assistant-note-form conversation-note-draft"
      aria-label="Conversation note draft"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <header>
        <h3 ref={heading} tabIndex={-1}>
          Save answer as a note
        </h3>
        <Button variant="ghost" disabled={locked} onClick={discard}>
          Cancel draft
        </Button>
      </header>
      <p className="assistant-muted">
        Saving shares your note, original question, answer and citations with matter readers who can
        access every bound source. Other messages stay private.
      </p>
      <label className="field">
        Title
        <input
          data-conversation-editor="note-title"
          value={draft.title}
          maxLength={200}
          required
          disabled={locked}
          onChange={(event) => change({ ...draft, title: event.target.value })}
        />
      </label>
      <label className="field">
        Note body
        <textarea
          data-conversation-editor="note-body"
          value={draft.body}
          rows={14}
          maxLength={12000}
          required
          disabled={locked}
          onChange={(event) => change({ ...draft, body: event.target.value })}
        />
      </label>
      <div className="conversation-note-binding">
        <span>From turn {draft.turnNumber}</span>
        <Button
          variant="ghost"
          size="compact"
          disabled={locked}
          onClick={(event) => inspect(event.currentTarget)}
        >
          Inspect original context
        </Button>
      </div>
      <SourceBindings sources={draft.sources} />
      <p className="assistant-muted">
        The original answer and citations are retained separately. They do not automatically support
        edits to your prose.
      </p>
      {stale && (
        <div role="alert" className="assistant-notice">
          <p>
            The conversation changed. Your prose is kept. Inspect its current source binding before
            saving.
          </p>
          <Button disabled={locked} onClick={rebind}>
            Inspect current binding
          </Button>
        </div>
      )}
      <div className="assistant-actions">
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={locked || stale || !draft.title.trim() || !draft.body.trim()}
        >
          Save note
        </Button>
        <Button disabled={locked} onClick={discard}>
          Discard draft
        </Button>
      </div>
    </form>
  );
}
