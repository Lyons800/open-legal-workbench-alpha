# Same-live-session structural mapping proof

This excluded experiment compiles a narrow read-only Docxodus source patch, then compares its actual
WASM output with the independently inspected original DOCX. It adds no product editing capability.
The published `14.2.0` control and its
[blocked result](../structural-proof/results/bridge-proof.json) remain unchanged. This modified
source build is identified by commit, patch, toolchain and compiled artifact hashes; it is not the
published package.

Read the [build notes](README-build-notes.md), [API scope](source-change-notes.md) and
[ADR 0031](../../../docs/decisions/0031-live-session-structural-mapping.md). The patch contains
project modifications to Docxodus, including new files with retained upstream headers. The patch
retains the upstream [MIT notice](../licenses/docxodus-MIT.txt); the surrounding original proof code
is Apache-2.0. Complete runtime distribution rights remain an adoption gate.

After the explicit build steps in the build notes, run from the repository root:

```sh
pnpm document:engine-build # Verify existing source/toolchain inputs; no build or network acquisition.
pnpm document:live-proof   # Verify compiled receipt/tree; run actual WASM and rejection controls.
pnpm document:live-proof -- --record # Also replace the bounded reviewed evidence snapshot.
pnpm document:proof        # Separately reproduce the unchanged published-runtime no-go control.
```

The new runner reproduces all four owned inputs through the independent Python OPC inspector,
verifies all forty legacy binary hashes, checks every compiled runtime file before import, then
compares complete supported source paths and exact text hashes with same-session handles. Repeated
paragraphs are deliberately identical; transport enumeration order is never their identity.

Read-only runtime checks compare logical package manifests and session revision. Native tests also
compare full checkpoint bytes and live XML, including nonempty redo history. Two explicit repeated
locations are mutated only in memory with exact version/text/content guards; stale and unprepared
reads refuse. No `save()` is called and no DOCX candidate is produced. The retained report omits raw
private session handles and separates the source out-of-profile inventory from opaque engine refusal
records.

Generated packages, build receipts, compiled binaries, native TRX results and full logs remain in
ignored `.artifacts/`. A small reviewed JSON result belongs in `results/`. A local artifact receipt
is not a signature or proof of reproducible builds across machines. CI defines a separate pinned
build/proof job; an unexecuted or billing-blocked job is not passing CI evidence.

The first profile excludes headers, notes, controls, revisions, merged/nested tables and other
unproved content. Saved/reopened candidates, tracking settings, batch revision receipts,
inside-target formatting, broader preservation/Word checks, browser CSP and production parser
isolation remain open. This experiment does not adopt Docxodus, introduce an adapter or apply a
review proposal.
