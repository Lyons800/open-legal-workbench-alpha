import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import type {
  FirmCriteriaDetail,
  FirmCriteriaList,
  FirmCriteriaAdoption,
  Matter,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from '../api.js';
import type { NavigateWorkspace } from '../WorkspaceLink.js';
import { firmCriteriaLocation, tableLocation } from '../workspace-location.js';
import { validatePublishedTable } from './published-table-model.js';
import {
  validateFirmAdoption,
  validateFirmDetail,
  validateFirmList,
  validateFirmMutation,
  type FirmCommand,
} from './firm-model.js';

export type FirmLibraryProps = {
  identityKey: string;
  firmId: string;
  principalId: string;
  requestedItemId: string | null;
  requestedVersion: number | null;
  navigate: NavigateWorkspace;
  onBlockingChange: (blocked: boolean) => void;
};
type Snapshot = {
  key: string;
  list: FirmCriteriaList;
  detail: FirmCriteriaDetail | null;
  matters: Matter[];
};

export function useFirmLibrary(props: FirmLibraryProps) {
  const key = `${props.identityKey}:${props.requestedItemId ?? ''}:${props.requestedVersion ?? ''}`;
  const latest = useRef({ props, key });
  latest.current = { props, key };
  const scope = useRef<HTMLElement>(null);
  const generation = useRef(0);
  const lifecycle = useRef(0);
  const owner = useRef(key);
  const reader = useRef<AbortController | null>(null);
  const active = useRef<FirmCommand | null>(null);
  const writing = useRef(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [readVersion, setReadVersion] = useState(0);
  const [authorizationEpoch, setAuthorizationEpoch] = useState(0);
  const [pending, setPending] = useState<FirmCommand | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [adopted, setAdopted] = useState<FirmCriteriaAdoption | null>(null);
  const [workflowEpoch, setWorkflowEpoch] = useState(0);
  const [recoveryTable, setRecoveryTable] = useState<{ matterId: string; tableId: string } | null>(
    null,
  );
  const refresh = useCallback(() => {
    ++generation.current;
    reader.current?.abort();
    setSnapshot(null);
    setError(null);
    setReadVersion((value) => value + 1);
  }, []);
  const release = () => {
    active.current = null;
    setPending(null);
    latest.current.props.onBlockingChange(false);
  };
  useLayoutEffect(() => {
    if (owner.current !== key) {
      owner.current = key;
      active.current = null;
      writing.current = false;
      setPending(null);
      setBusy(false);
      setNotice(null);
      setRecoveryTable(null);
      setWorkflowEpoch((value) => value + 1);
      setAuthorizationEpoch((value) => value + 1);
    }
    const epoch = ++lifecycle.current;
    latest.current.props.onBlockingChange(Boolean(active.current));
    return () => {
      if (lifecycle.current === epoch) ++lifecycle.current;
      setSnapshot(null);
      setAdopted(null);
      // Activity hides this workspace for ordinary session/focus checks. Its exact write
      // intent survives that same-context cleanup, while all disclosure callbacks expire.
      if (owner.current === latest.current.key && active.current) {
        setNotice(
          'The save outcome is unconfirmed. This tab kept the exact request. Retry the saved request before continuing.',
        );
        latest.current.props.onBlockingChange(true);
      } else {
        active.current = null;
        writing.current = false;
        setPending(null);
        setBusy(false);
        setNotice(null);
        latest.current.props.onBlockingChange(false);
      }
    };
  }, [key]);
  useLayoutEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    reader.current = controller;
    setSnapshot(null);
    setError(null);
    if (document.visibilityState !== 'hidden')
      void (async () => {
        const [list, response, matters] = await Promise.all([
          api.firmCriteria(controller.signal),
          props.requestedItemId && props.requestedVersion
            ? api.firmCriteriaItem(props.requestedItemId, controller.signal)
            : Promise.resolve(null),
          api.matters(controller.signal),
        ]);
        validateFirmList(list);
        if (new Set(matters.matters.map((matter) => matter.id)).size !== matters.matters.length)
          throw new Error('The available matters could not be verified.');
        if (response && props.requestedItemId && props.requestedVersion)
          validateFirmDetail(
            response.firmCriteria,
            props.firmId,
            props.requestedItemId,
            props.requestedVersion,
            list.items.find((item) => item.itemId === props.requestedItemId),
          );
        if (controller.signal.aborted || current !== generation.current) return;
        if (!list.canPublish || (response && !response.firmCriteria.canPublish))
          setAuthorizationEpoch((value) => value + 1);
        setSnapshot({
          key,
          list,
          detail: response?.firmCriteria ?? null,
          matters: matters.matters,
        });
      })().catch((problem: unknown) => {
        if (controller.signal.aborted || current !== generation.current) return;
        controller.abort();
        setSnapshot(null);
        setAdopted(null);
        setAuthorizationEpoch((value) => value + 1);
        if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) {
          ++lifecycle.current;
          setWorkflowEpoch((value) => value + 1);
          release();
          setNotice(null);
        }
        setError({
          key,
          message:
            problem instanceof ApiError && [401, 403, 404].includes(problem.status)
              ? 'These firm criteria or your workspace are unavailable. Refresh to check current access.'
              : errorMessage(problem),
        });
      });
    return () => {
      ++generation.current;
      controller.abort();
    };
  }, [key, props.firmId, props.requestedItemId, props.requestedVersion, readVersion]);
  useLayoutEffect(() => {
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refresh]);

  async function perform(command: FirmCommand) {
    if (
      writing.current ||
      !snapshot ||
      snapshot.key !== key ||
      (active.current && active.current !== command)
    )
      return;
    try {
      parseContract(
        command.kind === 'publish'
          ? 'publish-firm-criteria-input'
          : command.kind === 'revise'
            ? 'publish-firm-criteria-version-input'
            : command.kind === 'withdraw'
              ? 'withdraw-firm-criteria-input'
              : command.kind === 'published-table'
                ? 'create-published-review-table-input'
                : 'adopt-firm-criteria-input',
        command.input,
      );
    } catch (problem) {
      setNotice(errorMessage(problem));
      return;
    }
    const current = lifecycle.current,
      identity = key;
    const replaying = active.current === command;
    active.current = command;
    writing.current = true;
    setPending(command);
    setBusy(true);
    setNotice(null);
    setAdopted(null);
    setRecoveryTable(null);
    props.onBlockingChange(true);
    const isCurrent = () =>
      current === lifecycle.current &&
      identity === latest.current.key &&
      active.current === command &&
      scope.current?.isConnected;
    try {
      if (command.kind === 'published-table') {
        const result = await api.createPublishedReviewTable(command.matterId, command.input);
        if (!isCurrent()) return;
        await validatePublishedTable(result, command, props.firmId, props.principalId);
        if (!isCurrent()) return;
        release();
        props.navigate(tableLocation(command.matterId, result.table.table.id));
        return;
      } else if (command.kind === 'adopt') {
        const result = await api.adoptFirmCriteria(command.matterId, command.input);
        if (!isCurrent()) return;
        validateFirmAdoption(result, command, props.firmId, props.principalId);
        setAdopted(result.origin);
      } else {
        const result =
          command.kind === 'publish'
            ? await api.publishFirmCriteria(command.input)
            : command.kind === 'revise'
              ? await api.publishFirmCriteriaVersion(command.itemId, command.input)
              : await api.withdrawFirmCriteria(command.itemId, command.input);
        if (!isCurrent()) return;
        validateFirmMutation(result, command, props.firmId, props.principalId);
        release();
        props.navigate(firmCriteriaLocation(result.receipt.itemId, result.receipt.version));
      }
      if (identity !== latest.current.key || current !== lifecycle.current) return;
      release();
      setNotice('Saved. Showing the current authorized state.');
      refresh();
    } catch (problem) {
      if (!isCurrent()) return;
      if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) {
        release();
        setSnapshot(null);
        setAdopted(null);
        setAuthorizationEpoch((value) => value + 1);
        setWorkflowEpoch((value) => value + 1);
        setError({
          key,
          message: 'This action or its matter is unavailable. Refresh to check current access.',
        });
      } else if (problem instanceof ApiError && problem.status < 500) {
        release();
        setAuthorizationEpoch((value) => value + 1);
        if (command.kind === 'published-table') {
          setWorkflowEpoch((value) => value + 1);
          if (replaying)
            setRecoveryTable({ matterId: command.matterId, tableId: command.input.tableId });
        }
        setNotice(
          command.kind === 'published-table'
            ? replaying
              ? 'The saved request could not be confirmed under current access and publication rules. A previous response may have been lost after the table was created. Check the requested table before starting another request.'
              : 'The selected versions or available resources changed. Inspect current inputs and reopen table creation before submitting again.'
            : problem instanceof ApiError && problem.status === 409
              ? 'The publication changed or this version is no longer available for adoption. Inspect the current version and reopen the editor before submitting again.'
              : errorMessage(problem),
        );
        refresh();
      } else
        setNotice(
          'The save outcome is unconfirmed. This tab kept the exact request. Retry the saved request before continuing.',
        );
    } finally {
      if (identity === latest.current.key) {
        writing.current = false;
        setBusy(false);
      }
    }
  }
  return {
    scope,
    snapshot: snapshot?.key === key ? snapshot : null,
    error: error?.key === key ? error.message : null,
    refresh,
    authorizationEpoch,
    workflowEpoch,
    recoveryTable,
    pending,
    busy,
    notice,
    adopted,
    perform,
    retry: () => {
      if (active.current) void perform(active.current);
    },
  };
}
