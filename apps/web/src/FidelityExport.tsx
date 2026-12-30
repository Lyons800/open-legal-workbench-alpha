import { useLayoutEffect, useRef, useState } from 'react';
import type { FidelityWorkspace } from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from './api.js';

/** Disclosure is authorized afresh; hidden/unmounted comparisons cannot finish a late download. */
export function FidelityExport({
  workspace,
  accessLost,
}: {
  workspace: FidelityWorkspace;
  accessLost: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  useLayoutEffect(() => {
    setPending(false);
    setError(null);
    setDownloaded(false);
    return () => {
      ++generation.current;
      controller.current?.abort();
      controller.current = null;
    };
  }, [workspace.document.id, workspace.binding.extractionVersionId]);
  async function download() {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    const current = ++generation.current;
    setPending(true);
    setError(null);
    setDownloaded(false);
    try {
      const result = await api.fidelityExport(
        workspace.document.matterId,
        workspace.document.id,
        request.signal,
      );
      if (request.signal.aborted || current !== generation.current) return;
      if (
        result.document.id !== workspace.document.id ||
        result.document.matterId !== workspace.document.matterId ||
        Object.entries(workspace.binding).some(
          ([key, value]) => result.binding[key as keyof typeof result.binding] !== value,
        )
      )
        throw new Error('The export does not match this exact source. Refresh the comparison.');
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(result)], { type: 'application/json' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = `web-fidelity-${workspace.document.id}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setDownloaded(true);
    } catch (problem) {
      if (request.signal.aborted || current !== generation.current) return;
      setError(errorMessage(problem));
      if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) accessLost();
    } finally {
      if (current === generation.current) {
        controller.current = null;
        setPending(false);
      }
    }
  }
  return (
    <section className="fidelity-export" aria-label="Private evaluation export">
      <h3>Private evaluation export</h3>
      <p>
        Download the exact extracted text, source identities and every saved fidelity review in a
        private file. The original DOCX is separate. Exporting does not admit a case: an evaluation
        operator must bind the file to an exact private case version and record an explicit
        admission decision.
      </p>
      <button
        type="button"
        className="button secondary"
        disabled={pending}
        onClick={() => void download()}
      >
        {pending ? 'Preparing private export…' : 'Export review history'}
      </button>
      {pending && <p role="status">Checking current source access and complete saved history…</p>}
      {error && <p role="alert">{error}</p>}
      {downloaded && <p role="status">Private export prepared. Case admission remains separate.</p>}
    </section>
  );
}
