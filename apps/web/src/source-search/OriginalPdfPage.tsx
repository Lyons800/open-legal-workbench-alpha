import { useEffect, useRef, useState } from 'react';
import type { WorkspaceContract } from '@open-legal-workbench/contracts';
import type { CandidatePageRenderer, VisualSelection } from './pdf-renderer-bridge.mjs';
import { api, ApiError } from '../api.js';

type VerifiedPage = WorkspaceContract<'pdf-page-response-v2'>;

export function OriginalPdfPage({
  matter,
  page,
  origin,
  onSelection,
  onDenied,
}: {
  matter: string;
  page: VerifiedPage;
  origin: string;
  onSelection: (selection: VisualSelection) => void;
  onDenied: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const original = page.original.documentVersion;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let renderer: CandidatePageRenderer | undefined;
    async function open() {
      const [{ CandidatePageRenderer }, payload] = await Promise.all([
        import('./pdf-renderer-bridge.mjs'),
        api.pdfOriginal(matter, original.id, signal),
      ]);
      if (signal.aborted || !host.current) return;
      if (
        payload.original.kind !== 'committed' ||
        payload.original.documentVersion.id !== original.id ||
        payload.original.documentVersion.matterId !== matter ||
        payload.original.documentVersion.mediaType !== 'application/pdf' ||
        payload.original.documentVersion.contentSha256 !== original.contentSha256 ||
        payload.original.documentVersion.byteLength !== original.byteLength
      ) {
        throw new Error('Original PDF binding differs from the verified page');
      }
      const bytes = Uint8Array.from(atob(payload.contentBase64), (byte) => byte.charCodeAt(0));
      if (bytes.length !== original.byteLength) throw new Error('Original PDF length mismatch');
      const rendererHost = host.current;
      renderer = new CandidatePageRenderer(
        rendererHost,
        origin,
        (selection) => {
          if (!signal.aborted) onSelection(selection);
        },
        () => {
          if (!signal.aborted) {
            onSelection({ state: 'unavailable' });
            setState('failed');
          }
        },
      );
      const result = await renderer.show({
        original: bytes,
        sha256: original.contentSha256,
        ownerKey: `${original.id}:${page.extractionVersionId}:${page.pageMapSha256}`,
        pageNumber: page.page.page,
        expectedPageCount: page.pageCount,
        pageText: {
          byteLength: page.page.endByte - page.page.startByte,
          sha256: page.page.textSha256,
        },
      });
      if (signal.aborted) return;
      if (result.pageNumber !== page.page.page || result.pageCount !== page.pageCount) {
        throw new Error('Original PDF physical page binding differs from extraction');
      }
      setState('ready');
    }
    void open().catch((error: unknown) => {
      if (signal.aborted) return;
      renderer?.clear();
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) onDenied();
      else setState('failed');
    });
    return () => {
      controller.abort();
      renderer?.clear();
    };
  }, [matter, origin, original, page, onSelection, onDenied]);

  return (
    <>
      {state === 'loading' && <p role="status">Opening original PDF page…</p>}
      {state === 'failed' && (
        <p role="alert">The original page is unavailable. Use Extracted text to select evidence.</p>
      )}
      <div
        className="pdf-original-view"
        ref={host}
        data-ready={state === 'ready'}
        aria-hidden={state !== 'ready'}
      />
    </>
  );
}
