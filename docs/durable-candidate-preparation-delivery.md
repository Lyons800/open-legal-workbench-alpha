# Durable unapproved-candidate preparation: delivery evidence

Date: 29 October 2026. Runtime foundation: `4367cfbc64297110cb556e5e62f507af99621e23`; durable
application implementation: `8195157bfd364ff63ac1e5bcf5a8675e67af1c44`. This is a separate evidence
checkpoint on draft PR #32, based on unmerged PR #31 at `c73146a93be427a57fecdce4465d8d95e2e5380c`.
The independent self-host stack is not included or tested as a union. These commits are not a merged
platform release.

## Delivered boundary

Saved proposals now have authenticated backend preparation, status, cancellation and completed
metadata inspection. Exact immutable request/source/proposal/profile manifests feed the existing
execution kernel with database-clock leases, monotonic fences and three total claims. Current
initiator and full review-source access are rechecked throughout execution and publication. Queue
creation and outbox writes are atomic; immutable raw/final bytes and a bound receipt permit produced
recovery without another engine execution. Candidate publication, execution completion and outbox
commit are atomic. Cancellation serializes with publication and repeated cancellation is a no-op.

The optional document adapter uses the shared implementation under `services/document-candidates`. A
confined Python source step independently reproduces extraction and structural provenance before
Node mutation/save, independent Python final-byte validation and a fresh Node final-byte reopen. The
API imports configuration only. Enforcement and its experimental consumers use the same sources,
with dependency checks covering the actual JavaScript implementation and one public application
interface.

Prepared bytes remain private and explicitly unapproved. The original and proposal decision remain
unchanged. This slice adds no browser preparation action, artifact approval, download, tracked final
delivery, general editor adoption or supported installer. Migration 0010 remains an explicit
operator action; execution is disabled by default. See
[ADR 0041](decisions/0041-durable-unapproved-candidate-preparation.md) and
[operator guidance](candidate-worker.md).

## Local verification

Final measured runs exited zero, with no retries. Process, namespace, database and browser checks
used host permissions and owned disposable controllers. Node 24.22.1 and pnpm 10.20.0 ran on Debian
13.7, Linux x86-64 `6.12.113+deb13-amd64`, bubblewrap 0.12.0, systemd 257.13 and Python 3.13.5. No
provider, client document, private environment or development/production database was used. The
existing pinned compiled build was verified; CI independently rebuilds the pinned source.

| Check                                    | Result                                                                                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                             | Formatting, lint, types, build and 86 schemas; 189 server/contracts, 83 script, 20 web and 22 document-service Python tests pass                        |
| Expanded `pnpm boundaries`               | Actual application/service graph passes: 264 modules and 1,113 dependencies; only the two fixed confined entries have enumerated staged virtual imports |
| `pnpm test:integration`                  | 170 reported results pass on disposable PostgreSQL, including the restricted-role candidate journal and authenticated HTTP matrix                       |
| `pnpm test:browser`                      | 105 manual-review and 15 assessment scenarios pass under production CSP, Vite and forwarded-origin controllers; zero retries                            |
| Explicit real candidate/PostgreSQL gate  | One actual confined adapter case produces independently validated bytes and commits an unapproved candidate through the restricted repository           |
| `pnpm document:confined-proof`           | 13 Python and 30 Node tests; 14 source bindings, one header exclusion and 21 hostile observations, including cancellation after confirmed entry         |
| `pnpm document:confined-candidate-proof` | 13 Python and 44 Node tests; all eleven full candidate pipelines and fresh final-byte reopens pass                                                      |

The journal tests use an explicitly synthetic producer and establish storage/concurrency semantics.
They do not establish document fidelity. The separately enabled real adapter gate uses an owned
DOCX, actual product extraction, exact proposal binding, all confined processes and the same
restricted-role store. Its command is documented in the operator guide and required in document CI.

The candidate experiment retains **0/11 raw strict passes**, **8/11 exact-attribute final passes**,
**11/11 touched-leaf whitespace-policy final passes** and **11 fresh final-byte reopens**. Its
`productCandidateCommitted: false` remains correct: the experiment creates no product records. The
separate real application gate proves that next persistence boundary. Historical reports and fixture
bytes were preserved.

The new candidate report records 52 enforcement sources with aggregate
`db63f22fc46ec6c4615b0cf5c15bcdbf36f3b44ce3fb442adccf852e0d76fd54`. The read-only report records 36
sources with aggregate `1496a7fd7aca035f5aefa3375fceacd22921ebd5acd269629793af09100c3759`. Every
recorded source hash was independently checked against the final files. Sanitized reports are
retained under `.artifacts` and by document CI; historical committed reports were not overwritten.
These are measured source identities, not signed releases or Word acceptance.

## Independent review and corrections

Separate agents implemented the store, worker/runtime and independent acceptance matrix. Root owned
contracts, HTTP composition, architecture guards, operator documentation and integration. Reviews
covered the actual staged diffs and moved implementations, including lock ordering,
authority/disclosure, immutable identities, lease expiry, uncertain acknowledgements, cancellation
and produced recovery.

Review caught profile filtering after queue limits, duplicate cancellation events, Python abort
signal shadowing, the new hostile matrix count and incomplete service graph coverage. Each was
corrected and checked. The real adapter gate caught the isolated Python source worker's missing
fixed sibling-module path; its corrected run passed without changing limits, mounts or allowances.
The first structural CI gate also caught compatibility wrappers copying Python globals into a
separate namespace. The wrappers now execute the fixed owned sources in their actual module
namespaces; the original `MAX_NODES` limit control and all sixteen structural Python tests pass
without changing validator limits or assertions. The original structural gate also passes its six
Node probes. The initial temporary-disk preflight failure was resolved by removing only known
disposable prior project artifacts. No reseed, validator waiver or security-control relaxation
established a pass.

## Remaining acceptance

An active worker observes cancellation on its next heartbeat, up to the default ten-second interval.
Three total claims include produced recovery; a crash on the final attempt can leave retained
private bytes on a failed run. Old-profile jobs remain pinned until matching configuration returns
or an authorized user cancels them. There is no retarget, force-publication or retention collector.
Output remains capped at 512 KiB and the product source profile remains narrower than the offline
experiment matrix.

The next milestone is the browser completion path inside saved proposals: preparation, actual
progress, cancellation, bounded validation inspection and explicit unsupported/stale/disabled
states. Broader Word/corpus, tracked final delivery, approval/download, distribution rights and
supported self-host assembly retain their independent gates. Remote acceptance belongs to the
current-head PR checks; local Debian success alone does not assert Ubuntu success.
