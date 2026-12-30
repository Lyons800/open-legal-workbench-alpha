# Personal tasks and My work

**My work** lists your saved tasks across accessible matters. A matter's **Tasks** section shows
your tasks in that matter. These are personal queues: this version does not assign work to other
people, show a team queue or send notifications.

Choose **New task**, select an accessible matter and enter a title, optional instructions and an
optional due date. In a matter you can link the task to a saved review. The server binds that link
to the review's immutable input identity, including every contributing source. The link cannot be
changed after creation; create a separate task for a different subject.

Open a task to edit its title, instructions, due date or status. **Mark complete** and **Reopen
task** change the human task only. They do not approve a review, promote an assessment, prepare or
approve a document, cancel a worker or change source permissions. Dates are calendar dates without a
time zone, stored as `YYYY-MM-DD`.

## Links and lists

| Address                                              | Working surface                      |
| ---------------------------------------------------- | ------------------------------------ |
| `/?view=my-work`                                     | Your authorized tasks across matters |
| `/?matter=<matter UUID>&view=tasks`                  | Your tasks in one matter             |
| `/?matter=<matter UUID>&view=tasks&task=<task UUID>` | An explicit saved task               |

Links grant no access. An unavailable explicit task does not silently select another task. Each
queue loads at most 100 authorized tasks, with unfinished work first and then due date and recent
activity. The interface says when more exist. Text and status filters apply to those loaded rows;
narrow to a matter to reduce a global queue. An older task can still be opened through its exact
link. This version has no pagination beyond that first page.

## Saving and recovery

Every save uses an operation UUID and the last observed task revision. A concurrent edit returns a
conflict: reload the current task before making a new change. If the outcome is unknown, **Retry
same operation** reuses the original request. A replay returns the original applied-revision receipt
beside the task's current authorized state; it does not overwrite a newer edit.

While a write is unconfirmed, competing task actions and in-app navigation are held. Sign out
remains available. The browser warns before leaving the page. Unsaved fields and unconfirmed intent
live only in memory; after a reload, inspect saved work before issuing a new operation. There are at
most 1,000 saved revisions per task. A task at that limit remains readable and an exact replay
remains possible, but further changes are refused.

## Access and limits

Only the creator can read or change a task in this version. Current matter membership is required. A
linked review additionally requires current access to every source in its input set, including
sources with no cited finding. Losing any contributing source hides the whole task, including its
title and instructions. It does not convert the task to unrestricted matter work.

Focus and visibility changes recheck identity and access before revealing cached content or a
retained linked-review creation draft. Late replies cannot restore prior-account content. Reads are
observations, not continuous revocation notifications; previously downloaded content cannot be
recalled. This workflow adds no external processing, reminders, assignment or document approval.

The architecture and wire contracts are defined in
[ADR 0045](decisions/0045-personal-matter-tasks.md). General installation readiness and native Word
acceptance remain separate gates.
