# ADR 0018: Offline assessment acceptance evidence

Status: accepted implementation boundary. Engineering tooling is separate from real-account and
qualified legal-usefulness acceptance.

## Context and decision

The browser assessment workflow now exercises the actual application and worker against owned
protocol fixtures. Those results prove bounded engineering behavior. They do not establish that a
model finds the right issues, that quotations support its reasoning, or that an account meets a
firm's controls. Add the first measured-acceptance tooling without changing production contracts,
authorization, prompts or execution.

Keep this work under `experiments/model-review`, with executable behavioral tests in the existing
repository test command. Do not create a general evaluation service, new package, hosted control
plane or dependency. Reuse the public production manifest, dispatch planner, response decoder and
assessment/evidence validator. The experiment implements file preparation, deterministic probes and
private receipt inspection; it has no inference transport or credential acquisition operation.

The current official OpenAI evaluation guidance recommends task-specific cases and calibrated human
judgment. Its hosted Evals product has a published retirement timeline. Take the methodological
guidance without making that hosted product a prerequisite. The source record and limitations live
in [assessment evaluation research](../research/assessment-evaluation.md).

## Corpus and reproducibility

Author a small, Apache-2.0 synthetic development corpus. Preserve exact fixture bytes, explicit
contract/amendment roles, supplied extraction warnings and distinct England and Wales, Scotland,
Northern Ireland and Republic of Ireland profiles. Invented contractual criteria test supplied
wording only; jurisdiction labels establish no competence in local law. References are provisional
engineering annotations, not lawyer-certified answers. Public development cases are neither private
release cases nor a held-out benchmark.

Bind each prepared operation to fixture and implementation digests, the complete normalized-text
UTF-8 bytes, immutable source identities, criteria/playbook, manifest, context, prompt, schema,
adapter, exact request and processor configuration. Record source and compiled implementation
digests: a Git commit identifier alone cannot identify a dirty tree or stale build. Build before
running the experiment. Preserve Unicode exactly; never normalize a response quotation to make it
match.

Deterministic probes supply explicitly authored positive and negative responses to the production
decoder/validator. They test exact evidence, criterion coverage, response rejection and preserved
source context. A scripted answer that passes these checks is not a model inference. Keeping a
malicious source inside the untrusted envelope is not evidence that a real model resists its
instructions.

## Private observation import

Receipt inspection requires an explicit nonsecret processor descriptor and exact prepared binding.
Reject mismatches before interpreting an imported response. Read bounded private input, validate the
actual protocol envelope and canonical evidence, and write a new report without overwriting an
existing file. No production mutation, provider send or permission grant occurs.

An operator-supplied permission reference is an unverified attestation. It cannot authorize a call
or establish account controls. Imported timing and cost are operator-reported; missing values stay
unknown. Receipt token usage is supplied metadata, not an invoice or retention/residency proof. Even
a mechanically valid imported receipt leaves real-account acceptance unverified and legal quality
unevaluated. Reports carry safe identities, hashes, outcomes and bounded measurements; source text,
raw responses, credentials and detailed reasoning remain outside reports and logs.

## Qualified review and release gates

Freeze a task-specific rubric and independently reviewed references before release evaluation. Keep
fresh private cases out of prompt development. Use appropriately qualified local reviewers, blinded
comparison with the existing method, per-criterion issue coverage, unsupported conclusions,
proposition support and total correction time. Retain disagreement and adjudication rather than
silently averaging it away. No automatic string score or matching quotation certifies a legal
conclusion. Legal-quality admission thresholds require the qualified reviewers' decision.

This change delivers E's tooling and development fixtures only. Actual processor/account acceptance
requires an explicitly approved account, synthetic inputs, a defined spend limit and reviewed
processing controls. Qualified UK/Ireland usefulness evaluation remains a separate pending gate. No
provider credential, live call, client document, deployment or production access belongs in CI.

## Verification and consequences

Run full repository checks and deterministic experiment tests. Test fixture corruption, altered
bindings, foreign or ambiguous evidence, malformed receipts, missing measurements and output
non-overwrite. Keep generated reports outside Git and distinguish expected negative rejection from
an unexpected harness failure. Existing integration and browser CI continues to protect the shipped
workflow; this experiment does not substitute for those boundaries or alter their implementation.
