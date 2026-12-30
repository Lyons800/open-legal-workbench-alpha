import { focusFromPdfFrame, isPdfFrameHandoff } from './pdf-frame-focus.js';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode, RefObject } from 'react';
import type { DocumentDetail, WorkspaceContract } from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from '../api.js';
import { passageFromOffsets, selectedPassage } from '../selection.js';
import { Icon } from '../icons.js';
import { OriginalPdfPage } from './OriginalPdfPage.js';
import type { VisualSelection } from './pdf-renderer-bridge.mjs';
import type { Passage } from '../selection.js';
import { useSourceHighlight } from '../source-reader/use-source-highlight.js';
import { validateHitSource } from './model.js';
import './pdf-sources.css';

const envelope = { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1' } as const;
const maxPdfBytes = 5 * 1024 * 1024;
type Capability = WorkspaceContract<'document-capabilities-v2'>['pdf'];
type Results = WorkspaceContract<'mixed-source-search-response-v2'>;
type Hit = Results['items'][number];
type Upload = WorkspaceContract<'upload-document-input-v2'>;
type Page = WorkspaceContract<'pdf-page-response-v2'>;
type Saved = WorkspaceContract<'pdf-page-evidence-list-v2'>;
type UploadAttempt = { input: Upload; jobId?: string };
type LegacyReader = (
  source: DocumentDetail,
  passage: Passage,
  back: () => void,
  denied: () => void,
) => ReactNode;

interface PageTarget {
  document: string;
  extraction: string;
  map: string;
  page: number;
  filename: string;
  originalSha: string;
  extractionSha: string;
}

function pagePath(matter: string, target: PageTarget, suffix = '', after?: string) {
  const query = new URLSearchParams({ extraction: target.extraction, map: target.map });
  if (after) query.set('after', after);
  return `/matters/${matter}/documents-v2/committed/${target.document}/pages/${target.page}${suffix}?${query}`;
}

export async function pdfBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16_384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16_384));
  }
  return btoa(binary);
}

export function PdfSources({
  matter,
  children,
  renderLegacy,
  onEnter,
}: {
  matter: string;
  children: ReactNode;
  renderLegacy: LegacyReader;
  onEnter: () => void;
}) {
  const [capability, setCapability] = useState<Capability>();
  const [viewerOrigin, setViewerOrigin] = useState<string | null>(null);
  const [mode, setMode] = useState<'initial' | 'search' | 'pdf'>('initial');
  const [epoch, setEpoch] = useState(0);
  const nextEpoch = useRef(0);
  const hasConnected = useRef(false);
  const flowHost = useRef<HTMLDivElement>(null);
  const focusFromRenderer = useCallback((destination: HTMLElement) => {
    const frame = document.activeElement;
    if (
      frame instanceof HTMLIFrameElement &&
      flowHost.current?.contains(frame) &&
      flowHost.current.contains(destination)
    )
      focusFromPdfFrame(frame, destination);
  }, []);
  const uploadAttempt = useRef<UploadAttempt | null>(null);

  useLayoutEffect(() => {
    function conceal() {
      flowHost.current?.setAttribute('data-pdf-authority', 'checking');
    }
    function recheck() {
      conceal();
      nextEpoch.current += 1;
      setEpoch(nextEpoch.current);
    }
    if (hasConnected.current) recheck();
    hasConnected.current = true;
    function windowFocused(event: FocusEvent) {
      if (!isPdfFrameHandoff(event)) recheck();
    }
    window.addEventListener('focus', windowFocused);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      conceal();
      window.removeEventListener('focus', windowFocused);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);

  useLayoutEffect(() => {
    if (epoch === nextEpoch.current && document.visibilityState !== 'hidden')
      flowHost.current?.removeAttribute('data-pdf-authority');
  }, [epoch, mode]);

  useEffect(() => {
    const request = new AbortController();
    void api.pdfViewerCapability(request.signal).then(
      (result) => {
        if (!request.signal.aborted) setViewerOrigin(result.origin);
      },
      () => {
        /* Exact extracted text remains available. */
      },
    );
    void api.pdfCapability(request.signal).then(
      (result) => {
        if (!request.signal.aborted) setCapability(result.pdf);
      },
      () => {
        /* Existing releases expose the current Search experience. */
      },
    );
    return () => request.abort();
  }, []);
  return (
    <>
      {capability && (
        <div className="pdf-sources-switch" role="group" aria-label="Search tools">
          <button
            type="button"
            aria-pressed={mode !== 'pdf'}
            onClick={() => setMode(mode === 'initial' ? 'initial' : 'search')}
          >
            Document Search
          </button>
          <button
            type="button"
            aria-pressed={mode === 'pdf'}
            onClick={() => {
              onEnter();
              setMode('pdf');
            }}
          >
            PDF and mixed sources
          </button>
        </div>
      )}
      <div className="pdf-sources-legacy" hidden={mode === 'pdf'}>
        {children}
      </div>
      {capability && mode === 'pdf' && (
        <div
          ref={flowHost}
          onPointerDownCapture={(event) => {
            const focused = document.activeElement;
            if (
              event.nativeEvent.isTrusted &&
              focused instanceof HTMLIFrameElement &&
              event.currentTarget.contains(focused) &&
              event.target instanceof Element &&
              event.target.closest('button')
            )
              event.preventDefault();
          }}
        >
          <PdfFlow
            key={epoch}
            matter={matter}
            capability={capability}
            viewerOrigin={viewerOrigin}
            focusFromRenderer={focusFromRenderer}
            renderLegacy={renderLegacy}
            uploadAttempt={uploadAttempt}
          />
        </div>
      )}
    </>
  );
}

function PdfUpload({
  matter,
  capability,
  attempt,
}: {
  matter: string;
  capability: Capability;
  attempt: RefObject<UploadAttempt | null>;
}) {
  const inputId = useId();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState('');
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (busy || (!file && !attempt.current) || !capability.available || !lifetime.current) return;
    const { signal } = lifetime.current;
    if (file && (!/\.pdf$/iu.test(file.name) || file.size === 0 || file.size > maxPdfBytes)) {
      setFailure('Choose a PDF between 1 byte and 5 MiB.');
      return;
    }
    setBusy(true);
    setFailure('');
    setStatus('Uploading PDF…');
    try {
      const resume = attempt.current;
      const current =
        resume ??
        (file
          ? {
              input: {
                ...envelope,
                operationId: crypto.randomUUID(),
                mediaType: 'application/pdf',
                filename: file.name,
                contentBase64: await pdfBase64(file),
                intakeProfile: 'native-pdf-intake-v1',
                configurationSha256: capability.configurationSha256,
              } satisfies Upload,
            }
          : null);
      if (!current) return;
      if (signal.aborted) return;
      attempt.current = current;
      if (resume && !current.jobId) {
        try {
          const saved = await api.pdfUploadOperation(matter, current.input.operationId);
          if ('job' in saved.outcome) current.jobId = saved.outcome.job.id;
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        }
      }
      if (signal.aborted) return;
      current.jobId ??= (await api.uploadPdf(matter, current.input)).job.id;
      setStatus('Reading PDF pages…');
      for (let poll = 0; poll < 60 && !signal.aborted; poll += 1) {
        try {
          const job = await api.pdfIngestion(matter, current.jobId);
          if (signal.aborted) return;
          if (job.status === 'succeeded') {
            setStatus('PDF ready. Search for a word or phrase from the document.');
            return;
          }
          if (job.status === 'failed' || job.status === 'cancelled') {
            setStatus('');
            setFailure('This PDF could not be processed. Choose a different file.');
            return;
          }
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 409)) throw error;
        }
        await new Promise<void>((resolve) => window.setTimeout(resolve, 1_000));
      }
      if (!signal.aborted) setStatus('PDF processing is still running. Check progress again.');
    } catch (error) {
      if (!signal.aborted) {
        setStatus('');
        setFailure(errorMessage(error));
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  if (!capability.available) return <p>PDF upload is unavailable on this server.</p>;
  return (
    <form className="pdf-sources-upload" onSubmit={(event) => void upload(event)}>
      <label htmlFor={inputId}>Upload a PDF</label>
      <div>
        <input
          id={inputId}
          type="file"
          accept="application/pdf,.pdf"
          disabled={busy}
          onChange={(event) => {
            attempt.current = null;
            setStatus('');
            setFailure('');
            setFile(event.currentTarget.files?.[0]);
          }}
        />
        <button disabled={(!file && !attempt.current) || busy}>
          {attempt.current ? 'Check PDF upload' : 'Upload PDF'}
        </button>
      </div>
      <p role="status">{status}</p>
      {failure && <p role="alert">{failure}</p>}
    </form>
  );
}

function PdfFlow({
  matter,
  capability,
  viewerOrigin,
  focusFromRenderer,
  renderLegacy,
  uploadAttempt,
}: {
  matter: string;
  viewerOrigin: string | null;
  focusFromRenderer: (destination: HTMLElement) => void;
  capability: Capability;
  renderLegacy: LegacyReader;
  uploadAttempt: RefObject<UploadAttempt | null>;
}) {
  const queryId = useId();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Results>();
  const [target, setTarget] = useState<PageTarget>();
  const [legacy, setLegacy] = useState<Hit>();
  const [initial, setInitial] = useState<Hit>();
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState('');
  const searchRequest = useRef<AbortController | null>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const denied = useCallback(() => {
    searchRequest.current?.abort();
    setSearching(false);
    setResults(undefined);
    setTarget(undefined);
    setLegacy(undefined);
    setInitial(undefined);
    setFailure('This source is no longer available.');
  }, []);

  useEffect(() => () => searchRequest.current?.abort(), []);
  useEffect(() => {
    if (!target && !legacy && returnFocus.current) {
      if (returnFocus.current.isConnected && document.activeElement === document.body)
        returnFocus.current.focus({ preventScroll: true });
      returnFocus.current = null;
    }
  }, [target, legacy]);

  async function runSearch(more = false) {
    const text = more ? results?.query : query.trim();
    if (!text || searching) return;
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    setSearching(true);
    setFailure('');
    if (!more) setResults(undefined);
    try {
      const next = await api.searchMixedSources(
        matter,
        {
          ...envelope,
          query: text,
          ...(more && results?.next ? { after: results.next } : {}),
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setResults(more && results ? { ...next, items: [...results.items, ...next.items] } : next);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setResults(undefined);
        setFailure(errorMessage(error));
      }
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }

  function open(hit: Hit, trigger: HTMLButtonElement) {
    if (hit.location.kind !== 'pdf-page') return;
    returnFocus.current = trigger;
    setInitial(hit);
    setTarget({
      document: hit.documentVersionId,
      extraction: hit.extractionVersionId,
      map: hit.location.pageMapSha256,
      page: hit.location.page,
      filename: hit.filename,
      originalSha: hit.documentContentSha256,
      extractionSha: hit.extractionTextSha256,
    });
  }

  const hits = results?.items ?? [];
  return (
    <section className="pdf-sources">
      <div hidden={Boolean(target || legacy)}>
        <h2>PDF sources</h2>
        <PdfUpload matter={matter} capability={capability} attempt={uploadAttempt} />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void runSearch();
          }}
        >
          <label htmlFor={queryId}>Search source passages</label>
          <div>
            <input
              id={queryId}
              type="search"
              value={query}
              maxLength={200}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
            <button disabled={searching || !query.trim()}>Search sources</button>
          </div>
        </form>
        <p role="status">
          {searching
            ? 'Searching authorized sources…'
            : results
              ? `${hits.length} passages shown. ${results.coverage.searchable} of ${results.coverage.total} authorized sources searchable.`
              : ''}
        </p>
        {failure && <p role="alert">{failure}</p>}
        {hits.length > 0 && (
          <ol className="pdf-source-hits">
            {hits.map((hit) => {
              const pdfPage = hit.location.kind === 'pdf-page' ? hit.location.page : null;
              return (
                <li key={`${hit.documentVersionId}:${hit.startByte}`}>
                  <strong>{hit.filename}</strong>
                  <p>{pdfPage === null ? 'Extracted text' : `Page ${pdfPage}`}</p>
                  <blockquote>{hit.quote}</blockquote>
                  {pdfPage === null ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        returnFocus.current = event.currentTarget;
                        setLegacy(hit);
                      }}
                    >
                      Open source {hit.filename}
                    </button>
                  ) : (
                    <button type="button" onClick={(event) => open(hit, event.currentTarget)}>
                      Open page {pdfPage} of {hit.filename}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {results?.next && (
          <button type="button" disabled={searching} onClick={() => void runSearch(true)}>
            More passages
          </button>
        )}
      </div>
      {legacy && (
        <MixedTextReader
          matter={matter}
          hit={legacy}
          render={renderLegacy}
          back={() => setLegacy(undefined)}
          denied={denied}
        />
      )}
      {target && (
        <PdfPage
          key={`${target.document}:${target.extraction}:${target.map}:${target.page}`}
          matter={matter}
          target={target}
          initial={initial}
          viewerOrigin={viewerOrigin}
          focusFromRenderer={focusFromRenderer}
          denied={denied}
          back={() => setTarget(undefined)}
          navigate={(page) => {
            setInitial(undefined);
            setTarget({ ...target, page });
          }}
        />
      )}
    </section>
  );
}

function MixedTextReader({
  matter,
  hit,
  render,
  back,
  denied,
}: {
  matter: string;
  hit: Hit;
  render: LegacyReader;
  back: () => void;
  denied: () => void;
}) {
  const [result, setResult] = useState<{ source: DocumentDetail; passage: Passage }>();
  const [failure, setFailure] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    heading.current?.focus({ preventScroll: true });
    void api
      .document(matter, hit.documentVersionId, controller.signal)
      .then(async ({ document: source }) => ({
        source,
        passage: await validateHitSource(source, hit, matter),
      }))
      .then(
        (loaded) => {
          if (!controller.signal.aborted) setResult(loaded);
        },
        (error) => {
          if (!controller.signal.aborted) {
            if (authorityError(error)) denied();
            else setFailure(errorMessage(error));
          }
        },
      );
    return () => controller.abort();
  }, [matter, hit, denied]);
  if (result)
    return (
      <section aria-label="Mixed source reader">
        {render(result.source, result.passage, back, denied)}
      </section>
    );
  return (
    <>
      <button type="button" onClick={back}>
        Back to mixed Search
      </button>
      <h2 ref={heading} tabIndex={-1}>
        {hit.filename}
      </h2>
      {failure ? <p role="alert">{failure}</p> : <p role="status">Opening exact passage…</p>}
    </>
  );
}

function pageOffsets(page: Page, passage: Passage) {
  const bytes = new TextEncoder().encode(page.canonicalText);
  const start = passage.startByte - page.page.startByte;
  const end = passage.endByte - page.page.startByte;
  if (start < 0 || end <= start || end > bytes.length) return null;
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  try {
    const quote = decoder.decode(bytes.subarray(start, end));
    if (quote !== passage.quote) return null;
    const prefix = decoder.decode(bytes.subarray(0, start)).length;
    return { start: prefix, end: prefix + quote.length };
  } catch {
    return null;
  }
}

async function textSha(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function verifyPage(data: Page, target: PageTarget, matter: string, hit?: Hit) {
  const original = data.original.documentVersion;
  const bytes = new TextEncoder().encode(data.canonicalText).length;
  if (
    original.matterId !== matter ||
    original.id !== target.document ||
    original.contentSha256 !== target.originalSha ||
    data.extractionVersionId !== target.extraction ||
    data.extractionTextSha256 !== target.extractionSha ||
    data.pageMapSha256 !== target.map ||
    data.page.page !== target.page ||
    data.page.endByte - data.page.startByte !== bytes ||
    (await textSha(data.canonicalText)) !== data.page.textSha256 ||
    (hit &&
      (hit.documentVersionId !== target.document ||
        hit.documentContentSha256 !== target.originalSha ||
        hit.extractionVersionId !== target.extraction ||
        hit.extractionTextSha256 !== target.extractionSha ||
        hit.location.kind !== 'pdf-page' ||
        hit.location.page !== target.page ||
        hit.location.pageMapSha256 !== target.map ||
        !pageOffsets(data, hit) ||
        (await textSha(hit.quote)) !== hit.quoteSha256))
  ) {
    throw new Error('This PDF page no longer matches the Search result.');
  }
  return data;
}

async function browserSaveOperation(key: string) {
  const hex = await textSha('pdf-reader-save-v1:' + key);
  const variant = ((Number.parseInt(hex.slice(16, 17), 16) & 3) | 8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function verifySavedList(data: Saved, page: Page, target: PageTarget) {
  for (const span of data.items) {
    if (
      span.documentVersionId !== target.document ||
      span.documentContentSha256 !== target.originalSha ||
      span.extractionVersionId !== target.extraction ||
      span.extractionTextSha256 !== target.extractionSha ||
      !pageOffsets(page, span) ||
      (await textSha(span.quote)) !== span.quoteSha256
    ) {
      throw new Error('Saved evidence does not match this PDF page.');
    }
  }
  return data;
}

function authorityError(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

export function PdfPage({
  preferText = false,
  backLabel = 'Back to PDF search',
  matter,
  target,
  viewerOrigin,
  focusFromRenderer,
  initial,
  denied,
  back,
  navigate,
}: {
  matter: string;
  viewerOrigin: string | null;
  focusFromRenderer: (destination: HTMLElement) => void;
  target: PageTarget;
  initial: Hit | undefined;
  denied: () => void;
  back: () => void;
  backLabel?: string;
  preferText?: boolean;
  navigate: (page: number) => void;
}) {
  const [pane, setPane] = useState<'original' | 'text'>(() =>
    viewerOrigin && !preferText ? 'original' : 'text',
  );
  const paneIntent = useRef(pane);
  const [visualState, setVisualState] = useState<'ready' | 'unavailable' | null>(null);
  const showOriginal = pane === 'original' && viewerOrigin !== null;
  const [page, setPage] = useState<Page>();
  const [saved, setSaved] = useState<Saved>();
  const [chosen, setChosen] = useState<Passage | undefined>(initial);
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState('');
  const [evidenceFailure, setEvidenceFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const [validatingVisual, setValidatingVisual] = useState(false);
  const visualPending = useRef(false);
  const setVisualPending = useCallback((pending: boolean) => {
    visualPending.current = pending;
    setValidatingVisual(pending);
  }, []);

  const visualIntent = useRef(0);
  const saveInFlight = useRef(false);
  const visualSave = useRef<HTMLButtonElement>(null);
  const textView = useRef<HTMLButtonElement>(null);

  function cancelVisualIntent() {
    visualIntent.current += 1;
    setVisualPending(false);
  }

  const [listing, setListing] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLPreElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  const path = pagePath(matter, target);
  const evidencePath = pagePath(matter, target, '/evidence');
  const selectionKey =
    chosen &&
    [
      target.document,
      target.extraction,
      target.map,
      target.page,
      chosen.startByte,
      chosen.endByte,
    ].join(':');
  const offsets = page && chosen ? pageOffsets(page, chosen) : null;
  const alreadySaved = Boolean(
    chosen &&
    saved?.items.some(
      (span) =>
        span.startByte === chosen.startByte &&
        span.endByte === chosen.endByte &&
        span.quote === chosen.quote,
    ),
  );
  useSourceHighlight({
    container: body,
    identity: path,
    text: page?.canonicalText ?? '',
    offsets,
    visible: Boolean(page) && !showOriginal,
    evidenceTab: false,
  });

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    title.current?.focus({ preventScroll: true });
    const verified = api
      .pdfPage(path, controller.signal)
      .then((data) => verifyPage(data, target, matter, initial));
    void verified.then(
      (data) => {
        if (!controller.signal.aborted) setPage(data);
      },
      (error) => {
        if (!controller.signal.aborted) {
          if (authorityError(error)) denied();
          else setFailure(errorMessage(error));
        }
      },
    );
    void Promise.all([verified, api.pdfPageEvidence(evidencePath, controller.signal)])
      .then(([pageData, data]) => verifySavedList(data, pageData, target))
      .then(
        (data) => {
          if (!controller.signal.aborted) setSaved(data);
        },
        (error) => {
          if (!controller.signal.aborted) {
            if (authorityError(error)) denied();
            else setEvidenceFailure(errorMessage(error));
          }
        },
      );
    return () => controller.abort();
  }, [path, evidencePath, target, matter, initial, denied]);

  const selectVisual = useCallback(
    (selection: VisualSelection) => {
      if (!page || paneIntent.current !== 'original') return;
      if (selection.state === 'handoff') {
        const destination =
          selection.direction === 'forward' && visualSave.current && !visualSave.current.disabled
            ? visualSave.current
            : textView.current;
        if (destination) focusFromRenderer(destination);
        return;
      }

      if (selection.state === 'ready' || selection.state === 'unavailable') {
        if (selection.state === 'unavailable') {
          visualIntent.current += 1;
          setVisualPending(false);
        }
        setVisualState(selection.state);
        return;
      }
      if (saveInFlight.current) return;
      const revision = ++visualIntent.current;
      if (selection.state !== 'selected') {
        setVisualPending(false);
        setChosen(undefined);
        setEvidenceFailure('Select complete text within this original page.');
        return;
      }
      const signal = lifetime.current?.signal;
      if (!signal) return;
      setVisualPending(true);
      const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      const boundaries = segmenter.segment(page.canonicalText);
      const boundary = (offset: number) =>
        offset === page.canonicalText.length || boundaries.containing(offset)?.index === offset;
      const verify = async () => {
        if (!boundary(selection.start) || !boundary(selection.end))
          throw new Error('Grapheme boundary mismatch');
        const range = passageFromOffsets(page.canonicalText, selection.start, selection.end);
        if ((await textSha(range.quote)) !== selection.quoteSha256)
          throw new Error('Visual selection digest mismatch');
        return range;
      };
      const current = () => !signal.aborted && visualIntent.current === revision;
      void verify()
        .then(
          (range) => {
            if (!current()) return;
            setChosen({
              quote: range.quote,
              startByte: page.page.startByte + range.startByte,
              endByte: page.page.startByte + range.endByte,
            });
            setEvidenceFailure('');
            setStatus('Passage selected from the original page.');
          },
          () => {
            if (!current()) return;
            setChosen(undefined);
            setEvidenceFailure('The visual selection could not be matched to the exact page text.');
          },
        )
        .finally(() => {
          if (current()) setVisualPending(false);
        });
    },
    [focusFromRenderer, page, setVisualPending],
  );

  function useSelection() {
    if (!page || !body.current || saving) return;
    cancelVisualIntent();
    try {
      const selection = selectedPassage(body.current, page.canonicalText);
      if (!selection) {
        setEvidenceFailure('Select text within this page first.');
        return;
      }
      setChosen({
        quote: selection.quote,
        startByte: page.page.startByte + selection.startByte,
        endByte: page.page.startByte + selection.endByte,
      });
      setEvidenceFailure('');
      setStatus('Passage selected.');
    } catch {
      setEvidenceFailure('Select complete characters within this page.');
    }
  }

  async function save() {
    if (
      !chosen ||
      !page ||
      !offsets ||
      !selectionKey ||
      !saved ||
      alreadySaved ||
      visualPending.current ||
      saving ||
      !lifetime.current
    )
      return;
    const { signal } = lifetime.current;
    cancelVisualIntent();
    saveInFlight.current = true;
    setSaving(true);
    setStatus('');
    setEvidenceFailure('');
    try {
      const input = {
        ...envelope,
        operationId: await browserSaveOperation(selectionKey),
        startByte: chosen.startByte,
        endByte: chosen.endByte,
      };
      if (signal.aborted) return;
      const receipt = await api.savePdfEvidence(evidencePath, input);
      const span = receipt.span;
      if (
        receipt.page !== target.page ||
        receipt.pageMapSha256 !== target.map ||
        span.documentVersionId !== target.document ||
        span.documentContentSha256 !== target.originalSha ||
        span.extractionVersionId !== target.extraction ||
        span.extractionTextSha256 !== target.extractionSha ||
        span.startByte !== input.startByte ||
        span.endByte !== input.endByte ||
        span.quote !== chosen.quote ||
        span.quoteSha256 !== (await textSha(chosen.quote))
      )
        throw new Error('The saved evidence did not match the selected PDF text.');

      if (signal.aborted) return;
      setSaved((previous) => ({
        ...envelope,
        items: [
          receipt.span,
          ...(previous?.items.filter((span) => span.id !== receipt.span.id) ?? []),
        ],
        next: previous?.next ?? null,
      }));
      setStatus('Evidence saved to this page.');
    } catch (error) {
      if (!signal.aborted) {
        if (authorityError(error)) denied();
        else setEvidenceFailure(errorMessage(error));
      }
    } finally {
      saveInFlight.current = false;
      if (!signal.aborted) setSaving(false);
    }
  }

  async function moreEvidence() {
    if (!saved?.next || !page || listing || !lifetime.current) return;
    const { signal } = lifetime.current;
    setListing(true);
    try {
      const next = await verifySavedList(
        await api.pdfPageEvidence(pagePath(matter, target, '/evidence', saved.next), signal),
        page,
        target,
      );
      if (!signal.aborted)
        setSaved((previous) => ({
          ...next,
          items: [
            ...(previous?.items ?? []),
            ...next.items.filter((item) => !previous?.items.some((span) => span.id === item.id)),
          ],
        }));
    } catch (error) {
      if (!signal.aborted) {
        if (authorityError(error)) denied();
        else setEvidenceFailure(errorMessage(error));
      }
    } finally {
      if (!signal.aborted) setListing(false);
    }
  }

  return (
    <article className="pdf-source-page">
      <button className="pdf-back" type="button" onClick={back}>
        <Icon name="arrow" />
        {backLabel}
      </button>
      <h2
        ref={title}
        tabIndex={-1}
        aria-label={page ? 'PDF page ' + target.page + ' · ' + target.filename : undefined}
      >
        {page ? target.filename : 'PDF page ' + target.page}
      </h2>
      {failure && <p role="alert">{failure}</p>}
      {!page && !failure && <p role="status">Opening exact page…</p>}
      {page && (
        <>
          <div className="pdf-page-tools">
            <nav aria-label="PDF pages">
              <button
                type="button"
                aria-label="Previous page"
                title="Previous page"
                disabled={target.page <= 1}
                onClick={() => navigate(target.page - 1)}
              >
                <Icon name="chevron" style={{ transform: 'rotate(180deg)' }} />
              </button>
              <span>
                Page {page.page.page} of {page.pageCount}
              </span>
              <button
                type="button"
                aria-label="Next page"
                title="Next page"
                disabled={target.page >= page.pageCount}
                onClick={() => navigate(target.page + 1)}
              >
                <Icon name="chevron" />
              </button>
            </nav>
            {viewerOrigin && (
              <div className="pdf-view-modes" role="group" aria-label="PDF page views">
                <button
                  type="button"
                  aria-pressed={showOriginal}
                  onClick={() => {
                    cancelVisualIntent();
                    setVisualState(null);
                    paneIntent.current = 'original';
                    setPane('original');
                  }}
                >
                  Original page
                </button>
                <button
                  type="button"
                  ref={textView}
                  aria-pressed={!showOriginal}
                  onClick={() => {
                    cancelVisualIntent();
                    paneIntent.current = 'text';
                    setPane('text');
                  }}
                >
                  Extracted text
                </button>
              </div>
            )}
          </div>
          {showOriginal && viewerOrigin ? (
            <>
              <OriginalPdfPage
                matter={matter}
                page={page}
                origin={viewerOrigin}
                onSelection={selectVisual}
                onDenied={denied}
              />
              {visualState === 'unavailable' && (
                <p role="status">Use Extracted text to select evidence on this page.</p>
              )}
            </>
          ) : (
            <pre ref={body} tabIndex={0} aria-label="Extracted page text">
              {page.canonicalText}
            </pre>
          )}
          <div className="pdf-source-selection">
            {!showOriginal && (
              <button
                type="button"
                disabled={saving}
                onPointerDown={(event) => event.preventDefault()}
                onClick={useSelection}
              >
                Use selected text
              </button>
            )}
            <button
              type="button"
              disabled={saving || validatingVisual || !chosen || !offsets || !saved || alreadySaved}
              ref={visualSave}
              onClick={() => void save()}
            >
              Save evidence
            </button>
          </div>
          {chosen && <blockquote aria-label="Selected evidence">{chosen.quote}</blockquote>}
          <p role="status">{status}</p>
          {evidenceFailure && <p role="alert">{evidenceFailure}</p>}
          <h3>Saved evidence</h3>
          {saved && saved.items.length === 0 && <p>No evidence saved on this page yet.</p>}
          {saved && saved.items.length > 0 && (
            <ul>
              {saved.items.map((span) => (
                <li key={span.id}>
                  <button
                    type="button"
                    onClick={() => {
                      cancelVisualIntent();
                      setChosen(span);
                      setStatus('Saved passage opened.');
                    }}
                  >
                    {span.quote}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {saved?.next && (
            <button type="button" disabled={listing} onClick={() => void moreEvidence()}>
              More saved evidence
            </button>
          )}
        </>
      )}
    </article>
  );
}
