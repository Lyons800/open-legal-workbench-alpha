# Broader DOCX and native Word acceptance

This is an independent acceptance consumer of the unchanged public confined candidate adapter. It
adds no product editing profile, approval, export, migration or dependency.

The measured matrix contains **52 owned originals and 65 exact selections**: 50 immutable existing
fixtures, two new combined originals and targeted unsupported selections. Regeneration reproduces
the retained corpus manifest, including UTF-8 ranges, original/extraction identities and feature
provenance. New binary fixtures and every candidate remain in ignored private `.artifacts` folders.
No client documents, purchased forms, embedded proprietary fonts or external services are used.

## Current result

| Outcome              | Cases | Meaning                                                                                                                                            |
| -------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prepared             | 12    | Actual final bytes pass the unchanged independent package validator, supplementary whole-text/untouched-part audit and fresh confined reopen       |
| Source guard refused | 17    | Exact unsupported selections refuse before mutation, with clean source-preparation evidence                                                        |
| Failed closed        | 36    | Fourteen mutation and 22 reopen processes exit 1 under the exact fixed profile, with clean lifecycle and no OOM/timeout; the cause is unclassified |

**Broader DOCX acceptance is blocked. Native Word has not been run.** A clean child failure is not a
semantic refusal or evidence that a feature was lost. Unexpected protocol, identity, resource,
cleanup and independent-audit failures stop the harness rather than becoming an accepted matrix row.
No final candidate is accepted from a failed public adapter call.

The 12 prepared cases cover plain text, composed/decomposed Unicode, supplementary/RTL text,
headers, footers, landscape, character formatting, a longer document, empty paragraphs and repeated
body/stories. They do not establish general support for styles, numbering, tables, fields, notes,
comments, inherited revisions or combined legal documents. Those gaps remain visible in
[the measured report](results/acceptance-proof.json).

## Reproduce the mechanical matrix

Use the pinned Node toolchain and existing reviewed engine build on the accepted Linux confinement
host. This experiment does not install or configure that host. Runtime staging uses the workspace
disk; resource limits and process/file/network confinement remain unchanged.

```sh
pnpm document:acceptance:test
pnpm document:acceptance
pnpm document:acceptance:compare
```

The runner writes a fresh private directory and `.artifacts/docx-acceptance-proof/latest.json`. Its
report contains sanitized identities/outcomes; the private run also contains original/raw/final
bytes, manifests, receipts and independent audits. `pair-index.json` lists only prepared pairs. The
comparator checks all case outcomes and stable source/engine provenance against the retained
measurement. It does not replace the exact binary identities in either run with a source hash. Fresh
engine builds can have different build-artifact hashes; this is not a reproducible-build claim.

An intentional, reviewed baseline update is separate:

```sh
pnpm document:acceptance -- --record
```

This writes only the new acceptance report. Six historical reports, the prior 50 inputs, production
runtime sources and validation profiles must remain unchanged. Do not reclassify a required guard or
baseline to make a regression pass.

## Mac Word review packet

macOS Word is the first operator environment. There is no connected Word session on the Linux
runner. No bundled renderer was available; Linux rendering and native Word results are both
explicitly pending. The documents skill's separation of mechanical checks, rendering and native
review informs this workflow; an approximate renderer would not establish Word acceptance.

Read `latest.json` and substitute its complete run directory below. The output parent must already
be private, owned and free of symlinks; the output packet itself must not exist. This command
rebinds the retained corpus, rehashes actual original/raw/final bytes, checks confined receipts and
reruns the independent audit before copying any pair. It also discovers actual Word story parts in
each candidate. Optional `--case <case-id>` creates a clearly scoped subset.

```sh
pnpm document:word-review packet --run <run-directory> --out <private-parent>/word-macos --platform macos
pnpm document:word-review summary --packet <private-parent>/word-macos
```

The packet contains read-only originals and candidates, detailed preparation bindings, a report,
review sheets, and separate `working`, `evidence` and `records` directories. It contains owned test
material only. Transfer it locally to the licensed Mac environment under the operator's control; the
tool makes no upload or Word automation call. Preserve private permissions (`chmod 700` on the
packet root after extraction). Packet creation, observation import and summaries are Linux-only
operator commands, requiring this matching repository checkout, Node 24 and Python 3.11+ at
`/usr/bin/python3`. The Mac is used for native inspection and completing the review sheets. Return
the completed private packet to the Linux operator for import; recording does not run the engine or
require application/database credentials. These commands refuse execution on macOS or Windows.

For each pair:

1. Record Word version/build from **Word > About Word**, macOS version, architecture, locale and
   actual font observations. Use local files with AutoSave off, Print Layout, All Markup and all
   reviewers/comments visible. Follow the
   [Mac-specific research checklist](../../../docs/research/docx-word-acceptance-2026-10.md).
2. Open both exact inputs. Record prompts and inspect every page, actual story and declared feature.
   Explicitly record page counts and reviewed page indices for both files; counts need not match
   after an intended edit. Review comments/revisions and non-body stories separately when present.
3. Save a separate local `working/<case-id>-roundtrip.docx`, close and reopen it, and inspect every
   page/story again. Never overwrite either bound input. Do not update fields in the bound pair.
4. Save supporting PNG/JPEG/PDF evidence under `evidence/`. Complete the matching JSON sheet under
   `sheets/`, including exact coverage, prompts, notes and relative round-trip/evidence paths.
5. Return the completed packet to the Linux operator, preserving the bound inputs and private
   permissions. On Linux, import and inspect the resulting append-only observation:

```sh
pnpm document:word-review record --packet <packet-directory> --sheet sheets/<case-id>.json
pnpm document:word-review summary --packet <packet-directory>
```

### Completing the review sheets

Edit the existing sheet, preserving `schemaVersion`, `kind`, `observationId`, packet/pair hashes,
`caseId` and `platform`. Do not add keys or remove/reorder the supplied story/feature rows. The
current prepared pairs replace the designated body notice **30 → 60**; other occurrences, including
repeated paragraphs and header/footer text, must remain unchanged. The preparation binding records
the exact UTF-8 selection and replacement identity.

The following is a completion key, **not an observation or evidence that a check passed**:

| Field                                           | Completion rule                                                                                                                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `reviewer`, `observedAt`                        | Actual name/role and UTC ISO time, e.g. `2026-10-29T15:00:00Z`; replace the example with the real time                                                                                     |
| `environment`                                   | Actual Word version/build, OS version, architecture, locale and substantive font observations; preserve the supplied view/AutoSave values and `fieldPolicy: "not-updated"` for this packet |
| `checks.*`, story/feature `status`              | `"not-run"`, `"pass"` or `"needs-attention"`; never mark uninspected work as passed. For an absent feature, explicitly confirm its absence in the notes                                    |
| `reviewFilters`                                 | `"all-reviewers-and-comments"` only after checking those filters; otherwise `"limited"` or `"not-run"`                                                                                     |
| `coverage.original`, `.candidate`, `.roundtrip` | Actual `pageCount` and ascending one-based `reviewedPages`, e.g. `{"pageCount": 2, "reviewedPages": [1, 2]}` only for a fully inspected two-page file; record each file separately         |
| Story/feature rows                              | Preserve every supplied `part`/`feature`; give every inspected row substantive `notes` and its actual status                                                                               |
| `coverage.prompts.*`                            | `kind` is `"none"`, `"repair"`, `"provenance-policy"`, `"other"` or `"not-run"`; describe any prompt in `details`. A repair prompt requires attention                                      |
| `coverage.fieldUpdateCopy`                      | Preserve the supplied value; no field-update acceptance path is implemented                                                                                                                |
| `disposition`, `notes`                          | `"observed-no-issue"` only after all required checks/coverage pass; otherwise `"needs-attention"` with a substantive explanation. `"not-run"` is a template state and cannot be imported   |
| `roundTripFile`, `evidenceFiles`                | Packet-relative paths, e.g. `"working/01-plain-notice-roundtrip.docx"` and `["evidence/01-plain-notice-page1.png"]`; use the actual saved files. PNG/JPEG/PDF evidence is supported        |

Do not invent environment details, page counts or observations to satisfy the importer. Keep the
same observation UUID and unchanged sheet on an uncertain retry. For a genuinely later observation,
copy the sheet and assign a fresh UUID; changing an already recorded UUID's contents conflicts.

Templates start `not-run` and cannot be recorded as positive. A positive observation requires every
native check, all declared pages/stories/features, review-filter and prompt details, substantive
notes, supporting evidence and an independently audited round-trip copy. Repair prompts, incomplete
checks, changed inventories or any canonical package delta require **Needs attention**. Namespace
prefix/attribute-order differences with unchanged meaning can normalize; QName-valued attribute
namespace bindings remain part of the comparison. Unknown XML differences are never silently waived
because visible text matches.

Field-update-on-a-separate-copy acceptance is not implemented in this packet protocol. No prepared
case in the current matrix has field/combined features; any future such pair remains attention-only
until that separate evidence path exists. The research document specifies the later checks rather
than claiming this command performs them. Web observation packets are also deferred; Windows can
receive its own native packet, and no result transfers between platforms or binary versions.

The round-trip audit reports text/story/review/binary/relationship inventories and every canonical
part difference. `requiredInventoriesEqual` is deliberately narrower than formatting, layout or
preservation acceptance. It claims neither complete Open XML schema validation nor native Word
execution. Imported records remain **unverified human attestations**, with separately hashed
evidence and no verified reviewer identity. Even complete observations do not approve an artifact or
certify legal content. Summary preserves the blocked broader matrix and exact selected scope.

## Retention and recovery

Records retain copied evidence and round-trip bytes. Reads and exact replay rehash those bytes and
reproduce the audit using the bound implementation identity; changed tooling fails closed rather
than silently reinterpreting old observations. Keep the matching tooling version with evidence.
Changed notes, evidence or bytes under an existing observation UUID conflict; attention is never
erased by a later positive record.

The private packet writer serializes appends with an exclusive `.word-record-lock`, bounded waiting
and a 1,000-record limit. Exact replay remains available at that limit. This is a local operator
filesystem boundary, not a defense against the host owner. A killed command can leave its empty lock
and private staging directory. Confirm no recording command is active, inspect saved history, then
remove **only the empty stale lock** with `rmdir <packet-directory>/.word-record-lock` before
retrying the same sheet. Never delete existing records, evidence or bound inputs to clear a
conflict. No process is killed and no stale lock is removed automatically.
