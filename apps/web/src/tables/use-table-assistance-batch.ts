import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  CancelTableAssistanceBatchInput,
  CreateTableAssistanceBatchInput,
  TableAssistanceBatch,
  TableAssistanceBatchSummary,
  TableAssistancePreflight,
} from '@open-legal-workbench/contracts';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import { api, ApiError, errorMessage } from '../api.js';
import type { TableState } from './use-tables.js';
import { cellKey } from './model.js';
import {
  pendingAssistance,
  validateAssistancePreflight,
  validateAssistanceRun,
} from './assistance-model.js';
import {
  batchProfiles,
  batchProfileKey,
  batchSelectionCurrent,
  freezeBatchSelection,
  maximumBatchCells,
  validateBatch,
  validateBatchSummary,
  validateBatchIdentity,
  validateBatchSummaryIdentity,
} from './batch-assistance-model.js';
import type { FrozenBatchSelection } from './batch-assistance-model.js';

type BatchCommand = {
  identityKey: string;
  principalId: string;
  matterId: string;
  tableId: string;
} & (
  | { kind: 'start'; input: CreateTableAssistanceBatchInput }
  | { kind: 'cancel'; batchId: string; input: CancelTableAssistanceBatchInput }
);
type Snapshot = {
  key: string;
  batches: TableAssistanceBatchSummary[];
  batch: TableAssistanceBatch | null;
  preflights: TableAssistancePreflight[];
  activeCells: string[];
};
const denied = (problem: unknown) =>
  problem instanceof ApiError &&
  [401, 403, 404].includes(problem.status) &&
  problem.code !== 'PROCESSING_DENIED';

/** Workspace ownership retains the exact uncertain command across child remounts/access refresh. */
export function useTableAssistanceBatch(options: {
  state: TableState;
  identityKey: string;
  principalId: string;
  matterId: string;
  tableId: string | null;
  manualDirty: boolean;
  reviewedDraft: boolean;
}) {
  const { state, identityKey, principalId, matterId, tableId } = options;
  const scopeKey = JSON.stringify([identityKey, principalId, matterId, tableId]);
  const scope = useRef(scopeKey);
  const latest = useRef(options);
  latest.current = options;
  const generation = useRef(0);
  const commandGeneration = useRef(0);
  const active = useRef<BatchCommand | null>(null);
  const writing = useRef(false);
  const known = useRef(new Map<string, TableAssistanceBatch>());
  const [selecting, setSelecting] = useState(false);
  const [selectedCells, setSelectedCells] = useState<string[]>([]);
  const [frozen, setFrozen] = useState<FrozenBatchSelection | null>(null);
  const [profileKey, setProfileKey] = useState('');
  const [batchId, setBatchId] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [pending, setPending] = useState<BatchCommand | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const detail = state.detail;
  const authorized = !state.checking && !state.error && document.visibilityState !== 'hidden';
  const readKey = JSON.stringify([scopeKey, state.authorityVersion, batchId, frozen]);
  const visible = authorized && snapshot?.key === readKey ? snapshot : null;
  const currentSelection = Boolean(frozen && detail && batchSelectionCurrent(frozen, detail));
  const draftBlocked = options.manualDirty || options.reviewedDraft;

  useLayoutEffect(() => {
    if (scope.current === scopeKey) return;
    scope.current = scopeKey;
    ++commandGeneration.current;
    ++generation.current;
    active.current = null;
    writing.current = false;
    known.current.clear();
    setPending(null);
    setBusy(false);
    setSnapshot(null);
    setSelecting(false);
    setSelectedCells([]);
    setFrozen(null);
    setProfileKey('');
    setBatchId('');
    setError(null);
    setNotice(null);
    state.setAssistanceBlocking(false, 'batch');
  }, [scopeKey]);

  useLayoutEffect(() => {
    const readGeneration = ++generation.current;
    const controller = new AbortController();
    if (!authorized || !detail || !tableId) {
      setSnapshot(null);
      if (state.error) {
        ++commandGeneration.current;
        active.current = null;
        writing.current = false;
        setPending(null);
        setBusy(false);
        state.setAssistanceBlocking(false, 'batch');
        setNotice(null);
        setSelectedCells([]);
        setSelecting(false);
        setFrozen(null);
        setProfileKey('');
        known.current.clear();
      }
      return () => controller.abort();
    }
    setError(null);
    void (async () => {
      const [listed, response, inspections] = await Promise.all([
        api.tableAssistanceBatches(matterId, tableId, controller.signal),
        batchId ? api.tableAssistanceBatch(matterId, tableId, batchId, controller.signal) : null,
        frozen && currentSelection
          ? Promise.all(
              frozen.cells.map(async (selected) => {
                const cell = detail.cells.find((item) => cellKey(item) === cellKey(selected))!;
                const criterion = detail.criteriaVersion.criteria.find(
                  (item) => item.id === selected.criterionId,
                )!;
                const source = state.sources.get(selected.rowDocumentVersionId)!;
                const target = {
                  matterId,
                  tableId,
                  ...selected,
                  cell,
                  criterion,
                  detail,
                  document: source.document,
                };
                const [preflight, history] = await Promise.all([
                  api.tableAssistancePreflight(
                    matterId,
                    tableId,
                    selected.rowDocumentVersionId,
                    selected.criterionId,
                    controller.signal,
                  ),
                  api.tableAssistanceRuns(
                    matterId,
                    tableId,
                    selected.rowDocumentVersionId,
                    selected.criterionId,
                    controller.signal,
                  ),
                ]);
                validateAssistancePreflight(preflight, target);
                if (new Set(history.runs.map(({ id }) => id)).size !== history.runs.length)
                  throw new Error('The selected cell history could not be verified.');
                history.runs.forEach((run) => validateAssistanceRun(run, target));
                return {
                  preflight,
                  active: history.runs.some(pendingAssistance) ? cellKey(selected) : null,
                };
              }),
            )
          : [],
      ]);
      if (new Set(listed.batches.map(({ id }) => id)).size !== listed.batches.length)
        throw new Error('The batch history could not be verified.');
      listed.batches.forEach((batch) => {
        validateBatchSummary(batch, matterId, tableId);
        const previous = known.current.get(batch.id);
        if (previous) validateBatchSummaryIdentity(batch, previous);
      });
      if (response) {
        validateBatch(response.batch, detail);
        if (response.batch.id !== batchId)
          throw new Error('This batch does not match the selected request.');
        const summary = listed.batches.find((item) => item.id === response.batch.id);
        if (summary) validateBatchSummaryIdentity(response.batch, summary);
        const previous = known.current.get(response.batch.id);
        if (previous) validateBatchIdentity(response.batch, previous);
      }
      if (
        readGeneration !== generation.current ||
        controller.signal.aborted ||
        scope.current !== scopeKey
      )
        return;
      if (response) known.current.set(response.batch.id, response.batch);
      setSnapshot({
        key: readKey,
        batches: listed.batches,
        batch: response?.batch ?? null,
        preflights: inspections.map(({ preflight }) => preflight),
        activeCells: inspections.flatMap(({ active }) => (active ? [active] : [])),
      });
    })().catch((problem: unknown) => {
      if (
        readGeneration !== generation.current ||
        controller.signal.aborted ||
        scope.current !== scopeKey
      )
        return;
      setSnapshot(null);
      if (denied(problem)) {
        active.current = null;
        setPending(null);
        setFrozen(null);
        setSelectedCells([]);
        setProfileKey('');
        known.current.clear();
        state.setAssistanceBlocking(false, 'batch');
        state.evict();
      } else setError(errorMessage(problem));
    });
    return () => controller.abort();
  }, [scopeKey, state.authorityVersion, state.checking, state.error, batchId, frozen, tick]);

  useEffect(() => {
    if (
      !authorized ||
      !visible ||
      busy ||
      pending ||
      (!visible.batches.some((item) => item.status === 'running') &&
        visible.batch?.status !== 'running')
    )
      return;
    const timer = window.setTimeout(() => setTick((value) => value + 1), 1500);
    return () => window.clearTimeout(timer);
  }, [authorized, visible, busy, pending]);

  function refresh() {
    setSnapshot(null);
    setTick((value) => value + 1);
  }
  async function perform(command: BatchCommand) {
    if (
      writing.current ||
      !authorized ||
      !detail ||
      state.pending ||
      state.assistanceOwnedByOther('batch') ||
      (active.current && active.current !== command)
    )
      return;
    const ownGeneration = commandGeneration.current;
    // A poll begun before this command cannot overwrite its acknowledgement or binding.
    ++generation.current;
    active.current = command;
    writing.current = true;
    setPending(command);
    setBusy(true);
    setNotice(null);
    state.setAssistanceBlocking(true, 'batch');
    const current = () =>
      ownGeneration === commandGeneration.current &&
      active.current === command &&
      scope.current === scopeKey &&
      latest.current.identityKey === command.identityKey &&
      latest.current.principalId === command.principalId &&
      latest.current.state.scope.current?.isConnected;
    try {
      const response =
        command.kind === 'start'
          ? await api.createTableAssistanceBatch(command.matterId, command.tableId, command.input)
          : await api.cancelTableAssistanceBatch(
              command.matterId,
              command.tableId,
              command.batchId,
              command.input,
            );
      if (!current()) return;
      validateBatch(response.batch, detail, command.kind === 'start' ? command.input : undefined);
      if (command.kind === 'start' && response.batch.requestedBy !== command.principalId)
        throw new Error('The batch requester could not be verified.');
      if (command.kind === 'cancel' && response.batch.id !== command.batchId)
        throw new Error('The cancellation does not match this batch.');
      const previous = known.current.get(response.batch.id);
      if (previous) validateBatchIdentity(response.batch, previous);
      known.current.set(response.batch.id, response.batch);
      setBatchId(response.batch.id);
      active.current = null;
      setPending(null);
      state.setAssistanceBlocking(false, 'batch');
      if (command.kind === 'start') {
        setFrozen(null);
        setSelectedCells([]);
        setSelecting(false);
        setProfileKey('');
      }
      setNotice(
        command.kind === 'start'
          ? response.replay
            ? 'Original batch confirmed. No replacement requests were created.'
            : 'Batch recorded. Each cell is processed separately; your saved answers are unchanged.'
          : 'Cancellation recorded. Requests already sent may still complete or incur cost.',
      );
      refresh();
    } catch (problem: unknown) {
      if (!current()) return;
      if (command.kind === 'cancel' && problem instanceof ApiError && problem.status === 404) {
        active.current = null;
        setPending(null);
        state.setAssistanceBlocking(false, 'batch');
        setNotice('Cancellation is unavailable for this batch. Checking current access.');
        state.refresh();
      } else if (denied(problem)) {
        active.current = null;
        setPending(null);
        setFrozen(null);
        setSelectedCells([]);
        setSnapshot(null);
        known.current.clear();
        state.setAssistanceBlocking(false, 'batch');
        state.evict();
      } else if (
        problem instanceof ApiError &&
        (problem.status < 500 ||
          (problem.status === 503 && problem.code === 'PROCESSOR_UNAVAILABLE'))
      ) {
        active.current = null;
        setPending(null);
        setFrozen(null);
        setProfileKey('');
        state.setAssistanceBlocking(false, 'batch');
        setNotice(
          problem.status === 409 || problem.status === 412
            ? command.kind === 'start'
              ? 'A selected cell or processor changed. No new batch was admitted. Review the selection again.'
              : 'This batch changed. Refresh and inspect its current progress before cancelling again.'
            : errorMessage(problem),
        );
        state.refresh();
      } else
        setNotice(
          'The batch request outcome is unconfirmed. This tab kept the exact operation. Retry the same request before continuing.',
        );
    } finally {
      if (ownGeneration === commandGeneration.current) {
        writing.current = false;
        setBusy(false);
      }
    }
  }
  const profiles = visible && frozen && currentSelection ? batchProfiles(visible.preflights) : [];
  const profile = profiles.find((item) => batchProfileKey(item) === profileKey) ?? null;
  const canStart = Boolean(
    currentSelection &&
    visible &&
    frozen &&
    visible.preflights.length === frozen.cells.length &&
    !visible.activeCells.length &&
    profile?.available &&
    profile.processingAllowed &&
    !draftBlocked &&
    !pending &&
    !state.pending &&
    !state.assistanceBlocked,
  );
  return {
    selecting: authorized && selecting,
    selectedCells: authorized ? selectedCells : [],
    frozen: authorized ? frozen : null,
    currentSelection,
    profileKey,
    profiles,
    profile,
    snapshot: visible,
    checking: authorized && detail !== null && !visible && !error,
    error: authorized ? error : null,
    notice: authorized ? notice : null,
    pending,
    busy,
    draftBlocked,
    canStart,
    startSelecting: () => {
      if (!pending && !draftBlocked && !state.assistanceBlocked && !state.pending) {
        setSelecting(true);
        setFrozen(null);
        setSelectedCells([]);
        setNotice(null);
      }
    },
    stopSelecting: () => {
      if (!pending) {
        setSelecting(false);
        setFrozen(null);
        setSelectedCells([]);
        setProfileKey('');
      }
    },
    toggle: (key: string) => {
      if (pending || frozen || !authorized || !detail || state.pending || state.assistanceBlocked)
        return;
      const cell = detail.cells.find((item) => cellKey(item) === key);
      if (!cell || ((cell.locked || cell.revision >= 100) && !selectedCells.includes(key))) return;
      setSelectedCells((current) =>
        current.includes(key)
          ? current.filter((item) => item !== key)
          : current.length < maximumBatchCells
            ? [...current, key]
            : current,
      );
    },
    reviewSelection: () => {
      if (!detail || !authorized || pending || draftBlocked) return;
      try {
        setFrozen(freezeBatchSelection(detail, selectedCells));
        setProfileKey('');
        setNotice(null);
      } catch (problem) {
        setNotice(errorMessage(problem));
      }
    },
    changeSelection: () => {
      if (!pending) {
        setFrozen(null);
        setProfileKey('');
      }
    },
    setProfileKey: (key: string) => {
      if (!pending) setProfileKey(key);
    },
    chooseBatch: (id: string) => {
      if (!pending) {
        setBatchId(id);
        setNotice(null);
      }
    },
    refresh: state.refresh,
    start: () => {
      if (!canStart || !profile || !frozen || !tableId) return;
      const input = {
        batchId: crypto.randomUUID(),
        operationId: crypto.randomUUID(),
        profileId: profile.id,
        configurationSha256: profile.configurationSha256,
        cells: frozen.cells.map((cell) => ({ ...cell })),
      };
      parseContract('create-table-assistance-batch-input', input);
      void perform({ kind: 'start', identityKey, principalId, matterId, tableId, input });
    },
    cancel: () => {
      const batch = visible?.batch;
      if (
        !batch ||
        batch.requestedBy !== principalId ||
        batch.status !== 'running' ||
        batch.cancelledAt ||
        pending ||
        !tableId
      )
        return;
      void perform({
        kind: 'cancel',
        identityKey,
        principalId,
        matterId,
        tableId,
        batchId: batch.id,
        input: { operationId: crypto.randomUUID() },
      });
    },
    retry: () => {
      if (active.current) void perform(active.current);
    },
  };
}
export type TableAssistanceBatchState = ReturnType<typeof useTableAssistanceBatch>;
