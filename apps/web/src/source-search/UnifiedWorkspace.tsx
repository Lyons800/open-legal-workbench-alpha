import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { OPENAI_PREVIEW, QWEN_PREVIEW } from '@open-legal-workbench/contracts/browser';
import type { DocumentDetail, WorkspaceContract } from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage, uploadInput } from '../api.js';
import { Icon } from '../icons.js';
import { Button } from '../ui/Button.js';
import { WorkspaceLink, type NavigateWorkspace } from '../WorkspaceLink.js';
import { matterLocation } from '../workspace-location.js';
import type { Passage } from '../selection.js';
import { validateHitSource } from './model.js';
import { usePdfTextImport } from './PdfTextImport.js';
import { PdfPage, pdfBase64 } from './PdfSources.js';
import { focusFromPdfFrame, isPdfFrameHandoff } from './pdf-frame-focus.js';
import { MatterFiles, format, ready, id } from './MatterFiles.js';
import { MatterComposer, CopyAnswer } from './MatterComposer.js';
import './unified.css';

const envelope = { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1' } as const;
type Row = WorkspaceContract<'document-summary-v2'>;
type Committed = Extract<Row, { kind: 'committed' }>;
type Result = WorkspaceContract<'mixed-source-search-response-v2'>;
type Hit = Result['items'][number];
type History = WorkspaceContract<'local-history-v2'>;
function checkHistory(data: History, matter: string, rows: Row[]) {
  const files = rows.filter(ready);
  const valid = (hit: Hit) =>
    files.some((f) => {
      const rep = f.representation;
      return (
        rep.state !== 'unavailable' &&
        id(f) === hit.documentVersionId &&
        f.original.documentVersion.contentSha256 === hit.documentContentSha256 &&
        f.filename === hit.filename &&
        rep.extractionVersionId === hit.extractionVersionId &&
        rep.extractionTextSha256 === hit.extractionTextSha256 &&
        (rep.state === 'pdf-page-text'
          ? hit.location.kind === 'pdf-page' && rep.pageMapSha256 === hit.location.pageMapSha256
          : hit.location.kind === 'canonical-text')
      );
    });
  if (
    data.matterId !== matter ||
    data.current?.turns.some(
      (t) =>
        t.coverage.some(
          (c) =>
            !files.some((f) => id(f) === c.documentVersionId) ||
            (c.sample && (!valid(c.sample) || c.sample.documentVersionId !== c.documentVersionId)),
        ) || t.claims.some((c) => c.text !== c.citation.quote || !valid(c.citation)),
    )
  )
    throw new Error('Files changed. Refresh to check access.');
}
type Upload = WorkspaceContract<'upload-document-input-v2'>;
type Props = {
  processor: WorkspaceContract<'local-turn-input-v2'>['processor'] | null;
  active: boolean;
  matter: string;
  mode: 'sources' | 'overview' | 'assistant';
  documentId: string | null;
  navigate: NavigateWorkspace;
  advanced: () => void;
  renderText: (
    source: DocumentDetail,
    passage: Passage | null,
    back: () => void,
    denied: () => void,
  ) => ReactNode;
};
function label(hit: Hit) {
  return (
    hit.filename + (hit.location.kind === 'pdf-page' ? ' · p. ' + hit.location.page : ' · passage')
  );
}
// An ingestion can change the inventory during a read. Restart from the
// first page so a transient conflict never mixes snapshots or repeats a write.
async function inventory(matter: string, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await readInventory(matter, signal);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      if (attempt === 4) throw new Error('Files are still updating. Refresh to try again.');
      await new Promise((resolve) => window.setTimeout(resolve, 150 * 2 ** attempt));
    }
  }
}

async function readInventory(matter: string, signal: AbortSignal) {
  const rows: Row[] = [];
  let cursor: string | null = null;
  do {
    const page = await api.mixedFiles(matter, cursor, signal);
    if (page.matterId !== matter) throw new Error('Refresh to check access.');
    rows.push(...page.documents);
    cursor = page.nextCursor;
  } while (cursor);
  if (new Set(rows.map(id)).size !== rows.length)
    throw new Error('Files changed. Refresh to try again.');
  return rows;
}

function TextReader({
  matter,
  row,
  hit,
  renderText,
  back,
  denied,
}: Pick<Props, 'matter' | 'renderText'> & {
  row: Committed;
  hit: Hit | undefined;
  back: () => void;
  denied: () => void;
}) {
  const [loaded, setLoaded] = useState<{ source: DocumentDetail; passage: Passage | null }>();
  const [failure, setFailure] = useState('');
  useLayoutEffect(() => {
    const request = new AbortController();
    void api
      .document(matter, id(row), request.signal)
      .then(async ({ document: source }) => {
        const rep = row.representation;
        if (
          rep.state !== 'canonical-text' ||
          source.matterId !== matter ||
          source.id !== id(row) ||
          source.extractionVersion.id !== rep.extractionVersionId ||
          source.extractionVersion.textSha256 !== rep.extractionTextSha256
        )
          throw new Error('Source changed. Refresh to check access.');
        const passage = hit ? await validateHitSource(source, hit, matter) : null;
        if (!request.signal.aborted) setLoaded({ source, passage });
      })
      .catch((e: unknown) => {
        if (!request.signal.aborted) {
          if (e instanceof ApiError && [401, 403, 404].includes(e.status)) denied();
          else setFailure(errorMessage(e));
        }
      });
    return () => request.abort();
  }, [matter, row, hit, denied]);
  if (loaded)
    return (
      <section style={{ height: '100%' }} aria-label="Mixed source reader">
        {renderText(loaded.source, loaded.passage, back, denied)}
      </section>
    );
  return (
    <div>
      <Button onClick={back}>Back</Button>
      <p role="status">{failure || 'Opening file…'}</p>
    </div>
  );
}

// Only a navigation hint. No questions, answers or file labels in browser storage.
// The server rechecks the entire thread even when restoring the same history entry.
function selectedChat() {
  const state: unknown = window.history.state;
  if (
    state &&
    typeof state === 'object' &&
    'mixedThread' in state &&
    typeof state.mixedThread === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(state.mixedThread)
  )
    return state.mixedThread;
  return undefined;
}
export function UnifiedWorkspace(props: Props) {
  const { matter, mode, documentId, navigate } = props;
  const assistant = mode === 'assistant',
    overview = mode === 'overview';
  const host = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>();
  const [version, setVersion] = useState(0);
  const [origin, setOrigin] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const [progress, setProgress] = useState('');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<Result>();
  const [history, setHistory] = useState<History>();
  const chosen = useRef<string | null | undefined>(assistant ? selectedChat() : undefined);
  const thread = history?.current;
  const answer = thread?.turns.at(-1);
  const cloud = props.processor === OPENAI_PREVIEW;
  const providerChanged = !!answer && (answer.processor ?? QWEN_PREVIEW) !== props.processor;
  const retryTurn = useRef<WorkspaceContract<'local-turn-input-v2'> | null>(null);
  const latestId = answer?.id;
  useLayoutEffect(() => {
    if (assistant && props.active && history) {
      window.history.replaceState(thread ? { mixedThread: thread.id } : null, '');
    }
  }, [assistant, props.active, history, thread]);
  useLayoutEffect(() => {
    if (latestId && host.current) host.current.scrollTop = host.current.scrollHeight;
  }, [latestId]);

  const [selection, setSelection] = useState<{ id: string; page: number; hit?: Hit }>();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [type, setType] = useState('All types');
  const [sort, setSort] = useState('Newest first');
  const lifetime = useRef<AbortController | null>(null);
  const task = useRef<AbortController | null>(null);
  const pending = useRef<Upload | null>(null);
  const queue = useRef<File[]>([]);
  const pdfText = usePdfTextImport();
  useLayoutEffect(() => {
    setSelection(undefined);
  }, [documentId]);
  const [retry, setRetry] = useState(false);
  const returnTo = useRef<HTMLButtonElement | null>(null);
  const resultButtons = useRef(new Map<string, HTMLButtonElement>());
  const lastScope = useRef('');
  const denied = useCallback(() => {
    task.current?.abort();
    setBusy(false);
    setAsking(false);
    setHistory(undefined);
    setQuery('');
    retryTurn.current = null;
    setResult(undefined);
    setSelection(undefined);
    setRows(undefined);
    setFailure('This source is no longer available.');
  }, []);
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const { signal } = controller;
    function refresh() {
      if (host.current) host.current.dataset.pdfAuthority = 'checking';
      controller.abort();
      task.current?.abort();
      setSelection(undefined);
      if (!assistant) {
        setQuery('');
        setResult(undefined);
      }
      setVersion((v) => v + 1);
    }
    function focus(e: FocusEvent) {
      if (!isPdfFrameHandoff(e)) refresh();
    }
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', refresh);
    setBusy(false);
    setAsking(false);
    setRows(undefined);
    setHistory(undefined);
    setProgress('');
    setFailure('');
    setRetry(!!pending.current || queue.current.length > 0);
    if (document.visibilityState !== 'hidden')
      void Promise.all([
        inventory(matter, signal),
        api.pdfViewerCapability(signal).catch(() => null),
      ])
        .then(async ([list, viewer]) => {
          const saved =
            assistant && list.length <= 64
              ? await api.mixedHistory(matter, signal, chosen.current ?? undefined)
              : undefined;
          if (signal.aborted) return;
          const scope = JSON.stringify(list);
          if (scope !== lastScope.current) {
            setHistory(undefined);
            setResult(undefined);
            setSelection(undefined);
          }
          if (saved) {
            checkHistory(saved, matter, list);
            if (chosen.current && !saved.current) {
              setQuery('');
              retryTurn.current = null;
              setFailure('That conversation is no longer available.');
              chosen.current = null;
            }
            if (chosen.current !== null) chosen.current = saved.current?.id;
            setHistory(chosen.current === null ? { ...saved, current: null } : saved);
          }
          lastScope.current = scope;
          setOrigin(viewer?.origin ?? null);
          setRows(list);
          if (host.current) delete host.current.dataset.pdfAuthority;
        })
        .catch((e: unknown) => {
          if (!signal.aborted) {
            if (host.current) delete host.current.dataset.pdfAuthority;
            setHistory(undefined);
            setResult(undefined);
            setSelection(undefined);
            setFailure(errorMessage(e));
          }
        });
    return () => {
      controller.abort();
      task.current?.abort();
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [matter, version, assistant]);
  useEffect(() => {
    if (
      !busy &&
      rows?.some(
        (r) => r.kind === 'retained-intake' && ['queued', 'running'].includes(r.job.status),
      )
    ) {
      const timer = window.setTimeout(() => setVersion((v) => v + 1), 2000);
      return () => window.clearTimeout(timer);
    }
  }, [rows, busy]);
  const files = rows?.filter(ready) ?? [];
  const selected = selection?.id ?? documentId;
  const row = rows?.find((r) => id(r) === selected);
  function close() {
    setSelection(undefined);
    if (documentId) navigate(matterLocation(matter, 'sources'));
    const trigger = returnTo.current;
    const token = trigger?.dataset.source;
    requestAnimationFrame(() => (token ? resultButtons.current.get(token) : trigger)?.focus());
  }
  function triggerProps(hit: Hit, index: number | string) {
    const token = hit.documentVersionId + ':' + hit.startByte + ':' + index;
    return {
      'data-source': token,
      ref: (element: HTMLButtonElement | null) => {
        if (element) resultButtons.current.set(token, element);
        else resultButtons.current.delete(token);
      },
    };
  }
  function open(hit: Hit, trigger: HTMLButtonElement) {
    returnTo.current = trigger;
    setSelection({
      id: hit.documentVersionId,
      page: hit.location.kind === 'pdf-page' ? hit.location.page : 1,
      hit,
    });
  }
  async function upload(batch: File[]) {
    const signal = lifetime.current?.signal;
    if (busy) return;
    if (batch.length) queue.current = batch;
    if (!signal || signal.aborted || !rows) {
      setRetry(true);
      return;
    }
    setFailure('');
    setBusy(true);
    setProgress('Preparing files…');
    setResult(undefined);
    try {
      const capability = await api.pdfCapability(signal);
      const failures: string[] = [];
      while (pending.current || queue.current.length) {
        const item = pending.current ? null : queue.current[0];
        if (signal.aborted) return;
        try {
          if (item) {
            if (item.size === 0 || item.size > 5242880 || !/[.](pdf|docx|txt)$/iu.test(item.name))
              throw new Error('Choose a non-empty PDF, DOCX or TXT up to 5 MiB.');
            const base = { ...envelope, operationId: crypto.randomUUID() };
            const pdf = /\.pdf$/iu.test(item.name);
            if (pdf && capability.pdf.available) {
              pending.current = {
                ...base,
                filename: item.name,
                contentBase64: await pdfBase64(item),
                intakeProfile: 'native-pdf-intake-v1',
                mediaType: 'application/pdf',
                configurationSha256: capability.pdf.configurationSha256,
              };
            } else {
              const source = pdf ? await pdfText.importText(item, signal) : item;
              if (!source) {
                queue.current.shift();
                continue;
              }
              pending.current = {
                ...base,
                ...(await uploadInput(source)),
                intakeProfile: 'docx-txt-intake-v1',
              };
            }
          }
          const input = pending.current;
          if (!input || signal.aborted) return;
          setProgress('Uploading ' + input.filename + '…');
          const response = await api.uploadPdf(matter, input);
          if (signal.aborted) return;
          pending.current = null;
          queue.current.shift();
          if (response.job.status === 'failed')
            failures.push(input.filename + ' could not be read.');
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof ApiError && [400, 413, 422].includes(error.status))
            pending.current = null;
          if (pending.current)
            throw new Error(
              pending.current.filename +
                ' — ' +
                errorMessage(error) +
                ' ' +
                queue.current.length +
                ' file(s) awaiting confirmation.',
            );
          queue.current.shift();
          failures.push((item?.name ?? 'File') + ' — ' + errorMessage(error));
        }
      }
      const next = await inventory(matter, signal);
      if (!signal.aborted) {
        if (assistant) setVersion((v) => v + 1);
        lastScope.current = JSON.stringify(next);
        setRows(next);
        setFailure(failures.join(' '));
        setProgress('');
      }
    } catch (error) {
      if (!signal.aborted) {
        setFailure(errorMessage(error));
        setProgress('');
      }
    } finally {
      if (!signal.aborted) {
        setRetry(!!pending.current || queue.current.length > 0);
        setBusy(false);
      }
    }
  }
  async function submit(more = false, confirmed = false) {
    if (assistant && (providerChanged || !props.processor || cloud !== confirmed)) return;
    const text = more ? result?.query : query.trim();
    if (!text || busy || !rows || !files.length || rows.length > 64 || thread?.turns.length === 8)
      return;
    const controller = new AbortController();
    task.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setFailure('');
    if (!more) {
      setResult(undefined);
    }
    try {
      if (assistant) {
        setAsking(true);
        const documents = files.map(id);
        const parentId = answer?.id ?? null;
        const prior = retryTurn.current;
        const turnId = crypto.randomUUID();
        const input =
          prior &&
          prior.processor === props.processor &&
          prior.question === text &&
          prior.parentId === parentId &&
          JSON.stringify(prior.documents) === JSON.stringify(documents)
            ? prior
            : {
                ...envelope,
                question: text,
                documents,
                ...(cloud
                  ? ({ processor: OPENAI_PREVIEW, sendToOpenAI: true } as const)
                  : ({ processor: QWEN_PREVIEW } as const)),
                threadId: thread?.id ?? turnId,
                turnId,
                parentId,
              };
        retryTurn.current = input;
        const data = await api.question(matter, input, signal);
        if (signal.aborted) return;
        checkHistory(data, matter, rows);
        if (
          data.current?.id !== input.threadId ||
          !data.current.turns.some((t) => t.id === input.turnId)
        )
          throw new Error('Refresh to check the saved answer.');
        chosen.current = input.threadId;
        setHistory(data);
        retryTurn.current = null;
        setQuery('');
      } else {
        const next = await api.searchMixedSources(
          matter,
          { ...envelope, query: text, ...(more && result?.next ? { after: result.next } : {}) },
          signal,
        );
        if (next.matterId !== matter || next.query !== text)
          throw new Error('Files changed. Try again.');
        if (!signal.aborted)
          setResult(more && result ? { ...next, items: [...result.items, ...next.items] } : next);
      }
    } catch (e) {
      if (!signal.aborted) {
        if (assistant && e instanceof ApiError && e.status === 409) {
          setHistory(undefined);
          setSelection(undefined);
          setRows(undefined);
          retryTurn.current = null;
          setFailure(
            'This conversation, its files or the provider changed. Reload before continuing.',
          );
          return;
        }
        if (e instanceof ApiError && [401, 403, 404, 409].includes(e.status)) {
          denied();
          return;
        }
        setResult(undefined);
        setFailure(errorMessage(e));
      }
    } finally {
      if (!signal.aborted) {
        setBusy(false);
        setAsking(false);
      }
    }
  }
  function reader() {
    if (!row || row.kind !== 'committed' || row.representation.state === 'unavailable')
      return (
        <>
          <Button onClick={close}>Back</Button>
          <p>This file is unavailable.</p>
        </>
      );
    const rep = row.representation,
      hit = selection?.hit;
    if (rep.state === 'canonical-text')
      return (
        <TextReader
          key={id(row) + ':' + (hit?.startByte ?? '')}
          row={row}
          matter={matter}
          hit={hit}
          renderText={props.renderText}
          back={close}
          denied={denied}
        />
      );
    const page = selection?.page ?? 1;
    return (
      <section className="pdf-sources combined-pdf">
        <PdfPage
          key={id(row) + ':' + page + ':' + (hit?.startByte ?? '')}
          matter={matter}
          target={{
            document: id(row),
            extraction: rep.extractionVersionId,
            map: rep.pageMapSha256,
            page,
            filename: row.filename,
            originalSha: row.original.documentVersion.contentSha256,
            extractionSha: rep.extractionTextSha256,
          }}
          preferText={assistant && !!hit}
          initial={hit}
          viewerOrigin={origin}
          focusFromRenderer={(destination) => {
            const frame = document.activeElement;
            if (frame instanceof HTMLIFrameElement && host.current?.contains(frame))
              focusFromPdfFrame(frame, destination);
          }}
          denied={denied}
          back={close}
          backLabel={assistant ? 'Back to answer' : result ? 'Back to results' : 'Back to files'}
          navigate={(next) => setSelection({ id: id(row), page: next })}
        />
      </section>
    );
  }
  const uploadAction = (
    <Button
      variant={assistant ? 'ghost' : 'primary'}
      disabled={!rows || busy}
      aria-label={retry ? 'Resume upload' : 'Upload files'}
      title={retry ? 'Resume upload' : 'Upload PDF, DOCX or TXT files up to 5 MiB each'}
      onClick={() => (retry ? void upload([]) : file.current?.click())}
    >
      <Icon name={assistant ? 'plus' : 'upload'} />
      {retry ? 'Resume upload' : (!assistant || !files.length) && 'Upload files'}
    </Button>
  );
  const notices = (
    <>
      {failure && (
        <div role="alert">
          {failure}{' '}
          <Button size="compact" onClick={() => setVersion((v) => v + 1)}>
            Refresh
          </Button>
        </div>
      )}
      {!rows && !failure && <p role="status">Checking source access…</p>}
      {rows && !overview && rows.length > 64 && (
        <p role="alert">This preview supports up to 64 files per matter.</p>
      )}
      {busy && (
        <p role="status">
          {progress || (asking ? 'Reading the matter files…' : 'Searching files…')}
        </p>
      )}
      {retry && !busy && overview && !!rows?.length && uploadAction}
      {retry && !busy && (
        <Button
          onClick={() => {
            pending.current = null;
            queue.current = [];
            setRetry(false);
            setVersion((v) => v + 1);
          }}
        >
          Clear queue
        </Button>
      )}
    </>
  );
  const results = result && (
    <>
      <div className="file-options">
        <p role="status">
          {result.items.length ? result.items.length + ' passages shown' : 'No matching passages'} ·{' '}
          {result.coverage.searchable} of {result.coverage.total} searchable
        </p>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setResult(undefined);
            setQuery('');
          }}
        >
          Clear search
        </Button>
      </div>
      <ul className="combined-results">
        {result.items.map((hit, i) => (
          <li key={hit.documentVersionId + ':' + hit.startByte}>
            <button {...triggerProps(hit, i)} onClick={(e) => open(hit, e.currentTarget)}>
              {label(hit)}
            </button>
            <blockquote>{hit.quote}</blockquote>
          </li>
        ))}
      </ul>
      {result.next && (
        <Button disabled={busy} onClick={() => void submit(true)}>
          More results
        </Button>
      )}
    </>
  );
  const split = !!(assistant && answer && selected);
  function choose(value: string) {
    setSelection(undefined);
    retryTurn.current = null;
    chosen.current = value || null;
    setQuery('');
    setFailure('');
    if (value) setVersion((v) => v + 1);
    else if (history) setHistory({ ...history, current: null });
    requestAnimationFrame(() => host.current?.querySelector('textarea')?.focus());
  }

  return (
    <div
      className={'combined' + (split ? ' split-answer' : '')}
      data-current={props.active}
      ref={host}
      onPointerDownCapture={(e) => {
        if (
          document.activeElement instanceof HTMLIFrameElement &&
          e.target instanceof Element &&
          e.target.closest('button')
        )
          e.preventDefault();
      }}
    >
      {pdfText.dialog}
      {props.active && (
        <input
          ref={file}
          type="file"
          aria-label="Add source files"
          multiple
          hidden
          accept=".txt,.docx,.pdf"
          onChange={(e) => {
            const batch = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (batch.length) void upload(batch);
          }}
        />
      )}
      {!rows ? (
        <div className="combined-body">{notices}</div>
      ) : assistant ? (
        <div className={'ask-space' + (answer ? ' has-answer' : '')}>
          {!!history?.threads.length && !split && (
            <div className="thread-tools">
              <select
                aria-label="Conversation history"
                value={thread?.id ?? ''}
                disabled={busy}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">New conversation</option>
                {history.threads.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ·{' '}
                    {new Date(t.updatedAt).toLocaleString('en-IE', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </option>
                ))}
              </select>
              {thread && (
                <Button variant="ghost" size="compact" disabled={busy} onClick={() => choose('')}>
                  <Icon name="plus" />
                  New chat
                </Button>
              )}
            </div>
          )}
          {thread?.turns.map((turn, n) => {
            const included = turn.coverage.filter((c) => c.passages > 0);
            const uncited = included.filter(
              (c) => !turn.claims.some((k) => k.citation.documentVersionId === c.documentVersionId),
            );
            function reference(hit: Hit, index: string, number?: number) {
              return (
                <button
                  className="answer-reference"
                  {...triggerProps(hit, turn.id + index)}
                  aria-label={label(hit)}
                  aria-pressed={selection?.hit === hit}
                  title={hit.quote}
                  disabled={busy}
                  onClick={(e) => open(hit, e.currentTarget)}
                >
                  {number && <span>{number}</span>}
                  {label(hit)}
                </button>
              );
            }
            return (
              <section key={turn.id} aria-label={'Answer ' + (n + 1)} className="combined-answer">
                <h2>{turn.question}</h2>
                <div className="answer-heading">
                  <Icon name="assistant" />{' '}
                  {turn.claims.length ? 'Source excerpts' : 'No supported answer'}
                </div>
                {turn.claims.length === 0 ? (
                  <p>
                    {turn.supplied
                      ? 'No passage was selected. Inspect the matches or try a more specific question.'
                      : 'No matching passage could be supplied. Try a specific phrase from the files.'}
                  </p>
                ) : (
                  turn.claims.map(({ citation }, i) => (
                    <p key={i}>
                      {citation.quote} {reference(citation, 'claim' + i, i + 1)}
                    </p>
                  ))
                )}
                {turn.claims.length > 0 && uncited.length > 0 && (
                  <div className="other-evidence">
                    Also check{' '}
                    {uncited.length === 1 ? 'this file' : uncited.length + ' other files'} for
                    exceptions or changes
                    <div>
                      {uncited.map(
                        ({ sample }, i) =>
                          sample && <span key={i}>{reference(sample, 'other' + i)} </span>,
                      )}
                    </div>
                  </div>
                )}
                <details className="coverage">
                  <summary>
                    {included.length} of {turn.coverage.length} readable files supplied ·{' '}
                    {turn.supplied} {turn.supplied === 1 ? 'passage' : 'passages'}
                  </summary>
                  <ul>
                    {turn.coverage.map(({ documentVersionId, status, passages, sample }, i) => (
                      <li key={documentVersionId}>
                        {sample ? (
                          reference(sample, 'sample' + i)
                        ) : (
                          <span>{files.find((f) => id(f) === documentVersionId)?.filename}</span>
                        )}
                        <small>
                          {status === 'limit'
                            ? 'Outside passage limits'
                            : status === 'no-match'
                              ? 'No matching text'
                              : passages + ' supplied'}
                        </small>
                      </li>
                    ))}
                  </ul>
                </details>
                {files.some((f) => !turn.coverage.some((c) => c.documentVersionId === id(f))) && (
                  <small>More files are available now. Ask again to include them.</small>
                )}
                <div className="answer-actions">
                  <time dateTime={turn.createdAt}>
                    {turn.supplied === 0
                      ? 'No model call'
                      : turn.processor === OPENAI_PREVIEW
                        ? 'OpenAI · GPT-5.4 mini'
                        : 'Local Qwen'}{' '}
                    · Saved{' '}
                    {new Date(turn.createdAt).toLocaleString('en-IE', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </time>
                  {turn.claims.length > 0 && (
                    <CopyAnswer
                      text={turn.claims
                        .map(
                          ({ text, citation }, i) => text + ' [' + (i + 1) + '] ' + label(citation),
                        )
                        .join('\n\n')}
                    />
                  )}
                </div>
              </section>
            );
          })}
          {!split && (
            <div className="ask-dock">
              {notices}
              {providerChanged && (
                <p role="status">
                  This chat uses a different provider. Start a new chat to continue.
                </p>
              )}
              {thread?.turns.length === 8 && (
                <p role="status">Eight turns saved. Start a new chat to continue.</p>
              )}
              {rows.length > files.length && (
                <p role="status">
                  {rows.length - files.length} files without readable text excluded. Check Files for
                  details.
                </p>
              )}
              <MatterComposer
                question={query}
                change={setQuery}
                cloud={cloud}
                scope={JSON.stringify([latestId, files.map(id)])}
                submit={(confirmed) => void submit(false, confirmed)}
                stop={
                  asking
                    ? () => {
                        task.current?.abort();
                        if (cloud)
                          setFailure(
                            'Stopped waiting. OpenAI may have processed and billed this request. Refresh before resending.',
                          );
                        setAsking(false);
                        setBusy(false);
                      }
                    : undefined
                }
                disabled={
                  providerChanged || !files.length || rows.length > 64 || thread?.turns.length === 8
                }
                busy={busy}
                answered={!!answer}
                upload={uploadAction}
                count={files.length}
                sources={
                  <>
                    <strong>
                      {files.length} of {rows.length} files with readable text
                    </strong>
                    <ul>
                      {rows.map((item) => (
                        <li key={id(item)}>
                          <Icon name="file" />
                          {item.filename}
                          {!ready(item) && ' (excluded)'}
                        </li>
                      ))}
                    </ul>
                    <WorkspaceLink to={matterLocation(matter, 'sources')} navigate={navigate}>
                      Manage files <Icon name="chevron" />
                    </WorkspaceLink>
                  </>
                }
                more={
                  !rows.some((r) => format(r) === 'PDF') && (
                    <Button variant="ghost" onClick={props.advanced}>
                      Saved notes and previous questions
                    </Button>
                  )
                }
              />
            </div>
          )}
        </div>
      ) : (
        !selected && (
          <MatterFiles
            matter={matter}
            navigate={navigate}
            rows={rows}
            readable={files.length}
            overview={overview}
            type={type}
            setType={setType}
            sort={sort}
            setSort={setSort}
            upload={uploadAction}
            busy={busy}
            query={query}
            change={(value) => {
              setQuery(value);
              setResult(undefined);
            }}
            search={() => void submit()}
            results={results}
            notices={notices}
            canAsk={props.processor !== null}
          />
        )
      )}
      {rows && selected && (
        <div className="matter-reader" key={selected}>
          {reader()}
        </div>
      )}
    </div>
  );
}
