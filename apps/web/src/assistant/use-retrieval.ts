import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  CreateMatterRetrievalPlanInput,
  CreateMatterRetrievalRunInput,
  MatterAssistantPreflight,
  MatterAssistantResult,
  MatterAssistantRunStatus,
  MatterAssistantSourceResponse,
  MatterRetrievalPlan,
  SourceSpan,
  WorkspaceContract,
} from '@open-legal-workbench/contracts';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import { api, ApiError, errorMessage } from '../api.js';
import type { NavigateWorkspace } from '../WorkspaceLink.js';
import {
  retrievalLocation,
  retrievalPlanLocation,
  retrievalRunLocation,
} from '../workspace-location.js';
import { equalJson } from '../tables/model.js';
import { pendingAssistant, validateSource, validateSpans } from './model.js';
import {
  validateRetrievalHistory,
  validateRetrievalPlan,
  validateRetrievalPreflight,
  validateRetrievalResult,
  validateRetrievalRun,
} from './retrieval-model.js';
export type RetrievalProps = {
  identityKey: string;
  principalId: string;
  matterId: string;
  requestedRunId: string | null;
  requestedPlanId: string | null;
  navigate: NavigateWorkspace;
  onBlockingChange: (blocked: boolean) => void;
};
export type RetrievalCommand = { identityKey: string; principalId: string; matterId: string } & (
  | { kind: 'plan'; input: CreateMatterRetrievalPlanInput }
  | { kind: 'start'; input: CreateMatterRetrievalRunInput }
  | {
      kind: 'cancel';
      run: MatterAssistantRunStatus;
      planId: string;
      planSha256: string;
      input: { operationId: string };
    }
);
type Snapshot = {
  history: WorkspaceContract<'matter-retrieval-run-list'>['items'];
  plan: MatterRetrievalPlan | null;
  run: MatterAssistantRunStatus | null;
  result: MatterAssistantResult | null;
};
const denied = (error: unknown) =>
  error instanceof ApiError &&
  [401, 403, 404].includes(error.status) &&
  error.code !== 'PROCESSING_DENIED';
const invalid = () =>
  new Error(
    'The retrieval acknowledgement could not be verified. Retry the same request before continuing.',
  );
export function useRetrieval(props: RetrievalProps) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [checking, setChecking] = useState(true),
    [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null),
    [tick, setTick] = useState(0);
  const [question, setQuestionValue] = useState(''),
    [profileKey, setProfileValue] = useState(''),
    [invalidated, setInvalidated] = useState(false);
  const [preflight, setPreflight] = useState<MatterAssistantPreflight | null>(null),
    [preflightChecking, setPreflightChecking] = useState(false),
    [preflightError, setPreflightError] = useState<string | null>(null);
  const [pending, setPending] = useState<RetrievalCommand | null>(null),
    [busy, setBusy] = useState(false);
  const [sources, setSources] = useState<Map<string, MatterAssistantSourceResponse>>(
      () => new Map(),
    ),
    [sourceChecking, setSourceChecking] = useState(false),
    [sourceError, setSourceError] = useState<string | null>(null);
  const scope = useRef<HTMLElement | null>(null),
    latest = useRef(props),
    generation = useRef(0),
    preflightGeneration = useRef(0),
    commandGeneration = useRef(0),
    sourceGeneration = useRef(0),
    sourceRead = useRef<AbortController | null>(null),
    active = useRef<RetrievalCommand | null>(null),
    writing = useRef(false),
    edited = useRef(false);
  latest.current = props;
  const identity = JSON.stringify([props.identityKey, props.principalId, props.matterId]),
    location = JSON.stringify([identity, props.requestedRunId, props.requestedPlanId]),
    lastIdentity = useRef(identity),
    lastLocation = useRef(location);
  const dirty =
    invalidated ||
    (question.length > 0 &&
      (!snapshot?.plan || Boolean(snapshot.run) || question !== snapshot.plan.question));
  function block(value: boolean) {
    latest.current.onBlockingChange(value);
  }
  function hideProtected() {
    if (scope.current) scope.current.hidden = true;
  }
  function clearSources() {
    ++sourceGeneration.current;
    sourceRead.current?.abort();
    setSources(new Map());
    setSourceChecking(false);
    setSourceError(null);
  }
  function refresh() {
    hideProtected();
    ++generation.current;
    ++preflightGeneration.current;
    clearSources();
    setSnapshot(null);
    setPreflight(null);
    setProfileValue('');
    setPreflightChecking(false);
    setPreflightError(null);
    setChecking(true);
    setError(null);
    setTick((v) => v + 1);
  }
  function evict() {
    hideProtected();
    ++generation.current;
    ++preflightGeneration.current;
    ++commandGeneration.current;
    active.current = null;
    writing.current = false;
    edited.current = false;
    setPending(null);
    setBusy(false);
    clearSources();
    setSnapshot(null);
    setPreflight(null);
    setPreflightChecking(false);
    setPreflightError(null);
    setQuestionValue('');
    setProfileValue('');
    setInvalidated(false);
    setNotice(null);
    setChecking(false);
    setError('This work or one of its sources is unavailable. Refresh to check current access.');
    block(false);
  }
  useLayoutEffect(() => {
    if (lastIdentity.current === identity && lastLocation.current === location) return;
    const identityChanged = lastIdentity.current !== identity;
    lastIdentity.current = identity;
    lastLocation.current = location;
    if (identityChanged) {
      ++commandGeneration.current;
      active.current = null;
      writing.current = false;
      setPending(null);
      setBusy(false);
    }
    if (!active.current) {
      edited.current = false;
      setQuestionValue('');
      setProfileValue('');
      setInvalidated(false);
      setNotice(null);
      clearSources();
      block(false);
    }
  }, [identity, location]);
  useLayoutEffect(() => {
    const current = ++generation.current,
      controller = new AbortController();
    setSnapshot(null);
    setPreflight(null);
    setChecking(true);
    setError(null);
    clearSources();
    if (document.visibilityState === 'hidden')
      return () => {
        ++generation.current;
        controller.abort();
      };
    void (async () => {
      const history = await api.retrievalRuns(props.matterId, controller.signal);
      validateRetrievalHistory(history, props.matterId);
      let plan: MatterRetrievalPlan | null = null,
        run: MatterAssistantRunStatus | null = null,
        result: MatterAssistantResult | null = null;
      if (props.requestedRunId && props.requestedPlanId)
        throw new Error('Choose one exact retrieval request or preview.');
      if (props.requestedRunId) {
        const response = await api.retrievalRun(
          props.matterId,
          props.requestedRunId,
          controller.signal,
        );
        await validateRetrievalPlan(response.plan, props.matterId);
        validateRetrievalRun(response.run, response.plan, props.matterId, props.requestedRunId);
        plan = response.plan;
        run = response.run;
        if (run.status === 'completed') {
          const answered = await api.retrievalResult(props.matterId, run.id, controller.signal);
          if (!equalJson(answered.plan, plan) || !equalJson(answered.run, run))
            throw new Error('This request changed during inspection. Refresh before continuing.');
          await validateRetrievalResult(answered.result, run, plan);
          result = answered.result;
        }
      } else if (props.requestedPlanId) {
        const response = await api.retrievalPlan(
          props.matterId,
          props.requestedPlanId,
          controller.signal,
        );
        await validateRetrievalPlan(response.plan, props.matterId, props.requestedPlanId);
        plan = response.plan;
      }
      if (current !== generation.current || controller.signal.aborted) return;
      if (!edited.current) setQuestionValue(run ? '' : (plan?.question ?? ''));
      setSnapshot({ history: history.items, plan, run, result });
      setChecking(false);
    })().catch((cause: unknown) => {
      if (current !== generation.current || controller.signal.aborted) return;
      if (denied(cause)) evict();
      else {
        setError(errorMessage(cause));
        setChecking(false);
      }
    });
    return () => {
      ++generation.current;
      controller.abort();
    };
  }, [location, tick]);
  // Imperative hiding covers the event-to-commit gap; this commit contains only cleared/loading data.
  useLayoutEffect(() => {
    if (scope.current) scope.current.hidden = false;
  }, [checking, error, tick, location, snapshot]);
  useEffect(() => {
    const recheck = () => refresh();
    const hide = () => {
      hideProtected();
      ++generation.current;
      clearSources();
      setSnapshot(null);
      setPreflight(null);
      setChecking(true);
    };
    window.addEventListener('focus', recheck);
    window.addEventListener('pageshow', recheck);
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      window.removeEventListener('pageshow', recheck);
      window.removeEventListener('pagehide', hide);
      document.removeEventListener('visibilitychange', recheck);
      ++generation.current;
      sourceRead.current?.abort();
    };
  }, []);
  const available =
    !checking && !error && snapshot !== null && document.visibilityState !== 'hidden';
  const plan = snapshot?.plan ?? null;
  useLayoutEffect(() => {
    const current = ++preflightGeneration.current,
      controller = new AbortController();
    setPreflight(null);
    setPreflightError(null);
    setPreflightChecking(false);
    if (!available || snapshot?.run || !plan || plan.outcome !== 'ready' || invalidated)
      return () => controller.abort();
    setPreflightChecking(true);
    void api
      .retrievalPreflight(props.matterId, plan.id, controller.signal)
      .then(async (response) => {
        await validateRetrievalPreflight(response, plan, props.matterId);
        if (current === preflightGeneration.current && !controller.signal.aborted)
          setPreflight(response.preflight);
      })
      .catch((cause: unknown) => {
        if (current !== preflightGeneration.current || controller.signal.aborted) return;
        if (denied(cause)) evict();
        else setPreflightError(errorMessage(cause));
      })
      .finally(() => {
        if (current === preflightGeneration.current && !controller.signal.aborted)
          setPreflightChecking(false);
      });
    return () => controller.abort();
  }, [available, plan, snapshot?.run, invalidated]);
  useEffect(() => {
    if (!available || !snapshot?.run || !pendingAssistant(snapshot.run) || pending || busy || dirty)
      return;
    const timer = window.setTimeout(refresh, 1500);
    return () => window.clearTimeout(timer);
  }, [available, snapshot, pending, busy, dirty]);
  useLayoutEffect(() => block(Boolean(pending) || dirty), [pending, dirty]);
  async function perform(command: RetrievalCommand) {
    if (writing.current || !available || (active.current && active.current !== command)) return;
    const issued = commandGeneration.current;
    active.current = command;
    writing.current = true;
    setPending(command);
    setBusy(true);
    setNotice(null);
    block(true);
    const current = () =>
      issued === commandGeneration.current &&
      latest.current.identityKey === command.identityKey &&
      latest.current.principalId === command.principalId &&
      latest.current.matterId === command.matterId &&
      active.current === command &&
      scope.current?.isConnected;
    try {
      if (command.kind === 'plan') {
        const response = await api.createRetrievalPlan(command.matterId, command.input);
        await validateRetrievalPlan(response.plan, command.matterId, command.input.planId);
        if (
          response.plan.requestedBy !== command.principalId ||
          response.plan.question !== command.input.question
        )
          throw invalid();
        if (!current()) return;
        active.current = null;
        setPending(null);
        edited.current = false;
        setInvalidated(false);
        setQuestionValue('');
        block(false);
        latest.current.navigate(retrievalPlanLocation(command.matterId, response.plan.id));
        setNotice('Passages saved for inspection. No question has been sent to a processor.');
      } else {
        const response =
          command.kind === 'start'
            ? await api.createRetrievalRun(command.matterId, command.input)
            : await api.cancelRetrievalRun(command.matterId, command.run.id, command.input);
        await validateRetrievalPlan(response.plan, command.matterId);
        validateRetrievalRun(
          response.run,
          response.plan,
          command.matterId,
          command.kind === 'start' ? command.input.runId : command.run.id,
        );
        if (
          command.kind === 'start' &&
          (response.plan.id !== command.input.planId ||
            response.plan.planSha256 !== command.input.planSha256 ||
            response.run.requestedBy !== command.principalId ||
            response.run.profileId !== command.input.profileId ||
            response.run.configurationSha256 !== command.input.configurationSha256)
        )
          throw invalid();
        if (
          command.kind === 'cancel' &&
          (response.plan.id !== command.planId ||
            response.plan.planSha256 !== command.planSha256 ||
            response.run.manifestSha256 !== command.run.manifestSha256 ||
            response.run.question !== command.run.question ||
            response.run.requestedBy !== command.run.requestedBy ||
            response.run.profileId !== command.run.profileId ||
            response.run.configurationSha256 !== command.run.configurationSha256 ||
            !equalJson(response.run.sources, command.run.sources))
        )
          throw invalid();
        if (!current()) return;
        active.current = null;
        setPending(null);
        edited.current = false;
        setInvalidated(false);
        setQuestionValue('');
        block(false);
        latest.current.navigate(retrievalRunLocation(command.matterId, response.run.id));
        setNotice(
          command.kind === 'start'
            ? 'Request saved with the exact inspected passages. No note is saved automatically.'
            : response.run.status === 'cancelled'
              ? 'Cancellation recorded. Processing already sent may still complete or incur cost.'
              : 'The current request state is confirmed.',
        );
      }
      refresh();
    } catch (cause: unknown) {
      if (!current()) return;
      if (denied(cause)) evict();
      else if (
        cause instanceof ApiError &&
        (cause.status < 500 || (cause.status === 503 && cause.code === 'PROCESSOR_UNAVAILABLE'))
      ) {
        active.current = null;
        setPending(null);
        setNotice(errorMessage(cause));
        block(dirty);
        if (
          [409, 412].includes(cause.status) ||
          cause.code === 'PROCESSING_DENIED' ||
          cause.code === 'PROCESSOR_UNAVAILABLE'
        )
          refresh();
      } else
        setNotice(
          'The outcome is unconfirmed. This tab kept the exact operation. Retry the same request before continuing.',
        );
    } finally {
      if (issued === commandGeneration.current) {
        writing.current = false;
        setBusy(false);
      }
    }
  }
  function findPassages() {
    if (!available || pending || busy || !question.trim()) return;
    const input = { planId: crypto.randomUUID(), operationId: crypto.randomUUID(), question };
    try {
      parseContract('create-matter-retrieval-plan-input', input);
      void perform({
        kind: 'plan',
        identityKey: props.identityKey,
        principalId: props.principalId,
        matterId: props.matterId,
        input,
      });
    } catch {
      setNotice('Enter a question of up to 2,000 characters before finding passages.');
    }
  }
  function start() {
    const profile = preflight?.profiles.find(
      (p) => `${p.id}:${p.configurationSha256}` === profileKey,
    );
    if (
      !available ||
      pending ||
      busy ||
      snapshot?.run ||
      invalidated ||
      !plan ||
      plan.outcome !== 'ready' ||
      plan.requestedBy !== props.principalId ||
      question !== plan.question ||
      !preflight?.executionEnabled ||
      !profile?.available ||
      !profile.processingAllowed ||
      preflightChecking
    )
      return;
    const input = {
      runId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      planId: plan.id,
      planSha256: plan.planSha256,
      profileId: profile.id,
      configurationSha256: profile.configurationSha256,
    };
    try {
      parseContract('create-matter-retrieval-run-input', input);
      void perform({
        kind: 'start',
        identityKey: props.identityKey,
        principalId: props.principalId,
        matterId: props.matterId,
        input,
      });
    } catch {
      setNotice('Inspect the exact passages and processor before requesting an answer.');
    }
  }
  function cancel() {
    const run = snapshot?.run;
    if (
      !available ||
      pending ||
      busy ||
      !run ||
      !plan ||
      !pendingAssistant(run) ||
      run.requestedBy !== props.principalId
    )
      return;
    void perform({
      kind: 'cancel',
      identityKey: props.identityKey,
      principalId: props.principalId,
      matterId: props.matterId,
      run,
      planId: plan.id,
      planSha256: plan.planSha256,
      input: { operationId: crypto.randomUUID() },
    });
  }
  async function inspectSource(
    documentId: string,
    span: SourceSpan | null = null,
  ): Promise<MatterAssistantSourceResponse | null> {
    const run = snapshot?.run;
    if (!available || !plan || !run || !run.sources.some((s) => s.documentVersionId === documentId))
      return null;
    const issued = ++sourceGeneration.current,
      read = generation.current,
      controller = new AbortController();
    sourceRead.current?.abort();
    sourceRead.current = controller;
    setSourceChecking(true);
    setSourceError(null);
    try {
      const response = await api.retrievalSource(
        props.matterId,
        run.id,
        documentId,
        controller.signal,
      );
      if (response.planSha256 !== plan.planSha256) throw invalid();
      await validateSource(response.source, props.matterId, run.id, run.sources, documentId);
      if (span) await validateSpans([span], run.sources, new Map([[documentId, response.source]]));
      if (
        issued !== sourceGeneration.current ||
        read !== generation.current ||
        controller.signal.aborted
      )
        return null;
      setSources((old) => new Map(old).set(documentId, response.source));
      return response.source;
    } catch (cause: unknown) {
      if (
        issued !== sourceGeneration.current ||
        read !== generation.current ||
        controller.signal.aborted
      )
        return null;
      if (denied(cause)) evict();
      else setSourceError(errorMessage(cause));
      return null;
    } finally {
      if (issued === sourceGeneration.current && read === generation.current)
        setSourceChecking(false);
    }
  }
  function discard() {
    if (pending || busy) return;
    edited.current = false;
    setInvalidated(false);
    setQuestionValue(snapshot?.run ? '' : (snapshot?.plan?.question ?? ''));
    setProfileValue('');
    setNotice(null);
    block(false);
  }
  return {
    scope,
    question: available ? question : '',
    plan: available && (snapshot?.run || !invalidated) ? plan : null,
    preflight: available ? preflight : null,
    profileKey,
    setProfileKey: (value: string) => {
      if (!pending && !busy && available) setProfileValue(value);
    },
    runs: available ? snapshot.history : [],
    run: available ? snapshot.run : null,
    result: available ? snapshot.result : null,
    sources: available ? sources : new Map<string, MatterAssistantSourceResponse>(),
    checking,
    error,
    notice,
    pending,
    busy,
    dirty,
    preflightChecking,
    preflightError,
    sourceChecking,
    sourceError,
    refresh,
    findPassages,
    start,
    cancel,
    inspectSource,
    discard,
    retry: () => {
      if (active.current) void perform(active.current);
    },
    setQuestion(value: string) {
      if (pending || busy || !available) return;
      edited.current = true;
      setQuestionValue(value);
      setInvalidated(true);
      setPreflight(null);
      setProfileValue('');
      block(true);
    },
    newQuestion() {
      if (!pending && !dirty && available) props.navigate(retrievalLocation(props.matterId));
    },
    selectRun(id: string) {
      if (!pending && !dirty && available && snapshot.history.some((item) => item.run.id === id))
        props.navigate(retrievalRunLocation(props.matterId, id));
    },
  };
}
export type RetrievalState = ReturnType<typeof useRetrieval>;
