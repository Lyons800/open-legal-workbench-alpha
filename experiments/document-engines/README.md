# Document-engine spike

This isolated experiment is excluded from the default `apps/*` / `packages/*` pnpm workspace. It
does not select an engine or add a product dependency. See
[the measured report](../../docs/research/document-engines.md) and
[ADR 0007](../../docs/decisions/0007-document-engine-adoption.md).

## Reproduce

Run from the repository root with Node 24.21.0 and Python 3.13.5:

```sh
python3 experiments/document-engines/generate_fixtures.py
npm ci --prefix experiments/document-engines/runtime --ignore-scripts --no-audit --no-fund
node experiments/document-engines/run-docxodus.mjs
python3 experiments/document-engines/inspect_packages.py
node experiments/document-engines/validate_fixtures.mjs
node experiments/document-engines/run-docxodus.mjs --without-persistent-anchors
python3 experiments/document-engines/inspect_packages.py --without-persistent-anchors
node experiments/document-engines/validate_fixtures.mjs --without-persistent-anchors
```

The optional no-edit normalization control uses the explicitly recorded bundled LibreOfficeDev
binary path in `run_libreoffice.py`. It needs that installed runtime; it is not a portable
production dependency or a targeted-edit implementation:

```sh
python3 experiments/document-engines/run_libreoffice.py
```

All DOCX inputs and the one-pixel illustration are original synthetic Apache-2.0 work, generated
using Python's standard library. No client text, purchased forms, third-party templates or font
files are included. ZIP entries use fixed timestamps and ordering; `fixture-manifest.json` records
input SHA-256 hashes, feature inventories and provenance. Regeneration must preserve these hashes.
External hyperlinks use `example.invalid` and are never fetched.

`runtime/package-lock.json` pins the MIT Docxodus package and integrity. Install scripts stay
disabled. The engine's MIT notice is retained in `licenses/`; installed third-party code remains in
ignored `node_modules`, outside the product graph. The separate .NET/WASM dependency and font audit
remains an adoption gate. No AI model, commercial service or cloud API is used.

`results/versions.json` and `results/npm-metadata.json` retain primary registry metadata and source
snapshots. SuperDoc was removed after its engine's restrictive terms were discovered; no SuperDoc
engine was imported or executed. There is no SuperDoc preservation score.

## What the checks mean

- `run-docxodus.mjs`: 40 fixtures × five operations, each opened, optionally changed, exported and
  reopened. Mutations use exact text, hash and version preconditions; a stale mutation must fail.
- `inspect_packages.py`: independent ZIP/XML checks for declared content types, closed internal
  relationships, expected story text, selected structures and fields, inherited review identities,
  original parts and relationships, and canonical XML outside the target paragraph. Only the known
  engine `Unid` attribute is ignored by canonical comparison. This is not complete ECMA-376
  validation.
- `validate_fixtures.mjs`: candidate-supplied OpenXML SDK Office 2019 and relationship-closure
  checks, distinct from the independent inspector. Each output retains the full finding count and
  unique codes, with the first three full findings as bounded examples. This is not Microsoft Word
  QA.
- `run_libreoffice.py`: no-edit import/export control, tested with the same independent inspector.
  Identity comparisons intentionally detect rewritten IDs; they do not establish that review text
  was deleted or visual rendering changed.

Generated exports and local runtime state are ignored. Structured result JSON is retained;
regenerating exports can change engine-generated revision dates and therefore output byte hashes. No
Word Windows, Mac or web environment was available. Visual, pagination, actual font resolution,
browser integration, collaboration, concurrency and Microsoft Word repair prompts remain untested.

## Structural targeting follow-up

The [first-gate proof](structural-proof/README.md) now reproduces exact version-bound structural
projection and an independent exact-node package validator. Four additional owned controls yield 15
distinct source anchors, but Docxodus 14.2.0 resolves zero verified structural-to-session bindings.
Its engine capability remains **no-go**; no engine mutation, save or candidate is attempted. The
legacy 40 inputs and both 200-operation result sets remain unchanged. The next dependency is a
same-live-session structural binding API, not expansion of the editing matrix or product adoption.

The separate [modified-source live proof](live-session-proof/README.md) subsequently demonstrates 14
main-story bindings through the actual compiled runtime. The
[saved literal proof](saved-candidate-proof/README.md) adds four whole-package save-only controls
and seven exact literal candidates with fresh saved-byte projections. Its explicit touched-leaf
whitespace policy passes 11/11 after a bounded declaration-label adapter; raw metadata refusals and
the original 8/11 exact-attribute profile remain visible. No historical measurement is replaced, and
no product editor or export is adopted.

The [tracked native-batch proof](tracked-batch-proof/README.md) adds six owned controls, reaching
fifty distinct original fixture inputs across the retained inventories. Four editable tracking
states pass create/accept-new/reject-new (twelve outputs); two protected states refuse before engine
open. Native receipts, inherited same-author carriers, exact source settings and independent full
package checks remain separate from product approval, general editing or Word acceptance.

The [confined read-only follow-up](confined-runtime-proof/README.md) runs the compiled structural
projection in a separate Linux namespace/cgroup profile. It verifies the runtime inventory and
expected manifest before entry, closes inherited descriptors, enforces hard job resources and tests
actual hostile controls. It adds no mutation, saved candidate or product upload wiring; the Python
isolation profile and historical engine reports remain unchanged.

The [confined literal candidate proof](confined-candidate-proof/README.md) now performs bounded
untracked mutation/save in the same Node OS profile, independent derivation and whole-package
validation in a separate fixed Python profile, and a fresh confined reopen of the exact final bytes.
Eleven owned cases pass V2; raw declaration refusals and the 8/11 V1 result remain visible. It adds
no product candidate persistence or approval and preserves all previous reports.

The [broader acceptance consumer](acceptance-proof/README.md) now measures the unchanged public
confined adapter on 52 owned originals and 65 exact selections. Twelve prepare/validate/reopen, 17
refuse at the exact source guard and 36 fail closed during mutation/reopen. The broader gate is
blocked; clean process exit is not a semantic refusal. Exact Mac Word review packets are available
for the 12 validated pairs, with native observations still pending and no approval/export authority.
