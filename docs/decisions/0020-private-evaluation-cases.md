# ADR 0020: Offline private evaluation case ingestion and binding

Status: accepted implementation boundary; provenance, development exposure and offline-use records
are operator attestations. Qualified legal acceptance and account controls remain separate.

## Context and decision

E1 binds preparations and imported receipts to owned public synthetic fixtures. E2 freezes private
review material, preserves independent ratings and exports descriptive scorecards. Public fixtures
cannot become fresh release cases through a private copy or a changed label. Extend the existing
experiment to accept separately declared private cases without changing production APIs, browser,
persistence, prompts, model transport or processing authority.

Keep the implementation under `experiments/model-review`, with strict cohesive modules and the
existing script-test runner. Add no package, dependency, hosted service or credential acquisition.
The [private-case research](../research/private-evaluation-cases.md) records the primary sources and
the limits of the protocol.

## Explicit private case boundary

Accept bounded normalized-text input with explicit contract/amendment roles, source warnings,
jurisdiction, criteria and optional playbook. Seal a versioned private case artifact. Do not create
public-fixture probe expectations, synthetic authorship, Apache-2.0 rights declarations or invented
original-document provenance for imported material.

The explicit `private-review-case-input` includes an identity and version, title, jurisdiction,
source material and criteria. Its provenance declares `kind` (`owned-synthetic` or
`permissioned-private`), `authorityReference`, `preparedBy` and `offlineUseAttested: true`. These
records preserve supplied provenance but do not verify rights, identity, permission or preparation
quality. Source representation is operator-supplied normalized UTF-8 text. This importer performs no
binary extraction, original-byte verification or proof that normalized text faithfully represents
another document.

The sealed `private-review-case` preserves the original input's byte digest and length alongside its
validated input, explicit import semantics and canonical-content seal. Original input bytes mean the
supplied case JSON file, not an underlying contract binary.

Preserve exact Unicode and source text. Evidence retains the platform's half-open UTF-8 byte
offsets; never normalize or fuzzy-match an imported quotation to make it valid. Keep reference
annotations separate from imported case contents and retain the E2 qualification/review gates.

## Declared purpose and the complete private case map

Each case declares a classification with `familyId`, `role` (`development` or `release-evaluation`),
`priorExposure` (`not-exposed-attested`, `known-exposure` or `unknown`) and private `exposureNotes`.
Release evaluation requires `not-exposed-attested`; development cases may record any of the three
states. This is a consistency gate on operator declarations, not certified holdout separation or
evidence of absence from model training.

Private review preparation uses a complete map of its private reference cases. Bind the supplied
inventory and reject duplicate or foreign assignments, the same sealed artifact assigned to
different case identities, one declared family crossing development and release roles, and any
nonempty exact source text repeated across those roles, even if other sources differ. Scope these
checks to that supplied map. They cannot establish that no related case, near-duplicate or earlier
exposure exists elsewhere. No automatic promotion of a development case is implied by changing a
field.

## Reproducible preparation and private receipt scope

Reuse the production manifest, planner, response decoder and evidence validator. Bind the sealed
private case, its declarations and inventory, exact source bytes/warnings, criteria/playbook,
processor configuration, request, schema/prompt/adapter and implementation fingerprints. Keep
private offline identities distinct from persisted application records and public synthetic fixture
identities. A Git commit alone cannot identify a dirty source tree or stale compiled runtime.

Introduce a private v2 reference-plan and observation binding. Private references identify the
sealed case with `caseId` and `privateCaseSha256`; preparation includes the complete case-map
digest. Bind private receipt scope to the exact preparation; a synthetic-public-fixture permission
declaration is insufficient. Recompute bindings before decoding supplied receipts. Preserve missing,
failed and mechanically completed observations distinctly. Importing a receipt sends nothing,
authenticates no submitter and verifies neither permission nor account controls.

Frozen review material retains the complete sources, criteria/playbook, warnings, assessment and
reference context. Changing case content, declarations, inventory, references, implementation or
request cannot silently reuse an earlier preparation, observation or rating. Historical collection
and scoring validate the stored version's internal consistency without requiring the latest
implementation fingerprint to equal its historical one.

## Compatibility and privacy

Preserve the existing public v1 fixture, preparation, observation and review-plan protocol. Do not
reinterpret public v1 artifacts as private or rewrite earlier provenance. Private versioned inputs
must be explicit; reject ambiguous mixed or mismatched bindings rather than guessing their kind.
Document executable input shapes in the experiment's operating guide.

Keep all private files outside Git or in ignored artifact storage, with bounded regular-file reads,
private directories, no symlink paths, new `0600` outputs and non-overwrite. Errors and console
output omit private paths and payloads. Raw source/provenance/rights references, family labels and
reviewer details remain private. Scorecards export digests, fixed declaration statuses and bounded
aggregates; their population declarations must no longer imply every case is a public development
fixture. Digests are content identities, not signatures, encryption or proof of independent timing.

## Verification and consequences

Use fabricated private normalized-text cases and synthetic receipts to test strict schemas, altered
seals, stale bindings, changed classifications/inventories, family and exact-source cross-role
overlap, Unicode evidence, malformed files, private exports, non-overwrite and the full offline
review journey. Preserve behavioral coverage for unchanged public v1 artifacts and historical
collection. Run repository checks; existing integration and browser CI retains its separate role.

This boundary enables evaluation beyond the public fixture inventory. It supplies no actual private
case acquisition, qualified reviewer, provider call, authenticated collection, verified release
holdout or legal admission decision. Those activities and original-document ingestion retain their
own explicit scope and acceptance work.
