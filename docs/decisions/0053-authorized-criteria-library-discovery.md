# ADR 0053: Authorized criteria Library discovery

Status: accepted for implementation, 1 November 2026. Current verification belongs to the topic PR
head. Governed firm publication, cross-matter adoption and qualified legal acceptance remain
separate capabilities.

## Context and outcome

The workspace already has useful matter-owned review criteria and manual tables under ADR 0046.
Lawyers need to find that saved knowledge without remembering its matter first. Current official
[product research](../research/library-discovery-2026-11-01.md) supports a discoverable Library as a
useful platform building block. It does not establish our own legal quality or the competitors'
internal authority models.

The first outcome is discovery: open Library, search loaded authorized criteria, inspect an exact
saved version and continue inside its source matter. This is a complete read workflow over existing
records. It needs no pilot firm, processing account, model call or document-engine adoption.

## Ownership and compatibility

Keep the new reads in the existing review-tables application/port and PostgreSQL adapter. A narrow
Library projection helper validates list metadata; it is not a generic entity registry. Add three
closed named version-one wire schemas: `library-criteria-item`, `library-criteria-list` and
`library-criteria-response`. Existing criteria, table and other wire schemas retain their meanings.
Both server and CSP-safe browser validation consume the same generated contracts.

Add authenticated GET `/api/library/criteria` and `/api/library/criteria/:setId`. Detail returns the
existing validated criteria set and complete immutable history with its source matter ID/title. The
list returns each set's latest saved title, version, digest, question count, contributing-source
count and version creation time. These are projections, not publication status, professional
approval or a firm reuse grant. No mutation route is added.

There is no migration, new database privilege, role, dependency, service or runtime profile. Schema
13 and the existing installation/restore policies remain unchanged. GET requests may acquire policy
and advisory locks but do not create resources, receipts, outbox events or implicit copies.

## Current authority and bounded discovery

Derive the firm from the currently active principal. Require its active firm, current matter
membership and access to every fixed contributing source before disclosing anything derived from a
set, including matter title, criteria title, position, count, instructions, questions and history.
Creator attribution and ordinary firm membership grant no extra access. Source-free criteria still
require matter authority. Cross-firm, unknown and inaccessible exact IDs return the same
neutral 404. No partial source redaction is claimed.

Filter the authoritative source/membership predicates before ordering and selecting 101 candidates.
Return at most 100 authorized sets, ordered by latest version creation time descending with criteria
ID descending as tie-breaker. The extra authorized candidate determines `hasMore`; no inaccessible
total is returned. Recheck and lock all 101 selected candidates, including the sentinel. The list
states its scope, limit and observation time. Search and matter filters apply only to this loaded
page. An exact detail remains resolvable outside the page.

New Library reads use a repeatable-read transaction. Lock active principal/firm, all selected
matters in sorted order, their complete source unions in deterministic matter/document order, then
criteria identities in sorted order. Concurrent revocation after snapshot selection must not
underfill the page, leak its sentinel or return stale detail: a PostgreSQL serialization conflict
becomes a fixed, content-free 503 that invites an explicit refresh. There is no automatic retry
loop. Existing criteria/table transaction semantics are unchanged.

After authority is locked, list validation reads only the set and latest immutable version, checks
their identities/digest and authoritative source manifest, and derives the projection. It does not
load up to 30 full histories for each list result. Detail uses the existing complete-history
validator. Authorization and content integrity are independent checks.

## Browser and navigation

Add a real Library destination beside All matters and My work. Preserve the current neutral visual
system, local fonts, matter navigation and keyboard/mobile behavior. Show only review criteria; no
empty resource-type tabs, publishing controls or automation actions.

An exact link is `/?view=library&criteria=<setId>&version=<number>`. Accept one UUID and one integer
from 1 through 30. Missing, duplicate, malformed or ambiguous identities select no resource. The
Library is global, so this route does not carry a current matter selection. Existing matter links
retain their behavior. An unavailable exact version never falls back to latest or another set.

The inspector shows source matter, selected version, typed questions, instructions, authored
provenance and expandable version/source identities. Later versions leave an open historical URL
pinned to its requested version. Continue through the existing matter Reviews workflow; discovery
does not copy the criteria or authorize reuse in another matter.

Keep loading, failure, empty search and empty-account states distinct. Bound the displayed count to
the filtered returned page. Identity/context changes, hidden Activity cleanup, focus/visibility
revalidation and abort/generation fencing prevent stale or delayed reads from repopulating another
selection or a signed-out workspace. Permission errors evict source-derived content. Independent
list/detail requests may run concurrently but disclosure waits for their validation. Native links
retain copy/open-in-new-tab behavior; browser history and reload preserve exact selection.

## Verification and next boundary

Require real constrained-role PostgreSQL/HTTP tests for cross-firm/matter denial, zero-source matter
authority, uncited-source revocation, a genuine revocation/read race, authorization before page
limits, the sentinel, immutable history and no resource writes from GET. Browser tests exercise
actual persisted criteria, exact history across revision/reload/back-forward, loaded-page filters,
permission loss, delayed replies after navigation/sign-out, keyboard/mobile operation and the built
CSP, Vite and forwarded paths. Responsive captures and independent actual-diff review remain
required alongside repository checks and exact-head CI.

The [Library plan](../plans/criteria-library.md) makes publication/adoption the next distinct
milestone: explicit publisher authority, independently authored source-free content, immutable
publication/origin identities, withdrawal semantics and deliberate schema-transition/recovery proof.
Clearing a matter criteria set's source manifest is never a publication mechanism.

Document mutation/reopen diagnostics can proceed independently with owned fixtures and unchanged
validators. Real Word, legal usefulness, provider controls and actual firm installation acceptance
retain their own evidence requirements.
