# Tracked native-batch proof delivery

Verified locally on 28 October 2026 against implementation
`ef33331467f854a3a67e2a4a5bf2bd2335f36a54`, based on draft #27 at
`f82342e52be33e2e6392474b7d63c179697c50e9`. This is an excluded offline experiment, not a product
editing/approval release. See [ADR 0035](decisions/0035-tracked-native-batch-proof.md), the
[experiment guide](../experiments/document-engines/tracked-batch-proof/README.md) and
[primary-source research](research/docx-tracked-native-2026-10.md).

The
[retained result](../experiments/document-engines/tracked-batch-proof/results/tracked-batch-proof.json)
has SHA-256 `1c467d39e1b1a1553282b48e3472206a116e6bcf6626ec5e3718c30a8202a40a`.

## Scope and result

| Boundary                  | Actual result                                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Editable controls         | Tracking absent, bare on, explicit false and explicit true                                                                                         |
| Required positive outputs | 12/12: four inputs × tracked creation, accept-new and reject-new                                                                                   |
| Protection controls       | Two separate refusals before engine open; no candidates                                                                                            |
| Inherited history         | Exact original same-author insertion/deletion XML carriers preserved in every output                                                               |
| Source settings           | Exact original tracking subtree/absence restored by a separately verified narrow adapter; unrelated settings/package content independently checked |
| Batch receipts            | Exact source/raw-byte binding, complete before/after registries and added/removed/modified correspondence; no author-based selection               |
| Decisions                 | Selective new carriers only, current registry re-resolved inside an atomic batch; decisions bind the exact raw tracked package                     |
| Final plain bindings      | Accepted/rejected outputs independently projected under fresh offline identities and cross-checked in new engine sessions                          |
| Tracked after-anchor      | Outside the existing plain structural profile; no such binding claimed                                                                             |
| Product publication       | None; no artifact persistence, Apply, approval or download                                                                                         |

The expected target is independently constructed from immutable source run formatting, exact UTF-8
range/replacement and verified native envelope metadata. The entire expected target and all
outside-target package XML/binary content are compared. Original, raw, declaration-derived and
settings-derived byte identities stay separate. Carrier XML is unchanged across those transforms.
Logical engine checkpoint hashes are distinct from saved-byte SHA-256. Revision dates are observed
engine-clock values, not verified attribution or reproducible output bytes.

## Local verification and review

- Full sequential `pnpm check` passes builds, types, lint, boundaries and formatting, 76 generated
  schemas, 162 server Node cases, 83 script cases, 20 web cases and 12 parser Python cases.
- Sequential recorded and repeat `pnpm document:tracked-proof` runs each pass 29 Python cases and 11
  Node cases including actual compiled-WASM controls, followed by all twelve positive outputs and
  both protection refusals. Each invocation uses a fresh owned directory. All thirteen retained raw
  receipt-file hashes, including rollback, were independently checked against actual disk bytes.
- The proof reproduces four unchanged structural controls, checks all forty legacy hashes, verifies
  all 227 compiled runtime payloads before import and preserves all three historical proof reports.
  No runtime/source patch or default dependency changed; no native rebuild is claimed locally.
- A real successful first step followed by a stale second step restores the exact package/version/
  revision checkpoint. A separate existing-history test preserves a real redo operation and exact
  revision inventory. Full redo package fidelity is not certified: matched-index checkpoints still
  show numbering XML lexical serialization differences while the engine semantic digest matches.
- Independent agents reviewed the actual engine, fixtures, OPC validator, settings adapter,
  controller, CI, plans and research. Fixed findings include UTF-16 byte-span confinement,
  boolean/numeric receipt aliases, incomplete receipt checks, diagnostic file-hash mismatch and ADR
  table formatting. No remaining blocking finding was reported.

Earlier concurrent verification attempts are retained as failures: one experiment run had ten of
eleven Node cases pass and a 15-second Python inspector timeout; the concurrent repository run had
158/162 server cases pass, with CLI/extraction/transport subprocess timeout-related failures. The
later sequential runs pass with unchanged budgets and no test retries added. Logs remain in ignored
or temporary synthetic diagnostics; the successful results do not erase those attempts.

No application HTTP, persistence, identity, authorization or browser implementation changed, so
local product integration/browser suites were not repeated. Existing CI continues those checks and
the compiled proof job adds this experiment after the pinned build. Current-topic remote CI is
pending at this local checkpoint. Parent #27's exact head is green in product/browser CI (historical
run 40711777633) and compiled proof CI (historical run 40711777437); both topics remain unmerged
drafts, independent of the self-host stack.

## Rendering and limits

The bundled document renderer produced eighteen one-page PNGs from the exact recorded twelve final
outputs and six original controls, using a 1000 × 1400 target bound. Every page was opened at its
original rendered resolution and inspected. New tracked markup appears on the target, accepting
keeps the new text, rejecting restores the original text, and inherited markup remains visible in
all outputs. No clipping, overlap, unexpected extra page or missing text was observed. Render input
hashes match the retained snapshot; the renderer left each source package unchanged. PNGs, render
summary and full raw diagnostics remain under ignored `.artifacts/docx-tracked-batch-proof/`.

This is supplementary LibreOffice/font-environment evidence, not Word Windows/Mac/web acceptance.
Full raw diagnostic receipts contain private session handles; the retained Git report does not.
These helpers assume independently verified owned controls and are not standalone untrusted-upload
authority. Final-derived receipt authorization, multiple/split/inherited tracked targets, ambiguous
native groups, broader stories/full editing matrix, confinement, browser/CSP and distribution rights
remain open. The [next candidate plan](plans/durable-document-candidates.md) requires exact
proposal-to-OOXML binding, a confined adapter, final-byte authority, fencing, idempotency,
revocation and recovery before any working product preparation action.
