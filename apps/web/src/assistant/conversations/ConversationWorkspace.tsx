import { useLayoutEffect, useRef, useState } from 'react';
import type { SourceSpan } from '@open-legal-workbench/contracts';
import { Button } from '../../ui/Button.js';
import { PageHeader } from '../../ui/PageHeader.js';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '../../ui/DropdownMenu.js';
import { ConversationNoteDraft } from './ConversationNoteDraft.js';
import { ConversationCitation } from './ConversationCitation.js';
import { Icon } from '../../icons.js';
import { matterLocation } from '../../workspace-location.js';
import { ExactSource } from '../ExactSource.js';
import { assistantStateName } from '../model.js';
import { conversationPassages } from './model.js';
import { ConversationComposer } from './ConversationComposer.js';
import { ContextPreview } from './ContextPreview.js';
import { useConversation, type ConversationProps } from './use-conversation.js';
import '../assistant.css';
import './conversations.css';

export function ConversationWorkspace(props: ConversationProps) {
  const thread = useRef<HTMLDivElement | null>(null),
    threadPosition = useRef(0),
    followTail = useRef(true),
    previousStatuses = useRef(new Map<string, string>()),
    focusedTurn = useRef<string | null>(null);
  const state = useConversation({
    ...props,
    beforeConceal() {
      if (thread.current && thread.current.clientHeight > 0) {
        threadPosition.current = thread.current.scrollTop;
        followTail.current =
          thread.current.scrollHeight - thread.current.clientHeight - thread.current.scrollTop <=
          32;
      }
    },
  });
  const [historyOpen, setHistoryOpen] = useState(false),
    [actionsOpen, setActionsOpen] = useState(false),
    historyTrigger = useRef<HTMLButtonElement>(null),
    returnFocus = useRef<HTMLButtonElement | null>(null),
    returnScroll = useRef<number | null>(null),
    noteTrigger = useRef<string | null>(null);
  const locked = Boolean(state.pending) || state.busy,
    blocked = locked || state.dirty;
  useLayoutEffect(() => {
    if (state.checking) {
      setHistoryOpen(false);
      setActionsOpen(false);
    }
  }, [state.checking]);
  useLayoutEffect(() => {
    threadPosition.current = 0;
    followTail.current = true;
    previousStatuses.current = new Map();
    focusedTurn.current = null;
    noteTrigger.current = null;
  }, [props.identityKey, props.principalId, props.matterId, props.requestedConversationId]);
  useLayoutEffect(() => {
    if (state.checking || !state.detail || !thread.current) return;
    const selected = state.detail.turns.find((row) => row.turn.id === props.requestedTurnId);
    const newSelection = Boolean(selected && focusedTurn.current !== selected.turn.id);
    const completed =
      selected?.run.status === 'completed' &&
      previousStatuses.current.has(selected.turn.id) &&
      previousStatuses.current.get(selected.turn.id) !== 'completed';
    const head = selected?.turn.id === state.detail.conversation.headTurnId;
    if (newSelection && selected) {
      const element = state.scope.current?.querySelector<HTMLElement>(
        `[data-conversation-turn="${selected.turn.id}"]`,
      );
      element?.focus({ preventScroll: true });
      if (head) {
        thread.current.scrollTop = thread.current.scrollHeight;
        followTail.current = true;
      } else {
        element?.scrollIntoView({ block: 'nearest' });
        followTail.current = false;
      }
      focusedTurn.current = selected.turn.id;
    } else if (completed && head && followTail.current)
      thread.current.scrollTop = thread.current.scrollHeight;
    else thread.current.scrollTop = threadPosition.current;
    threadPosition.current = thread.current.scrollTop;
    previousStatuses.current = new Map(
      state.detail.turns.map((row) => [row.turn.id, row.run.status]),
    );
  }, [state.checking, state.detail, props.requestedTurnId, state.noteDraft]);
  const hasThread = Boolean(state.detail?.turns.length);
  useLayoutEffect(() => {
    const element = thread.current;
    if (state.checking || !hasThread || !element) return;
    let width = element.clientWidth,
      height = element.clientHeight;
    const observer = new ResizeObserver(() => {
      if (!element.clientHeight) return;
      const changed = width !== element.clientWidth || height !== element.clientHeight;
      width = element.clientWidth;
      height = element.clientHeight;
      // Initial observation must not reinterpret an authority-refresh restoration as growth.
      if (changed && followTail.current) {
        element.scrollTop = element.scrollHeight;
        threadPosition.current = element.scrollTop;
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [state.checking, hasThread]);
  function closeInspector() {
    state.closeInspection();
    requestAnimationFrame(() => {
      const trigger = returnFocus.current;
      if (!trigger?.isConnected || !state.scope.current?.contains(trigger)) return;
      const thread = state.scope.current.querySelector<HTMLElement>('.conversation-thread');
      if (thread && returnScroll.current !== null) {
        thread.scrollTop = returnScroll.current;
        threadPosition.current = thread.scrollTop;
      }
      trigger.focus({ preventScroll: true });
    });
  }
  function discardNote() {
    const turnId = state.noteDraft?.turnId;
    if (!turnId || state.checking || state.pending || state.busy) return;
    state.closeInspection();
    state.discard();
    requestAnimationFrame(() => {
      const scope = state.scope.current;
      if (noteTrigger.current !== turnId || !scope?.isConnected || scope.hidden) return;
      const trigger = scope.querySelector<HTMLButtonElement>(
        `[data-conversation-turn="${turnId}"] [data-save-conversation-note]`,
      );
      if (trigger && !trigger.disabled) trigger.focus({ preventScroll: true });
    });
  }
  function showSource(turnId: string, span: SourceSpan, trigger: HTMLButtonElement) {
    returnFocus.current = trigger;
    returnScroll.current =
      state.scope.current?.querySelector<HTMLElement>('.conversation-thread')?.scrollTop ?? null;
    setHistoryOpen(false);
    void state.inspectSource(turnId, span);
  }
  useLayoutEffect(() => {
    if (state.inspectedContext)
      state.scope.current
        ?.querySelector<HTMLElement>('[aria-label="Saved turn context"] h3')
        ?.focus();
  }, [state.inspectedContext]);
  const source = state.source,
    context = state.inspectedContext,
    detail = state.detail;
  const contextRow =
    context &&
    detail?.turns.find(
      (row) => row.turn.planId === context.id && row.turn.planSha256 === context.planSha256,
    );
  const sourcePassage =
    source && detail
      ? conversationPassages(detail.turns).find(
          (passage) => passage.documentVersionId === source.span.documentVersionId,
        )
      : null;
  return (
    <section
      ref={state.scope}
      className={`assistant-workspace conversation-workspace ${source || context ? 'has-source' : historyOpen ? 'has-history' : ''}`}
      aria-label="Matter conversation"
    >
      <PageHeader
        level={2}
        title="Conversation"
        meta={<span className="conversation-private">Private</span>}
        actions={
          <>
            <Button
              variant="ghost"
              aria-label="New conversation"
              title="New conversation"
              disabled={blocked || state.checking}
              onClick={() => state.newConversation()}
            >
              <Icon name="plus" />
            </Button>
            <Button
              ref={historyTrigger}
              variant="ghost"
              aria-expanded={historyOpen}
              disabled={state.checking}
              onClick={() => {
                state.closeInspection();
                setHistoryOpen((open) => !open);
              }}
            >
              <Icon name="menu" />
              History
            </Button>
            <DropdownMenu open={actionsOpen} onOpenChange={setActionsOpen}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" aria-label="More conversation actions" title="More actions">
                  <Icon name="more" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={blocked || state.checking}
                  onSelect={() => props.navigate(matterLocation(props.matterId, 'assistant'))}
                >
                  <Icon name="quote" />
                  Single question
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
        <p className="assistant-notice" role="status">
          {state.notice}
        </p>
      )}
      {state.pending && (
        <div className="assistant-notice" role="status">
          <p>
            {state.busy
              ? 'Recording the exact request…'
              : 'The operation is unresolved. Retry the same request to confirm its outcome.'}
          </p>
          {!state.busy && !state.checking && !state.error && (
            <Button onClick={state.retry}>Retry same request</Button>
          )}
        </div>
      )}
      {state.checking ? (
        <p className="assistant-loading" role="status">
          Checking the whole conversation and current source access…
        </p>
      ) : state.error ? (
        <div className="assistant-notice" role="alert">
          <p>{state.error}</p>
          <Button onClick={state.refresh}>Refresh conversation</Button>
          {state.dirty && !state.pending && <Button onClick={state.discard}>Discard draft</Button>}
        </div>
      ) : (
        <div className="assistant-layout">
          {historyOpen && (
            <aside className="assistant-ledger" aria-label="Conversation history">
              <header className="assistant-ledger-header">
                <h3>Conversations</h3>
                <Button
                  variant="ghost"
                  aria-label="Close conversation history"
                  onClick={() => {
                    setHistoryOpen(false);
                    requestAnimationFrame(() => historyTrigger.current?.focus());
                  }}
                >
                  <Icon name="close" />
                </Button>
              </header>
              {state.history.length ? (
                <ul>
                  {state.history.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        className={`assistant-ledger-row ${detail?.conversation.id === row.id ? 'is-current' : ''}`}
                        disabled={blocked}
                        onClick={() => {
                          state.selectConversation(row.id);
                          setHistoryOpen(false);
                        }}
                      >
                        <strong>{row.firstQuestion ?? row.title}</strong>
                        <span>
                          {row.revision} {row.revision === 1 ? 'turn' : 'turns'} ·{' '}
                          {new Intl.DateTimeFormat('en-GB', {
                            day: 'numeric',
                            month: 'short',
                          }).format(new Date(row.updatedAt))}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No conversations yet.</p>
              )}
            </aside>
          )}
          <div className="assistant-work conversation-work">
            {state.noteDraft ? (
              <ConversationNoteDraft
                draft={state.noteDraft}
                focusHeading={state.focusNoteHeading}
                locked={locked}
                busy={state.busy}
                stale={state.noteDraftStale}
                change={(value) => state.setNoteDraft(value)}
                save={state.saveNote}
                discard={discardNote}
                rebind={state.rebindNote}
                inspect={(trigger) => {
                  returnFocus.current = trigger;
                  void state.inspectContext(state.noteDraft!.turnId);
                }}
              />
            ) : (
              detail &&
              detail.turns.length > 0 && (
                <div
                  ref={thread}
                  className="conversation-thread"
                  aria-label="Conversation turns"
                  onScroll={(event) => {
                    if (event.currentTarget.clientHeight > 0) {
                      threadPosition.current = event.currentTarget.scrollTop;
                      // A reader within one compact row of the end is following the live tail.
                      followTail.current =
                        event.currentTarget.scrollHeight -
                          event.currentTarget.clientHeight -
                          event.currentTarget.scrollTop <=
                        32;
                    }
                  }}
                >
                  {detail.turns.map((row, index) => {
                    const passages = conversationPassages(
                        detail.turns.slice(0, index),
                        row.retrieval,
                      ),
                      result = row.result;
                    return (
                      <article
                        className="conversation-turn"
                        key={row.turn.id}
                        data-conversation-turn={row.turn.id}
                        tabIndex={-1}
                        aria-label={`Turn ${row.turn.number}`}
                      >
                        <div className="conversation-question">
                          <h3>{row.run.question}</h3>
                        </div>
                        <div className="conversation-answer">
                          <div className="conversation-turn-meta">
                            <span>Assistant · {assistantStateName(row.run)}</span>
                            <Button
                              variant="ghost"
                              size="compact"
                              disabled={locked}
                              onClick={(event) => {
                                returnFocus.current = event.currentTarget;
                                returnScroll.current =
                                  state.scope.current?.querySelector<HTMLElement>(
                                    '.conversation-thread',
                                  )?.scrollTop ?? null;
                                setHistoryOpen(false);
                                void state.inspectContext(row.turn.id);
                              }}
                            >
                              Inspect context
                            </Button>
                          </div>
                          {result ? (
                            <>
                              <p className="conversation-answer-text">
                                {result.answer ?? result.explanation}
                              </p>
                              {result.answer && result.explanation && (
                                <details>
                                  <summary>Explanation</summary>
                                  <p>{result.explanation}</p>
                                </details>
                              )}
                              {result.outcome === 'unassessed' && (
                                <p className="assistant-muted">
                                  No assessed answer · {result.reason}
                                </p>
                              )}
                              {result.limitations.length > 0 && (
                                <details>
                                  <summary>Limitations · {result.limitations.length}</summary>
                                  <ul>
                                    {result.limitations.map((limitation, i) => (
                                      <li key={i}>{limitation}</li>
                                    ))}
                                  </ul>
                                </details>
                              )}
                              {result.warnings.length > 0 && (
                                <details>
                                  <summary>Source warnings · {result.warnings.length}</summary>
                                  <ul>
                                    {result.warnings.map((warning, i) => (
                                      <li key={i}>{warning}</li>
                                    ))}
                                  </ul>
                                </details>
                              )}
                              {result.spans.length > 0 && (
                                <section
                                  className="conversation-citations"
                                  aria-label={`Turn ${row.turn.number} citations`}
                                >
                                  <h4>Sources · {result.spans.length}</h4>
                                  {result.spans.map((span) => (
                                    <ConversationCitation
                                      key={span.id}
                                      span={span}
                                      filename={
                                        passages.find(
                                          (passage) =>
                                            passage.documentVersionId === span.documentVersionId,
                                        )?.filename ?? 'Exact source'
                                      }
                                      show={(trigger) => showSource(row.turn.id, span, trigger)}
                                    />
                                  ))}
                                </section>
                              )}
                              {result.outcome === 'answered' && row.run.status === 'completed' && (
                                <div className="conversation-turn-actions">
                                  <Button
                                    variant="ghost"
                                    size="compact"
                                    disabled={blocked}
                                    data-save-conversation-note=""
                                    onClick={() => {
                                      noteTrigger.current = row.turn.id;
                                      if (thread.current)
                                        threadPosition.current = thread.current.scrollTop;
                                      setHistoryOpen(false);
                                      state.beginNote(row.turn.id);
                                    }}
                                  >
                                    <Icon name="file" />
                                    Save as note
                                  </Button>
                                </div>
                              )}
                            </>
                          ) : row.run.phase === 'unknown' ? (
                            <p role="status">
                              The processor outcome is unknown. This request will not be resent
                              automatically.
                            </p>
                          ) : ['queued', 'running'].includes(row.run.status) ? (
                            <div role="status">
                              <p>Preparing your answer from the inspected context…</p>
                              <Button disabled={locked} onClick={() => state.cancel(row.turn.id)}>
                                Cancel request
                              </Button>
                            </div>
                          ) : (
                            <p>
                              This request was {row.run.status}. It is excluded from follow-up
                              messages and evidence; its source restrictions still apply.
                            </p>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )
            )}
            {(state.sourceChecking || state.contextChecking) && (
              <p role="status">Checking exact context and current access…</p>
            )}
            {(state.sourceError || state.contextError) && (
              <p role="alert">{state.sourceError ?? state.contextError}</p>
            )}
            {!state.noteDraft && <ConversationComposer state={state} />}
          </div>
          {source && (
            <ExactSource
              source={source.value}
              span={source.span}
              close={closeInspector}
              label={{
                name: sourcePassage?.filename ?? 'Exact source',
                documentVersionId: source.span.documentVersionId,
                extractionVersionId: source.span.extractionVersionId,
                versions: `Document ${source.span.documentVersionId} · Extraction ${source.span.extractionVersionId}`,
              }}
            />
          )}
          {context && (
            <aside className="assistant-source" aria-label="Saved turn context">
              <header>
                <h3 tabIndex={-1}>Turn {context.expectedRevision + 1} context</h3>
                <Button variant="ghost" onClick={closeInspector}>
                  Back to work
                </Button>
              </header>
              <p className="conversation-preview-question">{context.question}</p>
              <ContextPreview plan={context} />
              {contextRow?.result && (
                <details className="conversation-provenance">
                  <summary>Result and processor provenance</summary>
                  <dl>
                    <dt>Run</dt>
                    <dd>{contextRow.run.id}</dd>
                    <dt>Result</dt>
                    <dd>{contextRow.result.id}</dd>
                    <dt>Processor profile</dt>
                    <dd>{contextRow.result.processor.profileId}</dd>
                    <dt>Configuration SHA-256</dt>
                    <dd>{contextRow.result.processor.configurationSha256}</dd>
                    <dt>Requested model</dt>
                    <dd>{contextRow.result.processor.requestedModel}</dd>
                    <dt>Returned model</dt>
                    <dd>{contextRow.result.processor.returnedModel}</dd>
                    <dt>Result SHA-256</dt>
                    <dd>{contextRow.result.contentSha256}</dd>
                    <dt>Manifest SHA-256</dt>
                    <dd>{contextRow.result.manifestSha256}</dd>
                    <dt>Context SHA-256</dt>
                    <dd>{contextRow.result.contextSha256}</dd>
                  </dl>
                </details>
              )}
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
