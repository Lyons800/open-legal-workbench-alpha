import { useEffect, useRef, useState } from 'react';
import { renderDocxPreview } from './docx-preview-renderer.ts';

export {
  DOCX_PREVIEW_ENGINE,
  DOCX_PREVIEW_VERSION,
  DOCX_PREVIEW_POLICY,
} from './docx-preview-renderer.ts';

interface Props {
  readonly original: Uint8Array;
  readonly identity: string;
  readonly onReady?: () => void;
  readonly onError?: () => void;
}

/** The Activity boundary must remove the document and abort work when this view is hidden. */
export function DocxPreview({ original, identity, onReady, onError }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [zoom, setZoom] = useState('fit');
  const callbacks = useRef({ onReady, onError });
  useEffect(() => {
    callbacks.current = { onReady, onError };
  }, [onReady, onError]);
  useEffect(() => {
    if (loaded !== identity) return;
    const document = frame.current?.contentDocument;
    if (!document?.body) return;
    const controller = new AbortController();
    setState('loading');
    void renderDocxPreview(original, document, controller.signal).then(
      () => {
        if (!controller.signal.aborted) {
          setState('ready');
          callbacks.current.onReady?.();
        }
      },
      () => {
        if (!controller.signal.aborted) {
          document.body.replaceChildren();
          setState('failed');
          callbacks.current.onError?.();
        }
      },
    );
    return () => {
      controller.abort();
      document.body.replaceChildren();
      document.head.replaceChildren();
    };
  }, [loaded, identity, original]);
  useEffect(() => {
    const element = frame.current;
    const document = element?.contentDocument;
    if (!element || !document || state !== 'ready') return;
    const resize = () => {
      const width = Math.max(
        1,
        ...Array.from(
          document.querySelectorAll<HTMLElement>('section.docx'),
          (page) => page.offsetWidth,
        ),
      );
      const scale =
        zoom === 'fit'
          ? Math.max(0.1, Math.min(1, (element.clientWidth - 32) / (width + 32)))
          : Number(zoom);
      document.documentElement.style.setProperty('--preview-zoom', String(scale));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, [state, zoom, identity]);
  return (
    <div className="docx-preview">
      <p className="docx-preview-notice">
        Browser approximation · docx-preview 0.4.1. Fonts may differ; pagination and fields are not
        verified. Comments, embedded HTML and unsupported images are omitted. Changes are shown
        where supported; inspect uncertain content in an approved document app.
      </p>
      {state === 'loading' && <p role="status">Preparing original DOCX preview…</p>}
      {state === 'failed' && (
        <p role="alert">
          This DOCX cannot be previewed safely here. Download the original and record any unassessed
          checks explicitly.
        </p>
      )}
      <label className="docx-preview-zoom">
        Preview zoom
        <select
          value={zoom}
          disabled={state !== 'ready'}
          onChange={(event) => setZoom(event.target.value)}
        >
          <option value="fit">Fit width</option>
          <option value="1">100%</option>
          <option value="1.5">150%</option>
          <option value="2">200%</option>
        </select>
      </label>
      <iframe
        key={identity}
        ref={frame}
        title="Original DOCX preview"
        src="/document-preview.html"
        sandbox="allow-same-origin"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(identity)}
        aria-busy={state === 'loading'}
      />
    </div>
  );
}
