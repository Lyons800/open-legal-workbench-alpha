import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { SourceSpan } from '@open-legal-workbench/contracts';
import { Button } from '../ui/Button.js';
import { PageHeader } from '../ui/PageHeader.js';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '../ui/DropdownMenu.js';
import { Icon } from '../icons.js';
import { conversationLocation, retrievalLocation } from '../workspace-location.js';
import { assistantSourceLabel, assistantStateName, pendingAssistant } from './model.js';
import { ExactSource } from './ExactSource.js';
import { useAssistant } from './use-assistant.js';
import type { AssistantProps } from './use-assistant.js';
import { SourceBindings } from './SourceEvidence.js';
import { QuestionForm } from './QuestionForm.js';
import { SuggestedAnswer } from './SuggestedAnswer.js';
import { NoteForm, SavedNote } from './Notes.js';
import './assistant.css';

const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
export function AssistantWorkspace(props: AssistantProps) {
  const state = useAssistant(props),
    [sourceSelection, setSourceSelection] = useState<{
      id: string;
      span: SourceSpan | null;
    } | null>(null),
    [historyVersion, setHistoryVersion] = useState<number | null>(null),
    [historyOpen, setHistoryOpen] = useState(false),
    [historyTab, setHistoryTab] = useState<'requests' | 'notes'>('requests'),
    [actionsOpen, setActionsOpen] = useState(false);
  const historyId = useId();
  const trigger = useRef<HTMLButtonElement | null>(null),
    ledgerHeading = useRef<HTMLHeadingElement>(null),
    historyTrigger = useRef<HTMLButtonElement>(null),
    restoreLedger = useRef(false);
  const selected = Boolean(props.requestedRunId || props.requestedNoteId || state.draft);
  useLayoutEffect(() => {
    setSourceSelection(null);
    setHistoryVersion(null);
  }, [props.identityKey, props.matterId, props.requestedRunId, props.requestedNoteId]);
  useLayoutEffect(() => {
    if (state.checking || !state.snapshot || selected || !restoreLedger.current) return;
    // The hook invalidates old authorization in a layout effect. Let that commit settle
    // before focusing the replacement ledger, and preserve intent across revalidation.
    const frame = window.requestAnimationFrame(() => {
      const scope = state.scope.current;
      const heading = ledgerHeading.current;
      if (!scope?.isConnected || !heading?.isConnected || !scope.contains(heading)) return;
      heading.focus({ preventScroll: true });
      if (document.activeElement === heading) restoreLedger.current = false;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [state.checking, state.snapshot, selected]);
  useLayoutEffect(() => {
    restoreLedger.current = false;
  }, [props.identityKey, props.matterId]);
  useLayoutEffect(() => {
    if (state.checking || !state.snapshot) setActionsOpen(false);
  }, [props.identityKey, props.matterId, state.checking, state.snapshot]);
  const detail = state.snapshot?.note,
    note = detail?.versions.find(
      (value) => value.version === (historyVersion ?? detail.latestVersion),
    );
  const source = sourceSelection ? state.snapshot?.sources.get(sourceSelection.id) : null;
  const show = (span: SourceSpan, element: HTMLButtonElement) => {
    trigger.current = element;
    setHistoryOpen(false);
    setSourceSelection({ id: span.documentVersionId, span });
    void state.inspectNoteSource(span.documentVersionId, span);
  };
  const closeSource = () => {
    state.closeNoteSource();
    setSourceSelection(null);
    requestAnimationFrame(() => trigger.current?.isConnected && trigger.current.focus());
  };
  const blocked = Boolean(state.pending) || state.dirty;
  return (
    <section
      ref={state.scope}
      className={`assistant-workspace ${selected ? 'has-selection' : 'is-compose'} ${source ? 'has-source' : ''} ${historyOpen ? 'has-history' : ''}`}
      aria-label="Matter assistant"
    >
      <PageHeader
        level={2}
        title="Assistant"
        actions={
          <>
            <Button
              variant="ghost"
              aria-label="New question"
              title="New question"
              disabled={blocked || state.checking || !state.snapshot}
              onClick={() => {
                setHistoryOpen(false);
                state.newQuestion();
              }}
            >
              <Icon name="plus" />
            </Button>
            <Button
              ref={historyTrigger}
              variant="ghost"
              aria-expanded={historyOpen}
              aria-controls={historyId}
              disabled={state.checking || !state.snapshot}
              onClick={() => {
                setSourceSelection(null);
                setHistoryOpen((open) => !open);
              }}
            >
              <Icon name="menu" />
              History
            </Button>
            <DropdownMenu open={actionsOpen} onOpenChange={setActionsOpen}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" aria-label="More actions" title="More actions">
                  <Icon name="more" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={blocked || state.checking || !state.snapshot}
                  onSelect={() => props.navigate(conversationLocation(props.matterId))}
                >
                  <Icon name="quote" />
                  New conversation
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={blocked || state.checking || !state.snapshot}
                  onSelect={() => props.navigate(retrievalLocation(props.matterId))}
                >
                  <Icon name="search" />
                  Find in matter
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={blocked || state.checking || !state.snapshot}
                  onSelect={() => {
                    setHistoryOpen(false);
                    state.beginNote();
                  }}
                >
                  <Icon name="file" />
                  New note
                </DropdownMenuItem>
                <DropdownMenuItem disabled={state.busy} onSelect={state.refresh}>
                  <Icon name="retry" />
                  Refresh
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {state.notice && (
        <div className="assistant-notice" role="status">
          <p>{state.notice}</p>
        </div>
      )}
      {state.pending && (
        <div className="assistant-notice" role="status">
          <p>
            {state.busy
              ? 'Recording the exact request…'
              : 'The operation is unresolved. Retry the same request to confirm its outcome.'}
          </p>
          {!state.busy && !state.checking && state.snapshot && (
            <Button onClick={state.retry}>Retry same request</Button>
          )}
        </div>
      )}
      {state.checking ? (
        <p className="assistant-loading" role="status">
          Checking current matter and source access…
        </p>
      ) : state.error ? (
        <div className="assistant-notice" role="alert">
          <p>{state.error}</p>
          <Button onClick={state.refresh}>Refresh assistant</Button>
          {state.dirty && !state.pending && <Button onClick={state.discard}>Discard draft</Button>}
        </div>
      ) : (
        state.snapshot && (
          <div className="assistant-layout">
            {historyOpen && (
              <aside id={historyId} className="assistant-ledger" aria-label="Assistant work">
                <header className="assistant-ledger-header">
                  <div className="assistant-ledger-tabs" aria-label="History view">
                    <Button
                      variant="ghost"
                      aria-pressed={historyTab === 'requests'}
                      onClick={() => setHistoryTab('requests')}
                    >
                      Requests
                      <span className="assistant-ledger-count">{state.snapshot.runs.length}</span>
                    </Button>
                    <Button
                      variant="ghost"
                      aria-pressed={historyTab === 'notes'}
                      onClick={() => setHistoryTab('notes')}
                    >
                      Saved notes
                      <span className="assistant-ledger-count">{state.snapshot.notes.length}</span>
                    </Button>
                  </div>
                  <Button
                    variant="ghost"
                    aria-label="Close history"
                    onClick={() => {
                      setHistoryOpen(false);
                      requestAnimationFrame(() => historyTrigger.current?.focus());
                    }}
                  >
                    <Icon name="close" />
                  </Button>
                </header>
                <div hidden={historyTab !== 'requests'}>
                  <h3 tabIndex={-1} ref={ledgerHeading}>
                    Requests{' '}
                    <span className="assistant-ledger-count" aria-hidden="true">
                      {state.snapshot.runs.length}
                    </span>
                  </h3>
                  {state.snapshot.runs.length === 0 ? (
                    <p>No questions requested yet.</p>
                  ) : (
                    <ul>
                      {state.snapshot.runs.map((run) => (
                        <li key={run.id}>
                          <button
                            type="button"
                            className={`assistant-ledger-row ${props.requestedRunId === run.id ? 'is-current' : ''}`}
                            disabled={blocked}
                            onClick={() => {
                              state.selectRun(run.id);
                              setHistoryOpen(false);
                            }}
                          >
                            <strong>{run.question}</strong>
                            <span>
                              {assistantStateName(run)} · {date.format(new Date(run.createdAt))}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div hidden={historyTab !== 'notes'}>
                  <Button
                    className="assistant-history-new-note"
                    disabled={blocked}
                    onClick={() => {
                      setHistoryOpen(false);
                      state.beginNote();
                    }}
                  >
                    <Icon name="plus" />
                    New note
                  </Button>
                  <h3>
                    Saved notes{' '}
                    <span className="assistant-ledger-count" aria-hidden="true">
                      {state.snapshot.notes.length}
                    </span>
                  </h3>
                  {state.snapshot.notes.length === 0 ? (
                    <p>No saved notes yet.</p>
                  ) : (
                    <ul>
                      {state.snapshot.notes.map((saved) => (
                        <li key={saved.noteId}>
                          <button
                            type="button"
                            className={`assistant-ledger-row ${props.requestedNoteId === saved.noteId ? 'is-current' : ''}`}
                            disabled={blocked}
                            onClick={() => {
                              state.selectNote(saved.noteId);
                              setHistoryOpen(false);
                            }}
                          >
                            <strong>{saved.title}</strong>
                            <span>
                              Version {saved.version} · {date.format(new Date(saved.createdAt))}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </aside>
            )}
            <div className="assistant-work">
              {selected && (
                <Button
                  className="assistant-back"
                  variant="ghost"
                  disabled={blocked}
                  onClick={() => {
                    restoreLedger.current = true;
                    setHistoryOpen(true);
                    setHistoryTab('requests');
                    state.newQuestion();
                  }}
                >
                  <Icon name="arrow" />
                  Back to assistant
                </Button>
              )}
              {state.sourceChecking && (
                <p role="status">Checking the exact source and current access…</p>
              )}
              {state.sourceError && <p role="alert">{state.sourceError}</p>}
              {state.draft ? (
                <NoteForm state={state} />
              ) : state.snapshot.run ? (
                <>
                  <section className="assistant-request" aria-label="Request status">
                    <div className="assistant-question-message">
                      <span className="assistant-message-author">You</span>
                      <h3>{state.snapshot.run.question}</h3>
                    </div>
                    <div className="assistant-request-meta">
                      <p className="assistant-status">
                        <span
                          className={`assistant-status-dot is-${state.snapshot.run.status}`}
                          aria-hidden="true"
                        />
                        {assistantStateName(state.snapshot.run)}
                      </p>
                      {state.snapshot.run.phase === 'unknown' && (
                        <p>
                          A processor dispatch may have occurred. No automatic replacement request
                          will be sent.
                        </p>
                      )}
                      {state.snapshot.run.errorCode && (
                        <p>{state.snapshot.run.errorCode.replaceAll('_', ' ').toLowerCase()}</p>
                      )}
                      <SourceBindings
                        sources={state.snapshot.run.sources}
                        inspect={(id, element) => {
                          trigger.current = element;
                          setHistoryOpen(false);
                          setSourceSelection({ id, span: null });
                        }}
                      />
                    </div>
                    {pendingAssistant(state.snapshot.run) &&
                      state.snapshot.run.requestedBy === props.principalId && (
                        <Button
                          variant="danger"
                          disabled={Boolean(state.pending)}
                          onClick={state.cancel}
                        >
                          Cancel request
                        </Button>
                      )}
                  </section>
                  {state.snapshot.result && (
                    <SuggestedAnswer result={state.snapshot.result} state={state} show={show} />
                  )}
                  {!pendingAssistant(state.snapshot.run) && <QuestionForm state={state} compact />}
                </>
              ) : note ? (
                <>
                  <label className="field assistant-history">
                    Version history
                    <select
                      value={historyVersion ?? detail!.latestVersion}
                      disabled={Boolean(state.pending) || state.dirty}
                      onChange={(event) => setHistoryVersion(Number(event.target.value))}
                    >
                      {[...detail!.versions]
                        .sort((a, b) => b.version - a.version)
                        .map((version) => (
                          <option key={version.version} value={version.version}>
                            Version {version.version}
                            {version.version === detail!.latestVersion ? ' · Current' : ''}
                          </option>
                        ))}
                    </select>
                  </label>
                  <SavedNote
                    note={note}
                    state={state}
                    show={show}
                    inspect={(id, element) => {
                      trigger.current = element;
                      setHistoryOpen(false);
                      setSourceSelection({ id, span: null });
                      void state.inspectNoteSource(id, null);
                    }}
                  />
                </>
              ) : (
                <QuestionForm state={state} />
              )}
            </div>
            {source && (
              <ExactSource
                source={source}
                span={sourceSelection!.span}
                close={closeSource}
                label={assistantSourceLabel(
                  {
                    documentVersionId: source.document.id,
                    documentContentSha256: source.document.contentSha256,
                    extractionVersionId: source.extraction.id,
                    extractionTextSha256: source.extraction.textSha256,
                  },
                  state.snapshot.inputs,
                )}
              />
            )}
          </div>
        )
      )}
    </section>
  );
}
