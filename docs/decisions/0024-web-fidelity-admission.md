# ADR 0024: Complete web fidelity exports and exact offline private-case admission

Status: accepted implementation boundary; offline authority and legal acceptance remain unverified.

## Context and decision

[ADR 0023](0023-web-extraction-fidelity.md) records authenticated, scoped human fidelity
observations against retained original/extraction versions. [E4](0021-private-docx-ingestion.md)
seals private DOCX cases and mechanically reproduces their extractions. Connect those existing
boundaries with an authorized complete source-history export and an explicit offline admission
artifact. Saving or exporting a web review does not admit a private case.

Keep live source authorization and export construction in the production application. Keep private
case matching, retained-original verification and operator admission in `experiments/model-review`.
Reuse the production fidelity validator through its public module interface; production code must
not import experiment modules. Add an export contract and read endpoint, not a web private-case
registry, admission mutation, new database table, provider transport or hosted dependency. The
[operator guide](../../experiments/model-review/web-admission.md) defines executable input shapes.

## Complete authorized snapshot

`GET /api/matters/:matterId/documents/:documentId/fidelity-export` returns a strict version 1
`web-extraction-fidelity-export`. Recheck current firm, matter and source authority. Serialize the
snapshot with fidelity appends so the returned history is complete for that source at the export
boundary. Include exact document/extraction metadata and text, the source binding, every ordered
review record, exporter/time, a history digest and an overall content digest.

Retain partial, sampled, excluded and discrepant observations. There is no favorable-record
selector, automatic latest-review preference or silent history truncation. Existing history bounds
remain; an export exceeding its 1 MiB bound fails explicitly. Validate every record against its
exact source and preserve server-attributed principal/time values. The browser downloads only the
current authorized response and retains its existing access-revalidation lifecycle.

The server authenticates a read at export time. The downloaded JSON is not signed and cannot prove
offline authenticity, chronology or that records have not been removed and digests recomputed.
Content digests check supplied consistency. They do not continuously synchronize later reviews or
revoke copies already downloaded. A later review does not silently revise an older export.

## Exact case and source-role binding

Admission creation takes a sealed E4 DOCX case, one or two complete web exports, an explicit
source-role map, a separate decision record and the retained original store. Require every case
source role exactly once; reject missing, duplicate, ambiguous and foreign mappings or exports.
Mapped exports must come from one web matter with distinct document and extraction versions. Match
actual original SHA-256, length and media type, exact extracted UTF-8 text and digest,
extractor/version/configuration and ordered warnings. Preserve web matter/document/extraction IDs
and the complete supplied review histories; do not reinterpret a web ID as an offline case role.

Creation must reread the actual retained DOCX originals and rerun the declared E4 extractor/runtime.
An original hash in JSON, a copied text file or matching filename cannot replace this step. Bind the
whole sealed E4 case, including its declarations and mechanical context, rather than just its
normalized input. Criteria/playbook, provenance/classification, source roles, original/extraction
artifacts and selected export snapshots remain exact version inputs. Different originals remain
different even when they extract to identical text. Preserve Unicode and half-open UTF-8 anchors;
never normalize or fuzzy-retarget evidence.

Create a new sealed private artifact rather than mutating the case, web reviews or mechanical
verification receipts. Historical validation checks frozen relationships and supplied content; it
does not rerun today's extractor or establish current source authority.

## Explicit operator decision and evaluation attachment

The separate decision contains exactly `id`, `recordedBy`, `recordedAt`, `authorityReference`,
`outcome`, `intendedUse`, `reason` and `limitationsAcknowledged: true`. Intended use must equal the
sealed case's declared classification role. Outcomes are `admit`, `defer` and `reject`. A positive
admission requires at least one observation per mapped history attesting that the exact original was
opened and compared with read extracted text, with at least one check beyond `not-assessed`. This
minimal evidence condition permits partial, sampled and discrepant reviews; it is not a whole-source
or discrepancy-free quality threshold. Preserve all other history and the decision's identity and
rationale; do not derive an admission outcome from review counts, matching labels, discrepancy
absence or mechanical reproduction. An admission records the operator's declared evaluation-use
decision. It verifies no offline author identity, qualification, legal authority, rights, holdout
independence or legal quality threshold, and grants no processor permission.

The E2 packet command accepts an optional explicit `--admissions` case-to-artifact map. This creates
packet version 3 and requires an exact positive admission for every DOCX-backed case in its frozen
plan. Missing, foreign, stale or non-positive admissions fail; ordinary normalized-text cases do not
acquire DOCX fidelity semantics. Full private review material preserves the admission context;
scorecards describe admissions separately without changing the model-quality metric population.

Existing public and private packet versions 1 and 2 remain valid under their historical semantics.
The new path is explicit; support for admissions does not retroactively add a decision to earlier
packets or make it mandatory for all older workflows. E5's separate offline fidelity observations
retain their own provenance and are not rewritten as authenticated web records.

## Research basis and alternatives

The [W3C PROV data model](https://www.w3.org/TR/prov-dm/) distinguishes entities, processing
activities, responsible agents and derivations. We apply those distinctions to cases, extraction,
web observations and decisions without claiming a PROV serialization or conformance result.
[NIST AI 600-1, MEASURE 2.5 and Appendix A.1.6](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf)
supports recording evaluation provenance and its limitations while avoiding general performance
claims from narrow tests. This voluntary guidance supplies neither a legal admission threshold nor
verification of an operator's declarations. Both primary sources were checked on 28 October 2026.

A mutable approved flag would discard decision history and scope. Matching text alone would lose
original-package and parser differences. Selecting only favorable reviews would hide known
uncertainty. A web case registry and live admission service would introduce new persistence,
authority and lifecycle work beyond this bridge. Signed export provenance and revocable offline
access require distinct mechanisms; plain content seals cannot substitute for them.

The [current Harvey/Legora comparison](../research/legal-workspaces-2026-10.md) suggests maintaining
matter context and inspectable artifacts as the platform grows. It does not justify a broad UI
redesign or establish competitor evaluation methods. The present browser change remains a bounded
export within the existing comparison workspace.

## Privacy, verification and consequences

Exports contain confidential source text, findings and principal identifiers. Keep downloads and all
private admission inputs outside Git or under ignored storage, with bounded owner-private
regular-file reads, no symlink paths, new `0600` outputs and non-overwrite. Summaries omit raw
content, paths and personal/authority labels. Digests still identify and correlate private
artifacts; they are not encryption. Errors and console output remain payload-free.

Use owned synthetic DOCX packages and fabricated observations/decisions. Verify complete ordered
history, bound export size, cross-firm/matter/source denial and revocation, exact bytes and parser
context, role-map completeness, altered seals, whole-case changes, Unicode evidence, retained-file
tampering, non-positive decisions, packet version compatibility and private-safe summaries. Browser
coverage exercises the real export/download and access lifecycle under built CSP, Vite and forwarded
localhost. Run repository, isolated integration and isolated browser checks.

This enables web-reviewed source histories to inform explicit private evaluation admission. It does
not acquire private cases, prove a human review occurred, authenticate offline decision authority,
certify a holdout, authorize inference or establish a platform/legal release decision.
