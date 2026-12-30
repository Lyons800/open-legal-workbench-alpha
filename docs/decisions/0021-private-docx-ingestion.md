# ADR 0021: Offline private DOCX ingestion and mechanical extraction verification

Status: accepted implementation boundary; human extraction fidelity, declared provenance, qualified
acceptance and account controls remain separate.

## Context and decision

E3 imports operator-supplied normalized text and binds private evaluation cases through preparation,
receipt inspection and review. It does not establish the identity of an underlying original
document. Extend the existing offline experiment to start from bounded DOCX bytes, reuse the
existing production extractor, and preserve original and extraction identities separately through
the actual preparation and evidence path.

Keep the implementation under `experiments/model-review` with cohesive modules and existing test
runners. Reuse the unchanged bounded Python service and TypeScript subprocess adapter; add no
package, dependency, renderer, editor, provider transport, hosted service or production API. The
[research note](../research/original-extraction-verification.md) records primary sources and the
limits of the method.

## Original ingestion and immutable artifact relationships

Use an explicit DOCX import manifest that pins each source's private input path, original SHA-256
and byte length, alongside the case's provenance, classification, criteria and playbook. Validate
and hash the exact manifest bytes separately. Read bounded regular binary files and verify their
declared identities before extraction. Retain originals in an owner-private content-addressed store
keyed by the original SHA-256 with a `.docx` suffix; a path names storage, not content identity.

Seal distinct original/extraction artifacts and mechanical-verification receipts. Bind original
media type, length and binary digest separately from exact normalized UTF-8 text, warnings,
extractor/configuration identity, implementation fingerprints and runtime. A version 2 private case
artifact derives its E3-shaped evaluation input from these extractions and binds the manifest and
complete artifact set. Do not accept arbitrary operator text under DOCX extraction semantics.

These are content-addressed consistency records, not signatures, authenticated ownership,
independent chronology, legal permission or proof of faithful extraction. Original bytes remain
separate from JSON artifacts. Re-extraction creates another identity; preserve earlier artifacts and
never fuzzy-retarget their evidence.

## Mechanical verification before preparation

Ingestion runs the identified bounded extractor twice against the same verified original bytes and
compares exact normalized text, warning list and extraction fingerprints. A later verification
rereads the content-addressed original, checks its binary identity, reruns the declared runtime and
requires the same results. Reject missing or changed originals, different text or warnings and
runtime/implementation mismatches. A matching digest in a JSON record alone cannot verify an absent
binary.

DOCX-backed preparation and receipt inspection, including E2 plan sealing and packet preparation,
require the original store and repeat verification for the relevant private inventory before
binding. Propagate original hash, byte length and media type plus extractor/configuration identities
through the real source manifest, planner context and evidence, keeping the normalized-text digest
distinct. Changing a source, artifact, declaration, inventory or implementation must reject stale
preparations and observations rather than silently reusing them.

Historical collection and scoring validate frozen artifact relationships and internal consistency.
They do not reread originals, require today's implementation to equal the historical one or claim a
current mechanical rerun. Preserve historical verification records without promoting them to
authenticated external evidence.

## Fidelity, compatibility and privacy

Mechanical reproduction does not establish legal completeness or faithful rendering. The current
extractor flattens layout and tables; includes insertions/move-to text and omits deletions/move-from
text; omits comments, headers, footers and notes; does not render numbering or images; uses stored
field display text without recalculation; and uses alternate-content fallback. This policy is not
Word revision acceptance. Warnings are detection aids, not an exhaustive inventory, including where
numbering or formatting is inherited from styles. Human comparison with the original and intended
revision state remains **not assessed**.

Preserve E3 version 1 normalized-text case artifacts and public version 1 fixtures under their
existing semantics. An explicit artifact version distinguishes DOCX provenance; do not reinterpret
an earlier normalized-text input as verified original extraction. Preserve exact Unicode and the
existing half-open UTF-8 evidence ranges in normalized text; no page mapping or editable DOCX anchor
is inferred.

Keep manifests, source text, original binaries and private provenance outside Git or in ignored
storage. Use bounded regular-file reads, owner-private directories, no symlink paths, new `0600`
files and non-overwrite. Errors and console output expose no document contents or private paths.
Scorecard exports retain digests and bounded aggregate/status information rather than private
original names or payloads. Existing rights declarations, reviewer qualifications and holdout
attestations retain their separate, unverified scope.

## Verification and consequences

Use owned synthetic DOCX packages and fabricated private records. Cover original-byte tampering,
Unicode extraction, warnings, altered artifact seals, inconsistent derived case input, missing or
changed retained originals, extraction/runtime mismatches, stale bindings and private-path controls.
Exercise the complete DOCX-to-preparation-to-review path and historical collection while preserving
earlier public and normalized-text behavior. Run the repository's required checks; integration and
browser suites retain their separate role in CI.

This boundary enables private evaluations to begin from retained DOCX originals with reproducible
bounded text extraction. It supplies no Word rendering, original-document author authentication,
human extraction review, private-case acquisition, provider call, verified holdout certification,
account acceptance or legal admission decision.
