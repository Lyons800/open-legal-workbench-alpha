import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  MatterAssistantPreflight,
  MatterAssistantResult,
  MatterAssistantRunStatus,
  MatterAssistantSourceResponse,
  MatterNoteDetailV3,
  MatterNoteSummaryV3,
  MatterNoteEvidencePreflight,
  SourceSpan,
  ReviewInputDocument,
  ReviewTableInputList,
} from '@open-legal-workbench/contracts';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import { api, ApiError, errorMessage } from '../api.js';
import type { NavigateWorkspace } from '../WorkspaceLink.js';
import {
  assistantRunLocation,
  matterLocation,
  matterNoteLocation,
  conversationTurnLocation,
} from '../workspace-location.js';
import { validateTableInputs } from '../library/published-table-model.js';
import { equalJson } from '../tables/model.js';
import {
  orderedSources,
  noteEvidence,
  validateEvidenceSelection,
  textDigest,
  pendingAssistant,
  sameSources,
  validateNote,
  validateNoteMutation,
  validatePreflight,
  validateResult,
  validateRun,
  validateSource,
  validateSpans,
} from './model.js';
import type { AssistantCommand, NoteDraft } from './model.js';

export type AssistantProps = {
  identityKey: string;
  principalId: string;
  matterId: string;
  requestedRunId: string | null;
  requestedNoteId: string | null;
  navigate: NavigateWorkspace;
  onBlockingChange: (blocked: boolean) => void;
};
type Snapshot = {
  inputs: ReviewTableInputList;
  runs: MatterAssistantRunStatus[];
  notes: MatterNoteSummaryV3[];
  run: MatterAssistantRunStatus | null;
  result: MatterAssistantResult | null;
  note: MatterNoteDetailV3 | null;
  sources: Map<string, MatterAssistantSourceResponse>;
};
const formatRefused = (error: unknown) =>
  error instanceof ApiError && error.code === 'SOURCE_PROFILE_UNSUPPORTED';
const denied = (error: unknown) =>
  error instanceof ApiError &&
  [401, 403, 404].includes(error.status) &&
  error.code !== 'PROCESSING_DENIED';
export function useAssistant(props: AssistantProps) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [checking, setChecking] = useState(true),
    [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null);
  const [question, setQuestion] = useState(''),
    [selectedSources, setSelectedSources] = useState<ReviewInputDocument[]>([]),
    [profileKey, setProfileKey] = useState('');
  const [preflight, setPreflight] = useState<MatterAssistantPreflight | null>(null),
    [preflightChecking, setPreflightChecking] = useState(false),
    [preflightError, setPreflightError] = useState<string | null>(null);
  const [draft, setDraft] = useState<NoteDraft | null>(null),
    [pending, setPending] = useState<AssistantCommand | null>(null),
    [busy, setBusy] = useState(false),
    [conflict, setConflict] = useState(false),
    [tick, setTick] = useState(0);
  const [evidenceDocumentId, setEvidenceDocumentId] = useState(''),
    [evidenceChoices, setEvidenceChoices] = useState<SourceSpan[]>([]),
    [evidenceChecking, setEvidenceChecking] = useState(false),
    [evidenceError, setEvidenceError] = useState<string | null>(null),
    [evidenceFormatError, setEvidenceFormatError] = useState<string | null>(null),
    [evidenceProof, setEvidenceProof] = useState<MatterNoteEvidencePreflight | null>(null),
    [pendingEvidenceIds, setPendingEvidenceIds] = useState<string[] | null>(null);
  const evidenceGeneration = useRef(0),
    evidenceSelectionGeneration = useRef(0),
    evidenceFormatGeneration = useRef(0),
    retainedEvidence = useRef<SourceSpan[]>([]);
  function clearEvidence() {
    ++evidenceGeneration.current;
    ++evidenceSelectionGeneration.current;
    ++evidenceFormatGeneration.current;
    retainedEvidence.current = [];
    setEvidenceDocumentId('');
    setEvidenceChoices([]);
    setEvidenceProof(null);
    setPendingEvidenceIds(null);
    setEvidenceChecking(false);
    setEvidenceError(null);
    setEvidenceFormatError(null);
  }
  const [sourceChecking, setSourceChecking] = useState(false),
    [sourceError, setSourceError] = useState<string | null>(null);
  const sourceGeneration = useRef(0),
    sourceRead = useRef<AbortController | null>(null);
  const scope = useRef<HTMLElement | null>(null),
    generation = useRef(0),
    preflightGeneration = useRef(0),
    commandGeneration = useRef(0),
    writing = useRef(false),
    active = useRef<AssistantCommand | null>(null),
    latest = useRef(props),
    retainedSources = useRef<ReviewInputDocument[]>([]);
  latest.current = props;
  const identity = JSON.stringify([props.identityKey, props.principalId, props.matterId]);
  const locationKey = JSON.stringify([identity, props.requestedRunId, props.requestedNoteId]);
  const lastIdentity = useRef(identity),
    lastLocation = useRef(locationKey);
  const dirty = Boolean(draft) || question.length > 0 || selectedSources.length > 0;
  function block(value: boolean) {
    latest.current.onBlockingChange(value);
  }
  function refresh() {
    if (scope.current) scope.current.hidden = true;
    ++generation.current;
    ++sourceGeneration.current;
    sourceRead.current?.abort();
    setSourceChecking(false);
    setSourceError(null);
    setSnapshot(null);
    setPreflight(null);
    setEvidenceChoices([]);
    setEvidenceProof(null);
    setPendingEvidenceIds(null);
    setEvidenceChecking(false);
    ++evidenceSelectionGeneration.current;
    setChecking(true);
    setTick((value) => value + 1);
  }
  function evict() {
    if (scope.current) scope.current.hidden = true;
    ++generation.current;
    ++sourceGeneration.current;
    sourceRead.current?.abort();
    setSourceChecking(false);
    setSourceError(null);
    ++preflightGeneration.current;
    ++commandGeneration.current;
    active.current = null;
    writing.current = false;
    setPending(null);
    setBusy(false);
    setSnapshot(null);
    setPreflight(null);
    setDraft(null);
    clearEvidence();
    setQuestion('');
    setSelectedSources([]);
    retainedSources.current = [];
    setProfileKey('');
    setChecking(false);
    setError('This work or one of its sources is unavailable. Refresh to check current access.');
    setNotice(null);
    block(false);
  }
  useLayoutEffect(() => {
    if (lastIdentity.current === identity) return;
    lastIdentity.current = identity;
    ++commandGeneration.current;
    active.current = null;
    writing.current = false;
    setPending(null);
    setBusy(false);
    setDraft(null);
    clearEvidence();
    setQuestion('');
    setSelectedSources([]);
    retainedSources.current = [];
    setNotice(null);
    setConflict(false);
    block(false);
  }, [identity]);
  useLayoutEffect(() => {
    if (lastLocation.current === locationKey) return;
    lastLocation.current = locationKey;
    if (!active.current) {
      setDraft(null);
      clearEvidence();
      setQuestion('');
      setSelectedSources([]);
      retainedSources.current = [];
      setProfileKey('');
      setConflict(false);
      setNotice(null);
      block(false);
    }
  }, [locationKey]);
  useLayoutEffect(() => {
    const current = ++generation.current,
      formatGeneration = evidenceFormatGeneration.current,
      controller = new AbortController();
    setSnapshot(null);
    setPreflight(null);
    setChecking(true);
    setError(null);
    if (document.visibilityState === 'hidden')
      return () => {
        ++generation.current;
        controller.abort();
      };
    void (async () => {
      const [inputs, history, notes] = await Promise.all([
        api.assistantInputs(props.matterId, controller.signal),
        api.assistantRuns(props.matterId, controller.signal),
        api.matterNotesV3(props.matterId, controller.signal),
      ]);
      validateTableInputs(inputs, props.matterId);
      if (
        history.matterId !== props.matterId ||
        notes.matterId !== props.matterId ||
        new Set(history.runs.map((run) => run.id)).size !== history.runs.length ||
        new Set(notes.notes.map((note) => note.noteId)).size !== notes.notes.length
      )
        throw new Error('The assistant history could not be verified.');
      history.runs.forEach((run) => validateRun(run, props.matterId));
      for (const summary of notes.notes) {
        if (
          summary.matterId !== props.matterId ||
          summary.sourceCount > (summary.schemaVersion === 3 ? 500 : 4)
        )
          throw new Error('The note list could not be verified.');
      }
      let run: MatterAssistantRunStatus | null = null,
        result: MatterAssistantResult | null = null,
        note: MatterNoteDetailV3 | null = null;
      if (props.requestedRunId) {
        const response = await api.assistantRun(
          props.matterId,
          props.requestedRunId,
          controller.signal,
        );
        validateRun(response.run, props.matterId, props.requestedRunId);
        run = response.run;
      }
      if (props.requestedNoteId) {
        note = await api.matterNoteV3(props.matterId, props.requestedNoteId, controller.signal);
        await validateNote(note, props.matterId, props.requestedNoteId);
        const latest = note.versions.find((version) => version.version === note!.latestVersion)!;
        const listed = notes.notes.find((summary) => summary.noteId === note!.id);
        if (
          listed &&
          (listed.version !== latest.version ||
            listed.contentSha256 !== latest.contentSha256 ||
            listed.schemaVersion !== latest.schemaVersion ||
            listed.title !== latest.title ||
            listed.sourceCount !== latest.sources.length ||
            listed.createdBy !== latest.createdBy ||
            listed.createdAt !== latest.createdAt)
        )
          throw new Error('The note changed during inspection. Refresh before continuing.');
      }
      const sources = new Map<string, MatterAssistantSourceResponse>();
      const dependencies = run?.sources ?? note?.versions[0]?.sources ?? [];
      await Promise.all(
        (note?.versions[0]?.schemaVersion === 3 ? [] : dependencies).map(async (binding) => {
          const response = run
            ? await api.assistantSource(
                props.matterId,
                run.id,
                binding.documentVersionId,
                controller.signal,
              )
            : await api.matterNoteSourceV2(
                props.matterId,
                note!.id,
                binding.documentVersionId,
                controller.signal,
              );
          await validateSource(
            response,
            props.matterId,
            run?.id ?? note!.id,
            dependencies,
            binding.documentVersionId,
          );
          sources.set(binding.documentVersionId, response);
        }),
      );
      if (run?.status === 'completed') {
        const response = await api.assistantResult(props.matterId, run.id, controller.signal);
        validateRun(response.run, props.matterId, run.id);
        if (!equalJson(response.run, run))
          throw new Error('The request changed during inspection. Refresh before continuing.');
        await validateResult(response.result, run, sources);
        result = response.result;
      }
      if (note && note.versions[0]?.schemaVersion !== 3) {
        // validateNote already proved every version has this immutable source/origin/evidence
        // lineage. Resolve its canonical text once rather than re-encoding it for each revision.
        const first = note.versions.find((version) => version.version === 1)!;
        await validateSpans(
          [...(first.origin?.spans ?? []), ...noteEvidence(first)],
          first.sources,
          sources,
        );
      }
      let retainedProof: MatterNoteEvidencePreflight | null = null;
      let retainedFormatError: string | null = null;
      if (retainedEvidence.current.length) {
        const evidenceIds = retainedEvidence.current.map((span) => span.id);
        try {
          const proof = await api.matterNoteEvidencePreflight(
            props.matterId,
            evidenceIds,
            controller.signal,
          );
          await validateEvidenceSelection(proof, props.matterId, evidenceIds);
          if (
            !equalJson(proof.evidence, retainedEvidence.current) ||
            !sameSources(proof.sources, retainedSources.current)
          )
            throw new Error(
              'The selected evidence changed. Your prose is kept; refresh before saving.',
            );
          retainedProof = proof;
        } catch (problem) {
          if (!draft || draft.base || draft.result || !formatRefused(problem)) throw problem;
          retainedFormatError = errorMessage(problem);
        }
      }
      // An unfinished source-bound draft must not become an unrestricted note after a list refresh.
      if (retainedSources.current.length && retainedEvidence.current.length === 0) {
        const isBound =
          dependencies.length > 0 && sameSources(retainedSources.current, dependencies);
        if (!isBound) {
          const proof = await api.assistantPreflight(
            props.matterId,
            { sources: retainedSources.current },
            controller.signal,
          );
          validatePreflight(proof, props.matterId, retainedSources.current);
        }
      }
      if (current !== generation.current || controller.signal.aborted) return;
      if (draft?.base && note && note.latestVersion !== draft.base.version) setConflict(true);
      // A check started before the server refused a save cannot restore its evidence proof.
      if (formatGeneration === evidenceFormatGeneration.current) {
        setEvidenceProof(retainedProof);
        setEvidenceFormatError(retainedFormatError);
      }
      setSnapshot({ inputs, runs: history.runs, notes: notes.notes, run, result, note, sources });
      setChecking(false);
    })().catch((problem: unknown) => {
      if (current !== generation.current || controller.signal.aborted) return;
      if (denied(problem)) evict();
      else {
        setError(errorMessage(problem));
        setChecking(false);
      }
    });
    return () => {
      ++generation.current;
      controller.abort();
    };
  }, [locationKey, tick]);
  useLayoutEffect(() => {
    if (scope.current) scope.current.hidden = false;
  }, [checking, error, tick, locationKey, snapshot]);
  useEffect(() => {
    const recheck = () => refresh();
    window.addEventListener('focus', recheck);
    window.addEventListener('pageshow', recheck);
    window.addEventListener('pagehide', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      window.removeEventListener('pageshow', recheck);
      window.removeEventListener('pagehide', recheck);
      sourceRead.current?.abort();
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);
  const selectionKey = JSON.stringify(orderedSources(selectedSources));
  useLayoutEffect(() => {
    const current = ++preflightGeneration.current,
      controller = new AbortController();
    setPreflight(null);
    setPreflightError(null);
    setPreflightChecking(false);
    if (checking || !snapshot || selectedSources.length === 0) return () => controller.abort();
    setPreflightChecking(true);
    void api
      .assistantPreflight(props.matterId, { sources: selectedSources }, controller.signal)
      .then((value) => {
        validatePreflight(value, props.matterId, selectedSources);
        if (current === preflightGeneration.current && !controller.signal.aborted)
          setPreflight(value);
      })
      .catch((problem: unknown) => {
        if (current !== preflightGeneration.current || controller.signal.aborted) return;
        if (denied(problem)) evict();
        else setPreflightError(errorMessage(problem));
      })
      .finally(() => {
        if (current === preflightGeneration.current && !controller.signal.aborted)
          setPreflightChecking(false);
      });
    return () => controller.abort();
  }, [selectionKey, snapshot, checking]);
  useEffect(() => {
    if (!snapshot?.run || !pendingAssistant(snapshot.run) || busy || pending) return;
    const timer = window.setTimeout(refresh, 1500);
    return () => window.clearTimeout(timer);
  }, [snapshot, busy, pending]);
  useLayoutEffect(() => {
    block(Boolean(pending) || dirty);
  }, [pending, dirty]);
  const available =
    !checking && !error && snapshot !== null && document.visibilityState !== 'hidden';
  async function perform(command: AssistantCommand) {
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
      if (command.kind === 'start' || command.kind === 'cancel') {
        const response =
          command.kind === 'start'
            ? await api.createAssistantRun(command.matterId, command.input)
            : await api.cancelAssistantRun(command.matterId, command.run.id, command.input);
        if (!current()) return;
        validateRun(
          response.run,
          command.matterId,
          command.kind === 'start' ? command.input.runId : command.run.id,
        );
        if (
          command.kind === 'start' &&
          (response.run.requestedBy !== command.principalId ||
            response.run.profileId !== command.input.profileId ||
            response.run.configurationSha256 !== command.input.configurationSha256 ||
            response.run.question !== command.input.question ||
            !sameSources(response.run.sources, command.input.sources))
        )
          throw new Error('The request acknowledgement could not be verified.');
        if (
          command.kind === 'cancel' &&
          (response.run.question !== command.run.question ||
            response.run.requestedBy !== command.run.requestedBy ||
            response.run.profileId !== command.run.profileId ||
            response.run.configurationSha256 !== command.run.configurationSha256 ||
            response.run.manifestSha256 !== command.run.manifestSha256 ||
            !sameSources(response.run.sources, command.run.sources))
        )
          throw new Error('The cancellation acknowledgement could not be verified.');
        active.current = null;
        setPending(null);
        setQuestion('');
        setSelectedSources([]);
        clearEvidence();
        retainedSources.current = [];
        setDraft(null);
        block(false);
        latest.current.navigate(assistantRunLocation(command.matterId, response.run.id));
        setNotice(
          command.kind === 'start'
            ? 'Request saved. A suggestion will not change your notes automatically.'
            : 'Cancellation recorded. Processing already sent may still complete or incur cost.',
        );
      } else {
        const response =
          command.kind === 'create-note'
            ? await api.createMatterNote(command.matterId, command.input)
            : command.kind === 'create-evidence-note'
              ? await api.createMatterEvidenceNote(command.matterId, command.input)
              : await api.reviseMatterNoteV3(command.matterId, command.noteId, command.input);
        if (!current()) return;
        await validateNoteMutation(response, command);
        if (!current()) return;
        active.current = null;
        setPending(null);
        setDraft(null);
        setQuestion('');
        setSelectedSources([]);
        clearEvidence();
        retainedSources.current = [];
        setConflict(false);
        block(false);
        latest.current.navigate(matterNoteLocation(command.matterId, response.note.id));
        setNotice(
          response.replay
            ? 'Saved note confirmed.'
            : 'Note saved. Attached quotations and original answer citations remain separate from your prose.',
        );
      }
      refresh();
    } catch (problem: unknown) {
      if (!current()) return;
      if (denied(problem)) evict();
      else if (
        problem instanceof ApiError &&
        (problem.status < 500 ||
          (problem.status === 503 && problem.code === 'PROCESSOR_UNAVAILABLE'))
      ) {
        active.current = null;
        setPending(null);
        block(dirty);
        if (command.kind === 'create-evidence-note' && formatRefused(problem)) {
          ++evidenceFormatGeneration.current;
          setEvidenceProof(null);
          setEvidenceFormatError(errorMessage(problem));
        } else if (command.kind === 'start' && formatRefused(problem)) {
          setNotice(`${errorMessage(problem)} Your question is kept.`);
          refresh();
        } else if (problem.status === 409 || problem.status === 412) {
          setConflict(command.kind === 'revise-note');
          setNotice(
            'The source, processor or note version changed. Your draft is kept. Refresh and inspect before continuing.',
          );
          refresh();
        } else setNotice(errorMessage(problem));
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
  async function inspectNoteSource(documentId: string, span: SourceSpan | null) {
    const note = snapshot?.note;
    if (!available || !note || note.versions[0]?.schemaVersion !== 3) return;
    const sources = note.versions[0].sources;
    if (!sources.some((value) => value.documentVersionId === documentId)) return;
    const issued = ++sourceGeneration.current,
      read = generation.current,
      controller = new AbortController();
    sourceRead.current?.abort();
    sourceRead.current = controller;
    setSourceChecking(true);
    setSourceError(null);
    setSnapshot((value) => (value ? { ...value, sources: new Map() } : value));
    try {
      const source = await api.matterNoteSourceV3(
        props.matterId,
        note.id,
        documentId,
        controller.signal,
      );
      await validateSource(source, props.matterId, note.id, sources, documentId);
      if (span) await validateSpans([span], sources, new Map([[documentId, source]]));
      if (
        issued !== sourceGeneration.current ||
        read !== generation.current ||
        controller.signal.aborted
      )
        return;
      setSnapshot((value) =>
        value?.note?.id === note.id
          ? { ...value, sources: new Map([[documentId, source]]) }
          : value,
      );
    } catch (problem: unknown) {
      if (
        issued !== sourceGeneration.current ||
        read !== generation.current ||
        controller.signal.aborted
      )
        return;
      if (denied(problem)) evict();
      else setSourceError(errorMessage(problem));
    } finally {
      if (issued === sourceGeneration.current && read === generation.current)
        setSourceChecking(false);
    }
  }
  function closeNoteSource() {
    ++sourceGeneration.current;
    sourceRead.current?.abort();
    setSourceChecking(false);
    setSourceError(null);
    if (snapshot?.note?.versions[0]?.schemaVersion === 3)
      setSnapshot((value) => (value ? { ...value, sources: new Map() } : value));
  }
  function start() {
    const profile = preflight?.profiles.find(
      (value) => `${value.id}:${value.configurationSha256}` === profileKey,
    );
    if (
      !available ||
      pending ||
      draft ||
      !preflight?.executionEnabled ||
      !profile?.available ||
      !profile.processingAllowed ||
      !question.trim() ||
      !sameSources(preflight.sources, selectedSources)
    )
      return;
    const input = {
      runId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      profileId: profile.id,
      configurationSha256: profile.configurationSha256,
      question,
      sources: orderedSources(selectedSources),
    };
    try {
      parseContract('create-matter-assistant-input', input);
      void perform({
        kind: 'start',
        identityKey: props.identityKey,
        principalId: props.principalId,
        matterId: props.matterId,
        input,
      });
    } catch {
      setNotice('Check the question and selected sources before requesting an answer.');
    }
  }
  function cancel() {
    const run = snapshot?.run;
    if (
      !available ||
      pending ||
      !run ||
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
      input: { operationId: crypto.randomUUID() },
    });
  }
  function beginNote(result: MatterAssistantResult | null = null) {
    if (!available || pending || dirty) return;
    const sources = result?.sources ?? [];
    retainedSources.current = sources;
    clearEvidence();
    setDraft({ title: '', body: result?.answer ?? '', base: null, result, sources, evidence: [] });
    setNotice(null);
    setConflict(false);
    block(true);
  }
  function editNote() {
    const note = snapshot?.note?.versions.find(
      (value) => value.version === snapshot.note!.latestVersion,
    );
    if (!available || pending || dirty || !note || note.version >= 100) return;
    retainedSources.current = note.sources;
    retainedEvidence.current = noteEvidence(note);
    setDraft({
      title: note.title,
      body: note.body,
      base: note,
      result: null,
      sources: note.sources,
      evidence: noteEvidence(note),
    });
    setConflict(false);
    block(true);
  }
  function discard() {
    if (pending || busy) return;
    setDraft(null);
    clearEvidence();
    setQuestion('');
    setSelectedSources([]);
    retainedSources.current = [];
    setNotice(null);
    setConflict(false);
    block(false);
  }
  function detachUnavailableEvidence() {
    if (
      !available ||
      pending ||
      busy ||
      !draft ||
      draft.base ||
      draft.result ||
      !evidenceFormatError
    )
      return;
    clearEvidence();
    retainedSources.current = [];
    setDraft({ ...draft, sources: [], evidence: [] });
    setNotice('Attachments removed. Your note draft is kept.');
  }
  function save() {
    if (
      !available ||
      pending ||
      !draft ||
      conflict ||
      evidenceChecking ||
      (draft.evidence.length > 0 && !draft.base && !evidenceProof) ||
      !draft.title.trim() ||
      !draft.body.trim()
    )
      return;
    const common = {
      identityKey: props.identityKey,
      principalId: props.principalId,
      matterId: props.matterId,
    };
    try {
      if (draft.base) {
        const input = {
          operationId: crypto.randomUUID(),
          expectedVersion: draft.base.version,
          title: draft.title,
          body: draft.body,
        };
        parseContract('revise-matter-note-input', input);
        void perform({
          ...common,
          kind: 'revise-note',
          noteId: draft.base.noteId,
          input,
          base: draft.base,
        });
      } else if (draft.evidence.length > 0) {
        if (!evidenceProof || !equalJson(evidenceProof.evidence, draft.evidence)) return;
        const input = {
          noteId: crypto.randomUUID(),
          operationId: crypto.randomUUID(),
          title: draft.title,
          body: draft.body,
          evidenceIds: draft.evidence.map((span) => span.id),
        };
        parseContract('create-matter-evidence-note-input', input);
        void perform({ ...common, kind: 'create-evidence-note', input, proof: evidenceProof });
      } else {
        const result = draft.result;
        const input = {
          noteId: crypto.randomUUID(),
          operationId: crypto.randomUUID(),
          title: draft.title,
          body: draft.body,
          sources: orderedSources(draft.sources),
          origin: result
            ? {
                runId: result.runId,
                resultId: result.id,
                resultContentSha256: result.contentSha256,
              }
            : null,
        };
        parseContract('create-matter-note-input', input);
        void perform({ ...common, kind: 'create-note', input, result });
      }
    } catch {
      setNotice('Enter a title up to 200 characters and note body up to 12,000 characters.');
    }
  }
  useLayoutEffect(() => {
    const issued = ++evidenceGeneration.current,
      controller = new AbortController();
    setEvidenceChoices([]);
    setEvidenceError(null);
    if (
      !available ||
      !draft ||
      draft.base ||
      draft.result ||
      evidenceFormatError ||
      !evidenceDocumentId
    )
      return () => controller.abort();
    setEvidenceChecking(true);
    void api
      .evidence(props.matterId, evidenceDocumentId, controller.signal)
      .then(async (response) => {
        const binding = snapshot?.inputs.items.find(
          (item) => item.document.id === evidenceDocumentId,
        )?.input;
        if (
          !binding ||
          new Set(response.spans.map((span) => span.id)).size !== response.spans.length
        )
          throw new Error('The saved evidence could not be verified. Refresh before continuing.');
        for (const span of response.spans) {
          if (
            span.documentVersionId !== binding.documentVersionId ||
            span.documentContentSha256 !== binding.documentContentSha256 ||
            span.extractionVersionId !== binding.extractionVersionId ||
            span.extractionTextSha256 !== binding.extractionTextSha256 ||
            span.startByte >= span.endByte ||
            (await textDigest(span.quote)) !== span.quoteSha256
          )
            throw new Error('The saved evidence could not be verified. Refresh before continuing.');
        }
        if (issued === evidenceGeneration.current && !controller.signal.aborted)
          setEvidenceChoices(response.spans);
      })
      .catch((problem: unknown) => {
        if (issued !== evidenceGeneration.current || controller.signal.aborted) return;
        if (denied(problem)) evict();
        else setEvidenceError(errorMessage(problem));
      })
      .finally(() => {
        if (issued === evidenceGeneration.current && !controller.signal.aborted)
          setEvidenceChecking(false);
      });
    return () => controller.abort();
  }, [available, evidenceDocumentId, evidenceFormatError, snapshot]);
  async function selectEvidence(span: SourceSpan, selected: boolean) {
    if (!available || !draft || draft.base || draft.result || pending || evidenceChecking) return;
    const evidence = selected
      ? [...draft.evidence, span]
      : draft.evidence.filter((item) => item.id !== span.id);
    if (evidence.length > 16) return;
    if (evidence.length === 0) {
      retainedEvidence.current = [];
      retainedSources.current = [];
      setEvidenceProof(null);
      setDraft({ ...draft, evidence: [], sources: [] });
      setEvidenceError(null);
      return;
    }
    const issued = ++evidenceSelectionGeneration.current,
      read = generation.current;
    setEvidenceChecking(true);
    setPendingEvidenceIds(evidence.map((item) => item.id));
    setEvidenceError(null);
    const controller = new AbortController();
    try {
      const proof = await api.matterNoteEvidencePreflight(
        props.matterId,
        evidence.map((item) => item.id),
        controller.signal,
      );
      await validateEvidenceSelection(
        proof,
        props.matterId,
        evidence.map((item) => item.id),
      );
      const expected = [...evidence].sort((a, b) => a.id.localeCompare(b.id));
      if (
        !equalJson(
          [...proof.evidence].sort((a, b) => a.id.localeCompare(b.id)),
          expected,
        )
      )
        throw new Error('The selected evidence changed. Refresh before continuing.');
      if (
        issued !== evidenceSelectionGeneration.current ||
        read !== generation.current ||
        !scope.current?.isConnected
      )
        return;
      retainedEvidence.current = proof.evidence;
      retainedSources.current = proof.sources;
      setEvidenceProof(proof);
      setDraft((current) =>
        current ? { ...current, evidence: proof.evidence, sources: proof.sources } : null,
      );
    } catch (problem: unknown) {
      if (issued !== evidenceSelectionGeneration.current || read !== generation.current) return;
      if (denied(problem)) evict();
      else setEvidenceError(errorMessage(problem));
    } finally {
      if (issued === evidenceSelectionGeneration.current && read === generation.current) {
        setEvidenceChecking(false);
        setPendingEvidenceIds(null);
      }
    }
  }
  return {
    sourceChecking,
    sourceError,
    inspectNoteSource,
    closeNoteSource,
    canOpenConversation: Boolean(
      snapshot?.note?.versions[0]?.schemaVersion === 3 &&
      snapshot.note.versions.find((version) => version.version === 1)?.createdBy ===
        props.principalId,
    ),
    openConversation() {
      const first = snapshot?.note?.versions.find((version) => version.version === 1);
      if (
        available &&
        !pending &&
        !dirty &&
        first?.schemaVersion === 3 &&
        first.createdBy === props.principalId
      )
        props.navigate(
          conversationTurnLocation(
            props.matterId,
            first.origin.conversationId,
            first.origin.turnId,
          ),
        );
    },
    snapshot: available ? snapshot : null,
    checking,
    error,
    notice,
    pending,
    busy,
    dirty,
    conflict,
    question,
    selectedSources,
    profileKey,
    preflight: available ? preflight : null,
    preflightChecking,
    preflightError,
    draft: available ? draft : null,
    evidenceChoices: available ? evidenceChoices : [],
    evidenceDocumentId,
    pendingEvidenceIds,
    evidenceChecking,
    evidenceError,
    evidenceFormatError,
    detachUnavailableEvidence,
    evidenceProof,
    setEvidenceDocumentId,
    selectEvidence,
    scope,
    refresh,
    start,
    cancel,
    save,
    beginNote,
    editNote,
    discard,
    setQuestion: (value: string) => {
      if (!pending && !draft) {
        setQuestion(value);
        block(true);
      }
    },
    setProfileKey,
    setSelectedSources: (values: ReviewInputDocument[]) => {
      if (!pending && !draft && available && values.length <= 4) {
        setSelectedSources(orderedSources(values));
        retainedSources.current = orderedSources(values);
        setProfileKey('');
        block(values.length > 0 || question.length > 0);
      }
    },
    setDraft: (value: NoteDraft) => {
      if (!pending) {
        setDraft(value);
        block(true);
      }
    },
    selectRun: (id: string) => {
      if (!pending && !dirty && available) props.navigate(assistantRunLocation(props.matterId, id));
    },
    selectNote: (id: string) => {
      if (!pending && !dirty && available) props.navigate(matterNoteLocation(props.matterId, id));
    },
    newQuestion: () => {
      if (!pending && !dirty && available)
        props.navigate(matterLocation(props.matterId, 'assistant'));
    },
    retry: () => {
      if (active.current) void perform(active.current);
    },
  };
}
export type AssistantState = ReturnType<typeof useAssistant>;
