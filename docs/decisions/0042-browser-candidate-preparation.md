# ADR 0042: Candidate preparation inside saved edit proposals

Date: 29 October 2026. Status: implemented on the browser candidate topic branch. Extends
[ADR 0041](0041-durable-unapproved-candidate-preparation.md); execution remains opt-in.

## Decision

Place preparation after the original/replacement comparison in the existing proposal inspector. The
current saved proposal version can request a separate, private, unapproved DOCX. Show persisted
worker phases, cancellation, version-specific history and completed validation metadata in that same
workspace. Selecting history never changes the saved proposal or original. Inspection exposes
bounded hashes and byte lengths, with detailed identifiers in a native disclosure. It provides no
artifact approval, download, Word appearance guarantee or legal-content approval.

The platform-owned candidate controller handles disclosure, exact command intent and reconciliation;
the presentation component renders its state. The controller lives above the inspector's authorized
conditional so focus revalidation cannot discard an uncertain write. No new dependency, mandatory
hosted service, database migration or document-runtime capability is introduced.

## Disclosure and command lifecycle

Every initial read, refresh, visible active-run poll, action and inspection checks the authorized
proposal and candidate workspaces. Both cover every review input, including uncited sources. The
browser validates structural and semantic response identities, phase/status combinations, proposal
versions and inspection/run/candidate/original-hash correspondence. Epochs and aborted reads prevent
late responses from restoring old content. Hidden views conceal candidate content and stop polling;
visibility/focus rechecks authority before disclosure. Polling describes observed state rather than
continuous revocation notification or worker health.

Before enqueue, the controller checks the exact current DOCX target and freezes the operation UUID,
review revision/input-set identity, proposal content version, original/extraction identities and
replacement hash. A lost POST response retains that exact intent in memory. Retry reuses its exact
arguments; it never creates a new operation to guess whether the first committed. Pending commands
block proposal mutation and external finding entry points as well as visible buttons. Known enqueue
acknowledgement releases the editing lock; changing the proposal then invalidates unfinished work
under the worker's existing freshness rules. Reload does not preserve an unacknowledged local
intent; saved authorized history is the reconciliation path. Nothing is written to browser storage.

Cancellation and publication still serialize in the backend. A 409 cancellation response triggers a
fresh authorized read; if completion won, show the ready, unapproved candidate and explain the race.
An uncertain cancellation retains its exact run and operation for retry. Denial discards pending
intent and disclosed state. Selecting another identity or proposal cannot disclose an older intent.
The newest preparation is selected on initial load; explicit history selection survives polling.

## Contract and compatibility

Add `GET .../candidate-preparations/workspace`, returning the closed versioned
`candidate-workspace-response`: review identity, bounded runs and `executionEnabled`. Current
full-source authorization precedes both configuration and history disclosure. The flag means an
operator profile is configured; it does not promise a healthy worker or supported installation.
Existing run/list/inspection response shapes remain unchanged. Generated JSON Schema and the actual
browser interpreter/fixtures consume the new additive response. Unknown fields and methods fail
closed under the existing HTTP rules.

Preparation with execution disabled gains authorized exact replay: the repository first checks the
current principal and all review sources, then compares the canonical request and immutable row
identities. An already-saved exact operation returns its existing run, including terminal or stale
history. Changed arguments conflict; a new request remains unavailable (503). This closes lost-ACK
recovery after an operator disables execution without permitting new work or retargeting an old
profile. No persistence or wire-shape migration is required.

## Alternatives and consequences

A separate candidate page would separate a version-bound operation from its original/replacement
comparison. Keeping the workflow inline preserves that context. Simulated percentage completion
would imply knowledge the worker does not report; show actual phases and attempts instead. A browser
abort is not server cancellation. Session storage would retain sensitive operational context across
sessions; in-memory intent plus authorized persisted history fits the current identity boundary.

The separate browser fixture composes the actual worker and restricted repository with an explicitly
synthetic producer. This tests UI, storage and concurrency semantics, not DOCX fidelity. It has no
production route or configuration switch. The distinct compiled confined-adapter gate remains the
required evidence for real document bytes. Worker configuration and broader Word/corpus/distribution
and supported self-host gates remain as documented in ADR 0041.

## Research and acceptance

React's [Effect lifecycle](https://react.dev/reference/react/useEffect) informs read cleanup and
late-response suppression; logical write intent is retained separately from those effects. MDN's
[visibilitychange guidance](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event)
informs concealment and foreground revalidation, while
[AbortController.abort](https://developer.mozilla.org/en-US/docs/Web/API/AbortController/abort) does
not establish cancellation of a committed server operation. WCAG's
[status-message guidance](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) informs
a single polite, atomic progress group; errors use an alert. Native `details` supplies the keyboard
behavior described by the
[disclosure pattern](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/).

Acceptance includes pure identity/response models, real PostgreSQL disabled replay and
authorization, owned browser controllers under built CSP/Vite/forwarded origin, lost
acknowledgements, late responses, cancellation/publication races, failed/newest/history selection,
unsupported targets, revocation, changed identities and responsive visual inspection. The original
and proposal decision remain unchanged throughout.
