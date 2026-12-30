# ADR 0064: Measure exact passage retrieval before adding retrieved questions

Date: 3 November 2026. Status: **implemented bounded offline evaluation; retrieved-question runtime
contract remains proposed**.

## Context

[The matter-intelligence plan](../plans/matter-intelligence.md) proposes answering an independent
question over a bounded, explicitly chosen matter corpus. ADR 0061 currently sends complete
explicitly selected extractions, and ADR 0062 currently provides authorized lexical search. Neither
boundary silently becomes a retrieved question or conversational memory. Existing eight-passage
[search semantics measurements](../../experiments/source-search/README.md) have no evaluation
partition and cannot establish retrieval usefulness for questions.

## Decision

Add an offline, owned synthetic passage-evaluation harness under `experiments/matter-retrieval`. Use
the actual product PostgreSQL repository, source authority checks, projection rebuild and passage
planner. Publish separate development and frozen public evaluation partitions with exact UTF-8
relevance targets. Disclose that public author-known evaluation fixtures are not blind, independent
or representative legal acceptance.

Measure first-page recall at twenty hits separately from context recall at four whole passages and
8,192 UTF-8 bytes. Preserve the current UUID/byte ordering explicitly; do not describe it as
relevance ranking. Use one deterministic prefix selection policy with no target-aware trimming or
skipping. Report misses and unanswerable-case matching diagnostics. Hash exact inputs, partitions,
profile, executed code, engine settings and deterministic result separately from local timing
observations. No quality threshold is chosen by observing these same evaluation results.

No production module, wire schema, database migration, runtime feature flag, provider call or model
transport is introduced. The experiment's context policy is not used by the Assistant. Existing
processing limits and source-union restrictions remain in force.

## Proposed subsequent runtime contract

Before implementing retrieved questions, accept a separate additive contract that distinguishes:

- **Scope snapshot:** exact selected document/extraction identities and digests; corpus-selection
  limits, readiness, omissions and current source authority. A scope is not an assertion that every
  byte was read or every relevant passage retrieved.
- **Retrieval execution:** exact query, profile/planner version, hit/context/byte/work/time budgets,
  ordered candidates, selected ranges/digests, named insufficient/stale/unsupported outcomes and
  processing policy version. Query expansion must have its own bound and recorded inputs.
- **Model context:** immutable exact passages actually supplied, byte-preserving source resolution,
  processor/prompt versions and complete contributed-source dependencies, including uncited inputs.
  Preserve authority through dispatch, disclosure, receipt replay and explicit human note saves.

These are required concepts, not implemented field names or new serialized schemas. Decide whether
selection-only scope membership contributes a disclosure dependency separately from material
actually supplied; do not invent an unrestricted corpus or relax inherited source restrictions.
Coverage and partial results need explicit UI wording. A search miss must never become a claim that
a clause is absent. Keep credentials in the existing separate worker and reuse its durable
accounting, fencing, cancellation and unknown-outcome handling when that later contract is accepted.

## Alternatives and consequences

A new embedding service or retrieval framework could be compared later, but would add processing,
rights, storage and operational decisions before establishing a baseline. Reimplementing SQL in a
temporary table would measure a lookalike rather than the owned adapter. Full legal/model-quality
acceptance remains separate: correct spans alone cannot prove a material answer claim is supported.

The small corpus deliberately reveals lexical and context limitations; it is not a ranking contest.
Do not tune against the public evaluation partition and continue claiming it is untouched. Version
new cases and disclose observed/tuned partitions. Independent lawyer-authored questions and private
source judgments are future acceptance work.

## Verification

Require exact-range/digest validation, repeated-occurrence and overlap counting, Unicode boundary
rejection, denied/foreign-hit refusal, no-target denominators, deterministic identities and whole
passage budgets. Run the actual constrained-role baseline only in the owned disposable PostgreSQL
controller, verify deterministic results across fresh clusters, and preserve source-authority
coverage. The existing `Workbench` CI job runs the actual SQL baseline sequentially after
integration tests and retains its synthetic report; scoring-only unit tests cannot substitute for
that run. Report mechanical recall, environment and misses without model/legal-quality or production
performance claims. Existing browser and Assistant behavior are unchanged by this experiment.
