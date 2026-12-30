import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  TableAssistancePreflight,
  TableAssistanceResult,
  TableAssistanceRunStatus,
  TableAssistanceSave,
} from '@open-legal-workbench/contracts';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import { api, ApiError, errorMessage } from '../api.js';
import type { TableState } from './use-tables.js';
import { cellKey } from './model.js';
import {
  assistanceDraftValue,
  assistanceValueText,
  pendingAssistance,
  validateAssistancePreflight,
  validateAssistanceResult,
  validateAssistanceRun,
  validateAssistanceSaveMutation,
  validateAssistanceSaves,
} from './assistance-model.js';
import type { AssistanceCommand, AssistanceDraft, AssistanceTarget } from './assistance-model.js';

type Snapshot = {
  key: string;
  preflight: TableAssistancePreflight;
  runs: TableAssistanceRunStatus[];
  run: TableAssistanceRunStatus | null;
  result: TableAssistanceResult | null;
  saves: TableAssistanceSave[];
};
const denied = (error: unknown) =>
  error instanceof ApiError &&
  [401, 403, 404].includes(error.status) &&
  error.code !== 'PROCESSING_DENIED';

/** Owned by the table workspace so a reauthorization cannot discard an uncertain write. */
export function useCellAssistance(options: {
  state: TableState;
  identityKey: string;
  principalId: string;
  selectedCell: string | null;
  matterId: string;
  tableId: string | null;
  inspection: { cell: string; runId: string; requestId: string } | null;
}) {
  const { state, identityKey, principalId, selectedCell, matterId, tableId } = options;
  const scopeKey = JSON.stringify([identityKey, principalId, matterId, tableId, selectedCell]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [profileKey, setProfileKey] = useState('');
  const [draft, setDraft] = useState<AssistanceDraft | null>(null);
  const [pending, setPending] = useState<AssistanceCommand | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const active = useRef<AssistanceCommand | null>(null);
  const writing = useRef(false);
  const readGeneration = useRef(0);
  const commandGeneration = useRef(0);
  const scope = useRef(scopeKey);
  const latest = useRef(options);
  latest.current = options;
  const cell = state.detail?.cells.find((item) => cellKey(item) === selectedCell);
  const criterion = state.detail?.criteriaVersion.criteria.find(
    (item) => item.id === cell?.criterionId,
  );
  const source = cell ? state.sources.get(cell.rowDocumentVersionId) : undefined;
  const target: AssistanceTarget | null =
    state.detail && cell && criterion && source
      ? {
          matterId,
          tableId: state.detail.table.id,
          rowDocumentVersionId: cell.rowDocumentVersionId,
          criterionId: cell.criterionId,
          detail: state.detail,
          cell,
          criterion,
          document: source.document,
        }
      : null;
  const readKey = JSON.stringify([scopeKey, state.authorityVersion, cell?.revision, selectedRunId]);
  const authorized = !state.checking && !state.error && document.visibilityState !== 'hidden';
  const visible = authorized && snapshot?.key === readKey ? snapshot : null;

  useLayoutEffect(() => {
    if (scope.current === scopeKey) return;
    scope.current = scopeKey;
    ++commandGeneration.current;
    ++readGeneration.current;
    active.current = null;
    writing.current = false;
    setPending(null);
    setBusy(false);
    setSnapshot(null);
    setSelectedRunId(options.inspection?.cell === selectedCell ? options.inspection.runId : '');
    setProfileKey('');
    setDraft(null);
    setError(null);
    setNotice(null);
    state.setAssistanceBlocking(false);
  }, [scopeKey]);

  useLayoutEffect(() => {
    if (options.inspection?.cell === selectedCell && !active.current && !draft)
      setSelectedRunId(options.inspection.runId);
  }, [options.inspection?.requestId, scopeKey]);

  useLayoutEffect(() => {
    const generation = ++readGeneration.current;
    const controller = new AbortController();
    if (!authorized || !target) {
      setSnapshot(null);
      return () => controller.abort();
    }
    setError(null);
    void (async () => {
      const [preflight, history, saved] = await Promise.all([
        api.tableAssistancePreflight(
          matterId,
          target.tableId,
          target.rowDocumentVersionId,
          target.criterionId,
          controller.signal,
        ),
        api.tableAssistanceRuns(
          matterId,
          target.tableId,
          target.rowDocumentVersionId,
          target.criterionId,
          controller.signal,
        ),
        api.tableAssistanceSaves(
          matterId,
          target.tableId,
          target.rowDocumentVersionId,
          target.criterionId,
          controller.signal,
        ),
      ]);
      validateAssistancePreflight(preflight, target);
      if (new Set(history.runs.map(({ id }) => id)).size !== history.runs.length)
        throw new Error('The assistance history could not be verified.');
      history.runs.forEach((run) => validateAssistanceRun(run, target));
      await validateAssistanceSaves(saved, target);
      const runs = [...history.runs].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id),
      );
      const run = (selectedRunId ? runs.find(({ id }) => id === selectedRunId) : runs[0]) ?? null;
      if (selectedRunId && !run)
        throw new Error('The selected request is unavailable. Refresh to check current access.');
      let result: TableAssistanceResult | null = null;
      if (run?.status === 'completed') {
        const response = await api.tableAssistanceResult(
          matterId,
          target.tableId,
          run.id,
          controller.signal,
        );
        validateAssistanceRun(response.run, target, run.id);
        await validateAssistanceResult(response.result, response.run, target);
        result = response.result;
      }
      if (
        generation !== readGeneration.current ||
        controller.signal.aborted ||
        scope.current !== scopeKey
      )
        return;
      setSnapshot({ key: readKey, preflight, runs, run, result, saves: saved.saves });
    })().catch((problem: unknown) => {
      if (
        generation !== readGeneration.current ||
        controller.signal.aborted ||
        scope.current !== scopeKey
      )
        return;
      setSnapshot(null);
      if (denied(problem)) {
        active.current = null;
        setPending(null);
        setDraft(null);
        state.setAssistanceBlocking(false);
        state.evict();
      } else setError(errorMessage(problem));
    });
    return () => controller.abort();
  }, [
    scopeKey,
    state.authorityVersion,
    state.checking,
    state.error,
    cell?.revision,
    selectedRunId,
    tick,
  ]);

  useEffect(() => {
    if (!authorized || !visible?.runs.some(pendingAssistance) || busy || pending) return;
    const timer = window.setTimeout(() => setTick((value) => value + 1), 1500);
    return () => window.clearTimeout(timer);
  }, [authorized, visible, busy, pending]);

  function refresh() {
    setSnapshot(null);
    setTick((value) => value + 1);
  }
  async function perform(command: AssistanceCommand) {
    if (
      writing.current ||
      !target ||
      !authorized ||
      state.pending ||
      state.assistanceOwnedByOther('cell') ||
      (active.current !== null && active.current !== command)
    )
      return;
    const generation = commandGeneration.current;
    active.current = command;
    writing.current = true;
    setPending(command);
    setBusy(true);
    setNotice(null);
    state.setAssistanceBlocking(true);
    const current = () =>
      generation === commandGeneration.current &&
      active.current === command &&
      scope.current === scopeKey &&
      latest.current.identityKey === command.identityKey &&
      latest.current.principalId === command.principalId &&
      latest.current.state.scope.current?.isConnected;
    try {
      if (command.kind === 'save') {
        const response = await api.saveTableAssistance(
          command.matterId,
          command.tableId,
          command.runId,
          command.input,
        );
        if (!current()) return;
        await validateAssistanceSaveMutation(response, command, target);
        if (!current()) return;
        setDraft(null);
        setNotice(
          response.replay
            ? 'Saved answer confirmed. Showing the current authorized cell.'
            : 'Reviewed answer saved. It still needs a separate human review decision.',
        );
      } else {
        const response =
          command.kind === 'start'
            ? await api.createTableAssistance(
                command.matterId,
                command.tableId,
                command.rowDocumentVersionId,
                command.criterionId,
                command.input,
              )
            : await api.cancelTableAssistance(
                command.matterId,
                command.tableId,
                command.runId,
                command.input,
              );
        if (!current()) return;
        const id = command.kind === 'start' ? command.input.runId : command.runId;
        validateAssistanceRun(response.run, command, id);
        setSelectedRunId(id);
        setNotice(
          command.kind === 'start'
            ? response.replay
              ? 'The original request is confirmed. No replacement request was created.'
              : 'Assistance requested. Your saved answer is unchanged.'
            : 'Cancellation recorded. A request already sent to a processor may still complete or incur cost.',
        );
      }
      active.current = null;
      setPending(null);
      state.setAssistanceBlocking(false);
      if (command.kind === 'save') state.refresh();
      else refresh();
    } catch (problem: unknown) {
      if (!current()) return;
      if (command.kind === 'cancel' && problem instanceof ApiError && problem.status === 404) {
        active.current = null;
        setPending(null);
        setSnapshot(null);
        state.setAssistanceBlocking(false);
        setNotice('Cancellation is unavailable for this request. Checking current access.');
        state.refresh();
      } else if (denied(problem)) {
        active.current = null;
        setPending(null);
        setDraft(null);
        setSnapshot(null);
        state.setAssistanceBlocking(false);
        state.evict();
      } else if (
        problem instanceof ApiError &&
        (problem.status < 500 ||
          (problem.status === 503 && problem.code === 'PROCESSOR_UNAVAILABLE'))
      ) {
        active.current = null;
        setPending(null);
        state.setAssistanceBlocking(false);
        setNotice(
          problem.status === 409 || problem.status === 412
            ? 'The cell, result or processor changed. Refresh and inspect the current version before a new request.'
            : errorMessage(problem),
        );
        if (command.kind === 'save') setDraft(null);
        state.refresh();
      } else
        setNotice(
          'The request outcome is unconfirmed. This tab kept the exact operation. Retry the same request before continuing.',
        );
    } finally {
      if (generation === commandGeneration.current) {
        writing.current = false;
        setBusy(false);
      }
    }
  }
  const profile =
    visible?.preflight.profiles.find(
      (item) => `${item.id}:${item.configurationSha256}` === profileKey,
    ) ?? null;
  const result = visible?.result ?? null;
  const currentDraft =
    draft && result?.id === draft.resultId && result.contentSha256 === draft.resultContentSha256
      ? draft
      : null;
  function start() {
    if (
      !target ||
      !visible ||
      !profile ||
      !visible.preflight.executionEnabled ||
      !profile.available ||
      !profile.processingAllowed ||
      visible.runs.some(pendingAssistance) ||
      cell?.locked ||
      pending ||
      currentDraft
    )
      return;
    const input = {
      runId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      profileId: profile.id,
      configurationSha256: profile.configurationSha256,
      expectedCellRevision: target.cell.revision,
    };
    parseContract('create-table-assistance-input', input);
    void perform({
      kind: 'start',
      identityKey,
      principalId,
      matterId,
      tableId: target.tableId,
      rowDocumentVersionId: target.rowDocumentVersionId,
      criterionId: target.criterionId,
      input,
    });
  }
  function cancel() {
    if (!target || !visible?.run || !pendingAssistance(visible.run) || pending) return;
    void perform({
      kind: 'cancel',
      identityKey,
      principalId,
      matterId,
      tableId: target.tableId,
      rowDocumentVersionId: target.rowDocumentVersionId,
      criterionId: target.criterionId,
      runId: visible.run.id,
      input: { operationId: crypto.randomUUID() },
    });
  }
  function beginDraft() {
    if (
      !target ||
      !result ||
      result.outcome !== 'suggested' ||
      result.expectedCellRevision !== target.cell.revision ||
      target.cell.locked ||
      pending
    )
      return;
    setSelectedRunId(result.runId);
    setDraft({
      resultId: result.id,
      resultContentSha256: result.contentSha256,
      expectedCellRevision: result.expectedCellRevision,
      value: assistanceValueText(result.value),
      rationale: '',
    });
    setNotice(null);
  }
  function save() {
    if (
      !target ||
      !result ||
      result.outcome !== 'suggested' ||
      !currentDraft ||
      pending ||
      target.cell.locked ||
      currentDraft.expectedCellRevision !== target.cell.revision ||
      result.expectedCellRevision !== target.cell.revision
    )
      return;
    try {
      const input = {
        operationId: crypto.randomUUID(),
        resultId: result.id,
        resultContentSha256: result.contentSha256,
        expectedCellRevision: currentDraft.expectedCellRevision,
        value: assistanceDraftValue(currentDraft.value, target.criterion),
        rationale: currentDraft.rationale,
      };
      parseContract('save-table-assistance-input', input);
      void perform({
        kind: 'save',
        identityKey,
        principalId,
        matterId,
        tableId: target.tableId,
        rowDocumentVersionId: target.rowDocumentVersionId,
        criterionId: target.criterionId,
        runId: result.runId,
        input,
        result,
        detail: target.detail,
        previousAnswerVersion: target.cell.answerVersion,
      });
    } catch {
      setNotice('Enter a valid answer and your own review rationale before saving.');
    }
  }
  return {
    snapshot: visible,
    checking: authorized && target !== null && !visible && !error,
    error: authorized ? error : null,
    notice: authorized ? notice : null,
    pending,
    busy,
    externallyBlocked: Boolean(state.pending) || state.assistanceOwnedByOther('cell'),
    profile,
    profileKey,
    setProfileKey,
    draft: authorized ? currentDraft : null,
    setDraft: (next: AssistanceDraft) => {
      if (!pending) setDraft(next);
    },
    discardDraft: () => {
      if (!pending) setDraft(null);
    },
    chooseRun: (id: string) => {
      if (!pending && !currentDraft) {
        setSelectedRunId(id);
        setNotice(null);
      }
    },
    refresh: state.refresh,
    start,
    cancel,
    beginDraft,
    save,
    retry: () => {
      if (active.current) void perform(active.current);
    },
  };
}
export type CellAssistanceState = ReturnType<typeof useCellAssistance>;
