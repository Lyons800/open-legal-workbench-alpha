import { SearchField } from './ui/SearchField.js';
import { Button } from './ui/Button.js';
import { PageHeader } from './ui/PageHeader.js';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Matter } from '@open-legal-workbench/contracts';
import { Icon } from './icons.js';
import { WorkspaceLink } from './WorkspaceLink.js';
import { matterLocation, taskLocation } from './workspace-location.js';
import { TaskForm } from './tasks/TaskForm.js';
import { isTaskOverdue, localDate, taskDueDate, taskStatusNames } from './tasks/model.js';
import { useTasks } from './tasks/use-tasks.js';
import type { TaskWorkspaceProps } from './tasks/use-tasks.js';
import './tasks/tasks.css';

export function TaskWorkspace(props: TaskWorkspaceProps & { matters: Matter[] }) {
  const state = useTasks(props);
  const [filter, setFilter] = useState<'open' | 'all' | 'done'>('open');
  const [query, setQuery] = useState('');
  const matters = useMemo(
    () => new Map(props.matters.map((matter) => [matter.id, matter])),
    [props.matters],
  );
  const today = localDate();
  const tasks = state.snapshot?.tasks ?? [];
  const visible = tasks.filter(
    (task) =>
      (filter === 'all' || (filter === 'done' ? task.status === 'done' : task.status !== 'done')) &&
      task.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const showInspector = state.creating || Boolean(props.requestedTaskId);
  const locked = state.busy || Boolean(state.pending);
  const restoreTaskId = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (showInspector || state.checking || !state.authorized || !restoreTaskId.current) return;
    // useTasks invalidates the previous authorized list in its layout effect. Wait until
    // that synchronous commit settles, so focus cannot land on a row about to be removed.
    // Revalidation or Activity detachment cancels this frame without consuming the intent.
    const frame = window.requestAnimationFrame(() => {
      const scope = state.scope.current;
      const link = scope?.querySelector<HTMLElement>(`[data-task-id="${restoreTaskId.current}"]`);
      if (!scope?.isConnected || !link?.isConnected) return;
      link.focus({ preventScroll: true });
      if (document.activeElement === link) restoreTaskId.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showInspector, state.checking, state.authorized]);
  return (
    <section
      ref={state.scope}
      className={`tasks-workspace ${showInspector ? 'has-task-inspector' : ''}`}
      aria-label={props.matterId ? 'Matter tasks' : 'My work'}
      data-matter-id={props.matterId ?? ''}
    >
      <PageHeader
        className="tasks-heading"
        title={props.matterId ? 'Tasks' : 'My work'}
        level={props.matterId ? 2 : 1}
        description={
          props.matterId
            ? 'Your next actions in this matter.'
            : 'Your tasks across the matters you can access.'
        }
        actions={
          <div className="tasks-heading-actions">
            <Button
              variant="secondary"
              aria-label="Refresh tasks"
              disabled={state.checking || locked}
              onClick={state.refresh}
            >
              <Icon name="retry" />
              <span>Refresh</span>
            </Button>
            <Button
              variant="primary"
              disabled={
                !state.authorized ||
                state.checking ||
                state.detailChecking ||
                locked ||
                state.creating ||
                props.matters.length === 0
              }
              onClick={state.startNew}
            >
              <Icon name="plus" />
              New task
            </Button>
          </div>
        }
      />
      {state.pending && (
        <div className="task-save-notice" role="status">
          <p>
            {state.busy
              ? 'Saving your task. Wait before starting another action.'
              : 'The save outcome is unconfirmed. This tab has kept your exact request; confirm it before continuing.'}
          </p>
          {!state.busy && (
            <Button
              variant="secondary"
              disabled={!state.authorized || state.checking}
              onClick={state.retrySaved}
            >
              Retry same operation
            </Button>
          )}
        </div>
      )}
      {!state.pending && state.notice && (
        <div
          className={`task-save-notice ${state.conflict ? 'is-conflict' : ''}`}
          role={state.conflict ? 'alert' : 'status'}
        >
          <p>{state.notice}</p>
          {state.conflict && state.task && (
            <Button variant="secondary" onClick={state.reloadTask}>
              Reload task
            </Button>
          )}
        </div>
      )}
      {state.checking ? (
        <div className="tasks-loading" role="status" aria-label="Checking task access">
          <p>Checking current task and source access…</p>
          <div className="loading-rows">
            <span />
            <span />
            <span />
          </div>
        </div>
      ) : state.error ? (
        <div className="task-load-error" role="alert">
          <h3>Tasks are unavailable</h3>
          <p>{state.error}</p>
          <Button variant="secondary" onClick={state.refresh}>
            Try again
          </Button>
        </div>
      ) : state.authorized && state.snapshot ? (
        <div className="tasks-columns">
          <section className="task-ledger" aria-label="Task list">
            <div className="task-toolbar">
              <label className="task-filter">
                Show
                <select
                  aria-label="Filter task status"
                  value={filter}
                  disabled={locked}
                  onChange={(event) => setFilter(event.target.value as typeof filter)}
                >
                  <option value="open">Open tasks</option>
                  <option value="all">All tasks</option>
                  <option value="done">Completed tasks</option>
                </select>
              </label>
              <SearchField
                className="task-search"
                label="Filter tasks"
                placeholder="Find a task"
                value={query}
                disabled={locked}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <p className="task-list-summary" role="status">
              {visible.length} {visible.length === 1 ? 'task' : 'tasks'} shown
              {state.snapshot.hasMore
                ? ` · Filters apply to the first 100 authorized tasks returned.${props.matterId ? ' More tasks are outside this list.' : ' Open a matter to narrow the list.'}`
                : ''}
            </p>
            {visible.length ? (
              <>
                <div className="task-ledger-labels" aria-hidden="true">
                  <span>Task</span>
                  <span>Status</span>
                  <span>Due date</span>
                  <span />
                </div>
                <ul>
                  {visible.map((task) => {
                    const matter = matters.get(task.matterId);
                    return (
                      <li key={task.id}>
                        <WorkspaceLink
                          className={`task-row ${state.task?.id === task.id && !state.creating ? 'is-selected' : ''}`}
                          to={taskLocation(task.matterId, task.id)}
                          navigate={props.navigate}
                          aria-label={task.title}
                          data-task-id={task.id}
                          aria-current={
                            state.task?.id === task.id && !state.creating ? 'page' : undefined
                          }
                          aria-disabled={locked}
                          onClick={(event) => {
                            if (locked) event.preventDefault();
                          }}
                        >
                          <span className="task-row-identity">
                            <strong>{task.title}</strong>
                            <small>
                              {!props.matterId && matter
                                ? `${matter.reference} · ${matter.title} · `
                                : ''}
                              {task.subject.kind === 'review' ? 'Review task' : 'Matter work'}
                            </small>
                          </span>
                          <span className={`task-status is-${task.status}`}>
                            {taskStatusNames[task.status]}
                          </span>
                          <span
                            className={`task-due ${isTaskOverdue(task, today) ? 'is-overdue' : ''}`}
                          >
                            {task.dueOn ? (
                              <>
                                <time dateTime={task.dueOn}>{taskDueDate(task.dueOn)}</time>
                                {isTaskOverdue(task, today) && <small>Overdue</small>}
                              </>
                            ) : (
                              'No due date'
                            )}
                          </span>
                          <Icon name="chevron" />
                        </WorkspaceLink>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <div className="task-empty">
                <h3>{tasks.length ? 'No tasks match this view' : 'Keep the next action here'}</h3>
                <p>
                  {tasks.length
                    ? 'Change the status filter or search to find your work.'
                    : 'Keep a next action alongside its matter, or link it to a review you can access. Tasks are manual and owned by you.'}
                </p>
                {tasks.length > 0 && (
                  <Button
                    variant="ghost"
                    disabled={locked}
                    onClick={() => {
                      setQuery('');
                      setFilter('all');
                    }}
                  >
                    Show all tasks
                  </Button>
                )}
              </div>
            )}
          </section>
          {showInspector && state.detailChecking && !state.creating && (
            <section className="task-inspector" role="status">
              Checking this task and its sources…
            </section>
          )}
          {showInspector && !state.detailChecking && (state.creating || state.task) && (
            <TaskForm
              state={state}
              matters={props.matters}
              matterId={props.matterId}
              navigate={props.navigate}
              back={() => {
                restoreTaskId.current = state.task?.id ?? null;
                props.navigate(matterLocation(props.matterId!, 'tasks'));
              }}
            />
          )}
        </div>
      ) : null}
    </section>
  );
}
