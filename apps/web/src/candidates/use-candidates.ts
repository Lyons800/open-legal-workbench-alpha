import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  CandidateInspection,
  CandidateWorkspace,
  EditProposalWorkspace,
  ProposalBindingUnsupportedReason,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from '../api.js';
import { validateWorkspace } from '../proposals/model.js';
import {
  activeRun,
  latestRun,
  preparationInput,
  validateAcknowledgement,
  validateCandidateWorkspace,
  validateInspection,
  validateRun,
} from './model.js';
import type { Pending, Props } from './types.js';

const denied = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);
const foreground = () => document.visibilityState !== 'hidden';
const UNCONFIRMED_NOTICE =
  'The outcome is unconfirmed. Retry the saved request to check its outcome.';
type Snapshot = { key: string; workspace: CandidateWorkspace };

/** Reads own disclosure. Uncertain writes retain their original operation and arguments in memory. */
export function useCandidates(props: Props, externallyBlocked: () => boolean = () => false) {
  const scopeKey = JSON.stringify([
    props.identityKey,
    props.matterId,
    props.reviewId,
    props.proposal?.id,
  ]);
  const key = JSON.stringify([
    scopeKey,
    props.workspace?.review.revision,
    props.workspace?.review.inputSetSha256,
    props.version?.id,
    props.version?.contentVersion,
    props.current,
  ]);
  const latest = useRef({ props, scopeKey, key });
  latest.current = { props, scopeKey, key };
  const scope = useRef<HTMLElement | null>(null);
  const generation = useRef(0);
  const previousKey = useRef<string | null>(null);
  const previousScope = useRef<string | null>(null);
  const mounted = useRef(false);
  const readRequest = useRef<AbortController | null>(null);
  const active = useRef<Pending | null>(null);
  const writing = useRef(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [authorizedKey, setAuthorizedKey] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<'checking-target' | 'submitting' | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [inspection, setInspection] = useState<{ key: string; value: CandidateInspection } | null>(
    null,
  );
  const [inspecting, setInspecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unsupportedReason, setUnsupportedReason] = useState<{
    key: string;
    value: ProposalBindingUnsupportedReason;
  } | null>(null);
  const [retry, setRetry] = useState(0);

  function conceal() {
    ++generation.current;
    readRequest.current?.abort();
    setAuthorizedKey(null);
    setInspection(null);
  }
  function accessLost() {
    conceal();
    active.current = null;
    setPending(null);
    setSnapshot(null);
    setError(null);
    setNotice(null);
    latest.current.props.onAccessLost();
  }
  function refresh() {
    conceal();
    setChecking(true);
    setRetry((value) => value + 1);
  }
  async function reauthorize(controller: AbortController, expected = latest.current) {
    const review = expected.props.workspace?.review;
    if (!review || !expected.props.proposal || !expected.props.version)
      throw new Error('Select a saved proposal before preparing a candidate.');
    const [proposals, candidates] = await Promise.all([
      api.editProposals(review.matterId, review.id, controller.signal),
      api.candidateWorkspace(review.matterId, review.id, controller.signal),
    ]);
    validateWorkspace(proposals.workspace, review);
    validateCandidateWorkspace(candidates.workspace, proposals.workspace);
    // A newer authorized review must enter through the parent's shared mutation authority.
    if (proposals.workspace.review.revision !== review.revision) {
      throw new ApiError(409, 'The review changed. Refresh before preparing another candidate.');
    }
    return { proposals: proposals.workspace, candidates: candidates.workspace };
  }
  function problem(problem: unknown) {
    if (denied(problem)) accessLost();
    else {
      conceal();
      setError(errorMessage(problem));
      if (problem instanceof ApiError && problem.status === 409) latest.current.props.onStale();
    }
  }
  useLayoutEffect(() => {
    mounted.current = true;
    const ownGeneration = ++generation.current;
    const controller = new AbortController();
    readRequest.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setAuthorizedKey(null);
    setChecking(true);
    setError(null);
    setInspecting(false);
    setBusy(writing.current);
    if (!writing.current) setStage(null);
    if (previousKey.current !== key) {
      setInspection(null);
      setSelected(null);
      setNotice(null);
      previousKey.current = key;
    }
    if (previousScope.current !== scopeKey) {
      active.current = null;
      setPending(null);
      setNotice(null);
      previousScope.current = scopeKey;
    } else {
      setPending(active.current);
      if (active.current) setNotice(UNCONFIRMED_NOTICE);
      else setNotice((previous) => (previous === UNCONFIRMED_NOTICE ? null : previous));
    }
    async function read() {
      if (
        !foreground() ||
        !latest.current.props.workspace ||
        !latest.current.props.proposal ||
        !latest.current.props.version
      ) {
        setChecking(false);
        return;
      }
      try {
        const { candidates } = await reauthorize(controller);
        if (controller.signal.aborted || ownGeneration !== generation.current || !foreground())
          return;
        setSnapshot({ key, workspace: candidates });
        setAuthorizedKey(key);
        setChecking(false);
        setError(null);
        setSelected((previous) =>
          candidates.runs.some(
            (run) =>
              run.id === previous &&
              run.proposalId === props.proposal?.id &&
              run.proposalContentVersion === props.version?.contentVersion,
          )
            ? previous
            : props.proposal && props.version
              ? (latestRun(candidates.runs, props.proposal.id, props.version.contentVersion)?.id ??
                null)
              : null,
        );
        if (candidates.runs.some((run) => run.proposalId === props.proposal?.id && activeRun(run)))
          timer = setTimeout(() => void read(), 2000);
      } catch (failure) {
        if (controller.signal.aborted || ownGeneration !== generation.current) return;
        setChecking(false);
        problem(failure);
      }
    }
    void read();
    return () => {
      mounted.current = false;
      ++generation.current;
      controller.abort();
      readRequest.current?.abort();
      clearTimeout(timer);
    };
    // Callback identities do not own the disclosure lifecycle.
  }, [key, retry]);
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

  const authorized = foreground() && authorizedKey === key && snapshot?.key === key;
  const workspace = authorized ? snapshot.workspace : null;
  const runs =
    workspace?.runs.filter(
      (run) =>
        run.proposalId === props.proposal?.id &&
        run.proposalContentVersion === props.version?.contentVersion,
    ) ?? [];
  const selectedRun = runs.find((run) => run.id === selected) ?? null;
  const visiblePending = authorized && pending?.scopeKey === scopeKey ? pending : null;
  const canPrepare =
    authorized &&
    !!workspace?.executionEnabled &&
    props.current &&
    !props.blocked &&
    !externallyBlocked() &&
    !busy &&
    !inspecting &&
    !active.current;

  async function submit(command: Pending, proposals: EditProposalWorkspace, ownGeneration: number) {
    const ownScope = command.scopeKey;
    const review = proposals.review;
    active.current = command;
    setPending(command);
    setStage('submitting');
    try {
      // Do not abort a write: a transport timeout cannot prove it did not commit.
      const { run } =
        command.kind === 'prepare'
          ? await api.prepareCandidate(review.matterId, review.id, command.input)
          : await api.cancelCandidate(review.matterId, review.id, command.run.id);
      validateRun(run, proposals);
      if (command.kind === 'prepare') validateAcknowledgement(run, command.input);
      else if (
        run.id !== command.run.id ||
        run.proposalId !== command.run.proposalId ||
        run.proposalContentVersion !== command.run.proposalContentVersion ||
        run.status !== 'cancelled'
      )
        throw new Error('The cancellation response does not match the saved request.');
      if (latest.current.scopeKey !== ownScope) return;
      active.current = null;
      if (!mounted.current) return;
      setPending(null);
      setNotice((previous) => (previous === UNCONFIRMED_NOTICE ? null : previous));
      if (!foreground()) return;
      if (ownGeneration !== generation.current) {
        // Revalidation may have completed before this write committed. Re-read instead of
        // disclosing the late acknowledgement or leaving an empty, nonpolling history behind.
        refresh();
        return;
      }
      setSelected(run.id);
      setNotice(
        command.kind === 'prepare'
          ? 'Preparation requested for this exact proposal version.'
          : 'Cancellation recorded.',
      );
      refresh();
    } catch (failure) {
      if (latest.current.scopeKey !== ownScope) return;
      if (command.kind === 'cancel' && failure instanceof ApiError && failure.status === 409) {
        // Completion can win the same row lock as cancellation. The conflict is not a cancel
        // acknowledgement: independently read the saved run under current full-source authority.
        if (!mounted.current || !foreground() || ownGeneration !== generation.current) return;
        const expected = latest.current;
        const controller = new AbortController();
        readRequest.current?.abort();
        readRequest.current = controller;
        try {
          const { proposals: currentProposals, candidates } = await reauthorize(
            controller,
            expected,
          );
          const { run } = await api.candidateRun(
            review.matterId,
            review.id,
            command.run.id,
            controller.signal,
          );
          validateRun(run, currentProposals);
          if (
            run.id !== command.run.id ||
            run.proposalId !== command.run.proposalId ||
            run.proposalContentVersion !== command.run.proposalContentVersion
          )
            throw new Error('The cancellation response does not match the saved request.');
          if (controller.signal.aborted || ownGeneration !== generation.current || !foreground())
            return;
          if (run.status !== 'completed' && run.status !== 'failed' && run.status !== 'cancelled') {
            setError(errorMessage(failure));
            setNotice(
              'Cancellation conflicts with the current preparation. Refresh or retry the saved cancellation.',
            );
            return;
          }
          active.current = null;
          setPending(null);
          setSelected(run.id);
          setSnapshot({
            key: expected.key,
            workspace: {
              ...candidates,
              runs: candidates.runs.some((item) => item.id === run.id)
                ? candidates.runs.map((item) => (item.id === run.id ? run : item))
                : [...candidates.runs.slice(-99), run],
            },
          });
          setAuthorizedKey(expected.key);
          setNotice(
            run.status === 'completed'
              ? 'Preparation finished before cancellation. The candidate remains unapproved.'
              : run.status === 'failed'
                ? 'Preparation ended before cancellation. Check its failure status.'
                : 'Cancellation already recorded.',
          );
        } catch (reconciliationFailure) {
          if (controller.signal.aborted || ownGeneration !== generation.current || !foreground())
            return;
          if (denied(reconciliationFailure)) accessLost();
          else {
            // The original cancel remains available until its outcome can be authorized and read.
            setNotice(UNCONFIRMED_NOTICE);
            if (reconciliationFailure instanceof ApiError && reconciliationFailure.status === 409)
              problem(reconciliationFailure);
          }
        }
        return;
      }
      if (denied(failure)) {
        active.current = null;
        if (mounted.current && foreground()) accessLost();
      } else if (failure instanceof ApiError && failure.status < 500) {
        active.current = null;
        if (!mounted.current) return;
        setPending(null);
        setNotice((previous) => (previous === UNCONFIRMED_NOTICE ? null : previous));
        if (ownGeneration === generation.current && foreground()) problem(failure);
      } else if (mounted.current && foreground() && ownGeneration === generation.current) {
        setNotice(UNCONFIRMED_NOTICE);
      }
    }
  }
  async function act(command?: Pending) {
    if (
      writing.current ||
      externallyBlocked() ||
      !authorized ||
      latest.current.props.blocked ||
      (!command && !canPrepare) ||
      (command && command.scopeKey !== latest.current.scopeKey)
    )
      return;
    writing.current = true;
    setBusy(true);
    setStage(command ? 'submitting' : 'checking-target');
    setError(null);
    setNotice(null);
    setUnsupportedReason(null);
    const expected = latest.current;
    if (!expected.props.proposal || !expected.props.version) {
      writing.current = false;
      setBusy(false);
      setStage(null);
      return;
    }
    const proposal = expected.props.proposal;
    const version = expected.props.version;
    const ownGeneration = ++generation.current;
    readRequest.current?.abort();
    const controller = new AbortController();
    readRequest.current = controller;
    try {
      const { proposals, candidates } = await reauthorize(controller, expected);
      if (
        controller.signal.aborted ||
        ownGeneration !== generation.current ||
        !foreground() ||
        latest.current.props.blocked ||
        externallyBlocked()
      )
        return;
      if (!command) {
        if (!candidates.executionEnabled) {
          refresh();
          return;
        }
        const { inspection: binding } = await api.inspectProposalSourceBinding(
          proposals.review.matterId,
          proposals.review.id,
          proposal.id,
          version.contentVersion,
          controller.signal,
        );
        if (
          controller.signal.aborted ||
          ownGeneration !== generation.current ||
          !foreground() ||
          latest.current.props.blocked ||
          externallyBlocked()
        )
          return;
        if (binding.status === 'unsupported') {
          setUnsupportedReason({ key: expected.key, value: binding.reason });
          return;
        }
        command = {
          kind: 'prepare',
          scopeKey: expected.scopeKey,
          input: preparationInput(proposals, proposal, version, binding, crypto.randomUUID()),
        };
      }
      await submit(command, proposals, ownGeneration);
    } catch (failure) {
      if (!controller.signal.aborted && ownGeneration === generation.current && foreground())
        problem(failure);
    } finally {
      writing.current = false;
      if (mounted.current && latest.current.scopeKey === expected.scopeKey) {
        setBusy(false);
        setStage(null);
        // Actions interrupt the serialized poll loop. Reauthorize before resuming it.
        if (ownGeneration === generation.current && foreground()) setRetry((value) => value + 1);
      }
    }
  }
  async function inspect(runId: string) {
    if (!authorized || writing.current || inspecting || active.current || externallyBlocked())
      return;
    const expected = latest.current;
    if (!expected.props.proposal || !expected.props.version) return;
    const proposal = expected.props.proposal;
    const version = expected.props.version;
    const ownGeneration = ++generation.current;
    readRequest.current?.abort();
    const controller = new AbortController();
    readRequest.current = controller;
    setInspecting(true);
    setInspection(null);
    setError(null);
    try {
      const { proposals, candidates } = await reauthorize(controller, expected);
      const { run } = await api.candidateRun(
        proposals.review.matterId,
        proposals.review.id,
        runId,
        controller.signal,
      );
      validateRun(run, proposals);
      const listed = candidates.runs.find((item) => item.id === runId);
      if (
        run.id !== runId ||
        run.proposalId !== proposal.id ||
        run.proposalContentVersion !== version.contentVersion ||
        !listed ||
        listed.proposalId !== run.proposalId ||
        listed.proposalContentVersion !== run.proposalContentVersion ||
        (listed.status === 'completed' && listed.candidateId !== run.candidateId)
      )
        throw new Error(
          'The candidate record does not match this proposal. Refresh before continuing.',
        );
      const { candidate } = await api.inspectCandidate(
        proposals.review.matterId,
        proposals.review.id,
        runId,
        controller.signal,
      );
      validateInspection(candidate, run, proposal);
      if (controller.signal.aborted || ownGeneration !== generation.current || !foreground())
        return;
      setSnapshot({ key: expected.key, workspace: candidates });
      setAuthorizedKey(expected.key);
      setSelected(run.id);
      setInspection({ key: expected.key, value: candidate });
    } catch (failure) {
      if (!controller.signal.aborted && ownGeneration === generation.current && foreground())
        problem(failure);
    } finally {
      if (mounted.current && ownGeneration === generation.current) {
        setInspecting(false);
        setRetry((value) => value + 1);
      }
    }
  }
  return {
    scope,
    authorized,
    checking,
    executionEnabled: workspace?.executionEnabled ?? false,
    runs,
    selectedRun,
    inspection: authorized && inspection?.key === key ? inspection.value : null,
    inspecting,
    busy,
    interactionBlocked: externallyBlocked(),
    stage,
    pending: visiblePending,
    hasPending: active.current?.scopeKey === scopeKey,
    isBlocking: () => writing.current || active.current?.scopeKey === latest.current.scopeKey,
    error: authorized || !checking ? error : null,
    notice: authorized ? notice : null,
    unsupportedReason:
      authorized && unsupportedReason?.key === key ? unsupportedReason.value : null,
    canPrepare,
    prepare: () => void act(),
    retrySaved: () => {
      if (active.current) void act(active.current);
    },
    cancel: (runId: string) => {
      const run = runs.find((item) => item.id === runId);
      if (run && activeRun(run) && !active.current) void act({ kind: 'cancel', scopeKey, run });
    },
    inspect: (runId: string) => void inspect(runId),
    select: (runId: string) => {
      if (!runs.some((run) => run.id === runId) || writing.current || externallyBlocked()) return;
      setSelected(runId);
      setInspection(null);
    },
    refresh,
  };
}
