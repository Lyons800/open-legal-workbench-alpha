# Confined DOCX failure observations

This independent diagnostic consumer keeps the [existing acceptance](../acceptance-proof/README.md)
matrix and its source restrictions intact. It records bounded, exact-request checkpoints through the
real worker/supervisor/host boundary. It does not capture engine logs, inspect client documents,
change a document profile, produce an approved artifact or run Microsoft Word.

Use the pinned Node toolchain and already reviewed engine build on the supported Linux confinement
host. No engine rebuild is needed when those exact payloads and their receipt are available.

```sh
pnpm document:diagnostics:test
pnpm document:diagnostics
pnpm document:diagnostics -- --all
```

The default selection contains nine representative cases (plain, styles, table, numbering, section,
footnotes, simple field, inherited revisions and combined context) and two required early-refusal
controls (the table-cell target and protected document). `--all` measures all 65 original
selections. No `--record`, arbitrary case, unconfined fallback or alternative-budget option exists.

Each run creates a fresh private directory under `.artifacts/docx-diagnostics-proof`. `latest.json`
points to its exact report hash. Reports contain case/source/selection/replacement hashes, immutable
baseline identity, complete current enforcement/tooling inventories and validated failure metadata.
Prepared pairs also retain raw/final bytes, receipts and independently reproduced audits privately.
Failed operations retain no accepted candidate. CI uploads only the bounded report from this new
consumer, alongside the historical synthetic proof artifacts already covered by its own workflow.

`enforcement-transition.json` records the reviewed seven-file before/after change from the
historical enforcement profile. It supplements, rather than replaces, hashing all 29 current
enforcement assets. Unchanged enforcement assets and the historical corpus/harness retain their
original hashes. Editing an instrumented asset requires an explicit reviewed transition update and
fresh measurement. The original acceptance baseline and its original comparator are never rewritten.

The existing comparator intentionally rejects running newly changed enforcement sources as though
they were the historical implementation. CI therefore replays the original runner/comparator in a
separate immutable checkout of `703bceaf12c10305cd859faedbad2134df88f376`, copying only verified
engine payloads and the build receipt. It then measures current diagnostics separately. A green
diagnostic outcome comparison cannot substitute for that historical integrity gate.

The failure envelope is a closed object of at most 1,024 bytes with fixed
program/checkpoint/invariant values and exact request, child-input and runtime-manifest hashes.
Supervisor and host both verify it; only a clean naturally failed child can contribute metadata.
Resource, cleanup, cancellation, prevalidation and identity failures do not become diagnostic
authority. External errors remain generic. A checkpoint is the last explicitly marked incomplete
operation; it is not a raw exception, cryptographic attestation by the engine or proof of legal
meaning.

Local complete-matrix verification preserved all 65 historical outcomes: 12 prepared, 17 required
early refusals and 36 failed closed. All 14 mutation-process failures reached
`source-structural-bind`; all 22 later fresh-read failures reached `fresh-refusal-policy`. Every
prepared result passed strict validation, fresh confined reopen and the independent owner audit. The
immutable historical runner and unchanged original integrity comparator separately passed.
Exact-head CI is assessed separately after publication. The historical broad matrix remains blocked,
and native macOS Word remains unrun. Separate any future functional fix from this diagnostic-only
change.

The design and compatibility boundary are in
[ADR 0055](../../../docs/decisions/0055-bounded-docx-failure-observations.md), with
[research and failure hypotheses](../../../docs/research/docx-failure-observations-2026-11-01.md).
