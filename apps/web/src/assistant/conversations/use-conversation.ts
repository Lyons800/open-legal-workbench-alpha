import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  MatterConversationPlan,
  MatterConversationSourceResponse,
  SourceSpan,
  WorkspaceContract,
} from '@open-legal-workbench/contracts';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import { api, ApiError, errorMessage } from '../../api.js';
import type { NavigateWorkspace } from '../../WorkspaceLink.js';
import {
  conversationLocation,
  conversationPlanLocation,
  conversationThreadLocation,
  conversationTurnLocation,
  matterNoteLocation,
} from '../../workspace-location.js';
import { equalJson } from '../../tables/model.js';
import { validateSpans } from '../model.js';
import type { ConversationNoteDraftValue } from './ConversationNoteDraft.js';
import { useConversationEditorContinuity } from './use-editor-continuity.js';
import { validateConversationNoteMutation } from './note-model.js';
import {
  conversationPlanIsCurrent,
  validateConversationDetail,
  validateConversationIdentity,
  validateConversationList,
  validateConversationPlan,
  validateConversationPlanHistory,
  validateConversationPreflight,
  validateConversationSource,
  validateConversationTurnResponse,
  type ConversationDetail,
  type ConversationTurnSnapshot,
} from './model.js';

export type ConversationProps = {
  identityKey: string;
  principalId: string;
  matterId: string;
  requestedConversationId: string | null;
  requestedTurnId: string | null;
  requestedPlanId: string | null;
  navigate: NavigateWorkspace;
  onBlockingChange: (blocked: boolean) => void;
};
type Profile = WorkspaceContract<'matter-conversation-preflight-value'>['profiles'][number];
type Snapshot = {
  history: WorkspaceContract<'matter-conversation-list'>['conversations'];
  detail: ConversationDetail | null;
  plan: MatterConversationPlan | null;
};
type Owner = {
  identityKey: string;
  principalId: string;
  matterId: string;
  conversationId: string;
  originConversationId: string | null;
};
type Command = Owner &
  (
    | {
        kind: 'preview';
        create: WorkspaceContract<'create-matter-conversation-input'> | null;
        input: WorkspaceContract<'create-matter-conversation-plan-input'>;
        history: ConversationTurnSnapshot[];
      }
    | {
        kind: 'start';
        input: WorkspaceContract<'create-matter-conversation-turn-input'>;
        plan: MatterConversationPlan;
      }
    | { kind: 'cancel'; input: { operationId: string }; row: ConversationTurnSnapshot }
    | {
        kind: 'save-note';
        input: WorkspaceContract<'create-matter-conversation-note-input'>;
        turn: ConversationTurnSnapshot;
        sources: ConversationNoteDraftValue['sources'];
      }
  );
const denied = (error: unknown) =>
  error instanceof ApiError &&
  [401, 403, 404].includes(error.status) &&
  error.code !== 'PROCESSING_DENIED';
const invalid = () =>
  new Error(
    'The exact conversation acknowledgement could not be verified. Retry the same request before continuing.',
  );
const profileIdentity = (profile: Profile) =>
  JSON.stringify([
    profile.id,
    profile.configurationSha256,
    profile.model,
    profile.processingMode,
    profile.declaredProcessingLocation,
    profile.dataPolicyReference,
    profile.storeResponses,
  ]);

export function useConversation(props: ConversationProps & { beforeConceal?: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [checking, setChecking] = useState(true),
    [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null),
    [tick, setTick] = useState(0);
  const [noteDraft, setNoteDraft] = useState<ConversationNoteDraftValue | null>(null);
  const [question, setQuestionValue] = useState(''),
    [invalidated, setInvalidated] = useState(false),
    [profileKey, setProfileValue] = useState('');
  const [preflight, setPreflight] =
      useState<WorkspaceContract<'matter-conversation-preflight-value'> | null>(null),
    [preflightChecking, setPreflightChecking] = useState(false),
    [preflightError, setPreflightError] = useState<string | null>(null);
  const [pending, setPending] = useState<Command | null>(null),
    [busy, setBusy] = useState(false),
    [source, setSource] = useState<{
      turnId: string;
      value: MatterConversationSourceResponse;
      span: SourceSpan;
    } | null>(null),
    [sourceChecking, setSourceChecking] = useState(false),
    [sourceError, setSourceError] = useState<string | null>(null);
  const [inspectedContext, setInspectedContext] = useState<MatterConversationPlan | null>(null),
    [contextChecking, setContextChecking] = useState(false),
    [contextError, setContextError] = useState<string | null>(null);
  const scope = useRef<HTMLElement | null>(null),
    latest = useRef(props),
    generation = useRef(0),
    authorizedGeneration = useRef<number | null>(null),
    commandGeneration = useRef(0),
    preflightGeneration = useRef(0),
    inspectionGeneration = useRef(0),
    active = useRef<Command | null>(null),
    writing = useRef(false),
    edited = useRef(false),
    provisional = useRef<string | null>(null),
    inspectedProfile = useRef<string | null>(null),
    inspectionRead = useRef<AbortController | null>(null);
  latest.current = props;
  const identity = JSON.stringify([props.identityKey, props.principalId, props.matterId]),
    location = JSON.stringify([
      identity,
      props.requestedConversationId,
      props.requestedTurnId,
      props.requestedPlanId,
    ]),
    lastIdentity = useRef(identity),
    lastLocation = useRef(location),
    lastThread = useRef(props.requestedConversationId);
  const dirty =
    Boolean(noteDraft) ||
    invalidated ||
    (question.length > 0 && question !== snapshot?.plan?.question);
  function block(value: boolean) {
    latest.current.onBlockingChange(value);
  }
  function hide() {
    editorView.capture();
    latest.current.beforeConceal?.();
    if (scope.current) scope.current.hidden = true;
  }
  function clearInspections() {
    ++inspectionGeneration.current;
    inspectionRead.current?.abort();
    setSource(null);
    setSourceChecking(false);
    setSourceError(null);
    setInspectedContext(null);
    setContextChecking(false);
    setContextError(null);
  }
  function refresh() {
    hide();
    ++generation.current;
    ++preflightGeneration.current;
    clearInspections();
    setSnapshot(null);
    setPreflight(null);
    setPreflightChecking(false);
    setPreflightError(null);
    setChecking(true);
    setError(null);
    setTick((value) => value + 1);
  }
  function evict() {
    hide();
    editorView.clear();
    ++generation.current;
    ++commandGeneration.current;
    ++preflightGeneration.current;
    active.current = null;
    writing.current = false;
    edited.current = false;
    provisional.current = null;
    inspectedProfile.current = null;
    setPending(null);
    setBusy(false);
    clearInspections();
    setSnapshot(null);
    setPreflight(null);
    setPreflightChecking(false);
    setPreflightError(null);
    setQuestionValue('');
    setNoteDraft(null);
    setProfileValue('');
    setInvalidated(false);
    setNotice(null);
    setChecking(false);
    setError(
      'This conversation or one of its sources is unavailable. Refresh to check current access.',
    );
    block(false);
  }
  useLayoutEffect(() => {
    if (lastIdentity.current === identity && lastLocation.current === location) return;
    const changed =
      lastIdentity.current !== identity ||
      (lastThread.current !== props.requestedConversationId &&
        props.requestedConversationId !== provisional.current);
    lastThread.current = props.requestedConversationId;
    lastIdentity.current = identity;
    lastLocation.current = location;
    if (changed) {
      ++commandGeneration.current;
      active.current = null;
      writing.current = false;
      setPending(null);
      setBusy(false);
      provisional.current = null;
      inspectedProfile.current = null;
    }
    if (!active.current) {
      edited.current = false;
      setQuestionValue('');
      setNoteDraft(null);
      setInvalidated(false);
      setNotice(null);
      clearInspections();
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
    clearInspections();
    if (document.visibilityState === 'hidden')
      return () => {
        ++generation.current;
        controller.abort();
      };
    void (async () => {
      const history = await api.conversations(props.matterId, controller.signal);
      validateConversationList(history, props.matterId, props.principalId);
      const id = props.requestedConversationId ?? provisional.current;
      let detail: ConversationDetail | null = null,
        plan: MatterConversationPlan | null = null;
      if (id) {
        detail = await api.conversation(props.matterId, id, controller.signal);
        await validateConversationDetail(detail, props.matterId, props.principalId, id);
        if (
          props.requestedTurnId &&
          !detail.turns.some((row) => row.turn.id === props.requestedTurnId)
        )
          throw invalid();
        if (props.requestedPlanId) {
          const response = await api.conversationPlan(
            props.matterId,
            id,
            props.requestedPlanId,
            controller.signal,
          );
          validateConversationIdentity(
            response.conversation,
            props.matterId,
            props.principalId,
            id,
          );
          await validateConversationPlan(
            response.plan,
            props.matterId,
            props.principalId,
            id,
            props.requestedPlanId,
          );
          validateConversationPlanHistory(response.plan, detail.turns);
          if (!equalJson(response.conversation, detail.conversation))
            throw new Error(
              'The conversation changed during inspection. Refresh before continuing.',
            );
          plan = response.plan;
        }
      } else if (props.requestedTurnId || props.requestedPlanId) throw invalid();
      if (current !== generation.current || controller.signal.aborted) return;
      authorizedGeneration.current = current;
      if (!edited.current) setQuestionValue(plan?.question ?? '');
      setSnapshot({ history: history.conversations, detail, plan });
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
  useLayoutEffect(() => {
    if (scope.current) scope.current.hidden = false;
  }, [checking, error, tick, location, snapshot]);
  useEffect(() => {
    const recheck = () => refresh(),
      conceal = () => {
        hide();
        ++generation.current;
        clearInspections();
        setSnapshot(null);
        setPreflight(null);
        setChecking(true);
      };
    window.addEventListener('focus', recheck);
    window.addEventListener('pageshow', recheck);
    window.addEventListener('pagehide', conceal);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      window.removeEventListener('pageshow', recheck);
      window.removeEventListener('pagehide', conceal);
      document.removeEventListener('visibilitychange', recheck);
      ++generation.current;
      // Activity disconnects effects during the same-owner session recheck. Preserve
      // an uncertain exact command; identity changes and denial invalidate it explicitly.
      inspectionRead.current?.abort();
    };
  }, []);
  const available =
    !checking && !error && snapshot !== null && document.visibilityState !== 'hidden';
  const authorizationCurrent = useCallback(
    () => authorizedGeneration.current === generation.current,
    [],
  );
  const editorView = useConversationEditorContinuity({
    scope,
    owner: JSON.stringify([
      identity,
      props.requestedConversationId,
      noteDraft?.turnId ?? null,
      noteDraft?.result.contentSha256 ?? null,
    ]),
    checking,
    available,
    authorizationCurrent,
  });
  const detail = snapshot?.detail ?? null,
    plan = snapshot?.plan ?? null;
  const currentPlan = Boolean(
    plan && detail && conversationPlanIsCurrent(plan, detail.conversation) && !invalidated,
  );
  useLayoutEffect(() => {
    const issued = ++preflightGeneration.current,
      controller = new AbortController();
    setPreflight(null);
    setPreflightError(null);
    setPreflightChecking(false);
    if (!available || !plan || plan.outcome !== 'ready' || !currentPlan)
      return () => controller.abort();
    setPreflightChecking(true);
    void api
      .conversationPreflight(props.matterId, plan.conversationId, plan.id, controller.signal)
      .then(async (value) => {
        await validateConversationPreflight(value, plan, props.matterId, props.principalId);
        if (issued !== preflightGeneration.current || controller.signal.aborted) return;
        const previous = value.preflight.profiles.find(
          (option) =>
            profileIdentity(option) === inspectedProfile.current &&
            option.available &&
            option.processingAllowed,
        );
        setProfileValue(
          value.preflight.executionEnabled && previous
            ? `${previous.id}:${previous.configurationSha256}`
            : '',
        );
        if (!previous || !value.preflight.executionEnabled) inspectedProfile.current = null;
        setPreflight(value.preflight);
      })
      .catch((cause: unknown) => {
        if (issued !== preflightGeneration.current || controller.signal.aborted) return;
        inspectedProfile.current = null;
        setProfileValue('');
        if (denied(cause)) evict();
        else setPreflightError(errorMessage(cause));
      })
      .finally(() => {
        if (issued === preflightGeneration.current && !controller.signal.aborted)
          setPreflightChecking(false);
      });
    return () => controller.abort();
  }, [available, plan, currentPlan]);
  useEffect(() => {
    if (!available || detail?.conversation.continuation.reason !== 'pending' || pending || busy)
      return;
    const timer = window.setTimeout(refresh, 1500);
    return () => window.clearTimeout(timer);
  }, [available, detail, pending, busy]);
  useLayoutEffect(() => block(Boolean(pending) || dirty), [pending, dirty]);
  async function perform(command: Command) {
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
      latest.current.requestedConversationId === command.originConversationId &&
      active.current === command &&
      scope.current?.isConnected;
    try {
      if (command.kind === 'preview') {
        if (command.create) {
          const created = await api.createConversation(command.matterId, command.create);
          validateConversationIdentity(
            created.conversation,
            command.matterId,
            command.principalId,
            command.conversationId,
          );
          if (created.conversation.title !== command.create.title) throw invalid();
          if (!current()) return;
          provisional.current = command.conversationId;
        }
        const response = await api.createConversationPlan(
          command.matterId,
          command.conversationId,
          command.input,
        );
        validateConversationIdentity(
          response.conversation,
          command.matterId,
          command.principalId,
          command.conversationId,
        );
        await validateConversationPlan(
          response.plan,
          command.matterId,
          command.principalId,
          command.conversationId,
          command.input.planId,
        );
        validateConversationPlanHistory(response.plan, command.history);
        if (
          response.plan.question !== command.input.question ||
          response.plan.expectedRevision !== command.input.expectedRevision ||
          response.plan.expectedHeadTurnId !== command.input.expectedHeadTurnId
        )
          throw invalid();
        if (!current()) return;
        active.current = null;
        setPending(null);
        edited.current = false;
        setInvalidated(false);
        setQuestionValue('');
        block(false);
        latest.current.navigate(
          conversationPlanLocation(command.matterId, command.conversationId, response.plan.id),
        );
        setNotice('Context saved for inspection. Nothing has been sent to a processor.');
      } else if (command.kind === 'save-note') {
        const response = await api.createConversationNote(
          command.matterId,
          command.conversationId,
          command.turn.turn.id,
          command.input,
        );
        await validateConversationNoteMutation(response, command);
        if (!current()) return;
        active.current = null;
        setPending(null);
        setNoteDraft(null);
        edited.current = false;
        setInvalidated(false);
        setQuestionValue('');
        block(false);
        latest.current.navigate(matterNoteLocation(command.matterId, response.note.id));
        setNotice(
          response.replay
            ? 'Saved note confirmed.'
            : 'Note saved with the original answer and exact citations.',
        );
      } else {
        const response =
          command.kind === 'start'
            ? await api.createConversationTurn(
                command.matterId,
                command.conversationId,
                command.input,
              )
            : await api.cancelConversationTurn(
                command.matterId,
                command.conversationId,
                command.row.turn.id,
                command.input,
              );
        await validateConversationTurnResponse(
          response,
          command.matterId,
          command.principalId,
          command.conversationId,
          command.kind === 'start' ? command.input.turnId : command.row.turn.id,
        );
        if (command.kind === 'start') {
          if (
            !equalJson(response.plan, command.plan) ||
            response.run.id !== command.input.runId ||
            response.run.profileId !== command.input.profileId ||
            response.run.configurationSha256 !== command.input.configurationSha256
          )
            throw invalid();
        } else if (
          !equalJson(response.turn, command.row.turn) ||
          response.plan.planSha256 !== command.row.turn.planSha256 ||
          response.run.manifestSha256 !== command.row.run.manifestSha256 ||
          response.run.question !== command.row.run.question ||
          !equalJson(response.run.sources, command.row.run.sources)
        )
          throw invalid();
        if (!current()) return;
        active.current = null;
        setPending(null);
        edited.current = false;
        setInvalidated(false);
        setQuestionValue('');
        block(false);
        latest.current.navigate(
          conversationTurnLocation(command.matterId, command.conversationId, response.turn.id),
        );
        setNotice(
          command.kind === 'start'
            ? 'Request saved with the exact inspected conversation context.'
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
        block(edited.current || Boolean(noteDraft));
        if (['PROCESSING_DENIED', 'PROCESSOR_UNAVAILABLE'].includes(cause.code ?? '')) {
          inspectedProfile.current = null;
          setProfileValue('');
        }
        if ([409, 412].includes(cause.status) || provisional.current) {
          setInvalidated(true);
          refresh();
        }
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
  const owner = (conversationId: string): Owner => ({
    identityKey: props.identityKey,
    principalId: props.principalId,
    matterId: props.matterId,
    conversationId,
    originConversationId: props.requestedConversationId,
  });
  function preview() {
    if (
      !available ||
      pending ||
      busy ||
      !question.trim() ||
      noteDraft ||
      (detail && !detail.conversation.continuation.allowed)
    )
      return;
    const conversationId = detail?.conversation.id ?? provisional.current ?? crypto.randomUUID();
    const input = {
      planId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      expectedRevision: detail?.conversation.revision ?? 0,
      expectedHeadTurnId: detail?.conversation.headTurnId ?? null,
      question,
    };
    try {
      parseContract('create-matter-conversation-plan-input', input);
      void perform({
        ...owner(conversationId),
        kind: 'preview',
        create:
          detail || provisional.current
            ? null
            : { conversationId, operationId: crypto.randomUUID(), title: 'New conversation' },
        input,
        history: detail?.turns ?? [],
      });
    } catch {
      setNotice('Enter a question of up to 2,000 characters before previewing context.');
    }
  }
  function start() {
    const profile = preflight?.profiles.find(
      (value) => `${value.id}:${value.configurationSha256}` === profileKey,
    );
    if (
      !available ||
      pending ||
      busy ||
      !plan ||
      noteDraft ||
      !currentPlan ||
      plan.outcome !== 'ready' ||
      question !== plan.question ||
      !preflight?.executionEnabled ||
      !profile?.available ||
      !profile.processingAllowed ||
      preflightChecking
    )
      return;
    const input = {
      turnId: crypto.randomUUID(),
      runId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      expectedRevision: plan.expectedRevision,
      expectedHeadTurnId: plan.expectedHeadTurnId,
      planId: plan.id,
      planSha256: plan.planSha256,
      profileId: profile.id,
      configurationSha256: profile.configurationSha256,
    };
    void perform({ ...owner(plan.conversationId), kind: 'start', input, plan });
  }
  function cancel(turnId: string) {
    const row = detail?.turns.find((value) => value.turn.id === turnId);
    if (
      !available ||
      pending ||
      busy ||
      !row ||
      !['queued', 'running'].includes(row.run.status) ||
      row.run.phase === 'unknown'
    )
      return;
    void perform({
      ...owner(row.turn.conversationId),
      kind: 'cancel',
      input: { operationId: crypto.randomUUID() },
      row,
    });
  }
  function beginNote(turnId: string) {
    const row = detail?.turns.find((value) => value.turn.id === turnId);
    if (
      !available ||
      pending ||
      busy ||
      dirty ||
      !detail ||
      !row ||
      row.run.status !== 'completed' ||
      row.result?.outcome !== 'answered' ||
      !detail.conversation.headTurnId
    )
      return;
    clearInspections();
    setNoteDraft({
      turnId,
      turnNumber: row.turn.number,
      title: Array.from(row.run.question).slice(0, 200).join(''),
      body: row.result.answer,
      result: row.result,
      sources: detail.conversation.dependencies,
      expectedRevision: detail.conversation.revision,
      expectedHeadTurnId: detail.conversation.headTurnId,
    });
    setNotice(null);
    block(true);
  }
  function saveNote() {
    const row = detail?.turns.find((value) => value.turn.id === noteDraft?.turnId);
    if (
      !available ||
      pending ||
      busy ||
      !detail ||
      !noteDraft ||
      !row ||
      row.run.status !== 'completed' ||
      row.result?.outcome !== 'answered' ||
      !equalJson(row.result, noteDraft.result) ||
      noteDraft.expectedRevision !== detail.conversation.revision ||
      noteDraft.expectedHeadTurnId !== detail.conversation.headTurnId ||
      !equalJson(noteDraft.sources, detail.conversation.dependencies) ||
      !noteDraft.title.trim() ||
      !noteDraft.body.trim()
    )
      return;
    const input = {
      noteId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      title: noteDraft.title,
      body: noteDraft.body,
      expectedConversationRevision: noteDraft.expectedRevision,
      expectedHeadTurnId: noteDraft.expectedHeadTurnId,
      resultId: noteDraft.result.id,
      resultContentSha256: noteDraft.result.contentSha256,
    };
    try {
      parseContract('create-matter-conversation-note-input', input);
      void perform({
        ...owner(row.turn.conversationId),
        kind: 'save-note',
        input,
        turn: row,
        sources: noteDraft.sources,
      });
    } catch {
      setNotice('Enter a title up to 200 characters and note body up to 12,000 characters.');
    }
  }
  function rebindNote() {
    if (!available || pending || busy || !detail || !noteDraft || !detail.conversation.headTurnId)
      return;
    const row = detail.turns.find((value) => value.turn.id === noteDraft.turnId);
    if (!row || !equalJson(row.result, noteDraft.result)) return;
    setNoteDraft({
      ...noteDraft,
      sources: detail.conversation.dependencies,
      expectedRevision: detail.conversation.revision,
      expectedHeadTurnId: detail.conversation.headTurnId,
    });
    setNotice('Current source binding inspected. Your edited prose is unchanged.');
  }
  async function inspectSource(turnId: string, span: SourceSpan) {
    const row = detail?.turns.find((value) => value.turn.id === turnId);
    if (!available || !row || !detail) return;
    const issued = ++inspectionGeneration.current,
      read = generation.current,
      controller = new AbortController();
    inspectionRead.current?.abort();
    inspectionRead.current = controller;
    setSourceChecking(true);
    setSourceError(null);
    setSource(null);
    setInspectedContext(null);
    try {
      const value = await api.conversationSource(
        props.matterId,
        row.turn.conversationId,
        turnId,
        span.documentVersionId,
        controller.signal,
      );
      await validateConversationSource(
        value,
        row,
        props.matterId,
        span.documentVersionId,
        row.run.sources,
      );
      await validateSpans(
        [span],
        row.run.sources,
        new Map([[span.documentVersionId, value.source]]),
      );
      if (
        issued !== inspectionGeneration.current ||
        read !== generation.current ||
        controller.signal.aborted
      )
        return;
      setSource({ turnId, value: value.source, span });
    } catch (cause: unknown) {
      if (
        issued !== inspectionGeneration.current ||
        read !== generation.current ||
        controller.signal.aborted
      )
        return;
      if (denied(cause)) evict();
      else setSourceError(errorMessage(cause));
    } finally {
      if (issued === inspectionGeneration.current && read === generation.current)
        setSourceChecking(false);
    }
  }
  async function inspectContext(turnId: string) {
    const row = detail?.turns.find((value) => value.turn.id === turnId);
    if (!available || !row || !detail) return;
    const issued = ++inspectionGeneration.current,
      read = generation.current,
      controller = new AbortController();
    inspectionRead.current?.abort();
    inspectionRead.current = controller;
    setContextChecking(true);
    setContextError(null);
    setInspectedContext(null);
    setSource(null);
    try {
      const value = await api.conversationTurn(
        props.matterId,
        row.turn.conversationId,
        turnId,
        controller.signal,
      );
      await validateConversationTurnResponse(
        value,
        props.matterId,
        props.principalId,
        row.turn.conversationId,
        turnId,
      );
      validateConversationPlanHistory(value.plan, detail.turns);
      if (!equalJson(value.turn, row.turn) || value.run.manifestSha256 !== row.run.manifestSha256)
        throw invalid();
      if (
        issued !== inspectionGeneration.current ||
        read !== generation.current ||
        controller.signal.aborted
      )
        return;
      setInspectedContext(value.plan);
    } catch (cause: unknown) {
      if (
        issued !== inspectionGeneration.current ||
        read !== generation.current ||
        controller.signal.aborted
      )
        return;
      if (denied(cause)) evict();
      else setContextError(errorMessage(cause));
    } finally {
      if (issued === inspectionGeneration.current && read === generation.current)
        setContextChecking(false);
    }
  }
  function discard() {
    if (pending || busy) return;
    editorView.clear();
    edited.current = false;
    setNoteDraft(null);
    setInvalidated(false);
    setQuestionValue(plan?.question ?? '');
    setNotice(null);
    block(false);
  }
  return {
    scope,
    checking,
    focusNoteHeading: editorView.focusNoteHeading,
    noteDraft: available ? noteDraft : null,
    noteDraftStale: Boolean(
      noteDraft &&
      detail &&
      (noteDraft.expectedRevision !== detail.conversation.revision ||
        noteDraft.expectedHeadTurnId !== detail.conversation.headTurnId ||
        !equalJson(noteDraft.sources, detail.conversation.dependencies)),
    ),
    beginNote,
    saveNote,
    rebindNote,
    setNoteDraft(value: ConversationNoteDraftValue) {
      if (
        available &&
        !pending &&
        !busy &&
        noteDraft &&
        value.turnId === noteDraft.turnId &&
        equalJson(value.result, noteDraft.result) &&
        equalJson(value.sources, noteDraft.sources)
      )
        setNoteDraft(value);
    },
    error,
    notice,
    pending,
    busy,
    dirty,
    preflightChecking,
    preflightError,
    sourceChecking,
    sourceError,
    contextChecking,
    contextError,
    question: available ? question : '',
    history: available ? snapshot.history : [],
    detail: available ? detail : null,
    plan: available && !invalidated ? plan : null,
    currentPlan: available && currentPlan,
    preflight: available ? preflight : null,
    profileKey: available ? profileKey : '',
    source: available ? source : null,
    inspectedContext: available ? inspectedContext : null,
    refresh,
    preview,
    start,
    cancel,
    inspectSource,
    inspectContext,
    closeInspection: clearInspections,
    discard,
    retry: () => {
      if (active.current) void perform(active.current);
    },
    setQuestion(value: string) {
      if (!available || pending || busy || noteDraft) return;
      edited.current = true;
      setQuestionValue(value);
      setInvalidated(true);
      setPreflight(null);
      block(true);
    },
    setProfileKey(value: string) {
      if (!available || pending || busy) return;
      const profile = preflight?.profiles.find(
        (option) => `${option.id}:${option.configurationSha256}` === value,
      );
      setProfileValue(value);
      inspectedProfile.current =
        profile?.available && profile.processingAllowed ? profileIdentity(profile) : null;
    },
    newConversation() {
      if (available && !pending && !dirty) props.navigate(conversationLocation(props.matterId));
    },
    selectConversation(id: string) {
      if (available && !pending && !dirty && snapshot.history.some((value) => value.id === id))
        props.navigate(conversationThreadLocation(props.matterId, id));
    },
  };
}
export type ConversationState = ReturnType<typeof useConversation>;
