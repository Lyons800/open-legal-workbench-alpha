# Private review collection

E2 collects independent review records and descriptive scorecards for the
[offline assessment experiment](README.md). It runs locally on bounded private files, with no
provider send, model credential, database or browser requirement. The package command builds the
repository's server imports first. This is collection tooling, not evidence that any lawyer has
participated or that a product has passed legal acceptance.

[ADR 0019](../../docs/decisions/0019-qualified-review-collection.md) records the architecture; the
[methodology note](../../docs/research/review-scorecards.md) records the research and limitations.
Public v1 plans use the ten owned E1 development fixtures. [E3 private cases](private-cases.md) add
explicit v2 plans and private inventory bindings; authenticated platform collection and actual
private evaluation remain separate work.

[DOCX-backed private cases](docx-cases.md) additionally preserve original/extraction identities and
record mechanical reruns before plan/packet preparation. Historical scoring validates frozen records
and leaves human extraction fidelity unassessed.

## Artifact sequence

Keep every input and output outside Git or under ignored `.artifacts/`. The immediate parent must be
an existing owner-private directory, without group/other permissions or symlink components. Every
command writes a new `0600` file and refuses overwrite. Console output contains status and artifact
identity; errors omit underlying payloads and private paths. Input and output JSON is bounded to 1
MiB, so a large collection may require smaller separately declared comparisons.

Create the directory explicitly, for example `mkdir -m 700 .artifacts/qualified-review` after
creating the ignored `.artifacts` parent if needed. Do not change another person's directory
permissions or overwrite an earlier artifact.

| Command              | Input and resulting artifact                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `seal`               | Freeze the raw plan, references, rubric, roster and complete schedule before adding outputs                          |
| `packet`             | Validate supplied E1 observations and freeze complete private review material; missing/failed entries stay scheduled |
| `sheet`              | Produce one assigned reviewer's editable sheet, with explicit processor metadata withheld                            |
| `collect`            | Preserve original sheets and optional adjudications in a new collection                                              |
| `adjudication-sheet` | Prepare disagreements for the assigned third person, bound to both original rating hashes                            |
| `score`              | Export descriptive aggregates and digests, with the scoring version and current E2 source fingerprints               |

The coordinator plan and packet contain private identities, model bindings and review material. Give
a reviewer their individual sheet rather than the coordinator packet or the other reviewer's
submission. Text or prior exposure can still identify the model; this is explicit metadata masking,
not proven blinding. References and rubric versions must be settled before output exposure. Hashes
provide canonical-content consistency, not signatures or proof of independent chronology.

## Define the plan

The raw plan contains `schemaVersion: 1`, an opaque `evaluationId`, `objective`, `rubric`,
`reviewers`, `references` and `schedule`. Unknown fields are rejected. The executable
[schema](review-schema.mjs) and
[behavioral examples](../../scripts/model-review-scorecards.test.mjs) define the exact shapes; all
reviewer records in those examples are fabricated.

- `rubric` has a `version` and explicit definitions for `issueCoverage`, `unsupportedConclusions`,
  `propositionSupport`, `correctionTime` and `completionDefinition`. These are instructions, not
  automatic admission thresholds.
- Each reviewer has an opaque `id`, private `name` and `qualifications`, declared `jurisdictions`,
  `qualifiedForContractReview`, and `conflicts: {declared, details}`. Assigned reviewers and
  adjudicators must declare the contract-review scope, cover the case jurisdiction and declare no
  conflict. The tool cannot verify any declaration or professional registration.
- Each reference has `caseId`, an E1 `fixtureId`, `version`, private `author`,
  `reviewAttestations: [{reviewerId, approved, notes}]` and `issues`. Fewer than two eligible
  approval attestations leave reference review pending. Existing fixture annotations remain
  provisional; this does not rewrite their provenance.
- A reference issue has an `id`, `criterionId`, `applicability`, declared `materiality`,
  `description`, exact `evidence`, `exceptions` and `acceptableInterpretations`. Record amendment
  precedence and scope limitations explicitly. Evidence uses `sourceId` plus half-open UTF-8
  `startByte`, `endByte` and the exact `quote`; no normalization or fuzzy matching is performed.
- Every schedule row has an `id`, `caseId`, opaque `comparatorId`, exactly two distinct
  `reviewerIds` and a distinct `adjudicatorId`. The complete schedule is the denominator for
  end-to-end population reporting, including missing observations.

Optionally supply a private profile-map JSON object mapping every reference `caseId` to its
single-profile E1 catalog path. Omitting it uses the synthetic `example.invalid` profile, without
sending anything. Supply the same map at packet preparation. Distinct case identities may use
distinct profiles; group their scheduled comparisons deliberately.

```sh
pnpm assessment:review seal --plan /private/plan-input.json \
  --profiles /private/profile-map.json --out /private/plan-sealed.json
```

At seal/packet preparation, the current E1 fixture/request/implementation bindings must match. After
a packet is frozen, historical collection and scoring validate its sealed internal identities
without requiring the current source/build fingerprint to equal the historical one. The installed
repository runtime and built imports are still required.

## Prepare observations and individual sheets

The observations manifest is `{ "entries": [...] }`. Each entry supplies `scheduleId`, an
`observationFile` path or null, and `propositions: [{id, criterionId, text}]`. The observation uses
the strict E1 receipt-import shape. No entry, or a null observation, remains missing; validation of
a supplied receipt derives completion or failure. The operator does not declare a successful result
by setting a status field.

Copy proposition text exactly from the matching criterion's explanation, limitations or suggestion.
Freeze this inventory before either reviewer grades it. The inventory remains operator-supplied; the
tool cannot establish that it lists every material proposition.

```sh
pnpm assessment:review packet --plan /private/plan-sealed.json \
  --profiles /private/profile-map.json --observations /private/observations.json \
  --out /private/review-packet.json
pnpm assessment:review sheet --packet /private/review-packet.json \
  --reviewer reviewer-a --out /private/reviewer-a.json
pnpm assessment:review sheet --packet /private/review-packet.json \
  --reviewer reviewer-b --out /private/reviewer-b.json
```

Each sheet retains complete frozen source/playbook context, assessment explanations, limitations,
suggestions, exact spans, warnings, references and rubric. Edit only its `review` records. Changing
the frozen material, output identity or assignment invalidates the submission.

A review may be `unrated`, `incomplete` or `rated`. A rated record requires explicit independent
work, no prior involvement, whole-output review, reference acceptance and proposition-inventory
completeness attestations, plus all required substantive labels and count fields. These checks
establish that a declaration was supplied, not that it is true. Omitted scheduled cases and partial
review records remain visible rather than being filled with zero scores.

## Collect originals and adjudicate

Create a private ratings manifest
`{ "files": ["/private/reviewer-a.json", "/private/reviewer-b.json"] }`. A partial manifest is
allowed; it remains a partial collection. Duplicate, foreign or stale submissions are rejected.

```sh
pnpm assessment:review collect --packet /private/review-packet.json \
  --ratings /private/ratings.json --out /private/originals.json
pnpm assessment:review adjudication-sheet --collection /private/originals.json \
  --out /private/adjudication.json
```

The adjudicator fills only actual disagreements between two independently rated originals. Each
resolution names its dimension/unit, final label or count, reason and optional exact evidence.
Explicit independent-work and no-prior-involvement declarations are required. Bindings retain both
original rating hashes; an adjudicator cannot replace a missing reviewer or rewrite an original.
Unresolved units may remain unresolved.

Put the completed adjudication artifact in a separate `{ "files": [...] }` manifest, then create
another collection. Retain earlier artifacts and originals.

```sh
pnpm assessment:review collect --packet /private/review-packet.json \
  --ratings /private/ratings.json --adjudications /private/adjudications.json \
  --out /private/resolved-collection.json
pnpm assessment:review score --collection /private/resolved-collection.json \
  --out /private/scorecard.json
```

## Read the scorecard

The CLI export wraps `scorecard` with the current E2 `tooling` fingerprints. It hashes operator IDs
and excludes names, qualifications, notes, source text, reasoning and raw responses. Review the
export before sharing it; this local command performs no publication or permission grant.

Population reporting separates scheduled, attempted, completed, failed, missing, paired, complete
independent and finally resolved records. Original agreement is reported before adjudication,
separately by dimension, with substantive-pair denominators, missing/unrated pairs and cross-tabs.
Missing values do not count as agreement. Final metrics require the complete pair, reviewed
reference attestations and either original agreement or a valid resolution.

Reference issue coverage uses inventoried applicable reference issues. Criterion-conclusion support
uses one unit per non-unassessed model criterion; it is not a complete independent correctness
assessment or an inventory of every assertion. Model abstentions remain visible and do not enter
that asserted-criterion denominator. Proposition support is conditional on the frozen operator
inventory and the reviewers' completeness declarations. Partial labels receive no invented
fractional credit. Counts and missingness accompany every population; zero denominators yield null.

Correction time is human-reported, with `reported`, `not-measured` and `not-applicable` states,
explicit null/reason for unknowns, finished/unfinished work and residual-error accounting. Provider
latency/cost and supplied usage retain E1's separate unverified provenance. No baseline means no
time-saving claim; timing is not a legal-quality score.

Even a complete, resolved collection retains qualification **self-attested, not verified**, account
**not verified**, and legal/qualified acceptance **not assessed**. Actual private release cases,
actual qualified reviewers, controlled processor acceptance, authenticated collection and a legal
lead's predeclared admission decision remain separate gates.

## Exact web fidelity admission

The optional `packet --admissions PRIVATE_MAP_JSON` path creates packet schema version 3. The map
contains `caseId: "/absolute/private/admission.json"` entries for every DOCX case in the sealed
plan. Each decision must explicitly admit that exact case version for its declared evaluation use; a
missing, deferred, rejected or stale admission fails. Normalized-text cases cannot acquire DOCX
admission by supplying a similarly named case. Existing packet v1/v2 paths retain their meanings.

Follow the [web admission guide](web-admission.md) to create the artifacts. Reviewer material
carries the complete admission, exports and scoped observations. Scorecards carry digest/count
summaries without private source text, identities, rationale or paths. Admission does not alter the
metric population, establish legal quality or grant processor permission. Historical collection
validates the frozen case/admission; it does not reread originals, query live access or fetch later
reviews.
