import { useRef } from 'react';
import { useCandidates } from './candidates/use-candidates.js';
import { useCandidateComparison } from './candidate-comparisons/use-candidate-comparison.js';
import type { Props } from './proposals/types.js';
import { currentDecision, latestVersion, statusNames } from './proposals/model.js';
import { ProposalEditor } from './proposals/ProposalEditor.js';
import { ProposalInspector } from './proposals/ProposalInspector.js';
import { useProposals } from './proposals/use-proposals.js';
import './proposals.css';

export function ProposalWorkspace(props: Props) {
  const candidateLock = useRef<() => boolean>(() => false);
  const comparisonLock = useRef<() => boolean>(() => false);
  const state = useProposals(props, () => candidateLock.current() || comparisonLock.current());
  const workspace = state.workspace;
  const selectedId = state.selection.kind === 'proposal' ? state.selection.id : null;
  const proposal = workspace?.proposals.find((item) => item.id === selectedId);
  const target =
    state.editing && proposal
      ? proposal.target
      : props.passages.find((item) => item.span.id === state.draft.spanId)?.span;
  const disabled =
    props.blocked || state.busy || !!state.pending || state.checking || !state.authorized;
  const version =
    proposal && workspace
      ? (workspace.versions.find(
          (item) => item.proposalId === proposal.id && item.contentVersion === state.versionNumber,
        ) ?? latestVersion(workspace, proposal.id))
      : undefined;
  const candidates = useCandidates(
    {
      identityKey: props.identityKey,
      matterId: props.matterId,
      reviewId: props.review.id,
      workspace,
      proposal: proposal ?? null,
      version: version ?? null,
      current:
        !!proposal &&
        !!version &&
        !!workspace &&
        latestVersion(workspace, proposal.id)?.id === version.id,
      blocked: disabled,
      onAccessLost: state.accessLost,
      onStale: state.inspectionStale,
    },
    () => comparisonLock.current(),
  );
  candidateLock.current = candidates.isBlocking;
  const comparison = useCandidateComparison(
    {
      identityKey: props.identityKey,
      principalId: props.principalId,
      matterId: props.matterId,
      reviewId: props.review.id,
      workspace,
      proposal: proposal ?? null,
      version: version ?? null,
      run: candidates.selectedRun,
      upstreamReady: candidates.authorized && !candidates.checking,
      blocked: disabled || candidates.busy || candidates.hasPending,
      onAccessLost: state.accessLost,
      onStale: state.inspectionStale,
    },
    () => candidateLock.current(),
  );
  comparisonLock.current = comparison.isBlocking;
  const controlsDisabled =
    disabled ||
    candidates.busy ||
    candidates.hasPending ||
    comparison.busy ||
    comparison.hasPending;
  return (
    <section
      aria-label="Edit proposals"
      className="proposal-workspace"
      ref={(node) => {
        if (node) state.scope.current = node;
      }}
    >
      <header className="proposal-workspace-heading">
        <div>
          <h3>Edit proposals</h3>
          <p className="muted">
            Compare replacement text with an exact saved passage, then review each version.
          </p>
        </div>
        <button
          className="button secondary"
          disabled={controlsDisabled}
          onClick={() => state.startNew()}
        >
          Propose an edit
        </button>
      </header>
      {state.checking && <p role="status">Checking access and loading proposals…</p>}
      {state.error && (
        <div role="alert">
          <p>{state.error}</p>
          <button className="button secondary" onClick={state.refresh}>
            Try again
          </button>
        </div>
      )}
      {state.notice && (
        <p role="status" className="proposal-feedback">
          {state.notice}
        </p>
      )}
      {state.pending && !state.busy && (
        <button
          className="button secondary"
          disabled={props.blocked || state.checking || !state.authorized}
          onClick={state.retrySaved}
        >
          Retry saved request
        </button>
      )}
      {state.authorized && workspace && (
        <div className="proposal-layout">
          <nav aria-label="Saved edit proposals" className="proposal-list">
            <p className="proposal-list-heading">
              Saved proposals <span>{workspace.proposals.length}</span>
            </p>
            {!workspace.proposals.length && (
              <p className="muted">
                No proposals yet. Start from a finding or choose a passage below.
              </p>
            )}
            {workspace.proposals.map((item) => {
              const finding = props.findings.find((finding) => finding.id === item.findingId);
              const version = latestVersion(workspace, item.id);
              const disposition = version
                ? (currentDecision(workspace, version)?.disposition ?? 'unreviewed')
                : 'unreviewed';
              return (
                <button
                  key={item.id}
                  className="proposal-list-item"
                  aria-label={`Proposal for ${finding?.title ?? 'Saved finding'}`}
                  aria-current={item.id === selectedId ? 'true' : undefined}
                  disabled={controlsDisabled}
                  onClick={() => state.select(item.id)}
                >
                  <strong>{finding?.title ?? 'Saved finding'}</strong>
                  <span>
                    Version {version?.contentVersion} · {statusNames[disposition]}
                  </span>
                </button>
              );
            })}
          </nav>
          <div className="proposal-content">
            {state.revisionConflict && (
              <p role="alert">
                A newer proposal version is available. Your draft is kept below. Cancel revision and
                inspect the current version before starting a new revision.
              </p>
            )}
            {state.selection.kind === 'new' || state.editing ? (
              <ProposalEditor
                draft={state.draft}
                change={state.setDraft}
                findings={props.findings}
                passages={props.passages}
                target={target}
                revising={state.editing}
                disabled={controlsDisabled}
                saveBlocked={state.revisionConflict}
                save={state.save}
                {...(state.editing ? { cancel: () => state.setEditing(false) } : {})}
              />
            ) : proposal ? (
              <ProposalInspector
                candidates={candidates}
                comparison={comparison}
                comparisonBlocked={disabled || candidates.busy || candidates.hasPending}
                principalId={props.principalId}
                workspace={workspace}
                proposal={proposal}
                versionNumber={state.versionNumber}
                setVersionNumber={state.setVersionNumber}
                note={state.decisionNote}
                setNote={state.setDecisionNote}
                disabled={controlsDisabled}
                revise={state.revise}
                decide={state.decide}
                onAccessLost={state.accessLost}
                onStale={state.inspectionStale}
              />
            ) : (
              <p className="muted">
                Choose a saved proposal to inspect its versions and decisions.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
