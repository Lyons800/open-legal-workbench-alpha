# ADR 0045: Personal matter tasks and My work

Date: 29 October 2026. Status: accepted and implemented.

## Problem and decision

The workspace can retain sources, reviews, proposals and private candidate work, but cannot retain a
lawyer's next action across those resources. Add a small owned Tasks module, a global My work queue
and a matter Tasks surface. The
[current competitor research](../research/legal-os-continuation-2026-10-29.md) supports persistent
work/context relationships; it does not establish those vendors' tenant behavior or justify
reproducing every navigation destination.

Keep the existing TypeScript modular monolith, PostgreSQL and React browser. No new service,
dependency, hosted control plane, general workflow language or agent framework is required. Task
state is human work coordination, separate from ingestion/assessment/candidate execution.

## First supported task

A task belongs to one immutable matter and one immutable owner. In version one, the authenticated
creator is its owner, and only that principal can read or change it. There is no member directory,
delegation, supervisor role, notification or assignment claim. Both My work and matter Tasks state
that they show the current person's work.

The record has a nonblank title, optional instructions, a nullable date-only `dueOn`,
`todo | in-progress | done` status, creation/update timestamps and a monotonically increasing
revision beginning at one. A task may refer to the matter alone or to one existing review. A review
subject freezes its review ID and server-derived input-set digest; clients cannot supply another
digest. Matter, owner and subject cannot be changed or removed through update.

Dates are real calendar dates, not implicit midnight deadlines or court filing computations. Task
completion never decides a finding, accepts a proposal, approves a candidate, cancels a run or
asserts legal correctness. A completed task can be reopened explicitly.

## Authority and lineage

Every list, detail, create, update and exact replay checks the current active firm/principal and
matter membership. A review-linked task also requires current access to **every** immutable review
input and the matching input-set digest. Its title, instructions, date, status, counts and existence
inherit that restriction. Losing one source hides the whole task; there is no redacted placeholder
or inaccessible total.

Use the existing PostgreSQL transaction and authorized-review helper. Lock current matter and source
authority before the task row, idempotency lookup and mutation. An earlier successful HTTP read is
not commit authority. Assignment to a task would not grant source access; adding it later requires a
separate membership/disclosure design.

Task list queries apply complete source authorization and ownership before their 100-row limit. The
response describes its scope, observation time, limit and whether more authorized rows exist. It
does not expose a total before filtering or silently imply a complete history. Lists prioritize
unfinished work and use deterministic ordering. Older tasks remain addressable by their exact
matter/task URL.

## Mutation and retry

Create freezes a caller-generated task ID and operation UUID. Update carries an operation UUID,
expected revision and all mutable fields. An operation's canonical arguments bind its actor, matter,
task and action; changed arguments under that operation identity conflict. Subject and ownership
remain server authority.

New updates use compare-and-swap. Commit the task change, immutable attributed event, operation
receipt and outbox record together. Exact replay still requires current authority and returns the
current authorized task plus its original `appliedRevision` receipt and an explicit replay flag. It
must not resurrect an old task snapshot over a later revision. Idempotency describes the local
effect, not exactly-once external delivery. This workflow performs no external effect.

The browser retains exact uncertain command intent in memory and blocks conflicting actions until
the outcome is reconciled. A known revision conflict requires inspecting current state before
another command. Obsolete reads and acknowledgements cannot restore another task, matter or
principal's content. Logout, access loss and hidden-view redisclosure follow the existing workspace
eviction/revalidation rules. A reload loses unsaved intent; persisted state remains authoritative.

## Interfaces and compatibility

Add closed version-one task schemas and actual server/browser consumers together. Existing
candidate, review, source and fidelity contracts retain their meanings. New HTTP operations are:

| Operation            | Route                                              |
| -------------------- | -------------------------------------------------- |
| Own authorized work  | `GET /api/tasks`                                   |
| Own matter tasks     | `GET /api/matters/:matterId/tasks`                 |
| Create task          | `POST /api/matters/:matterId/tasks`                |
| Exact task           | `GET /api/matters/:matterId/tasks/:taskId`         |
| Update with revision | `POST /api/matters/:matterId/tasks/:taskId/update` |

All writes use the existing session/origin boundary. The domain stays free of HTTP, database,
connector and model SDK imports; transport and application operations share the owned store port.
Migration 0012 and constrained application-role grants are explicit operator changes, never startup
provisioning. Existing URLs continue to resolve exactly; new global/matter/task links must
round-trip through reload and browser history without substituting a different requested resource.

## Acceptance and release limits

Verify persisted create/edit/complete/reopen, due dates, API restart, concurrent revisions, exact
retry, changed-body conflicts and operation history atomicity. Test cross-firm/matter/owner IDs,
partial review-source revocation on every read/write/replay, authority filtering before limits and
restricted SQL grants. Browser checks cover built CSP, Vite and forwarded paths, stale responses,
logout/access loss, uncertain acknowledgement and navigation history. Review responsive screenshots
of the actual implementation under the existing design system.

This slice does not relax the blocked broader DOCX/native Word gates, approve/export artifacts, add
legal research coverage or establish supported self-hosting. The independent installation stack must
consciously incorporate the current schema/privileges and every parser consumer, including newer API
inspection/comparison paths, before release assembly. Tasks introduce no parser or provider call.
Tabular review and reusable criteria follow as a separate useful workflow; governed Library
publication follows a concrete reuse consumer.
