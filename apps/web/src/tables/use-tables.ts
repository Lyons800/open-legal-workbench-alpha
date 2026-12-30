import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  DocumentDetail,
  DocumentSummary,
  ReviewCriteriaDetail,
  ReviewCriteriaList,
  ReviewTableDetail,
  ReviewTableList,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from '../api.js';
import { tableLocation } from '../workspace-location.js';
import type { NavigateWorkspace } from '../WorkspaceLink.js';
import {
  exactSpans,
  equalJson,
  validateCriteria,
  validateMutation,
  validateSource,
  validateTable,
} from './model.js';
import type { TableCommand } from './model.js';
const denied = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);
export type Source = { document: DocumentDetail; spans: SourceSpan[] };
export type TablesProps = {
  identityKey: string;
  principalId: string;
  matter: { id: string };
  requestedTableId: string | null;
  mode: 'tables' | 'criteria';
  navigate: NavigateWorkspace;
  onBlockingChange: (blocked: boolean) => void;
  showCriteria: () => void;
  showTables: () => void;
};
export function useTables(props: TablesProps) {
  const [tables, setTables] = useState<ReviewTableList | null>(null);
  const [criteriaList, setCriteriaList] = useState<ReviewCriteriaList | null>(null);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [detail, setDetail] = useState<ReviewTableDetail | null>(null);
  const [criteria, setCriteria] = useState<ReviewCriteriaDetail | null>(null);
  const [sources, setSources] = useState<Map<string, Source>>(new Map());
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<TableCommand | null>(null);
  const [readVersion, setReadVersion] = useState(0);
  const [authorizedScope, setAuthorizedScope] = useState<string | null>(null);
  const [selectedSetId, setSelectedSetId] = useState('');
  const [selectedVersion, setSelectedVersion] = useState(1);
  const [sourceIds, setSourceIds] = useState<string[]>([]);
  const [creatingTable, setCreatingTable] = useState(false);
  const [creatingCriteria, setCreatingCriteria] = useState(false);
  const [editingCriteria, setEditingCriteria] = useState(false);
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const active = useRef<TableCommand | null>(null);
  const writing = useRef(false);
  const assistanceGuards = useRef(new Set<'cell' | 'batch'>());
  const assistanceGuard = useRef(false);
  const [assistanceBlocked, setAssistanceBlocked] = useState(false);
  const previous = useRef('');
  const knownTable = useRef<ReviewTableDetail | null>(null);
  const knownCriteria = useRef<ReviewCriteriaDetail | null>(null);
  const scope = useRef<HTMLElement | null>(null);
  const latest = useRef(props);
  latest.current = props;
  // Render authority belongs to the exact completed read, not to an earlier mode's snapshot.
  // A mode/target change must hide retained fields even before layout effects start its read.
  const currentScope = JSON.stringify([
    props.identityKey,
    props.matter.id,
    props.requestedTableId,
    props.mode,
    selectedSetId,
    readVersion,
  ]);
  const effectiveChecking = checking || (!error && authorizedScope !== currentScope);

  function setAssistanceBlocking(blocked: boolean, owner: 'cell' | 'batch' = 'cell') {
    if (blocked) assistanceGuards.current.add(owner);
    else assistanceGuards.current.delete(owner);
    assistanceGuard.current = assistanceGuards.current.size > 0;
    setAssistanceBlocked(assistanceGuard.current);
    latest.current.onBlockingChange(assistanceGuard.current || active.current !== null);
  }
  function assistanceOwnedByOther(owner: 'cell' | 'batch') {
    return [...assistanceGuards.current].some((item) => item !== owner);
  }

  function clearContent() {
    setTables(null);
    setCriteriaList(null);
    setDocuments([]);
    setDetail(null);
    setCriteria(null);
    setSources(new Map());
  }
  function evict() {
    ++generation.current;
    request.current?.abort();
    active.current = null;
    setPending(null);
    latest.current.onBlockingChange(assistanceGuard.current);
    clearContent();
    setSourceIds([]);
    setSelectedSetId('');
    setCreatingTable(false);
    setCreatingCriteria(false);
    setEditingCriteria(false);
    knownTable.current = null;
    knownCriteria.current = null;
    setChecking(false);
    setNotice(null);
    setError(
      'This workspace or a contributing source is unavailable. Refresh to check current access.',
    );
  }
  function refresh() {
    ++generation.current;
    request.current?.abort();
    clearContent();
    setChecking(true);
    setReadVersion((value) => value + 1);
  }
  useLayoutEffect(() => {
    const key = `${props.identityKey}:${props.matter.id}:${props.requestedTableId ?? ''}`;
    if (previous.current === key) return;
    previous.current = key;
    setCreatingTable(false);
    setCreatingCriteria(false);
    setEditingCriteria(false);
    setSourceIds([]);
    setSelectedSetId('');
    knownTable.current = null;
    knownCriteria.current = null;
    setNotice(null);
  }, [props.identityKey, props.matter.id, props.requestedTableId]);
  useLayoutEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    request.current = controller;
    clearContent();
    setChecking(true);
    setError(null);
    if (document.visibilityState === 'hidden')
      return () => {
        ++generation.current;
        controller.abort();
      };
    void (async () => {
      const [tableList, sets, docs] = await Promise.all([
        api.reviewTables(props.matter.id, controller.signal),
        api.criteriaSets(props.matter.id, controller.signal),
        api.reviewSourceOptions(props.matter.id, controller.signal),
      ]);
      if (
        tableList.tables.some((item) => item.matterId !== props.matter.id) ||
        sets.sets.some((item) => item.matterId !== props.matter.id) ||
        docs.documents.some((item) => item.matterId !== props.matter.id) ||
        new Set(docs.documents.map((item) => item.id)).size !== docs.documents.length ||
        new Set(tableList.tables.map((item) => item.id)).size !== tableList.tables.length ||
        new Set(sets.sets.map((item) => item.id)).size !== sets.sets.length
      )
        throw new Error('The workspace response does not match this matter.');
      let loadedCriteria: ReviewCriteriaDetail | null = null;
      if (selectedSetId) {
        loadedCriteria = (await api.criteriaSet(props.matter.id, selectedSetId, controller.signal))
          .criteria;
        validateCriteria(
          loadedCriteria,
          props.matter.id,
          selectedSetId,
          knownCriteria.current?.set,
        );
        for (const oldVersion of knownCriteria.current?.versions ?? []) {
          if (
            !equalJson(
              loadedCriteria.versions.find((item) => item.version === oldVersion.version),
              oldVersion,
            )
          )
            throw new Error('The saved criteria version could not be verified.');
        }
      }
      const loadedSources = new Map<string, Source>();
      // Unsaved criteria/table drafts carry source restrictions before their saved resource exists.
      await Promise.all(
        sourceIds.map(async (id) => {
          const document = (await api.document(props.matter.id, id, controller.signal)).document;
          if (document.id !== id || document.matterId !== props.matter.id)
            throw new Error('A selected source could not be verified.');
          validateSource(
            document,
            {
              documentVersionId: document.id,
              documentContentSha256: document.documentVersion.contentSha256,
              extractionVersionId: document.extractionVersion.id,
              extractionTextSha256: document.extractionVersion.textSha256,
            },
            props.matter.id,
          );
          loadedSources.set(id, { document, spans: [] });
        }),
      );
      let loaded: ReviewTableDetail | null = null;
      if (props.requestedTableId) {
        loaded = (await api.reviewTable(props.matter.id, props.requestedTableId, controller.signal))
          .table;
        validateTable(loaded, props.matter.id, props.requestedTableId, knownTable.current?.table);
        await Promise.all(
          loaded.table.inputDocuments.map(async (row) => {
            const [doc, evidence] = await Promise.all([
              api.document(props.matter.id, row.documentVersionId, controller.signal),
              api.evidence(props.matter.id, row.documentVersionId, controller.signal),
            ]);
            validateSource(doc.document, row, props.matter.id);
            loadedSources.set(row.documentVersionId, {
              document: doc.document,
              spans: exactSpans(evidence.spans, row),
            });
          }),
        );
      }
      if (current !== generation.current || controller.signal.aborted) return;
      setAuthorizedScope(currentScope);
      setTables(tableList);
      setCriteriaList(sets);
      setDocuments(docs.documents);
      setCriteria(loadedCriteria);
      setDetail(loaded);
      setSources(loadedSources);
      if (loaded) knownTable.current = loaded;
      if (loadedCriteria) knownCriteria.current = loadedCriteria;
    })()
      .catch((problem: unknown) => {
        if (current !== generation.current || controller.signal.aborted) return;
        if (denied(problem)) evict();
        else setError(errorMessage(problem));
      })
      .finally(() => {
        if (current === generation.current && !controller.signal.aborted) setChecking(false);
      });
    return () => {
      ++generation.current;
      controller.abort();
    };
  }, [
    props.identityKey,
    props.matter.id,
    props.requestedTableId,
    props.mode,
    selectedSetId,
    readVersion,
  ]);
  useEffect(() => {
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  async function perform(command: TableCommand) {
    if (
      writing.current ||
      assistanceGuard.current ||
      effectiveChecking ||
      error ||
      (active.current && active.current !== command)
    )
      return;
    active.current = command;
    writing.current = true;
    setPending(command);
    setBusy(true);
    latest.current.onBlockingChange(true);
    setNotice(null);
    const current = generation.current,
      identity = latest.current.identityKey;
    try {
      const result =
        command.kind === 'criteria-create'
          ? await api.createCriteria(props.matter.id, command.input)
          : command.kind === 'criteria-revise'
            ? await api.reviseCriteria(props.matter.id, command.setId, command.input)
            : command.kind === 'table-create'
              ? await api.createReviewTable(props.matter.id, command.input)
              : await api.changeTableCell(
                  props.matter.id,
                  command.tableId,
                  command.rowId,
                  command.criterionId,
                  command.input,
                );
      if (
        identity !== latest.current.identityKey ||
        active.current !== command ||
        current !== generation.current ||
        !scope.current?.isConnected
      )
        return;
      validateMutation(result, command, props.matter.id);
      if ('criteria' in result && knownCriteria.current?.set.id === result.criteria.set.id)
        validateCriteria(
          result.criteria,
          props.matter.id,
          result.criteria.set.id,
          knownCriteria.current.set,
        );
      if ('table' in result && knownTable.current?.table.id === result.table.table.id)
        validateTable(
          result.table,
          props.matter.id,
          result.table.table.id,
          knownTable.current.table,
        );
      active.current = null;
      setPending(null);
      latest.current.onBlockingChange(assistanceGuard.current);
      setNotice(
        result.replay
          ? 'Saved request confirmed. Showing current authorized work.'
          : 'Changes saved.',
      );
      if ('criteria' in result) {
        setCreatingCriteria(false);
        setEditingCriteria(false);
        setSelectedSetId(result.criteria.set.id);
        setSelectedVersion(result.receipt.appliedRevision);
        knownCriteria.current = result.criteria;
      } else {
        setCreatingTable(false);
        latest.current.navigate(tableLocation(props.matter.id, result.table.table.id));
      }
      refresh();
    } catch (problem) {
      if (
        identity !== latest.current.identityKey ||
        active.current !== command ||
        current !== generation.current ||
        !scope.current?.isConnected
      )
        return;
      if (denied(problem)) evict();
      else if (problem instanceof ApiError && problem.status < 500) {
        active.current = null;
        setPending(null);
        latest.current.onBlockingChange(assistanceGuard.current);
        setNotice(
          problem.status === 409
            ? `${errorMessage(problem)} Reload the current record before another change.`
            : errorMessage(problem),
        );
        refresh();
      } else
        setNotice(
          'The save outcome is unconfirmed. This tab kept the exact request. Retry the same operation before continuing.',
        );
    } finally {
      writing.current = false;
      if (identity === latest.current.identityKey) setBusy(false);
    }
  }
  return {
    tables,
    criteriaList,
    documents,
    detail,
    criteria,
    sources,
    checking: effectiveChecking,
    error,
    notice,
    busy,
    pending,
    assistanceBlocked,
    setAssistanceBlocking,
    assistanceOwnedByOther,
    authorityVersion: readVersion,
    selectedSetId,
    selectedVersion,
    sourceIds,
    creatingTable,
    creatingCriteria,
    editingCriteria,
    scope,
    refresh,
    evict,
    perform,
    retry: () => {
      if (active.current) void perform(active.current);
    },
    selectSet: (id: string) => {
      if (active.current) return;
      knownCriteria.current = null;
      setSelectedSetId(id);
      setSelectedVersion(1);
      setEditingCriteria(false);
    },
    setSelectedVersion,
    setSourceIds,
    startTable: () => {
      if (!active.current) {
        setCreatingTable(true);
        setCreatingCriteria(false);
        setSourceIds([]);
      }
    },
    startCriteria: () => {
      if (!active.current) {
        knownCriteria.current = null;
        setSelectedSetId('');
        setCreatingCriteria(true);
        setEditingCriteria(false);
        setSourceIds([]);
      }
    },
    editCriteria: () => {
      if (!active.current) {
        setEditingCriteria(true);
        setCreatingCriteria(false);
      }
    },
    cancel: () => {
      if (!active.current) {
        setCreatingTable(false);
        setCreatingCriteria(false);
        setEditingCriteria(false);
        setSourceIds([]);
      }
    },
  };
}
export type TableState = ReturnType<typeof useTables>;
