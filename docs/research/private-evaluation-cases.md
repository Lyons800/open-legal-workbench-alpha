# Private evaluation cases and provenance

Research checked **27 October 2026**. This note informs E3's offline private-case ingestion under
[ADR 0020](../decisions/0020-private-evaluation-cases.md), extending the
[assessment evaluation](assessment-evaluation.md) and [qualified-review](review-scorecards.md)
protocols. It records an engineering method, not a legal standard, permission to acquire client
material, a completed private evaluation or verified holdout status. No external dataset, client
document or provider response was acquired for this research.

## Primary sources and their limits

The following primary publications were opened on 27 October 2026. The implementation choices below
are our application of their findings; the sources do not prescribe this schema or certify this
application.

| Source                                                                                                                                                                           | Relevant evidence                                                                                                                                                                  | Limit of inference                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gebru et al., **Datasheets for Datasets** (CACM 2021), [author manuscript, §§3.2–3.6](https://arxiv.org/html/1803.09010v8)                                                       | Document composition, relationships and splits, acquisition, preprocessing, confidentiality and intended uses. Explicit unknowns are preferable to silently incomplete provenance. | A datasheet records supplied information. It does not grant rights, establish representative sampling or verify an operator's assertions.                |
| NIST, **AI 600-1: Generative Artificial Intelligence Profile** (July 2024), [publication, MAP 2.1, MEASURE 2.5 and 2.11](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf) | Document origin/content lineage and evaluation-data provenance, avoid extrapolating from narrow assessments, and disclose possible training/test contamination.                    | This voluntary cross-sector guidance is not UK/Ireland legal acceptance or a finding that a particular dataset or application meets its recommendations. |
| Samuel, Zhou and Zou, **Towards Data Contamination Detection for Modern Large Language Models** (COLING 2025), [published paper](https://aclanthology.org/2025.coling-main.338/) | The studied detection methods have important assumptions, practical limitations and inconsistent results.                                                                          | A local exact-match check cannot establish absence from unavailable model-training data or exclude every form of contamination.                          |
| Sun et al., **The Emperor's New Clothes in Benchmarking?** (ICML 2025), [published paper](https://proceedings.mlr.press/v267/sun25t.html)                                        | Their controlled study found tradeoffs between benchmark fidelity and resistance to contamination when modifying benchmark items.                                                  | Rewording a public fixture does not justify declaring it fresh or held out. Its experiments do not establish contamination in this repository's cases.   |

## Preserve the supplied material and its declarations

Import a bounded, versioned private case containing operator-supplied normalized text, source roles,
extraction warnings, jurisdiction, criteria and optional playbook. Preserve exact Unicode sequences
and half-open UTF-8 evidence offsets. Keep source preparation explicit: the operator supplied the
text with a provenance record; this tool did not extract it from a verified original binary. There
is no original-document hash verification or original/extraction equivalence claim.

Require declared origin (`owned-synthetic` or `permissioned-private`), a private authority
reference, preparer and affirmative offline-use attestation. These records retain the operator's
provenance and intended scope. They remain unverified declarations: parsing them cannot establish
ownership, consent, privilege handling or legal permission. Existing public-fixture authorship and
Apache-2.0 declarations must never be applied to private material. Repository licensing does not
replace a private case's own rights record.

Seal the private case separately from the reviewer's reference issues. An imported source is not an
answer key. Qualified reference review, complete reasoning review and any admission decision retain
their existing separate gates.

## Separate purpose from verified holdout status

Record each case's declared `familyId`, `role` (`development` or `release-evaluation`),
`priorExposure` (`not-exposed-attested`, `known-exposure` or `unknown`) and private exposure notes.
Exposure concerns known use in prompt, implementation or evaluation development; it is distinct from
unknowable model-training exposure. A release-evaluation role requires `not-exposed-attested`; known
or unknown exposure remains valid for development and cannot be silently promoted to release.

Within the complete supplied private case map, reject a declared family crossing development and
release roles, and reject any nonempty exact source text repeated across those roles. This catches a
reused contract even when its amendment differs. Also reject the same sealed case assigned to
different case identities. Include the whole supplied inventory in its binding so adding or removing
another declared case changes the comparison identity. An operator must keep related variants
together; changing a family label or rephrasing a source does not make it independent.

These checks establish consistency within the supplied map only. They do not detect omitted
relatives, semantic near-duplicates, earlier private inventories, undisclosed development use or
training-data membership. An absence-of-exposure declaration is self-attested. Private storage and a
passing import therefore do not certify a held-out benchmark, representative sampling or
uncontaminated testing. The operator must govern access and evaluation reuse outside this offline
tool.

## Bind observations without extending authority

Bind case content, classification/provenance declarations, complete case-map inventory, exact
sources, criteria/playbook, warnings, production request and implementation identities into the
prepared operation and private review reference. Any change creates another identity. Reject stale
or foreign observations and ratings rather than guessing a match or retargeting evidence.

Use an explicit private receipt attestation scope bound to that preparation. A public-fixture-only
attestation cannot describe a private case. Importing a receipt remains offline inspection; neither
the attestation nor the importer authorizes processing, authenticates its origin or verifies account
controls. Content hashes establish consistency, not signatures or chronology.

Keep source text, source-preparation references, names, rights references and family identifiers in
private artifacts. Exported scorecards should carry bounded population counts, fixed declaration
statuses and digests, with legal acceptance and real-account controls still pending. Descriptive
results concern the declared reviewed population; they do not prove general performance beyond it.

## Operational boundary

E3 accepts normalized-text case files, not arbitrary binary documents, a connector export, a search
index or an authenticated collection service. Continue bounded private-path handling, new `0600`
artifacts, non-overwrite and payload-free errors. Tests use fabricated private cases; no real case
content belongs in Git or CI. Actual private-case acquisition, reviewer participation, account
acceptance and legal release approval remain separate work.
