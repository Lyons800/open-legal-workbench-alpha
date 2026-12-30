import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  ReviewCase,
  WorkTask,
  WorkTaskList,
  WorkTaskStatus,
} from '@open-legal-workbench/contracts';
import { parseContract } from '@open-legal-workbench/contracts/browser';
import { api, ApiError, errorMessage } from '../api.js';
import type { NavigateWorkspace } from '../WorkspaceLink.js';
import { taskLocation } from '../workspace-location.js';
import {
  blankTaskDraft,
  taskDraft,
  validateTask,
  validateTaskList,
  validateTaskMutation,
} from './model.js';
import type { TaskCommand } from './model.js';

export type TaskWorkspaceProps = {
  identityKey: string;
  principalId: string;
  matterId: string | null;
  requestedTaskId: string | null;
  navigate: NavigateWorkspace;
  onBlockingChange: (blocked: boolean) => void;
};
const denied = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);

export function useTasks(props: TaskWorkspaceProps) {
  const [snapshot, setSnapshot] = useState<WorkTaskList | null>(null);
  const [task, setTask] = useState<WorkTask | null>(null);
  const [checking, setChecking] = useState(true);
  const [detailChecking, setDetailChecking] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<TaskCommand | null>(null);
  const [creating, setCreating] = useState(false);
  const [creationMatterId, setCreationMatterId] = useState(props.matterId ?? '');
  const [reviewId, setReviewId] = useState('');
  const [reviews, setReviews] = useState<ReviewCase[]>([]);
  const [reviewsChecking, setReviewsChecking] = useState(false);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [reviewRetry, setReviewRetry] = useState(0);
  const [draft, setDraft] = useState(blankTaskDraft);
  const [readVersion, setReadVersion] = useState(0);
  const generation = useRef(0);
  const reviewGeneration = useRef(0);
  const readController = useRef<AbortController | null>(null);
  const active = useRef<TaskCommand | null>(null);
  const writing = useRef(false);
  const latest = useRef(props);
  latest.current = props;
  const draftBase = useRef<{ id: string; revision: number } | null>(null);
  const scope = useRef<HTMLElement | null>(null);
  const previousScope = useRef<string | null>(null);
  const creationSubject = useRef<ReviewCase | null>(null);

  function evict() {
    ++generation.current;
    ++reviewGeneration.current;
    readController.current?.abort();
    active.current = null;
    setPending(null);
    latest.current.onBlockingChange(false);
    setAuthorized(false);
    setSnapshot(null);
    setTask(null);
    setReviews([]);
    setReviewId('');
    creationSubject.current = null;
    setDraft(blankTaskDraft());
    draftBase.current = null;
    setCreating(false);
    setNotice(null);
    setConflict(false);
    setError('This task or its sources are unavailable. Refresh to check current access.');
    setChecking(false);
    setDetailChecking(false);
  }
  function refresh() {
    ++generation.current;
    ++reviewGeneration.current;
    readController.current?.abort();
    setAuthorized(false);
    setSnapshot(null);
    setTask(null);
    setReviews([]);
    setChecking(true);
    setDetailChecking(false);
    setReadVersion((version) => version + 1);
  }
  useLayoutEffect(() => {
    // A new URL never inherits another task's unsaved editor or confidential details.
    const key = `${props.identityKey}:${props.matterId ?? ''}:${props.requestedTaskId ?? ''}`;
    if (previousScope.current === key) return;
    previousScope.current = key;
    setCreating(false);
    setCreationMatterId(props.matterId ?? '');
    setDraft(blankTaskDraft());
    draftBase.current = null;
    setReviewId('');
    setReviews([]);
    creationSubject.current = null;
    setConflict(false);
    setNotice(null);
  }, [props.identityKey, props.matterId, props.requestedTaskId]);
  useLayoutEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    readController.current = controller;
    setAuthorized(false);
    setSnapshot(null);
    setTask(null);
    setChecking(true);
    setDetailChecking(Boolean(props.requestedTaskId));
    setError(null);
    if (document.visibilityState === 'hidden')
      return () => {
        ++generation.current;
        controller.abort();
      };
    void (async () => {
      const list = await api.tasks(props.matterId, controller.signal);
      validateTaskList(list, props.principalId, props.matterId);
      // A retained create draft has its own matter/source lineage before a task exists.
      // A broad list that omits inaccessible tasks cannot authorize that draft's disclosure.
      const command = active.current;
      const retainedMatter =
        command?.kind === 'create' ? command.matterId : creating ? creationMatterId : null;
      if (retainedMatter && retainedMatter !== props.matterId) {
        const retainedScope = await api.tasks(retainedMatter, controller.signal);
        validateTaskList(retainedScope, props.principalId, retainedMatter);
      }
      const binding =
        command?.kind === 'create' && command.input.reviewId
          ? {
              id: command.input.reviewId,
              matterId: command.matterId,
              inputSetSha256: command.inputSetSha256,
            }
          : creating
            ? creationSubject.current
            : null;
      if (binding) {
        const exact = (await api.review(binding.matterId, binding.id, controller.signal)).review
          .review;
        if (
          exact.id !== binding.id ||
          exact.matterId !== binding.matterId ||
          exact.inputSetSha256 !== binding.inputSetSha256
        ) {
          if (!controller.signal.aborted && current === generation.current) evict();
          return;
        }
      }
      if (controller.signal.aborted || current !== generation.current) return;
      // Keep the independently authorized list usable while an exact detail is still loading.
      setSnapshot(list);
      setAuthorized(true);
      setChecking(false);
      let detail: WorkTask | null = null;
      if (props.matterId && props.requestedTaskId) {
        const result = await api.task(props.matterId, props.requestedTaskId, controller.signal);
        validateTask(
          result.task,
          props.principalId,
          props.matterId,
          props.requestedTaskId,
          list.tasks.find((item) => item.id === props.requestedTaskId),
        );
        detail = result.task;
      }
      if (controller.signal.aborted || current !== generation.current) return;
      setSnapshot(list);
      setTask(detail);
      if (detail) {
        const base = draftBase.current;
        if (!base || base.id !== detail.id) {
          setDraft(taskDraft(detail));
          draftBase.current = { id: detail.id, revision: detail.revision };
        } else if (base.revision !== detail.revision && !active.current) {
          setConflict(true);
          setNotice('The task changed. Reload the current task before saving again.');
        }
      }
    })()
      .catch((problem: unknown) => {
        if (controller.signal.aborted || current !== generation.current) return;
        if (denied(problem)) evict();
        else setError(errorMessage(problem));
      })
      .finally(() => {
        if (!controller.signal.aborted && current === generation.current) {
          setChecking(false);
          setDetailChecking(false);
        }
      });
    return () => {
      ++generation.current;
      controller.abort();
    };
  }, [props.identityKey, props.principalId, props.matterId, props.requestedTaskId, readVersion]);
  useEffect(() => {
    const recheck = () => refresh();
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);
  useLayoutEffect(() => {
    const current = ++reviewGeneration.current;
    const controller = new AbortController();
    setReviews([]);
    setReviewsError(null);
    setReviewsChecking(false);
    if (!creating || !creationMatterId || !authorized) return;
    setReviewsChecking(true);
    void api
      .reviews(creationMatterId, controller.signal)
      .then(async (result) => {
        if (controller.signal.aborted || current !== reviewGeneration.current) return;
        if (result.reviews.some((review) => review.matterId !== creationMatterId))
          throw new Error('The review list does not match this matter.');
        let choices = result.reviews;
        const selected = creationSubject.current;
        const currentSelection = selected && choices.find((review) => review.id === selected.id);
        if (currentSelection && currentSelection.inputSetSha256 !== selected.inputSetSha256) {
          evict();
          return;
        }
        if (selected && !choices.some((review) => review.id === selected.id)) {
          // A bounded list may omit an accessible old choice. Recheck the exact subject;
          // never downgrade a source-bound draft to unrestricted matter work.
          const exact = (await api.review(selected.matterId, selected.id, controller.signal)).review
            .review;
          if (controller.signal.aborted || current !== reviewGeneration.current) return;
          if (
            exact.id !== selected.id ||
            exact.matterId !== selected.matterId ||
            exact.inputSetSha256 !== selected.inputSetSha256
          ) {
            evict();
            return;
          }
          choices = [...choices, exact];
        }
        setReviews(choices);
      })
      .catch((problem: unknown) => {
        if (controller.signal.aborted || current !== reviewGeneration.current) return;
        if (denied(problem)) evict();
        else setReviewsError(errorMessage(problem));
      })
      .finally(() => {
        if (!controller.signal.aborted && current === reviewGeneration.current)
          setReviewsChecking(false);
      });
    return () => {
      ++reviewGeneration.current;
      controller.abort();
    };
  }, [creating, creationMatterId, authorized, reviewRetry]);

  function startNew() {
    if (!authorized || detailChecking || active.current || writing.current) return;
    setCreating(true);
    setCreationMatterId(latest.current.matterId ?? '');
    setDraft(blankTaskDraft());
    setReviewId('');
    creationSubject.current = null;
    setNotice(null);
    setConflict(false);
    draftBase.current = null;
  }
  function cancelNew() {
    if (active.current || writing.current) return;
    setCreating(false);
    creationSubject.current = null;
    setNotice(null);
    setDraft(task ? taskDraft(task) : blankTaskDraft());
    draftBase.current = task ? { id: task.id, revision: task.revision } : null;
  }
  async function perform(command: TaskCommand) {
    if (
      writing.current ||
      !authorized ||
      checking ||
      (active.current && active.current !== command)
    )
      return;
    writing.current = true;
    active.current = command;
    setPending(command);
    latest.current.onBlockingChange(true);
    setBusy(true);
    setNotice(null);
    const current = generation.current;
    const identity = latest.current.identityKey;
    try {
      const result =
        command.kind === 'create'
          ? await api.createTask(command.matterId, command.input)
          : await api.updateTask(command.matterId, command.taskId, command.input);
      if (identity !== latest.current.identityKey || active.current !== command) return;
      // Activity can detach the host ref during shell revalidation without unmounting this
      // hook. Keep the exact command unresolved until a visible, authorized retry can reconcile
      // it; an acknowledgement from an older read generation must not publish or navigate.
      if (!scope.current?.isConnected || current !== generation.current) return;
      validateTaskMutation(result, command, latest.current.principalId);
      active.current = null;
      setPending(null);
      latest.current.onBlockingChange(false);
      setCreating(false);
      creationSubject.current = null;
      setConflict(false);
      setDraft(taskDraft(result.task));
      draftBase.current = { id: result.task.id, revision: result.task.revision };
      setTask(result.task);
      setNotice(
        result.replay ? 'Saved request confirmed. Showing the current task.' : 'Task saved.',
      );
      // Navigation is now safe; the synchronous parent guard has already been released.
      latest.current.navigate(taskLocation(result.task.matterId, result.task.id));
      // Re-read the authorized, bounded server ordering rather than inventing a client count.
      refresh();
    } catch (problem) {
      if (identity !== latest.current.identityKey || active.current !== command) return;
      // Hidden/stale failures also wait for current authority rather than evicting a newer view.
      if (!scope.current?.isConnected || current !== generation.current) return;
      if (denied(problem)) evict();
      else if (problem instanceof ApiError && problem.status < 500) {
        active.current = null;
        setPending(null);
        latest.current.onBlockingChange(false);
        if (problem.code === 'TASK_HISTORY_LIMIT') {
          setConflict(false);
          setNotice(
            'This task has reached its history limit. It remains readable, but no further changes can be recorded.',
          );
        } else if (problem.status === 409) {
          setConflict(true);
          setNotice(
            'The task changed. Your draft has been kept. Reload the current task before saving again.',
          );
          refresh();
        } else setNotice(errorMessage(problem));
      } else {
        setNotice(
          'The save outcome is unconfirmed. Your exact request is kept in this tab. Retry the same operation before continuing.',
        );
      }
    } finally {
      writing.current = false;
      // Transport ownership ends even while Activity has detached the host ref. This is only a
      // local hook update (ignored after a real unmount), never disclosure or an App callback.
      // Eviction may have cleared active, so it must not leave this same-identity busy flag set.
      if (identity === latest.current.identityKey) setBusy(false);
    }
  }
  function save(status?: WorkTaskStatus) {
    if (active.current || !authorized || checking || conflict || !draft.title.trim()) return;
    if (creating) {
      if (
        !creationMatterId ||
        (reviewId &&
          (reviewsChecking || reviewsError || !reviews.some((review) => review.id === reviewId)))
      )
        return;
      const input = {
        taskId: crypto.randomUUID(),
        operationId: crypto.randomUUID(),
        title: draft.title.trim(),
        instructions: draft.instructions,
        dueOn: draft.dueOn || null,
        reviewId: reviewId.toLowerCase() || null,
      };
      try {
        parseContract('create-work-task-input', input);
      } catch {
        setNotice('Check the title, instructions and due date before creating this task.');
        return;
      }
      void perform({
        kind: 'create',
        matterId: creationMatterId.toLowerCase(),
        inputSetSha256: creationSubject.current?.inputSetSha256 ?? null,
        input,
      });
    } else if (task && draftBase.current?.revision === task.revision) {
      const input = {
        operationId: crypto.randomUUID(),
        expectedRevision: task.revision,
        title: draft.title.trim(),
        instructions: draft.instructions,
        status: status ?? draft.status,
        dueOn: draft.dueOn || null,
      };
      try {
        parseContract('update-work-task-input', input);
      } catch {
        setNotice('Check the title, instructions and due date before saving this task.');
        return;
      }
      void perform({
        kind: 'update',
        matterId: task.matterId,
        taskId: task.id,
        subject: task.subject,
        input,
      });
    }
  }
  function reloadTask() {
    if (active.current || !task) return;
    setDraft(taskDraft(task));
    draftBase.current = { id: task.id, revision: task.revision };
    setConflict(false);
    setNotice('Current task loaded. Check it before saving changes.');
  }
  return {
    snapshot,
    task,
    checking,
    detailChecking,
    authorized,
    error,
    notice,
    conflict,
    busy,
    pending,
    creating,
    creationMatterId,
    reviewId,
    reviews,
    selectedReview: creationSubject.current,
    reviewsChecking,
    reviewsError,
    draft,
    scope,
    setDraft,
    setReviewId: (id: string) => {
      if (active.current || writing.current) return;
      const selected = reviews.find((review) => review.id === id);
      if (id && !selected) return;
      creationSubject.current = selected ?? null;
      setReviewId(id);
    },
    setCreationMatterId: (id: string) => {
      setCreationMatterId(id);
      setReviewId('');
      creationSubject.current = null;
    },
    startNew,
    cancelNew,
    save,
    reloadTask,
    refresh,
    retryReviews: () => setReviewRetry((value) => value + 1),
    retrySaved: () => {
      if (active.current) void perform(active.current);
    },
  };
}
