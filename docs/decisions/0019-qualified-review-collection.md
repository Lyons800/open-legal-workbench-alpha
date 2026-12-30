# ADR 0019: Private review collection and descriptive scorecards

Status: accepted implementation boundary; actual reviewer qualification, account controls and legal
release acceptance remain separate.

## Context and decision

E1 prepares exact requests and inspects privately supplied receipts. Its redacted reports omit the
reasoning a person must review, and its owned public fixtures retain provisional engineering
annotations. Add E2 collection tooling under the same experiment, without changing production API,
browser, persistence, processing authority or assessment prompts.

Separate the frozen reference plan, private review packet, individual sheets, collected originals,
adjudication and exported scorecard. Keep strict artifact validation and scoring in cohesive modules
alongside the E1 harness. Use a small offline CLI and the existing script-test runner; add no
package, dependency, hosted evaluation service or provider transport.

The [review-method research](../research/review-scorecards.md) informs the rubric and its limits.
This is an executable collection protocol, not a legal standard or certification service.

## Bind references before outputs

Seal the full schedule, reviewer assignments, rubric, versioned reference issues, acceptable
interpretations and exact supporting evidence before preparing review packets. Bind the plan to the
E1 fixture, source/criterion, processor/request and implementation identities. A reference, rubric,
source or output change creates a new comparison identity; it cannot silently reuse old ratings.
Re-evaluate every affected comparator after a reference correction.

At packet preparation, validate supplied receipts through the production decoder and evidence
validator. Retain the complete canonical assessment, including limitations, suggestions, unassessed
rows and source warnings, with its exact input context in the private packet. Missing observations
and failed/invalid receipts remain scheduled entries. An E1 redacted report alone is insufficient
material for a reasoning review.

Freeze an operator-supplied inventory of material propositions before ratings. Record explicitly
that the tool cannot establish that this inventory is exhaustive. Reviewers must indicate whether
they reviewed the complete output; incomplete inventories or review cannot become complete legal
evidence merely because all supplied rows have labels.

## Independent submissions and adjudication

Assign two distinct scoped reviewers and a separate adjudicator. Preserve qualification,
jurisdiction/practice scope, conflicts, prior involvement and independent-work declarations as
private attestations. The importer checks their shape and consistency; it does not authenticate
identity, professional registration, competence, independence or truthfulness.

Individual sheets withhold explicit processor/comparator identity and the other reviewer's ratings.
Model prose or prior exposure may still identify an output. This masking is not proof of effective
blinding or randomized allocation. The ten public development cases do not become held out through
this step.

Collect original submissions under their exact packet identity. Reject duplicates, foreign units,
changed bindings and incompatible reviewer roles. Adjudication resolves an actual disagreement
between two originals; it cannot replace a missing reviewer or overwrite either rating. Preserve
original labels, reasons and resolution provenance together in new artifacts. A changed collection
produces another artifact rather than overwriting an existing file.

Content digests detect inconsistent artifacts and identify exact canonical JSON content. Receipt and
fixture byte hashes retain their separate exact-byte meaning. These digests are not digital
signatures, an access-control boundary or proof of independent chronology. Operator-controlled JSON
cannot prove who authored a record or that reference annotations predated exposure to outputs.

## Descriptive measures and privacy

Keep reference-issue coverage, criterion-conclusion support, inventoried-proposition support and
reported correction effort separate. Preserve partial, missed, contradicted, insufficient,
outside-context, not-applicable and unrated labels as applicable. Do not assign fractional credit,
average dimensions or invent a legal pass threshold.

Report original agreement before adjudication, with paired substantive denominators, label counts,
disagreements and excluded missing/unrated units. Derive final labels only from original agreement
or a valid third-person resolution. Zero denominators yield null with an explanation. Show missing
outputs, failed attempts, unassessed model rows, incomplete submissions and unresolved disagreements
alongside the rated population; a collection with no reviewable output cannot vacuously be complete.

Private artifacts retain review material and reasons. Exported scorecards contain digests,
aggregates, fixed labels and bounded measurements, excluding names, qualification records, source
text, assessment explanations, reviewer reasons and raw receipts. Inputs and outputs use bounded
file handling, explicit private paths, mode `0600` new files and no overwrite. Reported human effort
is neither measured automatically nor evidence of savings without a comparable baseline.

Collection completeness describes recorded evidence only. Complete or adjudicated attestations do
not certify qualifications, verify account controls or establish legal acceptance. Qualified legal
leads must independently decide reference validity, admission thresholds and approved use. No real
reviewer participation, provider call or legal sign-off is supplied by synthetic tests.

## Verification and consequences

Run repository checks and behavioral tests using fabricated reviewer records and owned synthetic
receipts. Exercise exact/changed bindings, role/scope/conflict errors, multiple issues per
criterion, missing and failed outputs, unknown time, zero denominators, original agreement, valid
and invalid adjudication, private material masking and safe CLI round trips. Existing
integration/browser CI retains its separate protection of the shipped platform.

Later platform integration needs authenticated human identities, persisted collection authority and
current source restrictions. Fresh private release cases, actual local-practice reviewers,
controlled account acceptance and legal release decisions retain their own gates.
