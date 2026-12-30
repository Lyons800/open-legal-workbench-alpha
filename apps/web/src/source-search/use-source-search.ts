import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type {
  DocumentDetail,
  SourceSearchHit,
  SourceSearchInput,
  SourceSearchResponse,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from '../api.js';
import type { Passage } from '../selection.js';
import { useInputIntent } from '../ui/InputIntent.js';
import { inspectionTarget } from './inspection.js';
import type { InspectionTarget, InspectionView, ReaderContinuation } from './inspection.js';
import { passageFromBytes, queryProblem, validateInspectionSource, validatePage } from './model.js';

interface Inspection {
  id: number;
  owner: string;
  matter: string;
  navigation: number;
  target: InspectionTarget;
  view: InspectionView | null;
  focusEpoch: number | null;
  retryRequired: boolean;
  resumeAllowed: boolean;
}
interface Selected {
  target: InspectionTarget;
  source: DocumentDetail;
  passage: Passage | null;
  generation: number;
  inspection: Inspection;
  continuation: ReaderContinuation;
}
export function useSourceSearch(
  matterId: string,
  enabled: boolean,
  accessLost: () => void,
  ownerKey: string,
  navigationEpoch: RefObject<number>,
) {
  const inputIntent = useInputIntent();
  const [query, setQuery] = useState(''),
    [input, setInput] = useState<SourceSearchInput | null>(null),
    [page, setPage] = useState<{ generation: number; data: SourceSearchResponse } | null>(null),
    [loading, setLoading] = useState(false),
    [problem, setProblem] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null),
    [changedAccess, setChangedAccess] = useState(false),
    [tick, setTick] = useState(0);
  const [selection, setSelection] = useState<Selected | null>(null),
    [opening, setOpening] = useState(false),
    [sourceError, setSourceError] = useState<string | null>(null),
    [sourceRetryable, setSourceRetryable] = useState(false);
  const generation = useRef(0),
    selectedGeneration = useRef(0),
    serial = useRef(0),
    selectedRead = useRef<AbortController | null>(null),
    inspection = useRef<Inspection | null>(null),
    reader = useRef<{ readId: number; capture: () => InspectionView } | null>(null),
    latest = useRef({ matterId, enabled, ownerKey, accessLost }),
    intent = useRef<SourceSearchInput | null>(null);
  latest.current = { matterId, enabled, ownerKey, accessLost };
  function current(subject: Inspection) {
    return (
      inspection.current === subject &&
      latest.current.enabled &&
      subject.owner === latest.current.ownerKey &&
      subject.matter === latest.current.matterId &&
      subject.navigation === navigationEpoch.current
    );
  }
  function captureView() {
    const subject = inspection.current;
    if (subject && current(subject) && reader.current) {
      subject.view = reader.current.capture();
      subject.focusEpoch = subject.view.focused ? subject.view.inputEpoch : null;
    }
    reader.current = null;
  }
  function conceal() {
    captureView();
    ++selectedGeneration.current;
    selectedRead.current?.abort();
    setSelection(null);
    setOpening(false);
    if (inspection.current && (!current(inspection.current) || !inspection.current.resumeAllowed))
      inspection.current = null;
    const retry = inspection.current?.retryRequired ?? false;
    setSourceError(
      retry ? 'The exact source could not be opened. Try again to check current access.' : null,
    );
    setSourceRetryable(retry);
  }
  const close = useCallback(() => {
    inspection.current = null;
    reader.current = null;
    ++selectedGeneration.current;
    selectedRead.current?.abort();
    setSelection(null);
    setOpening(false);
    setSourceError(null);
    setSourceRetryable(false);
  }, []);
  // The exact reader's evidence subscription must survive a layout-only render.
  const evict = useCallback(() => {
    latest.current.accessLost();
    ++generation.current;
    close();
    setPage(null);
    setLoading(false);
    setChangedAccess(true);
    setQuery('');
    setInput(null);
    intent.current = null;
    setError(null);
  }, [close]);
  function binding(
    subject: Inspection,
    readId: number,
    read: number,
    focusEpoch: number | null,
  ): ReaderContinuation {
    let focusConsumed = false;
    return {
      readId,
      view: subject.view,
      claimFocus() {
        if (focusConsumed) return false;
        focusConsumed = true;
        return (
          current(subject) &&
          read === generation.current &&
          readId === selectedGeneration.current &&
          focusEpoch !== null &&
          focusEpoch === inputIntent.epoch.current
        );
      },
      register(capture) {
        if (
          current(subject) &&
          read === generation.current &&
          readId === selectedGeneration.current
        )
          reader.current = { readId, capture };
        return () => {
          if (reader.current?.readId !== readId || reader.current.capture !== capture) return;
          if (current(subject)) {
            subject.view = capture();
            subject.focusEpoch = subject.view.focused ? subject.view.inputEpoch : null;
          }
          reader.current = null;
        };
      },
    };
  }
  async function readInspection(
    subject: Inspection,
    read: number,
    focusEpoch: number | null,
    navigate?: (documentId: string) => void,
  ) {
    if (!current(subject)) return;
    subject.retryRequired = false;
    subject.focusEpoch = focusEpoch;
    const readId = ++selectedGeneration.current,
      controller = new AbortController();
    selectedRead.current?.abort();
    selectedRead.current = controller;
    setOpening(true);
    setSourceError(null);
    setSourceRetryable(false);
    let received = false;
    try {
      const response = await api.document(
        subject.matter,
        subject.target.documentVersionId,
        controller.signal,
      );
      received = true;
      const original = await validateInspectionSource(
        response.document,
        subject.target,
        subject.matter,
      );
      if (
        controller.signal.aborted ||
        readId !== selectedGeneration.current ||
        read !== generation.current ||
        !current(subject)
      )
        return;
      const passage = subject.view
        ? subject.view.passage
          ? passageFromBytes(
              response.document.extractionVersion.normalizedText,
              subject.view.passage,
            )
          : null
        : original;
      if (navigate) {
        navigate(subject.target.documentVersionId);
        subject.navigation = navigationEpoch.current;
      }
      if (!current(subject)) return;
      const selected: Selected = {
        target: subject.target,
        source: response.document,
        passage,
        generation: read,
        inspection: subject,
        continuation: binding(subject, readId, read, focusEpoch),
      };
      setSelection(selected);
      return selected;
    } catch (cause) {
      if (
        controller.signal.aborted ||
        readId !== selectedGeneration.current ||
        read !== generation.current ||
        !current(subject)
      )
        return;
      if (cause instanceof ApiError && [401, 403].includes(cause.status)) evict();
      else if (cause instanceof ApiError && cause.status === 404) {
        close();
        latest.current.accessLost();
        setPage(null);
        setSourceError(
          'This exact source version is unavailable. Search again to check the current sources.',
        );
      } else if (received || (cause instanceof ApiError && cause.status < 500)) {
        close();
        setSourceError(
          'This exact source version could not be verified. Search again before continuing.',
        );
      } else {
        subject.retryRequired = true;
        setSourceError('The exact source could not be opened. Try again to check current access.');
        setSourceRetryable(true);
      }
    } finally {
      if (readId === selectedGeneration.current && read === generation.current) setOpening(false);
    }
  }
  // This ref belongs to the root navigation owner, outside the concealed Activity.
  // Back/Forward invalidates a pending inspection even when this effect is disconnected.
  const navigation = navigationEpoch.current;
  useLayoutEffect(() => {
    if (inspection.current && !current(inspection.current)) close();
  }, [navigation, ownerKey, matterId, enabled]);
  useLayoutEffect(() => {
    const read = ++generation.current,
      controller = new AbortController(),
      owner = ownerKey;
    conceal();
    setPage(null);
    setError(null);
    setLoading(Boolean(enabled && input));
    if (enabled && input && document.visibilityState !== 'hidden') {
      const request = input;
      void api
        .sourceSearch(matterId, request, controller.signal)
        .then(async (value) => {
          await validatePage(value, matterId, request);
          if (
            read !== generation.current ||
            controller.signal.aborted ||
            !latest.current.enabled ||
            owner !== latest.current.ownerKey
          )
            return;
          setPage({ generation: read, data: value });
          setLoading(false);
          setChangedAccess(false);
        })
        .catch((cause: unknown) => {
          if (read !== generation.current || controller.signal.aborted || !latest.current.enabled)
            return;
          setLoading(false);
          if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) evict();
          else if (cause instanceof ApiError && cause.status === 400)
            setProblem(
              'Use up to 16 words, 200 characters and 512 UTF-8 bytes. Enter words or numbers without search operators.',
            );
          else setError(errorMessage(cause));
        });
      const subject = inspection.current;
      if (subject && current(subject) && subject.resumeAllowed && !subject.retryRequired)
        void readInspection(subject, read, subject.focusEpoch);
    }
    return () => {
      conceal();
      ++generation.current;
      controller.abort();
      setPage(null);
    };
  }, [matterId, ownerKey, enabled, input, tick]);
  useLayoutEffect(() => {
    const recheck = () => {
      conceal();
      ++generation.current;
      setPage(null);
      // App's outer authority recheck conceals and reconnects this owner. Do not launch an
      // inspection under the old subject before that current-session/matter barrier returns.
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);
  function submit() {
    const invalid = queryProblem(query);
    setProblem(invalid);
    if (invalid) return;
    ++generation.current;
    close();
    setPage(null);
    setChangedAccess(false);
    setError(null);
    const next = { query };
    intent.current = next;
    setInput(next);
  }
  function open(hit: SourceSearchHit, navigate: (documentId: string) => void) {
    if (
      !enabled ||
      !page ||
      page.generation !== generation.current ||
      !page.data.items.includes(hit) ||
      loading
    )
      return Promise.resolve(undefined);
    close();
    const subject: Inspection = {
      id: ++serial.current,
      owner: ownerKey,
      matter: matterId,
      navigation: navigationEpoch.current,
      target: inspectionTarget(hit),
      view: null,
      focusEpoch: inputIntent.epoch.current,
      retryRequired: false,
      resumeAllowed: true,
    };
    inspection.current = subject;
    return readInspection(subject, generation.current, subject.focusEpoch, navigate);
  }
  return {
    query,
    page: enabled && page?.generation === generation.current ? page.data : null,
    loading,
    problem,
    error,
    changedAccess,
    selection:
      enabled && selection?.generation === generation.current && current(selection.inspection)
        ? selection
        : null,
    opening,
    sourceError,
    sourceRetryable,
    open,
    evict,
    close,
    forgetContinuation: () => {
      if (inspection.current) inspection.current.resumeAllowed = false;
    },
    retrySource: () => {
      const subject = inspection.current;
      if (subject && current(subject) && sourceRetryable && !opening)
        void readInspection(subject, generation.current, inputIntent.epoch.current);
    },
    edit(value: string) {
      ++generation.current;
      close();
      setQuery(value);
      setInput(null);
      intent.current = null;
      setPage(null);
      setProblem(null);
      setError(null);
      setLoading(false);
      setChangedAccess(false);
    },
    submit,
    retry: () => {
      setTick((value) => value + 1);
    },
    next: () => {
      if (!page?.data.next || loading) return;
      ++generation.current;
      close();
      setPage(null);
      setLoading(true);
      const next = { query: page.data.query, after: page.data.next };
      intent.current = next;
      setInput(next);
    },
    first: () => {
      if (!intent.current) return;
      ++generation.current;
      close();
      setPage(null);
      setLoading(true);
      const next = { query: intent.current.query };
      intent.current = next;
      setInput(next);
    },
    hasPrevious: Boolean(input?.after),
  };
}
export type SourceSearchState = ReturnType<typeof useSourceSearch>;
