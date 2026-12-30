import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type {
  FirmCriteriaAdoption,
  LibraryCriteriaList,
  LibraryCriteriaResponse,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from '../api.js';
import { validateLibraryDetail, validateLibraryList, validateMatterOrigin } from './model.js';

type Snapshot = {
  key: string;
  list: LibraryCriteriaList;
  detail: LibraryCriteriaResponse | null;
  origin: FirmCriteriaAdoption | null;
};

/** Activity cleanup, exact URL keys and generation fencing prevent retained or late disclosure. */
export function useLibrary(
  identityKey: string,
  requestedId: string | null,
  requestedVersion: number | null,
  firmId: string,
) {
  const key = `${identityKey}:${requestedId ?? ''}:${requestedVersion ?? ''}`;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [readVersion, setReadVersion] = useState(0);
  const generation = useRef(0);
  const active = useRef<AbortController | null>(null);
  const refresh = useCallback(() => {
    ++generation.current;
    active.current?.abort();
    setSnapshot(null);
    setFailure(null);
    setReadVersion((value) => value + 1);
  }, []);
  useLayoutEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    active.current = controller;
    setSnapshot(null);
    setFailure(null);
    if (document.visibilityState !== 'hidden') {
      void (async () => {
        const [list, detail] = await Promise.all([
          api.libraryCriteria(controller.signal),
          requestedId && requestedVersion
            ? api.libraryCriteriaSet(requestedId, controller.signal)
            : Promise.resolve(null),
        ]);
        validateLibraryList(list);
        if (detail && requestedId && requestedVersion) {
          validateLibraryDetail(
            detail,
            requestedId,
            requestedVersion,
            list.items.find((item) => item.criteriaSetId === requestedId),
          );
        }
        const origin = detail
          ? (
              await api.criteriaLibraryOrigin(
                detail.matterId,
                detail.criteria.set.id,
                controller.signal,
              )
            ).origin
          : null;
        if (detail && origin)
          validateMatterOrigin(origin, detail.criteria, firmId, detail.matterId);
        if (controller.signal.aborted || current !== generation.current) return;
        setSnapshot({ key, list, detail, origin });
      })().catch((error: unknown) => {
        if (controller.signal.aborted || current !== generation.current) return;
        controller.abort();
        setSnapshot(null);
        setFailure({
          key,
          message:
            error instanceof ApiError && [401, 403, 404].includes(error.status)
              ? 'These criteria or their sources are unavailable. Return to the Library or refresh to check current access.'
              : errorMessage(error),
        });
      });
    }
    return () => {
      ++generation.current;
      controller.abort();
    };
  }, [key, requestedId, requestedVersion, firmId, readVersion]);
  useLayoutEffect(() => {
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refresh]);
  return {
    snapshot: snapshot?.key === key ? snapshot : null,
    error: failure?.key === key ? failure.message : null,
    refresh,
  };
}
