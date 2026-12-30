import { useState } from 'react';
import { Button } from '../ui/Button.js';

const endpoint = '/api/preview/pdf-text-v1';

export function usePdfTextImport() {
  const [offer, setOffer] = useState<{ filename: string; decide: (allow: boolean) => void }>();

  async function importText(file: File, signal: AbortSignal) {
    const options = { signal, cache: 'no-store', redirect: 'error' } as const;
    const available = await fetch(endpoint, options);
    if (available.status !== 204) throw new Error('PDF extraction is unavailable.');
    signal.throwIfAborted();
    const accepted = await new Promise<boolean>((resolve) => {
      function decide(allow: boolean) {
        signal.removeEventListener('abort', cancel);
        setOffer(undefined);
        resolve(allow);
      }
      const cancel = () => decide(false);
      signal.addEventListener('abort', cancel, { once: true });
      setOffer({ filename: file.name, decide });
    });
    signal.throwIfAborted();
    if (!accepted) return null;
    const result = await fetch(endpoint, {
      ...options,
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: file,
    });
    if (result.status === 422)
      throw new Error(
        'This PDF needs readable text on every page and cannot contain forms or encryption.',
      );
    if (result.status !== 200 || result.headers.get('Content-Type') !== 'text/plain; charset=utf-8')
      throw new Error('PDF conversion is unavailable.');
    const text = await result.blob();
    if (!text.size || text.size > 2_097_152) throw new Error('The text copy could not be read.');
    const filename = [...file.name.slice(0, -4)].slice(0, 230).join('') + ' (PDF text copy).txt';
    return new File([text], filename, { type: 'text/plain' });
  }

  const dialog = offer && (
    <dialog
      className="matter-dialog"
      aria-labelledby="convert-heading"
      aria-describedby="convert-description"
      ref={(element) => {
        if (element && !element.open) element.showModal();
      }}
      onCancel={() => offer.decide(false)}
    >
      <div className="dialog-heading">
        <h2 id="convert-heading">Import a text copy?</h2>
      </div>
      <p className="dialog-intro" id="convert-description">
        This preview can convert <bdi>{offer.filename}</bdi> locally. Only the TXT copy is saved.
        Citations open that copy. Check the original for layout, reading order, annotations and
        images.
      </p>
      <div className="dialog-actions">
        <Button onClick={() => offer.decide(false)}>Skip PDF</Button>
        <Button variant="primary" onClick={() => offer.decide(true)}>
          Convert and import
        </Button>
      </div>
    </dialog>
  );
  return { importText, dialog };
}
