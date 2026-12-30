# Confined literal mutation/save: delivery evidence

Date: 29 October 2026. Implementation: `273338029405770c22d1cc3fcde47ca253299989`. Draft PR #31 is
based on unmerged PR #30 at `0d053da43e549e2d459008a92581bfdbf7f798e3`. This is a separate
documentation checkpoint. Neither draft is merged; the independent self-host stack is not included
or tested as a union.

## Delivered boundary

The excluded experiment now performs guarded literal mutation/save in confined Node, independently
derives and validates final DOCX bytes in confined Python, then reopens those exact final bytes in a
fresh confined Node process. It retains distinct original/raw/final/projection identities and an
ordered transform/validation lineage. The unchanged strict package checker compares every part and
the complete expected target formatting; engine observations and a transform alone cannot accept a
candidate. See [ADR 0040](decisions/0040-confined-literal-candidate-proof.md).

The existing Node limits and read-only filesystem policy are unchanged. A fixed schema-2 capability
manifest contains exactly 246 verified assets; default read-only manifests retain 241. Raw and final
outputs are each capped at 512 KiB under the unchanged 1 MiB output budget. A separate Python
profile denies threads, process creation, network and writes, closes all inherited descriptors and
uses 256 MiB address space, CPU 3 seconds, wall 5 seconds, nofile 32 and zero core/file-size limits.
This address-space profile is distinct from Node's cgroup memory/task controls. Operator-controlled
host runtime assets remain trusted; supported installation and general upload certification remain
open.

No application/HTTP/identity/authorization/persistence/browser behavior changes. There is no product
candidate record, Apply, artifact approval or download. No provider, development database, client
document or private environment was used.

## Local verification

Final runs below exited zero, with no retries or skipped cases. Heavy suites ran sequentially using
Node 24.22.1 and pnpm 10.20.0. The measured host is Debian 13.7, Linux x86-64
`6.12.113+deb13-amd64`, bubblewrap 0.12.0, systemd 257.13 and Python 3.13.5.

| Command                                              | Result                                                                                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                         | Formatting, lint, types, dependency boundaries, production build and 80 generated schemas; 179 server/contracts, 83 script, 20 web and 22 service Python tests pass |
| `pnpm document:confined-candidate-proof -- --record` | 9 Python and 41 Node tests pass; eleven real save/edit → independent validation → fresh confined final-byte reopen pipelines pass                                   |
| `pnpm document:confined-proof`                       | 13 Python and 29 Node tests pass; 14 source bindings, one header exclusion and 20 hostile observations; no historical report rewritten                              |

The candidate matrix is four whole-package no-op saves and seven exact untracked literal edits,
including repeated body/table/story locations, cross-run literal punctuation, deletion and
supplementary Unicode. The
[retained result](../experiments/document-engines/confined-candidate-proof/results/confined-candidate-proof.json)
preserves **0/11 raw strict passes**, **8/11 final V1 exact-attribute passes**, **11/11 unchanged V2
passes** and **11 fresh confined final-byte reopens**. The three V1 whitespace-policy failures
remain failures, rather than being hidden by the V2 expected-tree policy. All original/staged bytes
and forty legacy plus four structural fixture hashes remain exact, as do five historical reports.

Actual new-boundary controls require candidate-worker entry before crediting refusals and prove
changed runtime/source/range refusal with no returned raw bytes. Python controls compare all seven
namespace identities, verify five hard limits from inside the payload, deny eight inherited
file/directory/pipe/socket capabilities at 31/511, and deny unmounted files, mounted-file writes,
sockets and forks. A started 512 MiB allocation refuses under the address-space limit. Started
stdout floods and early-success-then-hang are killed and reaped; extra diagnostics refuse. Actual
independent literal validation additionally rejects eleven collateral package/formatting/settings,
stale projection/target/hash/range and changed-original cases. Pure controls cover canonical
framing, BOM/invalid UTF-8/duplicate frames, Unicode boundaries, ambiguous literals, forged lineage
and caller mutation of metadata/shared byte storage across awaits.

All eleven records bind source → raw → transform → final validator → fresh projection → fresh
reopen. Both Node jobs record the required started/empty/reaped/stopped-scope lifecycle; mutation
additionally records its fixed entry marker. Python records started/completed/reaped and exact clean
diagnostics with no timeout/overflow. The report retains 24 enforcement source hashes and aggregate
`0303cc8e98762c2e3b374b90a41cb6a35d1fde3c3d9c88b8268f8e7ef51d2f46`, independently rechecked against
the committed bytes. This is measured provenance, not a signed release. No DOCX/base64 bytes, source
or replacement text, or private executable handles are retained in Git.

The local integration/browser suites were not repeated because their application boundaries are
unchanged. Remote Workbench and browser checks remain enabled alongside both document jobs.

## Independent review and CI

Separate agents implemented the mutation/runtime extension, Python isolation/validation and
pipeline/research while the root agent owned framing, actual mutation-refusal controls and
integration. Cross-reviews of the actual diffs covered confinement, byte lineage, immutable request
snapshots, complete projection reproduction and exact result/source inventories. Review caught BOM
framing, caller-owned metadata across awaits, source-payload versus profile identity, entry-marker
credit and string coercion in error reasons; all gained guards or regression controls.

Early synthetic test setup mistakes and repository lint issues were corrected before the final runs.
A comment-only lint correction changed the validation source hash, so the entire candidate
proof/report was refreshed and independently rechecked. No validator waiver, OS allowance, retry or
resource budget was widened to obtain a pass. The tool sandbox's opaque test-file summary was not
credited as named-test evidence; authoritative process/namespace/listener checks ran with host
permissions and recorded all named cases.

PR #30's exact head passed Workbench and browser checks (historical run 40783152555) and both
document jobs (historical run 40783152627). PR #31's remote checks were pending when this checkpoint
was published. Its document workflow rebuilds the pinned engine, runs all previous gates, then runs
the new candidate proof and retains only its sanitized JSON report. The current-head PR checks own
remote acceptance; local Debian success does not assert Ubuntu success or a supported installation.

## Next acceptance boundary

Implement durable unapproved-candidate preparation with immutable request/source/artifact manifests,
fenced attempts, idempotency, current authority at execution and commit, cancellation and crash
recovery. Follow [the candidate plan](plans/durable-document-candidates.md). Proposal decisions,
candidate preparation, artifact approval and exact-byte delivery remain distinct operations. Tracked
final-byte receipts, the broader corpus/Word matrix, release rights and supported installation
remain separate gates.
