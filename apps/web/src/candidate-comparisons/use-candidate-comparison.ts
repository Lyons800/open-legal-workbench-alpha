import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import type {
  CandidateComparisonBinding,
  CandidateComparisonWorkspace,
  CandidateObservation,
  CandidateStatus,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from '../api.js';
import { validateWorkspace } from '../proposals/model.js';
import {
  observationInput,
  sameBinding,
  validateComparisonWorkspace,
  validateObservationAcknowledgement,
} from './model.js';
import type { Pending, Props } from './types.js';

const foreground = () => document.visibilityState !== 'hidden';
const denied = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);
const UNCERTAIN =
  'The save outcome is unconfirmed. Retry the saved observation to check its outcome.';
type Draft = {
  binding: CandidateComparisonBinding;
  disposition: CandidateObservation['disposition'] | null;
  notes: string;
};

/** A separately owned comparison read lifecycle and immutable, in-memory observation intent. */
export function useCandidateComparison(
  props: Props,
  externallyBlocked: () => boolean = () => false,
) {
  const base = JSON.stringify([
    props.identityKey,
    props.matterId,
    props.reviewId,
    props.proposal?.id,
    props.version?.id,
  ]);
  const target = useRef<{ base: string; run: CandidateStatus | null }>({ base, run: null });
  if (target.current.base !== base) target.current = { base, run: null };
  if (props.run) target.current.run = props.run.status === 'completed' ? props.run : null;
  const run = target.current.run;
  const scopeKey = JSON.stringify([base, run?.id, run?.candidateId]);
  const key = JSON.stringify([
    scopeKey,
    props.workspace?.review.revision,
    props.workspace?.review.inputSetSha256,
  ]);
  const latest = useRef({ props, run, scopeKey, key });
  latest.current = { props, run, scopeKey, key };
  const previousScope = useRef<string | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const readRequest = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const active = useRef<Pending | null>(null);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    workspace: CandidateComparisonWorkspace;
  } | null>(null);
  const [authorizedKey, setAuthorizedKey] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  function conceal() {
    ++generation.current;
    readRequest.current?.abort();
    setAuthorizedKey(null);
  }
  function refresh() {
    conceal();
    setRetry((value) => value + 1);
  }
  function accessLost() {
    conceal();
    active.current = null;
    setPending(null);
    setSnapshot(null);
    setDraft(null);
    setError(null);
    setNotice(null);
    latest.current.props.onAccessLost();
  }
  function problem(failure: unknown) {
    if (denied(failure)) accessLost();
    else {
      conceal();
      setError(errorMessage(failure));
      if (failure instanceof ApiError && failure.status === 409) latest.current.props.onStale();
    }
  }
  async function read(controller: AbortController, expected = latest.current) {
    const { workspace, proposal, version } = expected.props;
    if (!workspace || !proposal || !version || !expected.run)
      throw new Error('Select a completed candidate before comparing its text.');
    const review = workspace.review;
    const [proposals, status, comparison] = await Promise.all([
      api.editProposals(review.matterId, review.id, controller.signal),
      api.candidateRun(review.matterId, review.id, expected.run.id, controller.signal),
      api.candidateComparison(review.matterId, review.id, expected.run.id, controller.signal),
    ]);
    validateWorkspace(proposals.workspace, review);
    const freshProposal = proposals.workspace.proposals.find((item) => item.id === proposal.id);
    const freshVersion = proposals.workspace.versions.find((item) => item.id === version.id);
    if (
      !freshProposal ||
      !freshVersion ||
      freshVersion.replacementText !== version.replacementText ||
      freshVersion.replacementSha256 !== version.replacementSha256 ||
      !Object.entries(proposal.target).every(
        ([field, value]) => freshProposal.target[field as keyof typeof proposal.target] === value,
      ) ||
      status.run.id !== expected.run.id ||
      status.run.candidateId !== expected.run.candidateId
    )
      throw new Error('The comparison does not match this candidate. Refresh before continuing.');
    await validateComparisonWorkspace(comparison.workspace, {
      proposals: proposals.workspace,
      proposal,
      version,
      run: status.run,
    });
    if (proposals.workspace.review.revision !== review.revision)
      throw new ApiError(409, 'The review changed. Refresh before recording an observation.');
    return comparison.workspace;
  }

  useLayoutEffect(() => {
    mounted.current = true;
    const ownGeneration = ++generation.current;
    const controller = new AbortController();
    readRequest.current = controller;
    setAuthorizedKey(null);
    setChecking(!!run && props.upstreamReady && foreground());
    setBusy(writing.current);
    setError(null);
    if (previousScope.current !== scopeKey) {
      previousScope.current = scopeKey;
      active.current = null;
      setPending(null);
      setDraft(null);
      setNotice(null);
      setSnapshot(null);
    } else {
      setPending(active.current);
      if (active.current) setNotice(UNCERTAIN);
      else setNotice((previous) => (previous === UNCERTAIN ? null : previous));
    }
    if (run && props.upstreamReady && foreground())
      void read(controller)
        .then((workspace) => {
          if (controller.signal.aborted || ownGeneration !== generation.current || !foreground())
            return;
          setSnapshot({ key, workspace });
          setAuthorizedKey(key);
          setChecking(false);
        })
        .catch((failure: unknown) => {
          if (controller.signal.aborted || ownGeneration !== generation.current) return;
          setChecking(false);
          problem(failure);
        });
    return () => {
      mounted.current = false;
      ++generation.current;
      controller.abort();
    };
    // Callback identities do not own the read or uncertain-command lifecycle.
  }, [key, props.upstreamReady, retry]);
  useEffect(() => {
    const visibility = () => {
      if (foreground()) refresh();
      else conceal();
    };
    const focus = () => {
      if (foreground()) refresh();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', focus);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', focus);
    };
  }, []);

  const authorized =
    foreground() && props.upstreamReady && authorizedKey === key && snapshot?.key === key;
  const workspace = authorized ? snapshot.workspace : null;
  const draftStale =
    !!draft && !!workspace && !sameBinding(draft.binding, workspace.comparison.binding);
  const canSave =
    authorized &&
    !props.blocked &&
    !busy &&
    !active.current &&
    !draftStale &&
    !!draft?.disposition &&
    draft.notes.length <= 2_000 &&
    draft.notes.isWellFormed() &&
    !draft.notes.includes('\0') &&
    (draft.disposition !== 'needs-attention' || !!draft.notes.trim()) &&
    (draft.disposition !== 'matches-proposal' || !!workspace?.comparison.textMatches);

  async function save(command?: Pending) {
    if (
      writing.current ||
      externallyBlocked() ||
      !authorized ||
      latest.current.props.blocked ||
      (!command && !canSave) ||
      (command && command.scopeKey !== latest.current.scopeKey)
    )
      return;
    const expected = latest.current;
    const ownGeneration = ++generation.current;
    const controller = new AbortController();
    readRequest.current?.abort();
    readRequest.current = controller;
    writing.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const fresh = await read(controller, expected);
      if (
        controller.signal.aborted ||
        ownGeneration !== generation.current ||
        !foreground() ||
        externallyBlocked() ||
        latest.current.props.blocked
      )
        return;
      if (!command) {
        if (!draft?.disposition || !sameBinding(draft.binding, fresh.comparison.binding))
          throw new Error('The comparison changed. Start a new observation before saving.');
        const input = observationInput(fresh, draft.disposition, draft.notes, crypto.randomUUID());
        parseContract('create-candidate-observation-input', input);
        command = { scopeKey: expected.scopeKey, input };
      }
      active.current = command;
      setPending(command);
      // A browser abort cannot establish that the append did not commit. Retain this exact intent.
      const { record } = await api.saveCandidateObservation(
        expected.props.matterId,
        expected.props.reviewId,
        command.input.binding.runId,
        command.input,
      );
      await validateObservationAcknowledgement(record, command.input, expected.props.principalId);
      if (latest.current.scopeKey !== expected.scopeKey) return;
      active.current = null;
      // A hidden Activity retains form state. A known acknowledgement can evict its draft
      // without disclosing the returned record before the next authorized activation.
      setPending(null);
      setDraft(null);
      if (!mounted.current) return;
      setNotice('Observation saved for this exact candidate and proposal version.');
      if (foreground()) refresh();
    } catch (failure) {
      if (latest.current.scopeKey !== expected.scopeKey) return;
      if (denied(failure)) accessLost();
      else if (failure instanceof ApiError && failure.status < 500) {
        active.current = null;
        if (!mounted.current) return;
        setPending(null);
        if (ownGeneration === generation.current && foreground()) problem(failure);
      } else if (active.current) {
        if (mounted.current && ownGeneration === generation.current && foreground()) {
          setNotice(UNCERTAIN);
          setError(errorMessage(failure));
        }
      } else if (mounted.current && ownGeneration === generation.current && foreground())
        problem(failure);
    } finally {
      writing.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function updateDraft(changes: Partial<Pick<Draft, 'disposition' | 'notes'>>) {
    if (!workspace || props.blocked || writing.current || active.current || draftStale) return;
    setDraft((previous) => ({
      binding: workspace.comparison.binding,
      disposition: null,
      notes: '',
      ...previous,
      ...changes,
    }));
    setNotice(null);
  }
  return {
    authorized,
    checking,
    workspace,
    disposition: authorized ? (draft?.disposition ?? null) : null,
    notes: authorized ? (draft?.notes ?? '') : '',
    setDisposition: (disposition: CandidateObservation['disposition']) =>
      updateDraft({ disposition }),
    setNotes: (notes: string) => updateDraft({ notes }),
    draftStale,
    resetDraft: () => {
      if (!props.blocked && !writing.current && !active.current) setDraft(null);
    },
    busy,
    pending: authorized && pending?.scopeKey === scopeKey ? pending : null,
    hasPending: active.current?.scopeKey === scopeKey,
    isBlocking: () => writing.current || active.current?.scopeKey === latest.current.scopeKey,
    error: authorized || !checking ? error : null,
    notice: authorized ? notice : null,
    canSave,
    save: () => void save(),
    retrySaved: () => {
      if (active.current) void save(active.current);
    },
    refresh,
  };
}
