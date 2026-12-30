# Saved literal-candidate proof delivery

Verified locally on 28 October 2026 against implementation
`d0427d319e1e876580e40bd337909eb6aef6eb9a`, based on draft #25 at
`729d02b6f00ebdd4501eca87d9defb3de6933a8b`. This topic remains an excluded experiment, not a product
editing release. See [ADR 0033](decisions/0033-saved-literal-candidate-proof.md), the
[runner guide](../experiments/document-engines/saved-candidate-proof/README.md) and
[primary-source investigation](research/docx-saved-candidates-2026-10.md).

## Measured result

The
[retained snapshot](../experiments/document-engines/saved-candidate-proof/results/saved-candidate-proof.json)
has SHA-256 `d1eaaee6167b82f58f6ae7e458751dc73d008ecf07ec6795b365cd7ec7cd1f41`.

| Boundary                                  | Actual result                                                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Raw engine package checks                 | 0/11; all refuse XML declaration metadata changes                                                                      |
| Explicit declaration adapter              | Restores only the verified original UTF-8 encoding label; raw and derived packages/hashes stay separate                |
| V1 exact target attributes                | 8/11; formatted numeric, cross-run and deletion cases retain `intra_target_changed` refusals                           |
| V2 exact expected touched-leaf whitespace | 11/11: four complete-package no-op saves and seven literal edits                                                       |
| Saved-byte source binding                 | Every final package independently projected under a fresh offline version and rebound in a newly opened engine session |
| Original and historical preservation      | Original binaries unchanged, all forty legacy fixture hashes verified, both historical proof reports unchanged         |
| Product publication                       | None; no candidate record, Apply, approval, export or public contract                                                  |

The three V1 refusals result solely from adding `xml:space="preserve"` to the touched middle text
leaf. Independent comparison found no run split/coalescing, bold-property loss or unexpected text
loss. V2 explicitly predicts that attribute on intersected leaves, refuses ambiguous original
whitespace and compares every other property/attribute/leaf position exactly. It is not a blanket
whitespace exemption. V1's failed positive cases remain failed under V1.

The seven literal cases cover second repeated body/cell targets, a main-story target beside an
identical preserved header, a bold numeric target, cross-run literal Markdown punctuation and
quotes, deletion, and a supplementary-scalar replacement. Unsupported topology or content remains
outside the profile.

## Local verification

- `pnpm check`: passes formatting, server/browser builds and types, lint, module boundaries, 76
  generated contract schemas, 162 server Node cases, 83 script cases, 20 web cases and 12 parser
  Python cases.
- `pnpm document:saved-proof -- --record`: passes 27 independent Python cases and 14 Node cases,
  including actual compiled-WASM save/reopen controls, then the complete measured matrix.
- `pnpm document:saved-proof`: a second successful run proves the owned per-invocation output
  directory does not overwrite original/raw/final files or fail on existing candidates. It
  reproduces 0/11 raw, 8/11 V1 and 11/11 V2.
- The existing runtime loader verifies every one of the 227 compiled payloads and the retained
  source/patch/toolchain receipt before import. No source patch, toolchain, compiled runtime,
  historical fixture/report or default product dependency was changed. No native rebuild is claimed
  in this follow-up.
- Separate agents reviewed the actual engine module, independent validators/adapter, controller,
  source binding, CI and final documentation. Review findings were fixed before commit: no-op
  replacements, controller/adapter contract mismatch, repeat-run output collisions and premature
  success reporting. The retained validators include adversarial package, formatting, whitespace,
  Unicode, namespace, declaration and disclosure controls.

Product integration/browser suites were not repeated locally because no application HTTP,
persistence, identity, authorization or browser code changed. Existing CI continues those product
checks; the document proof job additionally reproduces this experiment after its pinned build.
Current-topic remote CI is pending at this local checkpoint, not inferred from prior green heads.

## Visual evidence and limits

Using the bundled document renderer, all eleven final packages plus the four original controls
rendered successfully as fifteen one-page PNGs. Every page was opened and visually inspected. The
second repeated locations, unchanged header, Unicode content, bold suffix and literal punctuation
render as expected, with no observed clipping, overlap, broken table or unexpected extra page. Exact
rendered final bytes were checked against the subsequent successful repeat run. Generated packages,
PNGs and render summary stay ignored under `.artifacts/docx-saved-candidate-proof/`.

This reflects the bundled LibreOffice renderer and installed font environment only; it is not a
Microsoft Word, pagination or font-portability certificate. Word Windows/Mac/web, tracking settings,
inherited review history, authoritative new-revision receipts, the broader fixture matrix,
uploaded-file confinement, browser/CSP and distribution rights remain open. Offline UUIDs are not
durable application versions or idempotency receipts. Next prove tracking and inherited-history
safety, then introduce a separately authorized, fenced, recoverable unapproved-candidate protocol.
