import { useLayoutEffect, useRef, useState } from 'react';
import type {
  EditProposal,
  EditProposalVersion,
  EditProposalWorkspace,
  ProposalBindingUnsupportedReason,
  ProposalSourceBindingInspection,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { api, ApiError } from '../api.js';

const unsupported: Record<ProposalBindingUnsupportedReason, string> = {
  non_docx: 'This source is text, so there is no original DOCX target to inspect.',
  unsupported_extractor: 'This extraction is not supported for DOCX target inspection.',
  extraction_reproduction_mismatch:
    'The saved extraction could not be reproduced from the original DOCX.',
  protected_document:
    'The original DOCX has document protection. Target inspection is unavailable.',
  unsupported_target:
    'This passage uses document content that target inspection does not support yet.',
  generated_boundary:
    'This passage includes an extraction boundary rather than one DOCX text range.',
  unsupported_replacement: 'This replacement is not supported for DOCX target inspection.',
};
type State =
  | { key: string; status: 'idle' | 'loading' | 'error' }
  | { key: string; status: 'complete'; inspection: ProposalSourceBindingInspection };

export function ProposalSourceBinding({
  workspace,
  proposal,
  version,
  current,
  disabled,
  onAccessLost,
  onStale,
}: {
  workspace: EditProposalWorkspace;
  proposal: EditProposal;
  version: EditProposalVersion;
  current: boolean;
  disabled: boolean;
  onAccessLost: () => void;
  onStale: () => void;
}) {
  const key = JSON.stringify([
    workspace.review.matterId,
    workspace.review.id,
    workspace.review.revision,
    workspace.review.inputSetSha256,
    proposal.id,
    proposal.target,
    version.id,
    version.contentVersion,
    version.replacementSha256,
  ]);
  const enabled = current && !disabled;
  const [state, setState] = useState<State>({ key, status: 'idle' });
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  useLayoutEffect(() => {
    ++generation.current;
    request.current?.abort();
    setState({ key, status: 'idle' });
    return () => {
      ++generation.current;
      request.current?.abort();
    };
  }, [key, enabled]);
  const visible = enabled && state.key === key ? state : null;
  async function inspect() {
    if (!enabled || visible?.status === 'loading') return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const ownGeneration = ++generation.current;
    setState({ key, status: 'loading' });
    try {
      const { inspection } = await api.inspectProposalSourceBinding(
        workspace.review.matterId,
        workspace.review.id,
        proposal.id,
        version.contentVersion,
        controller.signal,
      );
      if (controller.signal.aborted || ownGeneration !== generation.current) return;
      const span = inspection.sourceSpan;
      if (
        inspection.reviewId !== workspace.review.id ||
        inspection.reviewRevision !== workspace.review.revision ||
        inspection.inputSetSha256 !== workspace.review.inputSetSha256 ||
        inspection.proposalId !== proposal.id ||
        inspection.proposalVersionId !== version.id ||
        inspection.proposalContentVersion !== version.contentVersion ||
        inspection.replacementSha256 !== version.replacementSha256 ||
        Object.keys(span).length !== Object.keys(proposal.target).length ||
        !Object.keys(proposal.target).every(
          (field) => span[field as keyof SourceSpan] === proposal.target[field as keyof SourceSpan],
        )
      ) {
        setState({ key, status: 'idle' });
        onStale();
        return;
      }
      if (
        inspection.status === 'resolved' &&
        (inspection.target.paragraphEndByte <= inspection.target.paragraphStartByte ||
          inspection.target.startByte >= inspection.target.endByte ||
          inspection.target.paragraphStartByte + inspection.target.startByte !== span.startByte ||
          inspection.target.paragraphStartByte + inspection.target.endByte !== span.endByte ||
          span.endByte > inspection.target.paragraphEndByte)
      ) {
        setState({ key, status: 'error' });
        return;
      }
      setState({ key, status: 'complete', inspection });
    } catch (error) {
      if (controller.signal.aborted || ownGeneration !== generation.current) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        setState({ key, status: 'idle' });
        onAccessLost();
      } else if (error instanceof ApiError && error.status === 409) {
        setState({ key, status: 'idle' });
        onStale();
      } else setState({ key, status: 'error' });
    }
  }
  const inspection = visible?.status === 'complete' ? visible.inspection : null;
  return (
    <section
      className="proposal-source-inspection"
      aria-label="DOCX target inspection"
      aria-busy={visible?.status === 'loading'}
    >
      <div className="proposal-source-inspection-heading">
        <h4>DOCX target</h4>
        <button
          type="button"
          className="button secondary"
          disabled={!enabled || visible?.status === 'loading'}
          onClick={() => void inspect()}
        >
          {visible?.status === 'error'
            ? 'Retry target inspection'
            : inspection
              ? 'Inspect DOCX target again'
              : 'Inspect DOCX target'}
        </button>
      </div>
      {!current ? (
        <p className="muted">Target inspection is available on the current proposal version.</p>
      ) : (
        <>
          {!visible || visible.status === 'idle' ? (
            <p className="muted">Check where this saved passage belongs in the original DOCX.</p>
          ) : null}
          {visible?.status === 'loading' && <p role="status">Checking the original DOCX target…</p>}
          {visible?.status === 'error' && (
            <p role="alert">The DOCX target could not be checked. Retry the inspection.</p>
          )}
          {inspection?.status === 'unsupported' && (
            <div role="status">
              <p>Target unavailable</p>
              <p className="muted">{unsupported[inspection.reason]}</p>
            </div>
          )}
          {inspection?.status === 'resolved' && (
            <div role="status">
              <p>Passage located in the original DOCX</p>
              <p className="muted">
                Main document · Paragraph {inspection.target.path[2]?.sameNameIndex}
              </p>
            </div>
          )}
          {inspection && (
            <p className="proposal-boundary">
              This location check applies to Version {version.contentVersion}. The source document
              is unchanged.
            </p>
          )}
          {inspection?.status === 'resolved' && (
            <details className="review-provenance proposal-inspection-provenance">
              <summary>DOCX target details</summary>
              <dl>
                <dt>Package part</dt>
                <dd>{inspection.target.partUri}</dd>
                <dt>Paragraph path</dt>
                <dd>
                  {inspection.target.path
                    .map((step) => `${step.localName}[${step.sameNameIndex}]`)
                    .join(' / ')}
                </dd>
                <dt>Paragraph bytes in extracted text</dt>
                <dd>
                  {inspection.target.paragraphStartByte}–{inspection.target.paragraphEndByte}, end
                  excluded
                </dd>
                <dt>Passage bytes within paragraph</dt>
                <dd>
                  {inspection.target.startByte}–{inspection.target.endByte}, end excluded
                </dd>
                <dt>Paragraph text SHA-256</dt>
                <dd>{inspection.target.paragraphTextSha256}</dd>
                <dt>Paragraph XML SHA-256</dt>
                <dd>{inspection.target.nodeSha256}</dd>
              </dl>
            </details>
          )}
        </>
      )}
    </section>
  );
}
