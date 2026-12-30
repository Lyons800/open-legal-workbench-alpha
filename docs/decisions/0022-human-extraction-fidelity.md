# ADR 0022: Offline human extraction fidelity records

Status: accepted implementation boundary; actual reviewer participation, authenticated
qualification, case admission and legal acceptance remain separate.

## Context and decision

[E4](0021-private-docx-ingestion.md) retains exact DOCX originals and mechanically reproduces their
extracted text. Reproducibility can preserve an omission or a misleading reading order. Add a
bounded offline workflow in which a reviewer compares exact bundled original bytes and extracted
text in an approved local application and records the scope and findings.

Keep this work under `experiments/model-review`, with cohesive file and validation modules and the
existing test runners. Add no renderer, editor, Word dependency, provider transport, production API,
database schema or automatic admission rule. The
[research note](../research/human-extraction-fidelity.md) explains the primary sources and method.

## Private comparison bundle and immutable record

An explicit assignment identifies the reviewer, declared experience, intended revision state and
content scope. After E4 verifies retained originals with the declared extractor/runtime, export a
new private bundle containing the pinned DOCX, exact normalized UTF-8 text, extraction warnings,
frozen packet and editable sheet. Keep original and extraction identities distinct; do not embed
original bytes into a JSON record or substitute a file path for identity.

The packet binds the complete assignment, private case, source role, original, extraction and
mechanical-verification context. Importing a sheet checks the exact bundle files and their pinned
identities before creating a separate immutable human record. Collection checks those bytes; it does
not require another extraction rerun or rewrite the E4 artifacts. Historical validation checks
frozen relationships without rereading original files or comparing with today's runtime.

These are content-addressed consistency records. They are not signatures, authenticated reviewer
identities, independent timestamps or proof that an application displayed particular content.

## Explicit scope and descriptive outcomes

The sheet records the application/version and display conditions, access to the exact original and
extraction, warning inspection and whole-source, sampled or unknown comparison coverage. The tool
neither opens the external application nor asserts the review occurred. Record revision state and
field handling without accepting revisions, updating fields or modifying retained originals.

Use eleven checks for body/Unicode, table relationships/order, numbering/cross-references, fields,
revisions/moves, headers/footers, notes, comments, drawings/text boxes, hidden/alternate content and
source role. Each check has an explicit match, discrepancy, not-applicable, not-assessed or
outside-scope label, with a reason for every assessed label. Findings have a descriptive original
locator and may include an exact half-open UTF-8 extraction anchor. The locator is not a verified
page mapping or editable OOXML anchor. Warnings are not a complete feature inventory and do not
automatically discharge a check.

Derive the record's descriptive status from coverage, attestations and checklist values. Preserve
partial review, sampling, exclusions and discrepancies. No blanket approval checkbox can hide those
states. Whole-source review with no recorded discrepancy remains the reviewer's self-attested
observation under the declared scope, not a machine certificate of complete fidelity or legal
meaning.

## Separate attachment and compatibility

Do not mutate private cases, original/extraction records, mechanical receipts, existing E4 bindings
or model observations. A later E2 packet version can optionally carry a separate fidelity sidecar
bound to the same private case/source identities. Permit at most ten records per case with distinct
reviewer IDs; retain their original contents and disagreement without automatic reconciliation.

E2 collection validates these frozen relationships and scorecards describe record counts/statuses
separately. They do not change model-quality populations, choose an authoritative reviewer record,
verify qualification or make an admission decision. E5 adds no fidelity adjudication. An older E4
artifact's human-fidelity-not-assessed status remains historically correct; later records are
separate evidence of declared review.

Preserve public fixtures, normalized-text cases and E4 cases without sidecars under their original
semantics. Never reinterpret mechanically reproduced text as human-reviewed solely because the
tooling now supports this workflow.

## Alternatives and consequences

A built-in DOCX renderer or Word integration would improve convenience but requires an independent
engine and display-fidelity adoption decision. It is unnecessary for recording an exact offline
comparison now. Storing only a pass flag would lose scope, omissions and uncertainty. Editing the
case artifact would invalidate existing bindings and conflate extraction identity with a human
opinion. Requiring current-runtime reruns for every historical record would misrepresent a frozen
review as a new observation.

The chosen boundary supports explicit comparisons without those dependencies. It leaves practical
review quality, reviewer identity and competence, original-document intent, source permission,
holdout integrity and legal usefulness as separate evaluation and operating responsibilities.

## Privacy and verification

Use bounded owner-private regular-file reads, no symlink paths, non-overwrite creation and private
bundle directories. Preserve payload-free errors and console output. Keep private source text,
binary originals, names, experience, application descriptions, locators and findings out of Git and
aggregate exports.

Test with owned synthetic DOCX packages and fabricated reviewer records. Cover exact bundle
round-trips, text/original/warning/assignment tampering, malformed labels and anchors, partial and
sampled reviews, discrepancies and exclusions, stale bindings, multiple distinct reviewer records,
privacy and earlier artifact compatibility. Run `pnpm check` and the existing hosted CI gates. No
browser, HTTP, persistence or production authorization boundary changes in this milestone.
