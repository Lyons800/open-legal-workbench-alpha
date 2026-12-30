# ADR 0017: Browser assessment work inside the review case

Status: implemented; deterministic engineering acceptance verified. Real-account and
legal-usefulness acceptance remain separate.

## Context and decision

The optional assessment backend exists, but a lawyer cannot yet configure or inspect it through the
browser. Add the experience inside the existing review case. Keep Findings as the default view and
add AI assessments alongside it, sharing exact immutable source inputs, manual revision authority
and the existing design system. Introduce no separate chat product, package hierarchy, hosted
runtime, component dependency or client-side processing authority.

A review with one source assigns it the contract role. With two, the person selects the contract and
the other is the amendment. More than two inputs cannot start this bounded operation; never omit a
source to make a case fit. The person enters one to ten explicit criteria. Show the selected
processor/model, declared location and data-policy reference before a deliberate start action. An
operator declaration or `store:false` establishes no retention, residency, account acceptance,
worker health or legal competence. Missing configuration or approvals leave manual work usable.

## Additive read contracts

Preserve manual v1 and the C start/status/result/promotion schemas. Add named read contracts:

- A review-scoped assessment workspace exposes current safe configured options and point-in-time
  processing readiness, bounded published-result summaries and persisted promotion links. It
  reauthorizes the complete case. Result history and human provenance remain readable when execution
  configuration or processing permission is removed, subject to current complete-source reading.
- An initiating-principal run-request summary exposes frozen source roles, criteria and the UUID
  idempotency identity after reload. It excludes raw manifests, endpoints, credential references,
  account bindings and budget balances. Published assessments remain available to source-authorized
  collaborators; another person's live run/status is not exposed by result discovery.

Readiness is neither a reusable permission nor a promise that admission will succeed. Start,
disclosure, publication and promotion retain their existing authoritative checks. The workspace
lists the latest 200 results and explicitly reports truncation. The browser start request also sends
an `If-Match` precondition for the configuration fingerprint it displayed. A changed catalog under
the same profile ID fails with `412 PROCESSOR_CHANGED` before enqueue, so consent cannot silently
move to another model/destination. This header is optional for existing C callers; its strict body
contract is unchanged. A failed conditional retry does not prove an earlier uncertain start failed:
reconcile that attempt using its exact idempotency identity in the private request summary.
Promotion history uses persisted links; browser memory cannot become its source of truth. Existing
records suffice, so no database migration or mutating administration API is introduced.

## Browser lifecycle and mutations

Use separately owned assessment components inside the existing review surface. Keep request
arguments, idempotency identities and protected drafts in memory. Use the existing contract-aware
API boundary and explicit request cancellation/generation checks. A successful old response cannot
replace a newer authorized state, even if it settles while its view is hidden.

The pinned React Activity boundary preserves local drafts when switching views. Official React
[Activity](https://react.dev/reference/react/Activity) documentation states that hidden children
retain their state/DOM while their effects are cleaned up; visibility recreates those effects. Use a
narrow [layout effect](https://react.dev/reference/react/useLayoutEffect) to hide protected cached
content before its first visible paint, then reload authoritative access and data. Poll active runs
only while the assessment view is active. In-flight writes are settled independently of view
visibility, without granting a stale response authority to redisclose state. Documentation checked
against the installed React 19.3 line on 27 October 2026.

Keep one UUID and immutable argument set for an uncertain start or promotion. An explicit exact
retry may reconcile the existing local operation; it must not silently create another inference.
Persisted dispatch uncertainty remains visible. Starting a new assessment is a separate explicit
action and may disclose text/incur additional charges; there is no automatic repair generation.
Local cancel cannot recall disclosed text or establish deletion or zero spend.

Assessment inspection resolves canonical saved spans against the exact frozen document/extraction
IDs and hashes. Display literal quotations, criterion outcomes, explanation, limitations and every
input's extraction warnings, including uncited inputs. Never retarget to current text or present
matching quotations as proof of legal reasoning quality. Unassessed criteria remain visible and
cannot be promoted without an evidenced suggestion.

Promotion delegates through the parent review's existing mutation/revision authority. The person
edits the proposed annotation and explicitly records a finding. Shared busy/generation guards and
server CAS prevent concurrent manual mutations from being overwritten. Refresh exact passages and
persisted promotion links after success. A conflict keeps the person's draft for inspection; source
or session denial evicts protected results, quotations and drafts. Promotion is an annotation,
separate from a retain/dismiss decision and from approval of any document edit.

## Alternatives and consequences

A standalone AI page would duplicate matter context, authority and manual findings. Widening C's
strict resources would change their declared compatibility boundary; new named read resources keep
progress/private requests distinct from collaborator-visible published work. A cached processor list
cannot authorize disclosure, and browser-only promotion flags lose provenance on reload.

The current UI retains a bounded history rather than introducing generic pagination or a workflow
framework. It uses factual phase labels and timestamps, with no fabricated progress percentages or
completion estimates. Existing source reading and manual findings retain their visual language.

## Verification

Retain the existing no-processor browser cohort. Add a separate assessment cohort using the same
actual application/store/worker, a private temporary catalog, an owned verified loopback TLS
processor and synthetic worker-only credential. Keep response controls and one-shot latches in test
infrastructure and the owned disposable database, never production transport/configuration. No real
provider request or client document is required.

Run full repository checks, fresh PostgreSQL/HTTP tests, and both built-CSP/Vite/forwarded browser
cohorts. Cover explicit criteria/roles/disclosure, truthful progress, reload and receipt recovery,
cancellation, exact inspection, promotion CAS/idempotency/provenance and source/session revocation.
Use barriers against real requests/commits to prove stale responses cannot restore denied content.
Inspect actual desktop/tablet/phone captures and perform independent code and visual review. These
are engineering acceptance results; real-account and qualified UK/Ireland legal usefulness remain
separate gates.
