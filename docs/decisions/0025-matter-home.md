# 0025 Authorized matter home and workspace navigation

Status: accepted for the bounded matter-home implementation; verification is recorded with its
delivery. The broader [legal workspace plan](../plans/legal-os-platform.md) remains a plan.

## Context

The application has persistent matters, documents, ingestion jobs and source-bound reviews, but its
first screen leads directly into an individual tool. A coherent firm/matter navigation needs a
useful overview of that real work. Inaccessible files, reviews or completed ingestion filenames must
not become visible through aggregate counts or a new home screen.

The existing matter is the legal work and authorization container. Competitor Projects/Spaces are
useful interaction references, not a reason to rename its identity or create another overlapping
registry. No generic artifact, task, library or agent registry is necessary for this read surface.

## Decision

Add `GET /api/matters/:matterId/home`, backed by the authenticated `Workbench.matterHome` operation
and a bounded PostgreSQL projection. It returns the additive named `matter-home` contract, directly:

- The authorized matter and server-owned `observedAt` timestamp.
- `scope: current-principal-authorized-rows` and fixed `limit: 5`.
- `files`, `reviews` and `ingestions`, each containing an authorized `total` and at most five
  `items`. Items reuse existing `DocumentSummary`, `ReviewCase` and `IngestionJob` wire schemas.

The transaction holds current firm, active principal and matter membership authority. One SQL
statement computes all resource sets, totals and lists from the same MVCC snapshot. Files require
the current principal's source grant and a retained initial extraction. A review requires every
input grant, including an uncited amendment and cases authored by the caller. Ingestions retain
their existing **subject-owned** scope, across all states; completed jobs additionally require the
resulting source grant. A matter member does not see another subject's staged filenames or job
counts. Pending or failed owned jobs are not inferred to be readable finished sources.

The five selected review records pass the same row/metadata identity and recomputed canonical input
digest validator as individual review reads. Their authoritative columns and metadata are returned
by the same SQL statement; the projection adds no per-review queries. Authorization filtering
precedes validation, so malformed inaccessible metadata cannot reveal protected case existence.

Files sort by storage time then UUID descending, reviews by creation time then UUID descending, and
ingestion jobs by last update then UUID descending. Totals use precisely the same filtered set as
each list; they are not firm-wide activity measures. An authorized matter with no readable files or
reviews returns zero and empty arrays. An absent or inaccessible matter returns the same
neutral 404. The response contains no original bytes, extraction text, evidence quotations, findings
or model results, although authorized review metadata includes its existing exact input references
and optional supplied playbook text. HTTP remains `Cache-Control: no-store`.

This is an authorized observation, not a persistent home record, access grant or long-lived policy
snapshot. Later reads reauthorize. The browser must hide cached metadata during revalidation and
reject late responses after matter changes, logout or access loss. The new API does not revoke
copies already delivered to an authorized caller or synchronize changes continuously.

Navigation separates firm-level Matters from Overview/Files/Reviews inside a matter. Domain/API
document naming remains intact when the sidebar calls the working surface Files. Existing
`?matter=<id>` source links and `view=reviews` keep their meaning; the new Overview is addressed
explicitly. A general composer and empty planned tool destinations are excluded.

## Alternatives and consequences

Client-only aggregation would reuse existing reads, but would fetch unbounded lists, offer no
consistent observation across them and make it easy to substitute a partial failure for zero.
Instead publish the smallest required read projection. It owns no business resources, mutations or
new tables. PostgreSQL still evaluates the authorized source sets to obtain exact totals; the five
item cap bounds returned content rather than database scan cost. Pagination and indexed global work
search remain separate future contracts.

A universal resource registry, separate Project model, generic dashboard framework, new service or
third-party cache would add lifecycle and authorization concerns without a second concrete consumer.
Keep this projection in the current backend and preserve module ownership of writes.

## Verification

Real HTTP/PostgreSQL tests exercise empty versus unavailable matters, unauthenticated and
unsupported routes, fixed response limits with larger authorized totals, source/matter revocation,
complete review lineage, current subject job scope, completed-source access removal,
queued/cancelled/failed states and cross-firm denial. The implementation uses the constrained
application role and no new database privileges. Browser checks must cover continuation, existing
deep links, back/forward, reload, mobile navigation, delayed responses and cached data eviction
under the built CSP, Vite and forwarded localhost paths. Synthetic tests establish these local
properties, not supported installation, live provider capability or legal quality.
