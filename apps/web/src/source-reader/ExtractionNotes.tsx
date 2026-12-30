import { useId, useRef, useState } from 'react';
import { extractionNote } from '../extraction-notes.js';
import { Icon } from '../icons.js';

function summary(warnings: readonly string[]) {
  if (warnings.includes('NO_TEXT_FOUND')) return 'No readable text found';
  if (warnings.includes('TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED'))
    return 'Tracked changes: insertions included, deletions omitted';
  if (warnings.includes('HIDDEN_TEXT_INCLUDED')) return 'Includes hidden text';
  if (warnings.includes('FOOTNOTES_AND_ENDNOTES_OMITTED')) return 'Footnotes and endnotes omitted';
  if (warnings.includes('COMMENTS_OMITTED')) return 'Document comments omitted';
  if (warnings.includes('TABLES_FLATTENED_TO_TEXT_WITHOUT_LAYOUT'))
    return 'Table layout not preserved';
  return 'Check extraction limits';
}

/** Keep limitations discoverable without making them a permanent document-sized notice. */
export function ExtractionNotes({ warnings }: { warnings: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  if (warnings.length === 0) return null;
  return (
    <section className="extraction-notes" aria-label="Extraction notes">
      <div className="extraction-notes-bar">
        <button
          ref={toggle}
          className="button text-button extraction-notes-toggle"
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => setOpen(!open)}
        >
          <Icon name="info" />
          Extraction notes
          <span className="count">{warnings.length}</span>
          <Icon name="chevron" className={open ? 'rotate' : ''} />
        </button>
        <span className="extraction-notes-summary">{summary(warnings)}</span>
        {open && (
          <button
            className="icon-button"
            aria-label="Close extraction notes"
            onClick={() => {
              setOpen(false);
              toggle.current?.focus({ preventScroll: true });
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      <ul id={contentId} hidden={!open} className="extraction-notes-list">
        {warnings.map((warning, index) => (
          <li key={`${String(index)}-${warning}`}>{extractionNote(warning)}</li>
        ))}
      </ul>
    </section>
  );
}
