import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  EditProposalDisposition,
  EditProposalMutation,
  EditProposalWorkspace,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from '../api.js';
import { latestVersion, validateWorkspace } from './model.js';
import type { Pending, Props, Selection } from './types.js';
import { blankDraft } from './types.js';

const denied = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);

/** A pending write retains its exact arguments until a definitive response reconciles its outcome. */
export function useProposals(props: Props, externallyBlocked: () => boolean = () => false) {
  const [workspace, setWorkspace] = useState<EditProposalWorkspace | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [selection, setSelection] = useState<Selection>({ kind: 'new' });
  const [draft, setDraft] = useState(blankDraft);
  const [editing, setEditing] = useState(false);
  const [editingBase, setEditingBase] = useState<number | null>(null);
  const [versionNumber, setVersionNumber] = useState<number | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const active = useRef<Pending | null>(null);
  const writing = useRef(false);
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const scope = useRef<HTMLElement | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const consumedEntry = useRef<number | null>(null);

  function accessLost() {
    ++generation.current;
    request.current?.abort();
    setAuthorized(false);
    setWorkspace(null);
    setDraft(blankDraft());
    setDecisionNote('');
    setEditing(false);
    setPending(null);
    active.current = null;
    setNotice(null);
    setError(null);
    latest.current.onAccessLost();
  }
  function refresh() {
    ++generation.current;
    request.current?.abort();
    setAuthorized(false);
    setChecking(true);
    setRetry((value) => value + 1);
  }
  function publish(next: EditProposalWorkspace) {
    validateWorkspace(next, latest.current.review);
    if (
      workspace &&
      selection.kind === 'proposal' &&
      latestVersion(workspace, selection.id)?.contentVersion !==
        latestVersion(next, selection.id)?.contentVersion
    ) {
      setDecisionNote('');
    }
    setWorkspace(next);
    setAuthorized(true);
    if (!latest.current.blocked && next.review.revision > latest.current.review.revision)
      latest.current.onReviewChanged(next.review);
  }
  useLayoutEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    request.current = controller;
    setAuthorized(false);
    setChecking(true);
    setError(null);
    void api
      .editProposals(props.matterId, props.review.id, controller.signal)
      .then((response) => {
        if (controller.signal.aborted || current !== generation.current) return;
        publish(response.workspace);
      })
      .catch((problem: unknown) => {
        if (controller.signal.aborted || current !== generation.current) return;
        if (denied(problem)) accessLost();
        else setError(errorMessage(problem));
      })
      .finally(() => {
        if (!controller.signal.aborted && current === generation.current) setChecking(false);
      });
    return () => {
      ++generation.current;
      controller.abort();
    };
    // Public callback identities do not own the request lifecycle.
  }, [props.matterId, props.review.id, props.review.inputSetSha256, props.review.revision, retry]);
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState !== 'hidden') refresh();
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);
  useLayoutEffect(() => {
    const entry = props.entry;
    if (!entry || consumedEntry.current === entry.serial) return;
    consumedEntry.current = entry.serial;
    if (active.current || externallyBlocked()) {
      setNotice('Resolve the saved request before starting another proposal.');
      return;
    }
    startNew(entry.findingId);
  }, [props.entry?.serial, props.entry?.findingId]);

  function startNew(findingId = latest.current.findings[0]?.id ?? '') {
    if (writing.current || active.current || externallyBlocked()) return;
    const finding = latest.current.findings.find((item) => item.id === findingId);
    const spanId =
      finding?.spanIds.find((id) => latest.current.passages.some((item) => item.span.id === id)) ??
      '';
    setSelection({ kind: 'new' });
    setDraft(blankDraft(findingId, spanId));
    setVersionNumber(null);
    setEditing(false);
    setDecisionNote('');
    setNotice(null);
  }
  function select(id: string) {
    if (writing.current || active.current || externallyBlocked()) return;
    setSelection({ kind: 'proposal', id });
    setEditing(false);
    setVersionNumber(null);
    setDecisionNote('');
    setNotice(null);
  }
  function revise() {
    if (
      !workspace ||
      selection.kind !== 'proposal' ||
      active.current ||
      writing.current ||
      externallyBlocked()
    )
      return;
    const proposal = workspace.proposals.find((item) => item.id === selection.id);
    const version = latestVersion(workspace, selection.id);
    if (!proposal || !version) return;
    setDraft({
      findingId: proposal.findingId,
      spanId: proposal.target.id,
      replacementText: version.replacementText,
      rationale: version.rationale,
    });
    setEditing(true);
    setEditingBase(version.contentVersion);
    setVersionNumber(null);
    setNotice(null);
  }
  async function perform(command: Pending) {
    if (writing.current || !authorized || checking || latest.current.blocked || externallyBlocked())
      return;
    writing.current = true;
    const commandReview = { ...latest.current.review, revision: command.input.expectedRevision };
    const current = ++generation.current;
    request.current?.abort();
    active.current = command;
    setPending(command);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const matterId = latest.current.matterId;
      const reviewId = latest.current.review.id;
      const result: EditProposalMutation =
        command.kind === 'create'
          ? await api.createEditProposal(matterId, reviewId, command.input)
          : command.kind === 'revise'
            ? await api.reviseEditProposal(matterId, reviewId, command.proposalId, command.input)
            : await api.decideEditProposal(matterId, reviewId, command.proposalId, command.input);
      if (!scope.current?.isConnected) return;
      // A newer read cannot invalidate acknowledgement of an older, committed command.
      validateWorkspace(result.workspace, commandReview);
      const proposal = result.workspace.proposals.find(
        (item) => item.id === result.receipt.proposalId,
      );
      const version = result.workspace.versions.find(
        (item) =>
          item.proposalId === result.receipt.proposalId &&
          item.contentVersion === result.receipt.contentVersion,
      );
      if (
        result.receipt.operationId !== command.input.operationId ||
        !proposal ||
        !version ||
        result.receipt.reviewRevision > result.workspace.review.revision ||
        result.receipt.reviewRevision !== command.input.expectedRevision + 1 ||
        (command.kind === 'create'
          ? proposal.findingId !== command.input.findingId ||
            proposal.target.id !== command.input.spanId
          : proposal.id !== command.proposalId) ||
        (command.kind !== 'decide' &&
          (version.replacementText !== command.input.replacementText ||
            version.rationale !== command.input.rationale ||
            version.reviewRevision !== result.receipt.reviewRevision ||
            version.contentVersion !==
              (command.kind === 'create' ? 1 : command.input.expectedContentVersion + 1))) ||
        (command.kind === 'create' && proposal.reviewRevision !== result.receipt.reviewRevision)
      )
        throw new Error(
          'The saved request could not be verified. Retry the same request to check its outcome.',
        );
      if (
        command.kind === 'decide' &&
        (version.contentVersion !== command.input.proposalContentVersion ||
          !result.workspace.decisions.some(
            (decision) =>
              decision.proposalId === proposal.id &&
              decision.reviewRevision === result.receipt.reviewRevision &&
              decision.proposalContentVersion === command.input.proposalContentVersion &&
              decision.disposition === command.input.disposition &&
              decision.note === command.input.note,
          ))
      )
        throw new Error(
          'The saved decision could not be verified. Retry the same request to check its outcome.',
        );
      active.current = null;
      setPending(null);
      setDraft(blankDraft());
      setDecisionNote('');
      setEditing(false);
      setVersionNumber(null);
      setSelection({ kind: 'proposal', id: proposal.id });
      if (current !== generation.current) {
        // The current read (or next Activity activation) owns disclosure. Keep its snapshot.
        return;
      }
      publish(result.workspace);
      setNotice(
        command.kind === 'decide'
          ? 'Proposal decision recorded for this exact version.'
          : 'Proposal text saved. The source document is unchanged.',
      );
    } catch (problem) {
      if (!scope.current?.isConnected) return;
      if (denied(problem)) accessLost();
      else if (problem instanceof ApiError && problem.status < 500) {
        active.current = null;
        setPending(null);
        setNotice(
          problem.status === 409
            ? 'The review changed. Your draft has been kept. Check the latest version before saving again.'
            : errorMessage(problem),
        );
        refresh();
      } else {
        // A network, 5xx or invalid acknowledgement cannot prove the write did not commit.
        setNotice(
          'The outcome is unconfirmed. Your exact request has been kept; retry it to check whether it was recorded.',
        );
        if (current !== generation.current) refresh();
      }
    } finally {
      writing.current = false;
      if (scope.current?.isConnected) setBusy(false);
    }
  }
  function save() {
    if (!workspace || active.current) return;
    if (selection.kind === 'new')
      void perform({
        kind: 'create',
        input: {
          operationId: crypto.randomUUID(),
          expectedRevision: workspace.review.revision,
          findingId: draft.findingId,
          spanId: draft.spanId,
          replacementText: draft.replacementText,
          rationale: draft.rationale,
        },
      });
    else {
      const version = latestVersion(workspace, selection.id);
      if (version && version.contentVersion === editingBase)
        void perform({
          kind: 'revise',
          proposalId: selection.id,
          input: {
            operationId: crypto.randomUUID(),
            expectedRevision: workspace.review.revision,
            expectedContentVersion: editingBase,
            replacementText: draft.replacementText,
            rationale: draft.rationale,
          },
        });
    }
  }
  function decide(disposition: EditProposalDisposition) {
    if (!workspace || selection.kind !== 'proposal' || active.current || externallyBlocked())
      return;
    const version = latestVersion(workspace, selection.id);
    if (version)
      void perform({
        kind: 'decide',
        proposalId: selection.id,
        input: {
          operationId: crypto.randomUUID(),
          expectedRevision: workspace.review.revision,
          proposalContentVersion: version.contentVersion,
          disposition,
          ...(decisionNote.trim() ? { note: decisionNote } : {}),
        },
      });
  }
  return {
    workspace,
    authorized,
    checking,
    busy,
    error,
    notice,
    selection,
    draft,
    editing,
    revisionConflict:
      editing &&
      selection.kind === 'proposal' &&
      !!workspace &&
      latestVersion(workspace, selection.id)?.contentVersion !== editingBase,
    versionNumber,
    decisionNote,
    pending,
    scope,
    setDraft,
    setVersionNumber,
    setDecisionNote,
    setEditing,
    startNew,
    select,
    revise,
    save,
    decide,
    refresh,
    accessLost,
    inspectionStale: () => {
      setNotice(
        'The review changed. Check the current proposal version and inspect its target again.',
      );
      refresh();
    },
    retrySaved: () => {
      if (active.current) void perform(active.current);
    },
  };
}
