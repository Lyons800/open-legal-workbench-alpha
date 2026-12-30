import type {
  EditProposal,
  EditProposalDisposition,
  EditProposalVersion,
  EditProposalWorkspace,
} from '@open-legal-workbench/contracts';
import { CandidateComparison } from '../candidate-comparisons/CandidateComparison.js';
import type { useCandidateComparison } from '../candidate-comparisons/use-candidate-comparison.js';
import type { useCandidates } from '../candidates/use-candidates.js';
import { CandidatePreparation } from '../candidates/CandidatePreparation.js';
import { ProposalSourceBinding } from './ProposalSourceBinding.js';
import { currentDecision, latestVersion, statusNames, time } from './model.js';

export function ProposalInspector({
  candidates,
  comparison,
  comparisonBlocked,
  principalId,
  workspace,
  proposal,
  versionNumber,
  setVersionNumber,
  note,
  setNote,
  disabled,
  revise,
  decide,
  onAccessLost,
  onStale,
}: {
  candidates: ReturnType<typeof useCandidates>;
  comparison: ReturnType<typeof useCandidateComparison>;
  comparisonBlocked: boolean;
  principalId: string;
  workspace: EditProposalWorkspace;
  proposal: EditProposal;
  versionNumber: number | null;
  setVersionNumber: (value: number | null) => void;
  note: string;
  setNote: (value: string) => void;
  disabled: boolean;
  onAccessLost: () => void;
  onStale: () => void;
  revise: () => void;
  decide: (disposition: EditProposalDisposition) => void;
}) {
  const versions = workspace.versions
    .filter((version) => version.proposalId === proposal.id)
    .sort((a, b) => b.contentVersion - a.contentVersion);
  const latest = latestVersion(workspace, proposal.id);
  const selected = versions.find((version) => version.contentVersion === versionNumber) ?? latest;
  if (!selected || !latest) return null;
  const current = selected.contentVersion === latest.contentVersion;
  const decision = currentDecision(workspace, selected);
  const disposition = decision?.disposition ?? 'unreviewed';
  const blocked = disabled || !current;
  const history = [
    ...versions.map((version) => ({ kind: 'version' as const, record: version })),
    ...workspace.decisions
      .filter((item) => item.proposalId === proposal.id)
      .map((record) => ({ kind: 'decision' as const, record })),
  ].sort((a, b) => b.record.reviewRevision - a.record.reviewRevision);
  return (
    <div className="proposal-inspector">
      <header className="proposal-version-heading">
        <label className="field">
          Proposal version
          <select
            value={String(selected.contentVersion)}
            disabled={disabled}
            onChange={(event) => setVersionNumber(Number(event.target.value))}
          >
            {versions.map((version) => (
              <option key={version.id} value={String(version.contentVersion)}>
                Version {version.contentVersion}
                {version.contentVersion === latest.contentVersion ? ' · Current' : ' · Historical'}
              </option>
            ))}
          </select>
        </label>
        <span className={`proposal-status is-${disposition}`}>{statusNames[disposition]}</span>
      </header>
      {!current && (
        <p className="proposal-feedback" role="status">
          Historical version. Changes and decisions are available on the current version.
        </p>
      )}
      <div className="proposal-comparison">
        <section aria-label="Original passage" className="proposal-original">
          <h4>Original passage</h4>
          <blockquote>{proposal.target.quote}</blockquote>
        </section>
        <section aria-label="Proposed replacement" className="proposal-replacement">
          <h4>Proposed replacement</h4>
          {selected.replacementText ? (
            <pre>{selected.replacementText}</pre>
          ) : (
            <p className="proposal-deletion">Delete the exact original passage.</p>
          )}
        </section>
      </div>
      <CandidatePreparation state={candidates} version={selected} current={current} />
      {(candidates.selectedRun?.status === 'completed' ||
        comparison.hasPending ||
        comparison.checking ||
        comparison.error) && (
        <CandidateComparison
          state={comparison}
          principalId={principalId}
          blocked={comparisonBlocked}
        />
      )}
      <ProposalSourceBinding
        workspace={workspace}
        proposal={proposal}
        version={selected}
        current={current}
        disabled={disabled}
        onAccessLost={onAccessLost}
        onStale={onStale}
      />
      <div className="proposal-rationale">
        <h4>Rationale</h4>
        <p>{selected.rationale}</p>
      </div>
      <details className="review-provenance proposal-binding">
        <summary>Exact source binding</summary>
        <dl>
          <dt>Document version</dt>
          <dd>{proposal.target.documentVersionId}</dd>
          <dt>Original SHA-256</dt>
          <dd>{proposal.target.documentContentSha256}</dd>
          <dt>Extraction version</dt>
          <dd>{proposal.target.extractionVersionId}</dd>
          <dt>Extraction SHA-256</dt>
          <dd>{proposal.target.extractionTextSha256}</dd>
          <dt>Saved passage</dt>
          <dd>{proposal.target.id}</dd>
          <dt>UTF-8 bytes</dt>
          <dd>
            {proposal.target.startByte}–{proposal.target.endByte}, end excluded
          </dd>
          <dt>Quote SHA-256</dt>
          <dd>{proposal.target.quoteSha256}</dd>
          <dt>Replacement SHA-256</dt>
          <dd>{selected.replacementSha256}</dd>
        </dl>
      </details>
      <fieldset className="review-fieldset proposal-decisions" disabled={blocked}>
        <label className="field">
          Proposal decision note <span className="review-optional">Optional</span>
          <textarea
            aria-label="Proposal decision note"
            value={note}
            maxLength={2000}
            rows={2}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <div className="review-decision-actions">
          <button
            type="button"
            className="button secondary"
            disabled={disposition === 'accepted'}
            onClick={() => decide('accepted')}
          >
            Accept proposal
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={disposition === 'rejected'}
            onClick={() => decide('rejected')}
          >
            Reject proposal
          </button>
          <button
            type="button"
            className="button text-button"
            disabled={disposition === 'unreviewed'}
            onClick={() => decide('unreviewed')}
          >
            Reopen proposal
          </button>
          <button type="button" className="button secondary" onClick={revise}>
            Revise proposal
          </button>
        </div>
      </fieldset>
      <p className="proposal-boundary">
        Acceptance records a decision about this proposal version. Applying edits and approving a
        document are separate steps.
      </p>
      <details className="review-history proposal-history">
        <summary>
          Proposal history <span>{history.length}</span>
        </summary>
        <ol>
          {history.map((item) => (
            <li key={item.record.id}>
              <div className="proposal-history-heading">
                <strong>
                  {item.kind === 'version'
                    ? `Version ${item.record.contentVersion} saved`
                    : `${statusNames[item.record.disposition]} · Version ${item.record.proposalContentVersion}`}
                </strong>
                <time dateTime={item.record.createdAt}>
                  {time.format(new Date(item.record.createdAt))}
                </time>
              </div>
              {item.kind === 'version' ? (
                <HistoryVersion version={item.record} />
              ) : (
                <p>{item.record.note ?? 'No decision note recorded.'}</p>
              )}
              <details className="review-provenance">
                <summary>Record details</summary>
                <dl>
                  <dt>Author</dt>
                  <dd>{item.record.createdBy}</dd>
                  <dt>Review revision</dt>
                  <dd>{item.record.reviewRevision}</dd>
                  <dt>Record</dt>
                  <dd>{item.record.id}</dd>
                </dl>
              </details>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
function HistoryVersion({ version }: { version: EditProposalVersion }) {
  return (
    <div className="proposal-history-version">
      {version.replacementText ? <pre>{version.replacementText}</pre> : <p>Deletion proposed.</p>}
      <p>{version.rationale}</p>
    </div>
  );
}
