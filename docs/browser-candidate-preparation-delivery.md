# Browser candidate preparation: delivery evidence

Date: 29 October 2026. Branch: `feat/browser-candidate-preparation`, based on draft PR #32 at
`605b5bc05bd23c9ff63416481b62d24a18a9a7d3`. The independent self-host stack is not included. This is
a topic-branch milestone, not a merged platform release.

## Delivered boundary

Saved edit proposals now expose exact candidate preparation, persisted phases and attempts,
cancellation/reconciliation, version-bound history and completed metadata inspection. The controller
keeps uncertain command intent above authorized-view unmounts, reuses exact operation arguments and
blocks proposal mutations, including entry from Findings, until the outcome is reconciled. Current
full-review source access precedes every disclosure, action and inspection. Hidden views conceal
content; foreground reads reauthorize before showing it. Late responses cannot restore another
identity, source context or proposal version.

The additive closed workspace contract reports configured execution and authorized history.
Configuration is not a worker-health assertion. Exact saved operations remain recoverable when
execution is disabled; new work remains unavailable. Changed parameters conflict and revoked access
is unavailable. No migration or dependency was added. See
[ADR 0042](decisions/0042-browser-candidate-preparation.md), the
[workspace guide](workspace.md#preparing-a-document-candidate) and
[operator boundary](candidate-worker.md).

Originals and proposal decisions stay unchanged. Prepared documents remain private and unapproved.
Inspection contains hashes, lengths and exact identities, never private bytes/full runtime receipts.
Artifact approval, download, tracked delivery, broader Word/corpus acceptance and supported
self-host assembly remain separate gates. The confined runtime and validation policy are unchanged.

## Verification

Verification uses Node 24.22.1, pnpm 10.20.0, Python 3.13.5 and owned disposable PostgreSQL/browser
controllers on Debian 13.7. Host process/listener permissions are used for actual named tests;
existing development/production databases and ambient servers are not substituted. Fixtures are
synthetic; no provider, client document or private environment is used.

| Check                            | Result                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `pnpm check`                     | Formatting, lint, types, build, 88 schemas; 189 server/contracts, 86 script, 25 web and 22 Python tests pass |
| `pnpm boundaries` (within check) | 270 modules and 1,129 dependencies, no violations                                                            |
| `pnpm test:integration`          | 171 reported results pass on disposable PostgreSQL                                                           |
| `pnpm test:browser`              | 145 scenarios pass: 107 manual review, 15 assessments and 23 candidate cases; zero retries                   |

The focused late-acknowledgement regression also passes both built and Vite cases. Responsive
geometry at 1440, 768 and 390 pixels has no document/panel horizontal overflow; panel client/scroll
widths are respectively 644/644, 444/444 and 318/318 pixels. Both candidate actions fit their
viewport and reach 44px high on phones.

The browser fixture uses the actual durable worker, restricted repository and HTTP API with an
explicitly synthetic producer. It proves UI/journal behavior, not DOCX fidelity. The inherited real
confined-adapter/PostgreSQL gate remains separate. Parent PR #32's four exact-head checks were
confirmed successful before this follow-up; that success is not substituted for this branch's
checks.

## Independent review and corrections

Parallel agents implemented the controller/model, authorized contract/backend/fixture and browser
acceptance matrix. Root owned presentation, proposal composition/mutation locking, documentation and
integration. Independent reviews of the actual staged non-authored UI and backend diffs found no
remaining actionable issues after corrections.

Review caught oldest-first default selection, inspection version/candidate correspondence, a
Findings entry bypassing the pending lock and a null-active comparison clearing notices on refresh.
Real browser execution exercised completion winning cancellation's lock: its 409 response now
triggers fresh authorized reconciliation and shows the ready, unapproved candidate. A committed
unknown POST can now replay after execution is disabled. The test controller also preserves
forwarded Playwright filters when a package-script separator follows its fixture flag; dedicated
tests preserve headless configuration restrictions. Final review also caught a known acknowledgement
arriving after focus revalidation: it now retires the uncertain notice and requests a fresh
authorized history read rather than leaving the saved job undisplayed. A known acknowledgement
delivered while the view is hidden is reconciled on activation; the regression covers both
lifecycles.

Six viewport captures show the original/replacement context and candidate inspection at all three
widths. Independent fresh visual review returned **ship** for this bounded extension. Source lint in
app mode reports no banned patterns. The mechanical detector's lone 13px advisory matches the
existing DESIGN.md prose's 12–13px label scale. The incumbent design remains unchanged; no new
visual identity or unrelated sidecar repair was introduced. The captures establish ready/inspection
appearance; dynamic states are established by browser scenarios rather than claimed from stills.

## Remaining boundaries

Unacknowledged command intent exists only in memory. After reload, users inspect persisted history
before making a new request; a request sent without an acknowledgement may have committed. Read
polling is not continuous revocation notification. Worker cancellation is durable immediately but an
active confined process observes it on its next heartbeat. Prepared bytes remain bounded by the
existing 512 KiB limit and narrow ordinary main-body/single-run profile.

The next document capability needs an independently reviewable human acceptance specification and
source/replacement/final-byte comparison before artifact approval or download can be enabled. This
UI milestone does not establish general document editing, legal quality or supported installation.
