# Qualified-review collection and scorecards

Research checked **27 October 2026**. This note proposes the bounded E2 collection protocol under
[ADR 0018](../decisions/0018-assessment-acceptance-evidence.md), extending the
[E1 evaluation protocol](assessment-evaluation.md). It describes evidence to collect, not completed
legal review, a legal standard, or a legal acceptance decision. The experiment's executable schema
and commands belong in [its README](../../experiments/model-review/README.md); an unimplemented
measure below must remain explicitly not collected.

The current E2 scope, recorded in [ADR 0019](../decisions/0019-qualified-review-collection.md), is
bounded private-file collection, artifact bindings and descriptive scorecards. It collects
reference-issue coverage, one support label per asserted criterion outcome, support labels for an
operator-frozen proposition inventory and reviewer-supplied effort. The separate
conclusion-correctness dimension proposed below is **not collected**. Proposition measures describe
that supplied inventory, whose completeness is reviewer-attested rather than verified. Explicit
model metadata masking is not proven blinding; canonical-content digests are not signatures or proof
of review chronology. Historical collection and scoring validate the sealed artifacts' consistency
without requiring the latest implementation to match their original implementation digest. It needs
no database, browser, provider transport, credentials or new production contract. No external
dataset, private client material or real model response is acquired for this note.

## Primary methodology and limits

The following primary publications were opened on 27 October 2026. The protocol recommendations
below are our application of their methods, rather than a claim that those publications prescribe
this implementation or certify this application.

| Source                                                                                                                                                                                                                                                                             | Method informing this protocol                                                                                                                                                                                   | Limit of inference                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guha et al., **LegalBench** (NeurIPS 2023), [published paper, especially §4 and Appendix C](https://papers.nips.cc/paper/2023/file/89e44582fd28ddfea1ea4dcb0ebbf4b0-Paper-Datasets_and_Benchmarks.pdf)                                                                             | Legal professionals helped design distinct reasoning tasks. Keep task-specific gradebooks and explicit scope rather than a single undifferentiated legal score.                                                  | The paper identifies objective-answer, English-language, document-length and jurisdiction limitations. Its tasks and performance do not establish UK/Ireland contract-review competence or support deployment by themselves. No dataset is imported.                                    |
| Koreeda and Manning, **ContractNLI** (Findings of EMNLP 2021), [published paper, §2](https://aclanthology.org/2021.findings-emnlp.164.pdf)                                                                                                                                         | Distinguish a proposition's relation to the whole contract from identification of evidence spans. Absence, contradiction, exceptions and surrounding context require separate treatment.                         | Its 607 NDAs and 17 fixed hypotheses form a specific inference task. Evidence extraction and agreement with a hypothesis are not exhaustive legal review. We use the distinction, not its dataset text or an assertion of local-law validity.                                           |
| Magesh et al., **Hallucination-Free? Assessing the Reliability of Leading AI Legal Research Tools** (Journal of Empirical Legal Studies 22, 2025), [published article, §§4–5 and 7](https://onlinelibrary.wiley.com/doi/10.1111/jels.12413)                                        | Separates correctness, groundedness and responsiveness. Independent recoding withheld initial labels; agreement was reported on original labels. Preserve missing responses and disagreements before resolution. | Its historical US legal-research products, tasks and rates are not this workflow. The authors caution that their challenging sample does not estimate an unknown population's natural query distribution. Our stronger two-reviewer-plus-adjudicator protocol is a local design choice. |
| Krippendorff, **Computing Krippendorff's Alpha-Reliability** (2011; literature updated 2013), [author's methodological paper hosted by the University of Pennsylvania](https://www.asc.upenn.edu/sites/default/files/2021-03/Computing%20Krippendorff%27s%20Alpha-Reliability.pdf) | Reliability is computed for a defined variable across common units. Missing observations remain missing; the nominal-data examples distinguish paired observations from unavailable data.                        | A coefficient measures consistency, not correctness or reviewer competence. Tiny or degenerate samples make coefficients uninformative or undefined. E2 can report exact agreement counts without implementing alpha or claiming chance-corrected reliability.                          |

## Freeze before reviewing outputs

Create a versioned collection definition with the complete scheduled case/criterion inventory,
comparison purpose, jurisdiction scope, rubric, reference version, permitted context and expected
reviewer assignments. Bind it to the exact E1 preparation/receipt report and implementation, fixture
manifest and case bytes, source/extraction identities, request binding and exact output identity.
Keep a digest of the full reviewable output artifact; an E1 summary hash cannot recover omitted
explanations. A fabricated engineering output must remain identified as fabricated.

The private review packet must contain the complete assessment, including suggestions, limitations
and confident non-issues, alongside its frozen contract/amendment context. Summary-only reports
cannot establish support for reasoning they omit. Do not replace exact output identity with a
reviewer's corrected output; preserve both as distinct artifacts.

Freeze reference issues, non-issues, acceptable alternatives, supporting and contradicting evidence,
exceptions, amendment precedence and scope limits before outputs are shown. Existing E1 fixture
expectations remain provisional engineering annotations. A qualified reference-review declaration is
additional evidence; it must not rewrite their provenance or claim that E1 was already legally
annotated. Capture who attested to the reference, their scope and the reference digest.

An output may reveal a reference defect. Record a new reference version, reason and affected
inventory; rescore every affected comparator. Never silently update the answer key for one output.
Changing a fixture, output, rubric or reference creates a new binding. Reject foreign/duplicate
ratings and stale versions rather than guessing a match.

## Reviewer declarations and independent work

Require two distinct reviewers to submit original ratings independently for each reviewable unit.
Each declaration records a stable pseudonymous reviewer ID, role, timestamp, relevant jurisdiction
and contract-practice scope, qualification reference, conflicts and prior involvement, plus an
affirmative statement of independent rating. Keep identifying details and the qualification record
private; aggregate reports need only safe IDs and status.

An importer can validate that a declaration exists and covers the assigned scope. It cannot verify
professional registration, competence, independence, identity or truthfulness. Report these as
**reviewer-supplied attestations**, never certified qualifications. Conflicts or scope exceptions
must be visible and dispositioned by the legal lead; a true Boolean is not external verification.

Calibrate on separate development cases. Freeze each original submission before revealing the other
reviewer's labels. A third distinct adjudicator, with the same scope/conflict declarations, resolves
disagreements with an explicit final label and rationale reference. Preserve both originals and the
resolution. Adjudication is neither a third independent first rating nor a replacement for an absent
second reviewer. An unresolved disagreement remains unresolved.

Record whether model identity was hidden, presentation order randomized, the assignment method and
known prior case exposure. Blinding is an attestation unless independently audited. It reduces one
source of bias; it cannot make the ten public E1 cases held out, establish absence from model
training or make a small convenience sample representative. Record a constrained or unblinded run
accurately. Fresh private case families and a predeclared sampling/allocation plan remain later
release requirements; keep all variants of a family together.

## Minimal rubric and honest denominators

Keep criterion-level collection separate from finer issue/proposition measures. Enumerate every
scheduled criterion even if its output failed, was refused, or has no rating. A minimal criterion
row can record conclusion correctness (`correct`, `incorrect`, `unrated`), reasoning support
(`supported`, `contradicted`, `insufficient`, `outside-context`, `unrated`) and a reference-backed
coverage label (`identified`, `partial`, `missed`, `not-applicable`, `unrated`). A correct
conclusion does not imply supported reasoning. For an expected non-issue or justified abstention,
coverage is not applicable and correctness/support still need the rubric's explicit interpretation.

These are proposed collection categories, not thresholds. Do not assign half credit to `partial` or
average the dimensions into a legal score. A smaller executable schema must identify its coarser
unit and omit claims to measures it cannot represent.

| Measure                  | Numerator, denominator and required companion accounting                                                                                                                                                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Collection coverage      | Count rated original reviewer/criterion assignments over all scheduled assignments. Also show missing assignments, unrated rows, non-reviewable outputs and out-of-scope declarations separately.                                                                                                                                                      |
| Original-label agreement | For each dimension, exact equal substantive label pairs over pairs with both independent substantive labels. Show the label cross-tabulation, paired count, excluded unrated/missing pairs and disagreement count. Do not treat two missing values as agreement. Report applicability disagreements separately.                                        |
| Reference issue coverage | Fully identified applicable reference issues over applicable reference issues in the declared reviewable/rated population. Count partial, missed and unrated issues separately; show how many scheduled cases lack reviewable output or usable reference annotations. Criterion coverage is not issue recall when a criterion contains several issues. |
| Unsupported conclusions  | Unsupported asserted conclusions over all asserted conclusions in the declared reviewed output population. Report contradiction, insufficient evidence, omitted exception/amendment and outside-context inference separately. Show abstentions, unreviewed conclusions and unavailable outputs alongside the rate.                                     |
| Proposition support      | Supported material propositions over all inventoried material propositions in the declared reviewed population, with contradicted, insufficient, outside-context and unrated counts. An incomplete proposition inventory makes this measure incomplete. A criterion-level support label alone cannot supply this denominator.                          |
| Adjudication accounting  | Show original disagreements, resolutions and remaining unresolved units. Aggregate final labels only from original agreement or an explicit valid resolution, with that provenance retained. Missing originals cannot become adjudicated agreement.                                                                                                    |
| Review effort            | Record observed active correction time and its completion definition separately from elapsed/model wait time and interruptions. Unknown time is null with a reason. Report count of measured cases and unfinished work. No manual baseline means no time-saving claim.                                                                                 |

Use an explicit null and reason for unavailable measurements or undefined rates. A zero denominator
never yields zero percent or perfect performance. `not-applicable` needs a frozen-reference reason;
it must not remove an inconvenient mistake from the denominator. Output-level `unassessed` is a
model response state, whereas reviewer-level `unrated` is missing human evidence. Failed or invalid
output gets an engineering outcome and missing legal observations, not invented legal labels.

Publish scheduled, attempted, mechanically completed, failed/refused, human-rated and resolved case
counts, separately by jurisdiction where useful. A scheduled case with no output remains in the
end-to-end inventory. Output-quality rates describe only their declared reviewed population; they
cannot conceal failed attempts. If units were sampled, show the selection and inclusion counts; do
not extrapolate a selected subset to the full scheduled population.

## What the resulting status means

Report collection completeness and disagreement resolution as separate facts. **Partial collection**
means at least one required original assignment or declaration is missing or unrated. **Complete
independent collection** means both original submissions account for every required reviewable unit;
it can still contain disagreements. **Adjudication complete** means every such disagreement has an
explicit valid third-person resolution. A full case inventory with failed outputs is complete
accounting, not complete legal review. A collection with no reviewable output must not receive a
vacuous human-review-complete status.

All three statuses concern recorded evidence. Even complete, adjudicated, reviewer-attested records
leave account controls **not verified** and legal acceptance **not assessed**. Reports should say
which observations were collected without converting them into a legal pass. Qualified legal leads
must separately predeclare admission thresholds, stop conditions, sample coverage and uncertainty
for an intended use. This note defines no permitted error count, legal pass rate or time-saving
target. Engineering tests of fabricated records establish collection behavior only; they do not
supply human review or authorize client processing.
