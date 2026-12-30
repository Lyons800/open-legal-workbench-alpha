# Broader DOCX and Word acceptance: delivery evidence

Date: 29 October 2026. Branch: `feat/docx-word-acceptance`, based on draft PR #34 at
`fcc1fca3721b37e1b6fa873b72e8176be36ec96b`. This is a topic-branch checkpoint, not a merged platform
release. The independent self-host stack is not included.

Implementation commit: `e8a3f3f719804400c7b3472c1e613e495fbdfda9`. Delivery evidence and the plan
checkpoint use a separate documentation commit.

## Delivered boundary

An independent acceptance consumer runs the actual public confined candidate adapter against 52
owned originals and 65 exact UTF-8 selections. The corpus reuses 50 immutable existing inputs and
generates two combined originals with explicit provenance. Reproduction checks every original,
extraction, selection and replacement against the retained manifest. No client data, proprietary
forms or external document service is used. No font binaries are embedded or redistributed.

Every preparation binds the corpus, source version and extraction identity, request, operation,
engine and fixed runtime profiles. Successful final bytes pass the unchanged strict package
validator, a separate whole-text/untouched-part audit and fresh confined reopen. A post-run
comparator locks all 65 outcomes and source/engine provenance while preserving each run's distinct
binary identities. This does not claim reproducible engine builds or transfer Word observations
across different bytes.

| Measured outcome     | Cases | Meaning                                                                                                                    |
| -------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------- |
| Prepared             | 12    | Strict final validation, independent audit and fresh confined reopen pass                                                  |
| Early source refusal | 17    | Exact unsupported selections are refused before mutation                                                                   |
| Failed closed        | 36    | Fourteen mutation and 22 reopen processes exit 1 under the exact profile, with clean lifecycle and no resource-limit event |

**Broader DOCX acceptance remains blocked.** The 36 bounded failures have unclassified causes; they
are neither semantic refusals nor accepted candidates. Unexpected resource, identity, framing,
cleanup, audit and unknown validation failures terminate the harness. The prepared subset does not
establish support for tables, numbering, fields, notes, comments, inherited revisions or combined
legal documents. See [ADR 0044](decisions/0044-docx-word-acceptance.md) and the
[measured report](../experiments/document-engines/acceptance-proof/results/acceptance-proof.json).

## Native Word handoff

The user selected Word on macOS. No native Word session or bundled renderer was available on the
Linux runner, so neither Word nor visual rendering is reported as passed. The private packet
contains all 12 exact prepared pairs, read-only originals/candidates, preparation receipts, story
inventories and initially unrun review sheets. The broader 65-case matrix remains blocked even if
that prepared subset later receives complete observations.

The reviewer opens exact inputs in Mac Word, records version/build, environment and prompts,
inspects every page/story/declared feature with All Markup and all reviewers/comments, and saves a
separate round-trip copy and supporting evidence. Packet creation, import and summary are Linux-only
operator commands; the completed private packet returns to the matching Linux checkout. No upload,
Word automation, application credential or database is required. The
[acceptance guide](../experiments/document-engines/acceptance-proof/README.md) owns the exact steps.

The importer independently audits the retained round-trip bytes, including canonical package
differences and namespace bindings used by QName-valued attributes. Every canonical delta blocks the
current positive path; there is no general Word-normalization waiver. Fields/combined cases remain
attention-only until a separate field-update-copy protocol exists. Web packets are deferred; Mac
observations cannot populate Windows or web results.

Observations are unsigned human attestations with unverified identity and Word execution. Exact
replay rehashes retained evidence and bytes and reproduces the audit with its bound implementation.
Changed intent conflicts, attention cannot be erased by a later positive, and concurrent appends
respect the private lock and 1,000-record limit. No observation approves an artifact.

## Verification

Verification uses Node 24.22.1, pnpm 10.20.0 and Python 3.13.5 on Debian 13.7. Actual confined
execution uses the existing reviewed compiled engine and workspace-disk staging, with unchanged
process, file, network, resource and validator profiles. Heavy process proofs run serially.

| Check                              | Result                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm check`                       | Formatting, lint, types and build pass; 95 schemas and 339 tests (201 server/contracts, 86 scripts, 30 web and 22 Python) pass |
| Boundaries within check            | 292 modules and 1,245 dependencies; no violations                                                                              |
| `pnpm document:acceptance:test`    | 27 Node and 26 Python behavioral tests pass; no skips                                                                          |
| Actual confined matrix             | All 65 cases measured; 12 strict validations/audits/reopens, 17 early guards and 36 clean bounded failures                     |
| `pnpm document:acceptance:compare` | All retained outcome/source/provenance fingerprints match                                                                      |
| Mac packet                         | 12 exact pairs generated and revalidated; all 24 archived input files match their bound SHA-256; zero native observations      |

The final private run is `.artifacts/docx-acceptance-proof/run-fiVmIu`; its exact serialized report
SHA-256 is `925e68fd6ecb51035d7fd057e980baba46b53e43c5db19b6bdabe5d145d339cb`. The formatted tracked
report has SHA-256 `448ea102d4aea9aa698af83cb6585a2f24bea6cc68825eb0211b914edb04349b`. All six
measured harness sources bind to `6bfce7bb921157abba50eb3cfe581a9f9146da8110ed340f12e0b75866fe0d4e`;
the 29 enforcement sources bind to
`18c946b1b2ddc35b462e396ddcb43cdc41cfe4fa7007e92d501239669bfb7a6b`. The six historical reports and
existing source inputs are unchanged.

The private Mac packet is `.artifacts/docx-acceptance-proof/word-macos-final`, with packet digest
`5a7494d9b74a5bdf5e813caa22b944d3e6594908a01790f89efee1d0ef9fb268`. The current
`word-macos-review.zip` includes standalone guidance, a sheet-completion key and the initial
summary: 210,666 bytes, SHA-256 `ee161041ce00a51de8f5259afb60211c44c7582e8bab5efc284d31cf93497579`.
The earlier `word-macos-final.zip` remains retained at 209,560 bytes and SHA-256
`45a6ef8e441681822159185c70e8593c8f69ea11b57a4bf43a43f937f52882ee`; its standalone guide lacks the
completion key and has an incorrect report link. Both archives contain the same exact bound
documents and initially unrun sheets. These are owned acceptance fixtures, not a product artifact
export. Ignored original/raw/final bytes and native packets remain outside Git and the new CI
artifact upload; CI retains only the new sanitized measurement report.

Existing product integration/browser behavior remains covered by the parent and the follow-up's
independent CI; no API, persistence, authorization or browser behavior changes in this slice. Parent
#34's four exact-head checks are green. The follow-up's CI must be assessed separately after push.

## Independent review and corrections

Parallel agents implemented the deterministic corpus, actual-adapter harness, Microsoft-source
research and round-trip audit. Root integrated native packet/protocol/I/O controls, documentation
and CI. Separate agents reviewed the actual non-authored staged corpus, harness, audit, packet,
commands and workflow changes.

Review tightened refusal classification to a closed set of inspected semantic emitters. Limit,
identity, ambiguous and unknown reasons are fatal, with explicit regressions for resource/framing
and source-identity failures. Native records now require explicit page/story/feature coverage,
review filters, prompts and substantive evidence. QName-valued attribute namespace bindings remain
significant; a narrower inventory equality result cannot imply formatting preservation.

Private-I/O review added pre-publication records-directory checks and revalidation on replay/read,
including actual retained evidence, round-trip bytes and audit-source identity. Concurrent exact
replay and competing appends at the record cap are covered. The CLI explicitly refuses non-Linux
hosts before arguments or filesystem work; documentation distinguishes Mac inspection from Linux
recording. No reviewed application or confinement source was changed to make the broader matrix
pass.

## Remaining gates

Investigate the 36 bounded mutation/reopen failures without widening runtime authority, complete
actual Mac Word checks on the exact prepared bytes, then review any necessary normalization or
field-update evidence policy. Broader corpus and native Word acceptance precede a separately
specified artifact approval/export workflow. Open XML schema completeness, legal quality, supported
self-host assembly and a merged platform release are not established by this milestone.
