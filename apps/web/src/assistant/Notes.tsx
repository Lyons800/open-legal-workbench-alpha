import type { MatterNoteVersionV3, SourceSpan } from '@open-legal-workbench/contracts';
import { useRef } from 'react';
import { Button } from '../ui/Button.js';
import type { AssistantState } from './use-assistant.js';
import { NoteEvidencePicker, HumanSelectedEvidence } from './NoteEvidence.js';
import { noteEvidence } from './model.js';
import { Citations, SourceBindings } from './SourceEvidence.js';
const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function NoteForm({ state }: { state: AssistantState }) {
  const body = useRef<HTMLTextAreaElement>(null);
  const draft = state.draft;
  if (!draft) return null;
  const disabled = Boolean(state.pending) || state.busy;
  return (
    <form
      className="assistant-note-form"
      onSubmit={(event) => {
        event.preventDefault();
        state.save();
      }}
    >
      <h3>{draft.base ? 'Edit note' : 'New note'}</h3>
      {(draft.result || draft.base?.origin) && (
        <p className="assistant-muted">
          Your edited note is human-authored work. The original answer and its citations will be
          retained separately; edits are not automatically checked against them.
        </p>
      )}
      <label className="field">
        Title
        <input
          value={draft.title}
          maxLength={200}
          required
          disabled={disabled}
          onChange={(event) => state.setDraft({ ...draft, title: event.target.value })}
        />
      </label>
      <label className="field">
        Note body
        <textarea
          ref={body}
          value={draft.body}
          rows={14}
          maxLength={12000}
          required
          disabled={disabled}
          onChange={(event) => state.setDraft({ ...draft, body: event.target.value })}
        />
      </label>
      {!draft.base && !draft.result && (
        <NoteEvidencePicker state={state} returnToBody={() => body.current?.focus()} />
      )}
      {draft.base && noteEvidence(draft.base).length > 0 && (
        <p className="assistant-muted">
          The saved evidence selection stays unchanged in every revision. Create a new note to
          select different evidence.
        </p>
      )}
      {!state.evidenceFormatError && <SourceBindings sources={draft.sources} />}
      {state.conflict && (
        <p role="alert">
          A newer note version is saved. Your draft is kept. Discard this draft and inspect the
          current version before editing again.
        </p>
      )}
      <div className="assistant-actions">
        <Button
          type="submit"
          variant="primary"
          busy={state.busy}
          disabled={
            disabled ||
            state.conflict ||
            state.evidenceChecking ||
            (!draft.base && draft.evidence.length > 0 && !state.evidenceProof) ||
            !draft.title.trim() ||
            !draft.body.trim()
          }
        >
          {draft.base ? 'Save new version' : 'Save note'}
        </Button>
        <Button disabled={disabled} onClick={state.discard}>
          Discard draft
        </Button>
      </div>
    </form>
  );
}
export function SavedNote({
  note,
  state,
  show,
  inspect,
}: {
  note: MatterNoteVersionV3;
  state: AssistantState;
  show: (span: SourceSpan, trigger: HTMLButtonElement) => void;
  inspect: (id: string, trigger: HTMLButtonElement) => void;
}) {
  const detail = state.snapshot!.note!;
  return (
    <section className="assistant-saved-note" aria-label="Saved note">
      <header>
        <div>
          <h3>{note.title}</h3>
          <p className="assistant-muted">
            Version {note.version} of {detail.latestVersion} ·{' '}
            {date.format(new Date(note.createdAt))}
          </p>
        </div>
        <Button
          onClick={state.editNote}
          disabled={
            Boolean(state.pending) ||
            state.dirty ||
            detail.latestVersion >= 100 ||
            note.version !== detail.latestVersion
          }
        >
          Edit note
        </Button>
      </header>
      <p className="assistant-prose">{note.body}</p>
      {noteEvidence(note).length > 0 && (
        <HumanSelectedEvidence
          spans={noteEvidence(note)}
          inputs={state.snapshot?.inputs ?? null}
          show={show}
        />
      )}
      <SourceBindings sources={note.sources} inspect={inspect} />
      {note.origin && (
        <details className="assistant-note-origin">
          <summary>Original answer and citations</summary>
          <p className="assistant-muted">
            These citations belong to the original suggested answer. They do not establish support
            for later edits to the note.
          </p>
          <h4>Original question</h4>
          <p className="assistant-prose">{note.origin.question}</p>
          <h4>Original suggested answer</h4>
          <p className="assistant-prose">{note.origin.answer}</p>
          <Citations
            spans={note.origin.spans}
            inputs={state.snapshot?.inputs ?? null}
            show={show}
          />
          {note.schemaVersion === 3 && (
            <details className="assistant-conversation-origin">
              <summary>Conversation binding and processor</summary>
              <p className="assistant-muted">
                The note retains the complete source restrictions present when saved. Earlier
                conversation messages stay private.
              </p>
              <dl>
                <dt>Conversation</dt>
                <dd>{note.origin.conversationId}</dd>
                <dt>Turn</dt>
                <dd>
                  {note.origin.turnNumber} · {note.origin.turnId}
                </dd>
                <dt>Saved conversation revision</dt>
                <dd>{note.origin.savedRevision}</dd>
                <dt>Saved head turn</dt>
                <dd>{note.origin.savedHeadTurnId}</dd>
                <dt>Plan SHA-256</dt>
                <dd>{note.origin.planSha256}</dd>
                <dt>Manifest SHA-256</dt>
                <dd>{note.origin.manifestSha256}</dd>
                <dt>Context SHA-256</dt>
                <dd>{note.origin.contextSha256}</dd>
                <dt>Processor</dt>
                <dd>{note.origin.processor.profileId}</dd>
                <dt>Requested model</dt>
                <dd>{note.origin.processor.requestedModel}</dd>
                <dt>Returned model</dt>
                <dd>{note.origin.processor.returnedModel}</dd>
              </dl>
              {note.origin.explanation && (
                <>
                  <h4>Original explanation</h4>
                  <p>{note.origin.explanation}</p>
                </>
              )}
              {note.origin.limitations.length > 0 && (
                <>
                  <h4>Original limitations</h4>
                  <ul>
                    {note.origin.limitations.map((value, index) => (
                      <li key={index}>{value}</li>
                    ))}
                  </ul>
                </>
              )}
              {note.origin.warnings.length > 0 && (
                <>
                  <h4>Original source warnings</h4>
                  <ul>
                    {note.origin.warnings.map((value, index) => (
                      <li key={index}>{value}</li>
                    ))}
                  </ul>
                </>
              )}
              <SourceBindings sources={note.origin.contextSources} inspect={inspect} />
              {state.canOpenConversation && (
                <Button
                  onClick={() => state.openConversation()}
                  disabled={Boolean(state.pending) || state.dirty}
                >
                  Open private conversation
                </Button>
              )}
            </details>
          )}
          <dl>
            <dt>Original request</dt>
            <dd>{note.origin.runId}</dd>
            <dt>Result</dt>
            <dd>{note.origin.resultId}</dd>
            <dt>Result SHA-256</dt>
            <dd>{note.origin.resultContentSha256}</dd>
          </dl>
        </details>
      )}
      <details>
        <summary>Note version provenance</summary>
        <dl>
          <dt>Note</dt>
          <dd>{note.noteId}</dd>
          <dt>Content SHA-256</dt>
          <dd>{note.contentSha256}</dd>
          <dt>Saved by</dt>
          <dd>{note.createdBy}</dd>
        </dl>
      </details>
    </section>
  );
}
