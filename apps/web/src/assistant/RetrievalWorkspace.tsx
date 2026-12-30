import { useLayoutEffect, useRef, useState } from 'react';
import type { MatterRetrievalPlan, SourceSpan } from '@open-legal-workbench/contracts';
import { Button } from '../ui/Button.js';
import { PageHeader } from '../ui/PageHeader.js';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover.js';
import { Icon } from '../icons.js';
import { matterLocation } from '../workspace-location.js';
import { ExactSource } from './ExactSource.js';
import { SourceIdentity } from './SourceEvidence.js';
import { assistantStateName, pendingAssistant } from './model.js';
import { useRetrieval, type RetrievalProps } from './use-retrieval.js';
import './assistant.css';

const passageCount = (count: number) => `${count} ${count === 1 ? 'passage' : 'passages'}`;

const outcomes = {
  'no-matches':
    'No matching passages were found. Try different wording; this does not establish that a clause is absent.',
  'no-searchable-terms':
    'Add a specific legal term, defined term or clause wording to your question.',
  'too-many-terms': 'This search supports up to 16 distinct terms. Make the question more focused.',
  'unsupported-query': 'A query term exceeds the supported size. Use shorter wording.',
  'incomplete-index':
    'Some source indexes are pending or failed. Check Files, then create a new preview.',
  'scope-capped':
    'This matter exceeds the 500-source search limit. An answer cannot be requested from this preview.',
  ready: '',
};

function PassageList({ plan }: { plan: MatterRetrievalPlan }) {
  return (
    <>
      {plan.passages.map((passage) => (
        <article
          className="retrieval-passage"
          key={`${passage.documentVersionId}:${passage.startByte}`}
        >
          <strong>{passage.filename}</strong>
          <pre>{passage.quote}</pre>
          <details>
            <summary>Exact passage version</summary>
            <dl>
              <dt>Document version</dt>
              <dd>{passage.documentVersionId}</dd>
              <dt>Extraction version</dt>
              <dd>{passage.extractionVersionId}</dd>
              <dt>UTF-8 byte interval</dt>
              <dd>
                {passage.startByte}–{passage.endByte} (end excluded)
              </dd>
              <dt>Quotation SHA-256</dt>
              <dd>{passage.quoteSha256}</dd>
            </dl>
          </details>
        </article>
      ))}
    </>
  );
}

export function RetrievalWorkspace(props: RetrievalProps) {
  const state = useRetrieval(props);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [passagesOpen, setPassagesOpen] = useState(false);
  const [processorOpen, setProcessorOpen] = useState(false);
  const [selectedSpan, setSelectedSpan] = useState<SourceSpan | null>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const historyTrigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (state.checking) {
      setScopeOpen(false);
      setPassagesOpen(false);
      setProcessorOpen(false);
      setSelectedSpan(null);
    }
  }, [state.checking]);
  const plan = state.plan;
  const dependencies = plan
    ? [...plan.scope, ...(plan.cappedSentinel ? [plan.cappedSentinel] : [])]
    : [];
  const profile = state.preflight?.profiles.find(
    (value) => `${value.id}:${value.configurationSha256}` === state.profileKey,
  );
  const locked = state.busy || Boolean(state.pending);
  const blocked = locked || state.dirty;
  const source = selectedSpan ? state.sources.get(selectedSpan.documentVersionId) : null;
  const label = (span: SourceSpan) => ({
    name:
      plan?.passages.find((hit) => hit.documentVersionId === span.documentVersionId)?.filename ??
      'Exact source',
    documentVersionId: span.documentVersionId,
    extractionVersionId: span.extractionVersionId,
    versions: `Document ${span.documentVersionId} · Extraction ${span.extractionVersionId}`,
  });
  async function inspect(span: SourceSpan, trigger: HTMLButtonElement) {
    returnFocus.current = trigger;
    const inspected = await state.inspectSource(span.documentVersionId, span);
    if (inspected) {
      setHistoryOpen(false);
      setSelectedSpan(span);
    }
  }
  return (
    <section
      ref={state.scope}
      className={`assistant-workspace ${source ? 'has-source' : historyOpen ? 'has-history' : ''}`}
      aria-label="Matter retrieval assistant"
    >
      <PageHeader
        level={2}
        title="Assistant"
        actions={
          <>
            <Button
              variant="ghost"
              disabled={blocked || state.checking}
              onClick={() => props.navigate(matterLocation(props.matterId, 'assistant'))}
            >
              Choose documents
            </Button>
            <Button
              variant="ghost"
              aria-label="New retrieved question"
              title="New question"
              disabled={blocked || state.checking}
              onClick={() => state.newQuestion()}
            >
              <Icon name="plus" />
            </Button>
            <Button
              ref={historyTrigger}
              variant="ghost"
              aria-expanded={historyOpen}
              disabled={state.checking}
              onClick={() => {
                setSelectedSpan(null);
                setHistoryOpen((open) => !open);
              }}
            >
              <Icon name="menu" />
              History
            </Button>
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
          Checking current matter and source access…
        </p>
      ) : state.error ? (
        <div className="assistant-notice" role="alert">
          <p>{state.error}</p>
          <Button onClick={state.refresh}>Refresh assistant</Button>
          {state.dirty && !state.pending && <Button onClick={state.discard}>Discard draft</Button>}
        </div>
      ) : (
        <div className="assistant-layout">
          {historyOpen && (
            <aside className="assistant-ledger" aria-label="Retrieved question history">
              <header className="assistant-ledger-header">
                <h3>Retrieved questions</h3>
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
              {state.runs.length ? (
                <ul>
                  {state.runs.map(({ run, plan: summary }) => (
                    <li key={run.id}>
                      <button
                        type="button"
                        className={`assistant-ledger-row ${state.run?.id === run.id ? 'is-current' : ''}`}
                        disabled={blocked}
                        onClick={() => {
                          state.selectRun(run.id);
                          setHistoryOpen(false);
                        }}
                      >
                        <strong>{run.question}</strong>
                        <span>
                          {assistantStateName(run)} · {passageCount(summary.passageCount)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No retrieved questions yet.</p>
              )}
            </aside>
          )}
          <div className="assistant-work">
            {!state.run ? (
              <form
                className="assistant-question"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (plan?.outcome === 'ready') state.start();
                  else state.findPassages();
                }}
              >
                <div className="assistant-welcome">
                  <div className="assistant-welcome-mark" aria-hidden="true">
                    <Icon name="quote" />
                  </div>
                  <h3>Find the answer in this matter</h3>
                  <p>Find relevant passages, inspect the evidence, then ask.</p>
                </div>
                <div className="assistant-composer">
                  <label className="assistant-question-label" htmlFor="retrieved-question">
                    Question
                  </label>
                  <textarea
                    id="retrieved-question"
                    rows={3}
                    maxLength={2000}
                    required
                    value={state.question}
                    disabled={locked}
                    onChange={(event) => state.setQuestion(event.target.value)}
                    placeholder="Ask about the documents in this matter…"
                  />
                  <div className="assistant-composer-toolbar">
                    {plan ? (
                      <Popover open={passagesOpen} onOpenChange={setPassagesOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            variant="ghost"
                            aria-label="Inspect retrieved passages"
                            className="assistant-composer-control"
                          >
                            <Icon name="file" />
                            {passageCount(plan.passages.length)}
                            <Icon name="chevron" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent
                          side="top"
                          className="assistant-composer-panel"
                          aria-label="Retrieved passages"
                        >
                          <h4>Evidence preview</h4>
                          <p className="assistant-muted">
                            {plan.coverage.ready} of {plan.coverage.total}
                            {plan.coverage.capped ? '+' : ''} accessible extraction versions
                            indexed. {plan.selectedBytes.toLocaleString('en-GB')} UTF-8 bytes
                            selected.
                          </p>
                          <PassageList plan={plan} />
                          {plan.outcome !== 'ready' && <p>{outcomes[plan.outcome]}</p>}
                        </PopoverContent>
                      </Popover>
                    ) : (
                      <span className="assistant-composer-control assistant-muted">
                        <Icon name="search" />
                        Matter passages
                      </span>
                    )}
                    {state.preflight && state.preflight.profiles.length > 0 && (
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
                              onChange={(event) => state.setProfileKey(event.target.value)}
                              disabled={locked}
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
                                Operator-declared customer-controlled cloud processing. Only your
                                question and these selected passages are sent; other considered
                                sources remain access dependencies.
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
                                  Disabled in the request. This does not independently verify
                                  provider retention.
                                </dd>
                              </dl>
                            </div>
                          )}
                        </PopoverContent>
                      </Popover>
                    )}
                    <div className="assistant-composer-submit">
                      <Button
                        type="submit"
                        variant="primary"
                        busy={state.busy}
                        disabled={
                          locked ||
                          !state.question.trim() ||
                          state.preflightChecking ||
                          (plan?.outcome === 'ready' &&
                            (plan.requestedBy !== props.principalId ||
                              !profile?.available ||
                              !profile.processingAllowed ||
                              !state.preflight?.executionEnabled))
                        }
                      >
                        {plan?.outcome === 'ready' ? 'Request answer' : 'Find passages'}
                        <Icon name="arrow-up" />
                      </Button>
                    </div>
                  </div>
                </div>
                <p className="assistant-composer-hint">
                  Each question is independent. A search miss does not establish that a clause is
                  absent.
                </p>
                {state.preflightChecking && (
                  <p role="status">Checking passage access and processors…</p>
                )}
                {state.preflightError && <p role="alert">{state.preflightError}</p>}
                {plan && plan.requestedBy !== props.principalId && (
                  <p role="status">
                    This preview belongs to another requester.{' '}
                    <Button variant="ghost" disabled={locked} onClick={state.findPassages}>
                      Create your own preview
                    </Button>
                  </p>
                )}
                {plan && (
                  <p className="assistant-muted">
                    {plan.outcome === 'ready'
                      ? `${passageCount(plan.passages.length)} from ${plan.scope.length} considered extraction versions. Inspect the evidence before requesting an answer.`
                      : outcomes[plan.outcome]}
                  </p>
                )}
                {profile && (!profile.available || !profile.processingAllowed) && (
                  <p role="status">
                    {profile.available
                      ? 'Processing approval is required for every considered source.'
                      : 'This processor is unavailable.'}
                  </p>
                )}
                {state.preflight && !state.preflight.executionEnabled && (
                  <p className="assistant-availability">
                    Assistance is disabled on this installation. Evidence previews remain available.
                  </p>
                )}
                {state.dirty && !state.pending && (
                  <div className="assistant-actions">
                    <Button onClick={state.discard}>Discard question</Button>
                  </div>
                )}
              </form>
            ) : (
              <>
                <div className="assistant-question-message">
                  <span>You</span>
                  <h3>{state.run.question}</h3>
                </div>
                <p className="assistant-muted" role="status">
                  {assistantStateName(state.run)}
                </p>
                {state.run.errorCode && (
                  <p>{state.run.errorCode.replaceAll('_', ' ').toLowerCase()}</p>
                )}
                {state.run.phase === 'unknown' && (
                  <p>
                    The processor may have received this request. It will not be sent again
                    automatically.
                  </p>
                )}
                {pendingAssistant(state.run) && (
                  <Button
                    disabled={locked || state.run.requestedBy !== props.principalId}
                    onClick={state.cancel}
                  >
                    Cancel request
                  </Button>
                )}
                {state.result && (
                  <section className="assistant-answer" aria-label="Suggested answer">
                    <div className="assistant-answer-heading">
                      <span className="assistant-answer-mark" aria-hidden="true">
                        <Icon name="quote" />
                      </span>
                      <h3>
                        {state.result.outcome === 'answered'
                          ? 'Suggested answer'
                          : 'No supported answer returned'}
                      </h3>
                    </div>
                    {state.result.outcome === 'answered' && (
                      <p className="assistant-prose">{state.result.answer}</p>
                    )}
                    <p className="assistant-prose">{state.result.explanation}</p>
                    {state.result.limitations.length > 0 && (
                      <>
                        <h4>Limitations</h4>
                        <ul>
                          {state.result.limitations.map((value, index) => (
                            <li key={index}>{value}</li>
                          ))}
                        </ul>
                      </>
                    )}
                    {state.result.warnings.length > 0 && (
                      <>
                        <h4>Source warnings</h4>
                        <ul>
                          {state.result.warnings.map((value, index) => (
                            <li key={index}>{value}</li>
                          ))}
                        </ul>
                      </>
                    )}
                    {state.result.spans.length > 0 && (
                      <section className="assistant-citations" aria-label="Citations">
                        <h4>Citations</h4>
                        <p className="assistant-muted">
                          Literal locations are verified. Check whether they support the answer.
                        </p>
                        <ol>
                          {state.result.spans.map((span) => (
                            <li key={span.id}>
                              <SourceIdentity label={label(span)} />
                              <blockquote>{span.quote}</blockquote>
                              <Button
                                disabled={state.sourceChecking}
                                onClick={(event) => {
                                  void inspect(span, event.currentTarget);
                                }}
                              >
                                Show in source
                              </Button>
                            </li>
                          ))}
                        </ol>
                      </section>
                    )}
                    <p className="assistant-muted">
                      Context is limited to the retrieved passages. Saving retrieved answers as
                      notes is not available yet.
                    </p>
                    <details>
                      <summary>Result and processor provenance</summary>
                      <dl>
                        <dt>Result</dt>
                        <dd>{state.result.id}</dd>
                        <dt>Content SHA-256</dt>
                        <dd>{state.result.contentSha256}</dd>
                        <dt>Manifest SHA-256</dt>
                        <dd>{state.result.manifestSha256}</dd>
                        <dt>Model</dt>
                        <dd>{state.result.processor.returnedModel}</dd>
                      </dl>
                    </details>
                  </section>
                )}
              </>
            )}
            {plan && (
              <details className="retrieval-plan-details">
                <summary>Search scope and provenance</summary>
                <p className="assistant-muted">
                  Frozen preview. Documents added later are not included. Only selected passages are
                  model context; every considered source remains an access dependency.
                </p>
                <dl>
                  <dt>Search profile</dt>
                  <dd>{plan.profile}</dd>
                  <dt>Search terms</dt>
                  <dd>{plan.terms.join(', ') || 'None'}</dd>
                  <dt>Coverage</dt>
                  <dd>
                    {plan.coverage.ready} ready, {plan.coverage.pending} pending,{' '}
                    {plan.coverage.failed} failed{plan.coverage.capped ? '; scope capped' : ''}
                  </dd>
                  <dt>Preview</dt>
                  <dd>{plan.id}</dd>
                  <dt>Preview SHA-256</dt>
                  <dd>{plan.planSha256}</dd>
                </dl>
                {state.run && (
                  <details>
                    <summary>Selected passages</summary>
                    <PassageList plan={plan} />
                  </details>
                )}
                <details onToggle={(event) => setScopeOpen(event.currentTarget.open)}>
                  <summary>
                    {plan.scope.length} exact source versions
                    {plan.cappedSentinel ? ' + limit sentinel' : ''}
                  </summary>
                  {scopeOpen && (
                    <ul>
                      {dependencies.map((ref) => (
                        <li key={ref.documentVersionId}>
                          <dl>
                            <dt>Document version</dt>
                            <dd>{ref.documentVersionId}</dd>
                            <dt>Original SHA-256</dt>
                            <dd>{ref.documentContentSha256}</dd>
                            <dt>Extraction version</dt>
                            <dd>{ref.extractionVersionId}</dd>
                            <dt>Text SHA-256</dt>
                            <dd>{ref.extractionTextSha256}</dd>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </details>
            )}
            {state.sourceError && <p role="alert">{state.sourceError}</p>}
          </div>
          {source && selectedSpan && (
            <ExactSource
              source={source}
              span={selectedSpan}
              label={label(selectedSpan)}
              close={() => {
                setSelectedSpan(null);
                requestAnimationFrame(
                  () => returnFocus.current?.isConnected && returnFocus.current.focus(),
                );
              }}
            />
          )}
        </div>
      )}
    </section>
  );
}
