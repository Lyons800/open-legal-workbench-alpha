import type { SourceSpan } from '@open-legal-workbench/contracts';
import type { Draft, Props } from './types.js';

export function ProposalEditor({
  draft,
  change,
  findings,
  passages,
  target,
  revising,
  disabled,
  saveBlocked = false,
  save,
  cancel,
}: {
  draft: Draft;
  change: (draft: Draft) => void;
  findings: Props['findings'];
  passages: Props['passages'];
  target: SourceSpan | undefined;
  revising: boolean;
  disabled: boolean;
  saveBlocked?: boolean;
  save: () => void;
  cancel?: () => void;
}) {
  const selectedFinding = findings.find((finding) => finding.id === draft.findingId);
  const choices = passages.filter((item) => selectedFinding?.spanIds.includes(item.span.id));
  return (
    <form
      className="proposal-editor"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <fieldset className="review-fieldset" disabled={disabled}>
        <h4>{revising ? 'New proposal version' : 'New edit proposal'}</h4>
        {!revising && (
          <div className="proposal-target-fields">
            <label className="field">
              Finding
              <select
                value={draft.findingId}
                required
                onChange={(event) => {
                  const finding = findings.find((item) => item.id === event.target.value);
                  const span = passages.find((item) => finding?.spanIds.includes(item.span.id));
                  change({ ...draft, findingId: event.target.value, spanId: span?.span.id ?? '' });
                }}
              >
                <option value="" disabled>
                  Choose a finding
                </option>
                {findings.map((finding) => (
                  <option key={finding.id} value={finding.id}>
                    {finding.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Target passage
              <select
                value={draft.spanId}
                required
                onChange={(event) => change({ ...draft, spanId: event.target.value })}
              >
                <option value="" disabled>
                  Choose an exact saved passage
                </option>
                {choices.map(({ span, filename }) => (
                  <option key={span.id} value={span.id}>
                    {filename} · bytes {span.startByte}–{span.endByte} · {span.quote}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="proposal-comparison">
          <section aria-label="Original passage" className="proposal-original">
            <h5>Original passage</h5>
            {target ? (
              <blockquote>{target.quote}</blockquote>
            ) : (
              <p className="muted">Choose a saved passage from the finding.</p>
            )}
            {target && (
              <p className="proposal-meta">
                UTF-8 bytes {target.startByte}–{target.endByte}, end excluded.
              </p>
            )}
          </section>
          <label className="field proposal-replacement-field">
            Replacement text
            <textarea
              aria-label="Replacement text"
              value={draft.replacementText}
              rows={7}
              maxLength={12000}
              onChange={(event) => change({ ...draft, replacementText: event.target.value })}
            />
            <span className="proposal-meta">
              Leave empty to propose deleting the exact passage.
            </span>
          </label>
        </div>
        <label className="field">
          Proposal rationale
          <textarea
            value={draft.rationale}
            rows={3}
            maxLength={4000}
            required
            onChange={(event) => change({ ...draft, rationale: event.target.value })}
          />
        </label>
        <div className="review-form-actions">
          <button
            className="button primary"
            disabled={
              saveBlocked ||
              !target ||
              !draft.rationale.trim() ||
              draft.replacementText === target.quote
            }
          >
            {revising ? 'Save new version' : 'Save proposal'}
          </button>
          {cancel && (
            <button className="button secondary" type="button" onClick={cancel}>
              Cancel revision
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
