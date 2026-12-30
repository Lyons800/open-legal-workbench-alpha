# ADR 0059: Cell assistance inspection and exact human save

Date: 2 November 2026. Status: implemented; local source acceptance is recorded in the
[delivery checkpoint](../table-cell-inspector-delivery.md). Exact-head CI owns artifact acceptance.
Extends [ADR 0058](0058-durable-table-cell-assistance.md) and preserves the existing table owner.

## User outcome and ownership

An unlocked table cell exposes optional assistance beside its exact source reader. The reviewer
deliberately inspects a processor declaration, requests one suggestion, follows durable progress,
cancels eligible work and inspects its typed value, explanation, limitations and literal citations.
The existing manual answer form remains usable on installations without model execution. No new
service, cloud dependency, model default or automatic answer/decision is introduced.

Using a suggestion opens a separate reviewed-answer draft. The reviewer may change its typed value
and must supply a rationale before explicitly saving. A suggestion is not a decision, an approved
artifact or evidence of legal absence. An unassessed result remains inspectable and cannot be saved
through the suggested-answer route. Manual observations retain their existing path.

The `review-tables` owner still authors the ordinary cell answer, revision, answer version, event,
operation receipt and outbox. A shared transactional write helper serves both manual changes and
this composition. The assistance module authors immutable machine-origin attribution, not a second
cell mutation authority. Domain code imports neither database nor model adapters.

## Bound human intent and replay

The save input contains an operation UUID, exact result UUID and content SHA-256, the result's
original expected cell revision, edited typed value and reviewer rationale. It accepts no caller
span identities. Recompute the code-owned result digest and derive citations exclusively from its
canonical spans. Refuse changed IDs/hashes, unassessed output, changed/locked target cells and
invalid typed values. Do not rebase to the current revision. Unrelated cell changes remain
independent.

Authorize and lock the complete current sorted table-row/criteria-source union before replay and
commit. Any fully authorized reviewer can save, while cancellation retains its original
requester-only rule. Historical inspection and human save require reading/mutation authority, not
current processing approval or a still-configured model: neither action sends source text again.

The principal-scoped operation receipt includes exact semantic intent. An identical retry returns
the original applied receipt and attribution alongside the current authorized table, even after
later human edits. Changed intent conflicts. A lost local acknowledgement remains unconfirmed; retry
uses the retained exact command and cannot silently author a replacement operation.

## Ordinary evidence without weaker disclosure

Pending result citations remain embedded and unavailable through the generic evidence API. Only an
explicit human save atomically registers the code-owned spans in ordinary `evidence_spans` and an
immutable saved-span provenance relation. This preserves the meaning of old answered-cell `spanIds`:
they resolve through ordinary source/evidence reads and remain editable by the original manual form.
An identifier collision refuses; an existing unrelated span cannot acquire new provenance by
`ON CONFLICT` or be silently reused.

All generic evidence list/get/resolve paths enforce the owning table's entire current row/criteria
union for these spans, including uncited rows. The relation survives later answer edits or clearing.
Manual cell changes can reuse a derived span only in its owning table. Review-case findings and edit
proposals reject these spans, preventing their stronger table lineage from being laundered through a
weaker source-only workflow. Saved provenance embeds the exact spans for immutable inspection, but
remains subject to current complete authority.

Migration 16 adds immutable save and span-lineage records and constrained application-role grants.
Migrations 1–15 and all 149 existing schema files retain their bytes and meanings. Four additive
save/provenance contracts bring the generated total to 153. No old wire field becomes an opaque
embedded-result identifier.

## Browser lifecycle and recovery

The workspace owns assistance state across child unmounts during authority refresh. Scope includes
identity, principal, matter, table and cell. Current table authority and read generations fence
reads; command identity and generation fence acknowledgements. Focus/visibility refresh evicts
retained displays until source authority is rechecked. A response for another cell, account or
matter must never populate the active inspector.

The browser validates semantic coordinates, types, exact source/extraction digests, literal UTF-8
offsets, result content digest and save receipt/provenance bindings, beyond closed wire shapes.
Stale results remain readable with save disabled. Unknown dispatch is explicitly described and is
never automatically resubmitted. Pending/unconfirmed commands retain their operation bodies and
block competing navigation and writes. Access loss discards sensitive drafts and retained replies.

The inspector inherits the established achromatic ledger, source typography and exact highlighted
reader. Use native labeled controls, keyboard-operable actions, status/error regions and responsive
phone inspection. No decorative progress percentages or unimplemented actions imply capability.

## Verification and delivery

Require domain/contract tests; constrained-role PostgreSQL races and laundering tests; authenticated
HTTP/owned HTTPS integration; complete isolated built-CSP, Vite and forwarded browser suites;
independent actual-diff review; and `pnpm check`. Browser fixtures extend the existing private
synthetic peer and separate real worker, with no production controls or network inference. Each
browser surface owns a fresh disposable installation: intentionally retained unknown invocation
holds must not exhaust a later surface's synthetic account. Budgets, retries and time limits remain
unchanged, and built/Vite/forwarded diagnostics keep independent report namespaces.

Schema-16 packaging must retain genuine original schema-12→13, 13→14 and 14→15 upgrade proofs and
add a populated original schema-15→16 transition. Historical fixtures/readers must run their exact
hash-pinned historical implementation rather than invoking schema-16 evidence queries against an
older store. Preserve human answer, attribution, ordinary evidence lineage and execution trace
through encrypted fresh restore. Actual container execution belongs to Docker-enabled CI.

Native Word, real-firm identity/TLS, independent administrator custody, approved real-processor runs
and qualified UK/Ireland legal usefulness remain separately recorded gates. This change clears none
of them. Bounded selected-cell batches are subsequent work after this complete single-cell path.

## Research

The [implementation research](../research/table-assistance-human-save-2026-11-02.md) records the
primary sources and their limits. Product/source choices remain platform decisions, proven by the
tests rather than inferred from vendor interfaces.
