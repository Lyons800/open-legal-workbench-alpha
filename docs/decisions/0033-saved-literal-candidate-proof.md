# ADR 0033: Bounded saved literal-candidate experiment

Status: accepted experiment boundary; no product engine adoption.

## Context

[ADR 0031](0031-live-session-structural-mapping.md) proves exact original-to-live mappings and two
in-memory edits. It does not prove that saving preserves the package, target formatting or source
lineage. A reviewed replacement proposal still changes no original or artifact.

## Decision

Keep the next proof in `experiments/document-engines/saved-candidate-proof`, outside the product
dependency graph. Reuse the verified compiled runtime and four original owned controls unchanged. Do
not alter its source patch, build receipt or historical evidence. Save-only controls must compare
every package part, including the entire main document. Literal untracked edits require one exact
source binary/version/projection/paragraph fingerprint, a half-open UTF-8 range, and a unique
literal within that already bound paragraph. Translate only complete Unicode scalar boundaries to
UTF-16; use the engine's full-text/content-hash/version/kind/range and match-count guards.

The independent Python checker compares complete part inventories, namespace declaration placement,
XML declarations/comments/PIs, parsed XML trees and non-XML bytes. For a literal edit it
additionally constructs the expected target from original text leaves: replacement inherits the
first matched run, every other original run/property/attribute/leaf position remains exact. Run
splitting, coalescing, new `xml:space` attributes, unsupported markup and unrelated changes refuse
this profile. This intentionally accepts less than every valid Word edit. No normalization waiver is
added to the existing structural checker or historical reports.

Keep that exact-attribute policy as V1, including its measured 8/11 no-go. A separate V2 policy
predicts `xml:space="preserve"` on precisely the intersected text leaves, retaining exact comparison
of every other attribute, property and run/leaf position. Reject affected original leaves with an
explicit default policy or unpreserved leading/trailing XML whitespace, preventing a silent change
to ambiguous source whitespace semantics. Missing expected attributes or additions on untouched
leaves still refuse. This is a declared expected transformation, not an attribute ignore rule. The
three measured V1 failures show no run split or bold loss; their only unexpected target attribute is
the whitespace policy. V2 must pass all four whole-package no-ops and seven literal cases.

### Explicit declaration adapter

The compiled engine rewrites the XML encoding declaration label `UTF-8` to `utf-8` while saving
projected parts. Retain the raw package, raw strict refusal and its hash. A separate bounded adapter
may restore **only those five verified declaration-label bytes**, when the original and raw
declarations otherwise match byte for byte, both packages parse safely, and their part/namespace and
other document metadata agree. Unknown encodings, BOMs and other declaration changes refuse.
Preserve every other raw entry payload; do not copy original parts over the candidate, repair target
XML, discard unknown markup, or hide substantive changes. Record changed parts and before/ after
hashes. The unchanged strict validator must then validate the corrected candidate against the
original. A successful transform is not itself preservation evidence.

Save and close, then independently inspect the final bytes under a fresh offline version identity.
Resolve all new locators and fingerprints from those bytes and bind a newly opened session to that
projection. Never reuse original anchors or private engine handles as saved-document authority.
Retain exact request, raw/final package and projection evidence only for owned synthetic controls.
The deterministic offline identity is not a database version, fenced commit or idempotency receipt.

## Alternatives

- Relax encoding comparison: hides a change that the strict checker is designed to expose.
- Copy an original XML part over the output: can erase the intended edit and unrelated engine
  effects; not a bounded correction.
- Patch and rebuild the serializer immediately: a valid future route, but would require another
  source/profile/build proof. This experiment preserves the existing compiled baseline.
- Treat reopened text as fidelity: misses formatting, namespaces, relationships and other parts.
- Enable Apply/export now: omits authorization, persistence, revision and interoperability gates.

## Consequences and verification

Run actual compiled WASM save/reopen cases, independent positive/adversarial Python controls and the
full repository checks. Assert the complete V2 denominator and unchanged V1 refusal set before
emitting a passed harness report; retain raw failures and both profiles. Render and inspect the
owned controls for additional visual evidence, while recording font substitution and excluding any
Microsoft Word compatibility claim.

This establishes only the narrow untracked offline V2 candidate profile when every required case
passes; V1's exact-attribute profile remains blocked. Tracking-setting preservation,
revision-carrier receipts and inherited-history protection, the broader editing matrix,
uploaded-file confinement, distribution rights, browser/CSP and Word Windows/Mac/web gates remain
open. Product candidate preparation needs separate authorized commands, immutable lineage, fencing,
idempotency, revocation and recovery. Candidate preparation, proposal review, artifact approval and
exact-byte download remain different actions.
