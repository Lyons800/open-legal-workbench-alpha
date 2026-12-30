# Live-session DOCX mapping delivery evidence

Status: bounded experimental mapping verified locally on 28 October 2026. This branch,
`feat/docx-live-session-bindings`, is based on `feat/docx-structural-proof` (draft PR #23) at
`2f56eec1edd707cd94b3cf42ab004207c612d24a`. The independently reviewed implementation is
`ab60672474de1182d635a3c7efb483910821d48a`. No product document application or engine adoption is
included.

## Delivered boundary

The retained MIT patch adds a read-only owning-session paragraph map through C#, its JSON facade,
WASM export and matching TypeScript wrapper. Paths come from actual resolved live XML nodes;
expected session revision, prepared index, complete supported coverage and unique mappings are
required. The narrow profile supports plain main-story paragraphs and one ordinary table-cell level,
with explicit property/content restrictions and bounded traversal/output. It does not search text,
pair independent lists by ordinal, infer private IDs, refresh an index or save during the read. See
[ADR 0031](decisions/0031-live-session-structural-mapping.md) and the
[experiment guide](../experiments/document-engines/live-session-proof/README.md).

The independent OPC projection reproduces and resolves the original binary's source identities and
paths before binding. The live proof checks the exact input hash, full text, UTF-8 hashes,
structural paths and engine subtree guards. Bindings carry immutable source version/hash, projection
and node fingerprints; engine handles remain private to the owning session and are omitted from the
retained report.

## Build and measured evidence

The source is pinned to `ceb5cde9dfc767a6ecc4726e06456f15b1249213`; final patch SHA-256 is
`8e717fa74b0803ecabac972706926cb4dca2b1929ffb450fe4d8ca97c6565a55`. The controller verifies the
official SDK 10.0.301 archive SHA-512, workload set 10.0.300, workload manifests, original source
archive, reviewed source changes, upstream npm lock and eight resolved NuGet locks. Fresh archive
patch application reproduced all seven patched file hashes. Additional unreviewed source/build files
and source links are refused; only explicit generated directories are excluded.

The actual full upstream Release/profiled-AOT WASM build, TypeScript compilation and inspected
editor bundle completed. The unchanged upstream wire budget passed: approximately 5843 KiB Brotli
against 5888 KiB. No interpreter-only substitution or budget relaxation was used. Every one of the
227 compiled files, including runtime/assembly WASM and boot assets, was hashed and verified before
import. The retained artifact inventory digest is
`2c5f8179b26362752d8c280d9af74226013a1ad3bf436ace4911a36372cbe074`; the ignored full build receipt
SHA-256 is `9de77754d6af1e542aa3fca5e06a9ec96f899482928fc71560362023823be42a`.

This is local build provenance, not a signed release, sandbox or demonstrated cross-machine
reproducibility. Acquisition/workload installation/build are explicit operations under ignored
`.artifacts/`; no global tool installation or default product dependency was added. Final isolated
public npm configuration installed 27 locked packages with lifecycle scripts disabled, and the
public-only NuGet configuration passed the native suite without changing the compiled proof payload.

| Check                                                 | Result                                                                                                                                                               |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check` on frozen implementation                 | Exit 0: formatting, strict build, lint, browser typecheck, boundaries, 76 schemas and browser build; 162 compiled Node, 83 script, 20 web and 12 Python tests passed |
| Native Release structural/session/precondition filter | 303 passed, zero skipped; includes 11 new structural cases, not 303 new tests                                                                                        |
| `pnpm document:live-proof -- --record`                | Exit 0: 17 actual Node cases passed, zero skipped; seven exercise the newly compiled WASM, ten exercise forged snapshots/receipt failures                            |
| Independent source controls                           | Four original fixtures, 15 exact source anchors; 14 main-story bindings verified, one header source anchor explicitly outside the profile                            |
| Guarded in-memory mutation controls                   | Only the selected second repeated sibling/cell changed; wrong content, stale revision and unprepared index refused; redo remained usable                             |
| `pnpm document:proof` published-runtime control       | Exit 0: 16 Python validator cases and six actual published-engine cases; its separate capability remains blocked with zero bindings                                  |
| Historical evidence                                   | All 40 legacy binary hashes verified; both legacy measurement sets and the published-runtime no-go snapshot unchanged                                                |

The runtime read checks compare logical package manifests and session revision. Native checks also
compare complete checkpoint bytes, live XML and undo/redo counts. The source header inventory and
opaque engine refusal inventory are separate observations: no header-to-private-handle mapping is
claimed. The two mutations are in memory only; no `save()` call, DOCX candidate, artifact
persistence or tracked-change application occurred. The bounded result is
[`live-session-proof.json`](../experiments/document-engines/live-session-proof/results/live-session-proof.json).
Upstream Jiterpreter initialization warnings appeared in both runtime controls; all assertions and
process exit statuses above were checked.

Separate agents reviewed the source API, proof boundary, build controller, CI and actual final
artifact inventory. Review findings tightened unsupported mixed/nested XML and ancestor properties,
and closed the build-input extension allowlist gap. The final staged implementation contained only
the 21 intended files. Standard unified-patch context lines retain their required whitespace; the
remaining staged files passed `git diff --check`.

## Remaining gates

The workflow defines a separate Ubuntu compile/proof job with pinned actions/Node and explicit
toolchain acquisition. Local success does not establish that runner or exact-head CI success.
Earlier Actions attempts were blocked by account billing; subsequent readiness-branch jobs have
started, so the current PR checks are authoritative rather than an assumption that billing still
blocks jobs. No workflow run is manually retried or skipped to manufacture acceptance.

No persistence, HTTP, authorization or browser application behavior changes on this branch; those
integration/browser suites were not repeated here. The parallel readiness branch has its own
repository, disposable PostgreSQL and browser evidence. Building an editor bundle does not verify
its browser CSP or user experience.

Next prove saved/reopened candidates, strict outside-target package preservation, inside-target
formatting and tracking-setting behavior, then exact added-revision receipts and the broader fixture
matrix. Word Windows/Mac/web, actual rendering, uploaded-file confinement, full bundled distribution
rights and supported self-host operation remain open. Proposals still cannot be applied/exported
from this experiment, and [ADR 0007](decisions/0007-document-engine-adoption.md) remains proposed.
