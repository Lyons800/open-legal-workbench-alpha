# Measured assessment acceptance

Research checked **27 October 2026**. This is the protocol recommendation for E1 evaluation tooling
in [the assisted-review plan](../plans/assisted-review.md), under
[ADR 0016](../decisions/0016-validated-assessments.md). It does not record a real-processor run,
qualified legal acceptance, or permission to process client material. No benchmark corpus, provider
response or dataset text was acquired for this note.

The implemented validator establishes source identity, exact quotations and publication boundaries.
It cannot establish that a quotation supports the assessment, that the review found the relevant
issues, or that a lawyer completes the work faster. Measure those separately. The current operation
supplies the complete frozen contract/amendment context; segment addressing is not retrieval.

## Primary sources and their limits

All links below were opened on 27 October 2026. Papers establish their reported experiments, not the
performance of this application or present-day versions of the products they tested. The rights
notes identify acquisition questions; they do not authorize dataset import or extend this
repository's Apache licence to third-party material.

| Source                                                                                                                                                                                                                                                                      | What informs this protocol                                                                                                                                                                           | Rights and applicability limits                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guha et al., **LegalBench** (NeurIPS 2023): [paper](https://papers.nips.cc/paper/2023/file/89e44582fd28ddfea1ea4dcb0ebbf4b0-Paper-Datasets_and_Benchmarks.pdf), [official task and licence guidance](https://hazyresearch.stanford.edu/legalbench/tasks/)                   | Legal professionals helped construct 162 tasks across six reasoning categories. Use a task taxonomy and an explicit gradebook instead of one undifferentiated legal score.                           | The official task pages specify different licences. There is no blanket corpus permission. Public examples and results are not evidence of UK/Ireland workflow competence or uncontaminated model testing.                                                                            |
| Koreeda and Manning, **ContractNLI** (Findings of EMNLP 2021): [paper](https://aclanthology.org/2021.findings-emnlp.164.pdf), [official specification and terms](https://stanfordnlp.github.io/contract-nli/)                                                               | Separates document-level entailment, contradiction and absence from evidence identification; exceptions and surrounding context matter.                                                              | The project advertises CC BY 4.0 and publishes additional terms. Its 607 NDAs and 17 fixed hypotheses are a narrow task, not an exhaustive contract review or local-law validation. This note adopts task ideas, not its text or labels.                                              |
| Hendrycks et al., **CUAD** (NeurIPS 2021): [paper](https://arxiv.org/pdf/2103.06268), [maintainer description](https://www.atticusprojectai.org/cuad/), [licences](https://www.atticusprojectai.org/legal/)                                                                 | Expert-supervised clause annotation and repeated checking illustrate that annotation design and reviewer training are substantive work. Clause extraction is a different target from legal advice.   | The maintainer lists CUAD under CC BY 4.0 and its labeling handbook under CC0, with linked disclaimer/privacy terms. Those labels do not establish all underlying source rights. Its 41 clause types are not a complete UK/Ireland playbook.                                          |
| Magesh et al., **Hallucination-Free? Assessing the Reliability of Leading AI Legal Research Tools** (Journal of Empirical Legal Studies, 2025): [published primary article](https://onlinelibrary.wiley.com/doi/10.1111/jels.12413)                                         | Distinguishes factual correctness from whether cited sources support the proposition, including jurisdictional applicability. A genuine citation can still mislead.                                  | Use the published article's methodology; do not transfer its historical US research-tool rates to this contract workflow. Open-access reading does not settle rights to underlying queries, source documents or tool outputs; no such material is imported here.                      |
| Solicitors Regulation Authority, **Effective supervision**, updated 12 June 2026: [official guidance](https://www.sra.org.uk/solicitors/guidance/effective-supervision-guidance/)                                                                                           | The AI section requires appropriate human review, scrutiny and professional judgement, with an authorised individual retaining responsibility.                                                       | Guidance for the people and firms the SRA regulates; it does not supply Scotland, Northern Ireland or Republic of Ireland acceptance. No redistribution licence was established for this note; link to the guidance rather than package its text.                                     |
| Law Society of Ireland, **Guidelines for the Use of Generative Artificial Intelligence by the Legal Profession in Ireland**, December 2025: [official guidance PDF](https://www.lawsociety.ie/globalassets/documents/cybersecurity/2025-12-generative-ai-guidelines-v4.pdf) | Professional responsibility, competence and confidentiality remain central. The guidance explicitly lists document review, legal gap analysis and defined-term cross-checks as unsuitable LLM tasks. | It excludes assessment/approval of specialist Legal AI tools from its scope. It is a material caution, not approval of this workflow. Republic of Ireland-qualified reviewers must assess the intended use before any practice claim. No redistribution licence was established here. |
| OpenAI, **Evaluation best practices**: [official methodology](https://developers.openai.com/api/docs/guides/evaluation-best-practices)                                                                                                                                      | Task-specific objectives, explicit metrics, expert human feedback and calibrated graders support a fixed scorecard and repeatable comparisons.                                                       | Generic vendor guidance is not a legal rubric; example numerical thresholds do not apply here. Use safe local records rather than its generic logging suggestion for confidential material. No dependency on the hosted evaluation product is required.                               |
| OpenAI, **Deprecations**, Evals platform entry: [official lifecycle notice](https://developers.openai.com/api/docs/deprecations)                                                                                                                                            | Evaluation records, rubrics and execution must remain owned and exportable.                                                                                                                          | At this access date, existing hosted evals become read-only on 31 October 2026 and the Evals dashboard/API are scheduled to shut down on 30 November 2026. Do not introduce that platform as a required component. Recheck dates before an adoption decision.                         |

## Freeze the experiment before scoring

The remaining protocol is a repository-specific proposal inferred from those sources and the
accepted architecture, not a published legal standard.

Give each evaluation a versioned objective, case-set hash, rubric version, scorer version, declared
comparison and intended use. Record application commit, extraction/segment/prompt/schema/adapter
versions, requested and returned model identifiers, processor configuration digest without secrets,
case/input/criterion hashes and repetition policy. Record exact output identity separately from the
manual corrected result. A changed prompt, source, model or rubric creates a new comparison.

For each owned synthetic case, freeze contract/amendment roles, jurisdiction and relevant date,
criteria, playbook, source provenance, expected issues/non-issues, limitations, acceptable evidence
and known distractors. Developer-authored expected answers remain **engineering expectations** until
qualified review records them as reference annotations. Do not disguise synthetic business rules as
verified statements of local law.

E1's proposed ten public synthetic cases and nineteen literal criteria are a development corpus.
Their four jurisdiction labels exercise plumbing; they do not constitute a held-out set or qualified
jurisdictional acceptance. No live human review is claimed by constructing these cases.

Use three distinct sets:

1. **Public development:** owned synthetic inputs, example ratings and deliberately faulty outputs
   for parser, scoring and workflow regression. Developers may inspect and tune against these.
2. **Permissioned public benchmarks, later:** optional separately licensed experiments, with exact
   task/version/rights and jurisdiction recorded. Import is outside E1. Benchmark scores remain
   task-specific context.
3. **Private release:** fresh independently authored, qualified-reviewer annotated cases unavailable
   to prompt authors, tuning, examples and routine CI. Keep text and reference answers outside Git
   and public logs. Publish only approved aggregate evidence. If a case informs development after a
   failure, retire it from the held-out set and replace it before the next release decision.

Split whole case families together: a base contract, amendment, paraphrase and close variant must
not straddle development and held-out sets. Track authorship date, exposure, derivation and any
provider submission. Public availability, synthetic authorship, or a vendor's stated training cutoff
alone cannot prove absence from training. Report contamination status as unknown where it cannot be
established; a private holdout limits our own leakage without proving provider internals.

Stratify England and Wales, Scotland, Northern Ireland and the Republic of Ireland separately.
Include amendments reversing the apparent answer, exceptions, absent clauses, conflicting text,
repeated quotations, Unicode boundaries, extraction warnings, irrelevant neighboring-jurisdiction
references and malicious document instructions. The current closed-context task should acknowledge
when an answer requires external law or missing material. Superseded-law and effective-date cases
must use supplied, reviewer-approved context; this adapter performs no legal research.

## Qualified annotation and adjudication

Before the held-out run, appoint a legal lead with relevant jurisdiction and contract-practice
competence, and record reviewer qualifications, scope and conflicts privately. Have two qualified
reviewers independently annotate reference cases and score each release output; use a third
qualified adjudicator for disagreements. Calibrate on separate development cases first. Preserve
each original rating, reasons, evidence and final adjudication; do not overwrite disagreement.
Report agreement counts and unresolved cases as well as adjudicated results.

Freeze the reference propositions, their supporting/contradicting spans, necessary exceptions,
amendment precedence and permitted alternative interpretations before showing reviewers model
outputs. If an output exposes a genuine reference defect, record the amendment and re-score every
affected comparator under the new reference version; do not silently improve one model's key.

Blind output identity and randomize presentation order where practicable. Case authors should not be
the sole judges of their own reference answers. Engineers can judge protocol correctness; an
unreviewed automated or model-generated grade cannot supply the qualified legal sign-off. A future
model grader needs separate disclosure authorization and calibration against held-out human labels.

## Fixed rubric and denominators

Review the entire assessment, including limitations, suggestions and confident non-issue outcomes.
Reference annotations may permit several supported answers. Do not require wording equality or
reward a matching conclusion with contradictory reasoning. Keep dimensions separate:

| Measure                 | Definition and required reporting                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue coverage          | Number of applicable reference issues correctly identified and explained, divided by applicable reference issues. Retain each miss and partial identification; report critical/material categories set by the legal lead separately. Also report false-positive issues and incorrect confident non-issues.                                                                         |
| Unsupported conclusions | Count asserted issue/non-issue conclusions whose explanation lacks sufficient support in the allowed complete context, divided by all asserted conclusions. Label contradicted, missing evidence, omitted exception/amendment and outside-scope legal inference separately. An abstention is not an asserted conclusion; publish abstention/unassessed counts alongside this rate. |
| Proposition support     | Review each material proposition against its cited text plus relevant qualifications. Label supported, contradicted, insufficient, or outside permitted context; preserve unrated separately. Report supported propositions over all material propositions, plus label counts. Exact quotation validity is a separate machine check.                                               |
| Correction time         | Active lawyer minutes spent reading, verifying evidence, correcting, adding missed issues and reaching the predeclared finished work product. Record total elapsed time, model wait time, interruptions, unfinished tasks and final residual errors separately. Promotion clicks or inference latency do not measure completed review.                                             |
| Usage and cost          | Record supplied token categories, observed request counts, latency and accounting status. Separate confirmed charge, price-table estimate, reservation and unknown amount; attach currency, price source/date and assumptions. Missing usage or an uncertain submission never becomes zero. Include reviewer effort separately from provider cost.                                 |

`Missing`, `unrated`, `not applicable`, `unassessed`, `failed invocation` and a genuine measured
zero are different states. Uncollected human time, latency or cost is **not measured**, with a null
value and reason. A denominator of zero yields an undefined rate, not a perfect score. Show
scheduled, attempted, completed, failed and legally rated case counts for every comparison,
including all refusals and invalid responses. Do not drop failures from the experiment or invent
legal ratings for outputs that never existed. Report output-quality rates on their declared rated
population and end-to-end completion/coverage on the entire scheduled population, with missingness
visible.

For correction-time comparisons, use the same scope, source information, completion definition and
qualified final-output assessment for assisted and current manual methods. Counterbalance order and
use matched independent case variants or separate reviewers to reduce learning from seeing an answer
twice. Predeclare the allocation and repetition policy. Keep per-case data and report counts,
distributions and uncertainty; small synthetic samples cannot establish population performance.

## E1 engineering gates and later acceptance

E1 provides preparation, deterministic fixture probes and private receipt inspection without model
credentials, live submissions or a hosted control plane. Its deterministic smoke gates require exact
fixture/implementation/request identity, complete criterion accounting, strict response/evidence
validation, explicit unknown measurements and safe new-file reporting. This does not implement
qualified rating collection or score legal conclusions.

The later qualified-review tooling should additionally require:

- exact manifest/input/rubric/output identity and reproducible reports for fixed synthetic records;
- complete case/criterion accounting, explicit unknowns and correct handling of zero denominators;
- rejection of duplicate/foreign ratings, mismatched versions and malformed measurements;
- visible unresolved reviewer disagreements, absent qualified sign-off and missing accounting;
- preservation of the existing authorization, evidence, recovery and promotion regressions, with
  zero observed boundary violations in the exercised suite.

Passing these gates establishes the tooling's measured behavior only. Finite boundary tests are not
proof that no boundary defect exists. Scripted outputs and test providers cannot establish model
quality. Keep the real-account gate and qualified legal-usefulness gate explicitly **not assessed**
until their own evidence exists.

An imported operator permission reference is an unverified declaration, never account verification
or an authorization grant. E1 reports must retain account **not verified**, legal quality **not
evaluated** and human boundary review **pending**; an offline production-planner/decoder/evidence
validator exercise does not discharge those gates.

Before any later live run, the operator/account gate needs explicit authorization, synthetic inputs,
confirmed processing controls and a declared spend limit under the existing plan. Before a legal
release comparison, the qualified legal lead must fix legal-quality thresholds and stop conditions,
sample coverage and acceptable uncertainty without seeing the held-out results. No legal pass rate,
permitted material-error count or time-saving target is invented here. A report with missing
required evidence is incomplete; it cannot declare acceptance. Retain the decision, reviewer scope,
limitations and approved use alongside any eventual claim.
