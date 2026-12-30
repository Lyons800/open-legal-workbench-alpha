import { useLayoutEffect, useRef } from 'react';
import type { FormEvent } from 'react';
import type { Matter, WorkTaskStatus } from '@open-legal-workbench/contracts';
import { Icon } from '../icons.js';
import { WorkspaceLink } from '../WorkspaceLink.js';
import { matterLocation } from '../workspace-location.js';
import { taskStatusNames } from './model.js';
import type { useTasks, TaskWorkspaceProps } from './use-tasks.js';

type State = ReturnType<typeof useTasks>;
const updated = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function TaskForm({
  state,
  matters,
  matterId,
  navigate,
  back,
}: {
  state: State;
  matters: Matter[];
  matterId: string | null;
  navigate: TaskWorkspaceProps['navigate'];
  back: () => void;
}) {
  const { task, creating, draft, busy, pending, conflict } = state;
  const disabled = !state.authorized || busy || Boolean(pending) || conflict;
  const valid =
    Boolean(draft.title.trim()) &&
    (!creating ||
      (Boolean(state.creationMatterId) &&
        (!state.reviewId ||
          (!state.reviewsChecking &&
            !state.reviewsError &&
            state.reviews.some((review) => review.id === state.reviewId)))));
  const heading = useRef<HTMLHeadingElement | null>(null);
  useLayoutEffect(() => {
    if (!creating) heading.current?.focus({ preventScroll: true });
  }, [task?.id, creating]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    state.save();
  };
  const setField = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) =>
    state.setDraft((current) => ({ ...current, [key]: value }));
  return (
    <section className="task-inspector" aria-label={creating ? 'New task' : 'Task details'}>
      <header className="task-inspector-heading">
        <h3 ref={heading} tabIndex={-1}>
          {creating ? 'New task' : (task?.title ?? 'Task details')}
        </h3>
        <button
          className="icon-button"
          type="button"
          aria-label={creating ? 'Cancel new task' : 'Back to tasks'}
          disabled={busy || Boolean(pending)}
          onClick={creating ? state.cancelNew : back}
        >
          <Icon name="close" />
        </button>
      </header>
      {!creating && (
        <button
          type="button"
          className="button text-button task-inspector-back"
          disabled={busy || Boolean(pending)}
          onClick={back}
        >
          <Icon name="arrow" />
          Back to task list
        </button>
      )}
      <p className="task-form-intro">
        {creating
          ? 'Keep the next action with its matter. This task is yours.'
          : 'Your manual work record. Completing it does not approve the review or any document.'}
      </p>
      <form className="task-form" onSubmit={submit}>
        <fieldset disabled={disabled}>
          {creating && !matterId && (
            <label className="field">
              Matter
              <select
                value={state.creationMatterId}
                onChange={(event) => state.setCreationMatterId(event.target.value)}
                required
              >
                <option value="">Choose a matter</option>
                {matters.map((matter) => (
                  <option key={matter.id} value={matter.id}>
                    {matter.reference} · {matter.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            Title
            <input
              name="task-title"
              value={draft.title}
              maxLength={200}
              required
              autoComplete="off"
              onChange={(event) => setField('title', event.target.value)}
              autoFocus={creating}
            />
          </label>
          <label className="field">
            <span id="task-instructions-label">Instructions</span>
            <textarea
              name="task-instructions"
              value={draft.instructions}
              maxLength={4000}
              rows={5}
              onChange={(event) => setField('instructions', event.target.value)}
              aria-describedby="task-instructions-help"
              aria-labelledby="task-instructions-label"
            />
            <small id="task-instructions-help">Optional notes for the work you need to do.</small>
          </label>
          <div className="task-form-pair">
            <label className="field">
              Due date
              <input
                name="task-due-date"
                type="date"
                value={draft.dueOn}
                min="0001-01-01"
                max="9999-12-31"
                onChange={(event) => setField('dueOn', event.target.value)}
              />
            </label>
            {!creating && (
              <label className="field">
                Task status
                <select
                  value={draft.status}
                  onChange={(event) => setField('status', event.target.value as WorkTaskStatus)}
                >
                  {Object.entries(taskStatusNames).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {creating && (
            <label className="field">
              <span id="task-subject-label">Review subject</span>
              <select
                value={state.reviewId}
                onChange={(event) => state.setReviewId(event.target.value)}
                disabled={
                  !state.creationMatterId || state.reviewsChecking || Boolean(state.reviewsError)
                }
                aria-describedby="task-subject-help"
                aria-labelledby="task-subject-label"
              >
                <option value="">Matter work</option>
                {state.selectedReview &&
                  !state.reviews.some((review) => review.id === state.selectedReview!.id) && (
                    <option value={state.selectedReview.id}>{state.selectedReview.title}</option>
                  )}
                {state.reviews.map((review) => (
                  <option key={review.id} value={review.id}>
                    {review.title}
                  </option>
                ))}
              </select>
              <small id="task-subject-help">
                Optional. A linked review and its source set stay fixed after creation.
              </small>
            </label>
          )}
        </fieldset>
        {creating && state.reviewsChecking && (
          <p className="task-inline-status" role="status">
            Checking available reviews…
          </p>
        )}
        {creating && state.reviewsError && (
          <div className="task-inline-error" role="alert">
            <p>
              Reviews could not be loaded. Retry before choosing a review subject, or create matter
              work.
            </p>
            <button
              type="button"
              className="button text-button"
              disabled={busy || Boolean(pending)}
              onClick={state.retryReviews}
            >
              Retry reviews
            </button>
          </div>
        )}
        <div className="task-form-actions">
          <button type="submit" className="button primary" disabled={disabled || !valid}>
            {busy ? 'Saving…' : creating ? 'Create task' : 'Save changes'}
          </button>
          {!creating && task && (
            <button
              type="button"
              className="button secondary"
              disabled={disabled || !valid}
              onClick={(event) => {
                if (event.currentTarget.form?.reportValidity())
                  state.save(task.status === 'done' ? 'todo' : 'done');
              }}
            >
              {task.status === 'done' ? 'Reopen task' : 'Mark complete'}
            </button>
          )}
          {creating && (
            <button
              type="button"
              className="button text-button"
              disabled={busy || Boolean(pending)}
              onClick={state.cancelNew}
            >
              Cancel
            </button>
          )}
        </div>
      </form>
      {!creating && task && (
        <div className="task-record">
          <h4>Subject</h4>
          {task.subject.kind === 'review' ? (
            <>
              <WorkspaceLink
                to={{
                  ...matterLocation(task.matterId, 'reviews'),
                  reviewId: task.subject.reviewId,
                }}
                navigate={navigate}
              >
                Open linked review <Icon name="chevron" />
              </WorkspaceLink>
              <p>
                Bound to the review's original source set. Access to every source is still required.
              </p>
            </>
          ) : (
            <p>Matter work</p>
          )}
          <dl>
            <div>
              <dt>Owner</dt>
              <dd>You</dd>
            </div>
            <div>
              <dt>Updated</dt>
              <dd>
                <time dateTime={task.updatedAt}>{updated.format(new Date(task.updatedAt))}</time>
              </dd>
            </div>
            <div>
              <dt>Revision</dt>
              <dd>{task.revision}</dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  );
}
