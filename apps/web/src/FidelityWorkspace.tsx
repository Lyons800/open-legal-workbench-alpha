import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  DocumentDetail,
  FidelityReview,
  FidelityWorkspace as Workspace,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from './api.js';
import { DocxPreview } from './DocxPreview.js';
import { FidelityReviewForm } from './FidelityReviewForm.js';
import { FidelityHistory } from './FidelityHistory.js';
import { FidelityExport } from './FidelityExport.js';
import { extractionNote } from './extraction-notes.js';
import './fidelity.css';

export function FidelityWorkspace({
  source,
  back,
  accessLost,
}: {
  source: DocumentDetail;
  back: () => void;
  accessLost: () => void;
}) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [original, setOriginal] = useState<Uint8Array | null>(null);
  const [checking, setChecking] = useState(true);
  const [previewReady, setPreviewReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [pane, setPane] = useState<'original' | 'text'>('original');
  const generation = useRef(0);
  const lost = useRef(accessLost);
  lost.current = accessLost;
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === 'hidden') return;
      ++generation.current;
      setChecking(true);
      setOriginal(null);
      setPreviewReady(false);
      setRefresh((value) => value + 1);
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);
  useLayoutEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    setChecking(true);
    setOriginal(null);
    setPreviewReady(false);
    setError(null);
    void (async () => {
      try {
        const result = await api.fidelityWorkspace(source.matterId, source.id, controller.signal);
        if (controller.signal.aborted || current !== generation.current) return;
        if (
          result.document.id !== source.id ||
          result.binding.documentVersionId !== source.documentVersion.id ||
          result.binding.extractionVersionId !== source.extractionVersion.id ||
          result.binding.documentContentSha256 !== source.documentVersion.contentSha256 ||
          result.binding.extractionTextSha256 !== source.extractionVersion.textSha256
        )
          throw new Error(
            'The comparison does not match this source version. Reopen the source before continuing.',
          );
        const bytes = await api.original(
          source.matterId,
          source.id,
          result.binding.originalByteLength,
          controller.signal,
        );
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice().buffer));
        const sha = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
        if (sha !== result.binding.documentContentSha256)
          throw new Error(
            'The original DOCX does not match its retained SHA-256. Reopen the source before continuing.',
          );
        if (controller.signal.aborted || current !== generation.current) return;
        setWorkspace(result);
        setOriginal(bytes);
        setChecking(false);
      } catch (problem) {
        if (controller.signal.aborted || current !== generation.current) return;
        setWorkspace(null);
        setOriginal(null);
        setChecking(false);
        setError(errorMessage(problem));
        if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) lost.current();
      }
    })();
    return () => {
      ++generation.current;
      controller.abort();
    };
  }, [
    source.matterId,
    source.id,
    source.documentVersion.id,
    source.documentVersion.contentSha256,
    source.extractionVersion.id,
    source.extractionVersion.textSha256,
    refresh,
  ]);
  const ready = useCallback(() => setPreviewReady(true), []);
  const previewError = useCallback(() => setPreviewReady(false), []);
  const saved = useCallback(
    (record: FidelityReview) =>
      setWorkspace((current) =>
        current
          ? { ...current, records: [record, ...current.records.filter((r) => r.id !== record.id)] }
          : null,
      ),
    [],
  );
  const blocked = checking || !original || !workspace;
  return (
    <div className="fidelity-workspace">
      <div className="fidelity-toolbar">
        <button type="button" className="button text-button fidelity-back" onClick={back}>
          Back to source text
        </button>
        <button
          type="button"
          className="button text-button"
          disabled={checking}
          onClick={() => setRefresh((value) => value + 1)}
        >
          Refresh comparison
        </button>
      </div>
      {checking && (
        <p className="fidelity-loading" role="status">
          Checking source access and exact original…
        </p>
      )}
      {error && (
        <div className="fidelity-error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="button secondary"
            onClick={() => setRefresh((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      )}
      <div
        className="fidelity-authorized"
        role={blocked ? undefined : 'region'}
        aria-label={blocked ? undefined : 'Extraction fidelity review'}
      >
        {!blocked && workspace && original && (
          <>
            <header className="fidelity-heading">
              <h2>Extraction fidelity review</h2>
              <p>{workspace.document.filename}</p>
            </header>
            <div className="fidelity-limits">
              <strong>Browser approximation of the original DOCX</strong>
              <p>
                Layout, pagination, fonts, fields, revisions, drawings and document stories may
                differ from Word. Links and embedded content are inactive. Check unsupported
                features in an approved local application before making a broader observation.
              </p>
              <a
                href={`/api/matters/${encodeURIComponent(source.matterId)}/documents/${encodeURIComponent(source.id)}/original`}
                download
              >
                Download exact original DOCX
              </a>
            </div>
            <div className="fidelity-pane-tabs" role="group" aria-label="Comparison panes">
              <button
                type="button"
                aria-pressed={pane === 'original'}
                onClick={() => setPane('original')}
              >
                Original preview
              </button>
              <button type="button" aria-pressed={pane === 'text'} onClick={() => setPane('text')}>
                Extracted text
              </button>
            </div>
            <div className={`fidelity-comparison active-${pane}`}>
              <section className="fidelity-original" aria-label="Original preview pane">
                <h3>Original DOCX preview</h3>
                <DocxPreview
                  original={original}
                  identity={workspace.binding.documentContentSha256}
                  onReady={ready}
                  onError={previewError}
                />
              </section>
              <section className="fidelity-extraction" aria-label="Extracted text pane">
                <h3>Extracted text</h3>
                <pre
                  className="source-text"
                  tabIndex={0}
                  aria-label={`Extracted text of ${source.filename}`}
                >
                  {workspace.document.extractionVersion.normalizedText}
                </pre>
              </section>
            </div>
            <details className="fidelity-extraction-notes" open>
              <summary>Extraction notes ({workspace.document.warnings.length})</summary>
              {workspace.document.warnings.length === 0 ? (
                <p>
                  No parser notes recorded. This does not establish that every document feature was
                  extracted.
                </p>
              ) : (
                <ul>
                  {workspace.document.warnings.map((warning, index) => (
                    <li key={index}>{extractionNote(warning)}</li>
                  ))}
                </ul>
              )}
            </details>
            <details className="fidelity-binding">
              <summary>Original and extraction identities</summary>
              <dl>
                {Object.entries(workspace.binding).map(([name, value]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd className="hash">{value}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </>
        )}
        {workspace && (
          <FidelityReviewForm
            workspace={workspace}
            blocked={blocked}
            previewReady={previewReady}
            onSaved={saved}
            accessLost={accessLost}
          />
        )}
        {!blocked && workspace && (
          <>
            <FidelityExport workspace={workspace} accessLost={accessLost} />
            <FidelityHistory records={workspace.records} />
          </>
        )}
      </div>
    </div>
  );
}
