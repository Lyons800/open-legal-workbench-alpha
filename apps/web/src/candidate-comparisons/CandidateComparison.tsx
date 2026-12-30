import type { CandidateObservation } from '@open-legal-workbench/contracts';
import { extractionNote } from '../extraction-notes.js';
import type { useCandidateComparison } from './use-candidate-comparison.js';
import './comparison.css';

type State = ReturnType<typeof useCandidateComparison>;
const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const names: Record<CandidateObservation['disposition'], string> = {
  'matches-proposal': 'Matches proposal',
  'needs-attention': 'Needs attention',
};

/** Text review is scoped to exact saved bytes; it grants no artifact approval or download. */
export function CandidateComparison({
  state,
  principalId,
  blocked,
}: {
  state: State;
  principalId: string;
  blocked: boolean;
}) {
  const workspace = state.workspace;
  const comparison = workspace?.comparison;
  const binding = comparison?.binding;
  const disabled =
    blocked ||
    state.busy ||
    !!state.pending ||
    state.checking ||
    !state.authorized ||
    state.draftStale;
  const warnings = comparison
    ? [...new Set([...comparison.originalWarnings, ...comparison.observedWarnings])]
    : [];
  return (
    <section className="candidate-comparison" aria-label="Candidate comparison">
      <header className="comparison-heading">
        <div>
          <h4>Compare prepared text</h4>
          <p>Review the text extracted independently from this saved candidate.</p>
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={state.refresh}
          disabled={state.busy || state.checking || !!state.pending}
        >
          Refresh comparison
        </button>
      </header>
      <p className="comparison-scope">
        Text review only. Formatting and Word appearance are not verified. The candidate remains
        private and unapproved.
      </p>
      {(state.checking || state.busy || state.notice) && (
        <div role="status" aria-live="polite" aria-atomic="true" className="comparison-feedback">
          {state.checking && <p>Checking access and comparing the saved document text…</p>}
          {state.busy && <p>Saving this version-bound observation…</p>}
          {state.notice && <p>{state.notice}</p>}
        </div>
      )}
      {state.error && (
        <div role="alert" className="comparison-feedback">
          <p>{state.error}</p>
          {!state.pending && (
            <button type="button" className="button secondary" onClick={state.refresh}>
              Try comparison again
            </button>
          )}
        </div>
      )}
      {state.pending && !state.busy && (
        <button
          type="button"
          className="button secondary"
          onClick={state.retrySaved}
          disabled={blocked || state.checking || !state.authorized}
        >
          Retry saved observation
        </button>
      )}
      {comparison && binding && (
        <>
          <p className="comparison-result" data-match={comparison.textMatches ? 'true' : 'false'}>
            {comparison.textMatches
              ? 'Extracted text matches the proposed replacement.'
              : 'Extracted text differs from the expected replacement.'}
          </p>
          <p className="comparison-scope">
            Proposal version {binding.proposalContentVersion}. The check compares the full extracted
            document against the exact original-text replacement.
          </p>
          <div className="comparison-passages">
            <section aria-label="Comparison original passage">
              <h5>Original passage</h5>
              <blockquote>{comparison.originalPassage}</blockquote>
            </section>
            <section aria-label="Comparison proposed replacement">
              <h5>Proposed replacement</h5>
              <blockquote>{comparison.replacementText}</blockquote>
            </section>
          </div>
          <section className="comparison-document" aria-label="Prepared document text">
            <h5>Prepared document text</h5>
            <pre tabIndex={0} aria-label="Extracted prepared document">
              {comparison.observedText || 'No text was extracted.'}
            </pre>
          </section>
          <details className="comparison-original">
            <summary>Full original extracted text</summary>
            <pre tabIndex={0} aria-label="Original extracted document">
              {comparison.originalText}
            </pre>
          </details>
          {warnings.length > 0 && (
            <details className="comparison-limits" open>
              <summary>Text extraction limits</summary>
              <ul>
                {warnings.map((code) => {
                  const original = comparison.originalWarnings.includes(code);
                  const prepared = comparison.observedWarnings.includes(code);
                  return (
                    <li key={code}>
                      {extractionNote(code)}{' '}
                      <span className="comparison-warning-origin">
                        {original && prepared
                          ? 'Original and prepared document'
                          : original
                            ? 'Original document'
                            : 'Prepared document'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
          <details className="review-provenance comparison-provenance">
            <summary>Exact comparison binding</summary>
            <dl>
              <dt>Proposal version</dt>
              <dd>
                {binding.proposalVersionId} · {binding.proposalContentVersion}
              </dd>
              <dt>Candidate</dt>
              <dd>{binding.candidateId}</dd>
              <dt>Prepared DOCX SHA-256</dt>
              <dd>{binding.finalSha256}</dd>
              <dt>Comparison SHA-256</dt>
              <dd>{binding.comparisonSha256}</dd>
              <dt>Expected text SHA-256</dt>
              <dd>{comparison.expectedTextSha256}</dd>
              <dt>Extracted text SHA-256</dt>
              <dd>{comparison.observedTextSha256}</dd>
              <dt>Extractor</dt>
              <dd>
                {comparison.extractor.id} {comparison.extractor.version}
              </dd>
              <dt>Extractor configuration SHA-256</dt>
              <dd>{comparison.extractor.configurationSha256}</dd>
              <dt>Extractor source SHA-256</dt>
              <dd>{comparison.extractor.sourceSha256}</dd>
            </dl>
          </details>
          {state.draftStale && (
            <div className="comparison-feedback" role="alert">
              <p>
                The comparison changed. Your unsaved notes belong to the earlier comparison. Start a
                fresh observation before saving against this version.
              </p>
              <button
                type="button"
                className="button secondary"
                disabled={blocked || state.busy || !!state.pending}
                onClick={state.resetDraft}
              >
                Start fresh observation
              </button>
            </div>
          )}
          <form
            className="comparison-observation"
            aria-label="Candidate observation"
            onSubmit={(event) => {
              event.preventDefault();
              state.save();
            }}
          >
            <h5>Record your observation</h5>
            <fieldset disabled={disabled}>
              <legend>How does the prepared text compare?</legend>
              <label className="comparison-choice">
                <input
                  type="radio"
                  name="candidate-observation-disposition"
                  value="matches-proposal"
                  checked={state.disposition === 'matches-proposal'}
                  disabled={!comparison.textMatches}
                  onChange={() => state.setDisposition('matches-proposal')}
                />
                Matches proposal
              </label>
              <label className="comparison-choice">
                <input
                  type="radio"
                  name="candidate-observation-disposition"
                  value="needs-attention"
                  checked={state.disposition === 'needs-attention'}
                  onChange={() => state.setDisposition('needs-attention')}
                />
                Needs attention
              </label>
            </fieldset>
            {!comparison.textMatches && (
              <p className="comparison-scope">
                The document text differs. Record what needs attention before preparing another
                candidate.
              </p>
            )}
            <label className="field">
              Reviewer notes{' '}
              {state.disposition !== 'needs-attention' && (
                <span className="review-optional">Optional</span>
              )}
              <textarea
                aria-label="Candidate reviewer notes"
                value={state.notes}
                maxLength={2000}
                required={state.disposition === 'needs-attention'}
                rows={3}
                disabled={disabled}
                onChange={(event) => state.setNotes(event.target.value)}
              />
            </label>
            <p className="comparison-scope">
              Saved observations are attributed and kept with this exact candidate and proposal
              version. They do not approve the document.
            </p>
            <button type="submit" className="button primary" disabled={!state.canSave || blocked}>
              Save observation
            </button>
          </form>
          <section className="comparison-history" aria-label="Saved candidate observations">
            <h5>
              Saved observations <span>{workspace.observations.length}</span>
            </h5>
            {!workspace.observations.length ? (
              <p>No observations for this exact comparison yet.</p>
            ) : (
              <ol>
                {[...workspace.observations].reverse().map((record) => (
                  <li key={record.id}>
                    <div className="comparison-history-heading">
                      <strong>{names[record.disposition]}</strong>
                      <time dateTime={record.createdAt}>
                        {date.format(new Date(record.createdAt))}
                      </time>
                    </div>
                    <p className="comparison-reviewer">
                      {record.createdBy === principalId
                        ? `${record.createdByName} · You`
                        : record.createdByName}
                    </p>
                    {record.notes && <p className="comparison-saved-notes">{record.notes}</p>}
                    <details className="review-provenance">
                      <summary>Observation binding</summary>
                      <dl>
                        <dt>Record</dt>
                        <dd>{record.id}</dd>
                        <dt>Reviewer</dt>
                        <dd>{record.createdBy}</dd>
                        <dt>Candidate</dt>
                        <dd>{record.binding.candidateId}</dd>
                        <dt>Prepared DOCX SHA-256</dt>
                        <dd>{record.binding.finalSha256}</dd>
                        <dt>Comparison SHA-256</dt>
                        <dd>{record.binding.comparisonSha256}</dd>
                      </dl>
                    </details>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </section>
  );
}
