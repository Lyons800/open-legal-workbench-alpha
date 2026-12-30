# Bind web fidelity history to a private evaluation case

This workflow connects the web comparison workspace to an existing [E4 DOCX case](docx-cases.md)
through a complete exported source history and a separate, explicit offline admission decision.
[ADR 0024](../../docs/decisions/0024-web-fidelity-admission.md) records the boundary. The web app
does not register private evaluation cases or contain an admission form. Saving a fidelity review
and exporting its history remain separate from admitting a case.

No provider call, credential acquisition, deployment or production database mutation is involved in
the offline commands. Actual private acquisition, authority, reviewer qualifications, processing
permission and legal acceptance retain their separate requirements.

## Prepare and preserve the exact sources

Start with a sealed E4 private DOCX case and its retained owner-private original store. The case
contains one `contract` and optionally one `amendment`; every role needs its own matching web
export. Retain its existing classification, provenance, criteria and optional playbook. E3
normalized-text cases alone cannot acquire DOCX fidelity semantics through this workflow.

In the web app, open each exact retained source and its **Extraction fidelity** workspace. Complete
or continue the scoped human comparison as appropriate, then use the history export action. The
authorized server response includes the exact extracted text and document metadata, every saved
observation in history order, exporter/time and content seals. It includes partial, sampled,
excluded and discrepant observations. Unsaved form drafts are not review records.

Export contains source text, names/locators/findings and principal identifiers. Move each downloaded
JSON into existing owner-private storage outside Git or under ignored `.artifacts/`, using the same
private-path rules as the other evaluation tooling. Browser download-folder permissions may not meet
those rules automatically. Do not upload exports to another service as part of this process. The
export does not contain the DOCX binary; the actual retained original store is still required.

The read is authorized at export time. Later reviews do not update that file, and later revocation
cannot recall a downloaded copy. A content seal is not a server signature or proof of chronology.
Offline validation cannot prove that someone did not edit a history and recompute its seals. Do not
remove unfavorable observations or represent an old export as the current history.

## Declare exports, roles and the decision

Create the following JSON inputs as owner-private regular files. Paths must resolve without
symlinks; parent directories must already exist and be private. JSON input/output artifacts remain
bounded to 1 MiB. CLI arguments below are private local paths, not browser URLs.

`exports.json` is an array of one or two export-file paths, not the export objects:

```json
["/private/evaluation/contract-web-export.json", "/private/evaluation/amendment-web-export.json"]
```

`mapping.json` explicitly maps each E4 source role to the matching export's embedded `sha256`:

```json
[
  { "sourceId": "contract", "exportSha256": "<contract export sha256 field>" },
  { "sourceId": "amendment", "exportSha256": "<amendment export sha256 field>" }
]
```

For a contract-only case, supply only its contract path and mapping. Use the embedded export seal,
not a filesystem hash of the downloaded JSON: whitespace and the canonical content digest are
different identities. A filename or identical extracted text is insufficient. Every role and export
must be accounted for exactly once. Missing, duplicate, ambiguous, foreign and stale bindings fail
rather than guessing a match. Exports must belong to one web matter and identify distinct document
and extraction versions.

`decision.json` contains exactly these fields; this is an illustrative declaration, not a supplied
approval or legal threshold:

```json
{
  "id": "admission-2026-10-v1",
  "recordedBy": "<operator identity declaration>",
  "recordedAt": "2026-10-28T12:00:00.000Z",
  "authorityReference": "<private decision authority reference>",
  "outcome": "admit",
  "intendedUse": "development",
  "reason": "<case-specific rationale after inspecting the complete histories and limitations>",
  "limitationsAcknowledged": true
}
```

Use the actual declared actor, timestamp and rationale. `intendedUse` must equal the sealed case's
`classification.role`: `development` or `release-evaluation`. A release-evaluation declaration
retains E3's exposure and supplied-inventory constraints; it is not certified holdout independence.
The decision's authority reference is operator-supplied and remains unverified offline. No review
count, completeness label, discrepancy-free status or passing parser rerun automatically creates an
admission or verifies legal correctness.

`outcome` accepts `admit`, `defer` or `reject`. A positive admission additionally requires at least
one substantive record in each mapped history: it attests the exact original was opened and
compared, the extracted text was read and at least one check goes beyond `not-assessed`. Partial,
sampled or discrepant records can satisfy that minimum. It does not demand whole-source coverage,
erase contrary records or certify the extraction; the operator must still make the explicit
decision. Deferred and rejected decisions can preserve exact bindings without meeting that positive
admission condition.

## Create and inspect a new immutable admission

```sh
pnpm assessment:admission create --case /private/evaluation/case-sealed.json \
  --exports /private/evaluation/exports.json --mapping /private/evaluation/mapping.json \
  --decision /private/evaluation/decision.json --originals /private/originals \
  --out /private/evaluation/admission.json
```

All six flags are mandatory. Creation rereads the actual retained DOCX files, checks exact binary
digests/lengths and reruns the case's declared E4 extractor/runtime. It then requires equality of
original media type/identity, exact Unicode text and text digest, extractor/version/configuration
and ordered warnings across each mapped web source and E4 source. A copied verification receipt or
JSON digest cannot replace the current original-file rerun.

The private artifact binds the whole sealed E4 case and its mechanical/context identities, each
source role, the web matter/document/extraction IDs, every supplied history and the explicit
decision. Criteria, playbook, provenance/classification or original/extraction changes must not
reuse an earlier case admission. A different DOCX package stays different even when extracted text
is identical. Preserve the artifact; do not edit historical seals to force a match after parser or
case changes. Deliberately create a new matching case version, export and decision instead.

Outputs are new `0600` files and never overwrite. Existing outputs, changed/missing originals,
private-path violations or malformed/stale bindings fail with a payload-free error. The command does
not alter the E4 case or web records. Its terminal receipt reports a digest and fixed authority and
legal-acceptance limitations, not private source content.

For a separate bounded summary:

```sh
pnpm assessment:admission summary --admission /private/evaluation/admission.json \
  --out /private/evaluation/admission-summary.json
```

Summary validates the frozen artifact and describes its decision/history/binding statuses without
raw source text, findings, names, private paths or authority labels. It does not reread originals,
rerun today's parser, authenticate an offline author or establish current web access. Digests can
correlate private artifacts, so retain the summary under the same private handling rules.

## Attach admissions to qualified review preparation

Use the existing E2 private sealed plan, complete case map, profiles, observations and retained
originals. Create `admissions.json` as an object mapping each DOCX case ID used by the frozen plan
to its exact admission file:

```json
{
  "private-notice-case": "/private/evaluation/admission.json"
}
```

```sh
pnpm assessment:review packet --plan /private/evaluation/plan-sealed.json \
  --cases /private/evaluation/cases.json --originals /private/originals \
  --profiles /private/evaluation/profiles.json --observations /private/evaluation/observations.json \
  --admissions /private/evaluation/admissions.json --out /private/evaluation/packet-v3.json
```

The explicit flag creates a version 3 packet. Every DOCX-backed case in that plan requires its exact
positive admission (`outcome: "admit"`); missing, stale, foreign or non-positive decisions fail. The
artifact must match the complete frozen case, not merely its logical name/version label. Existing
packet preparation still mechanically verifies its DOCX inventory through `--originals`.
Normalized-text cases do not receive a fabricated DOCX admission. The optional E5 `--fidelity` map
retains its separate offline-review meaning and does not replace a web admission.

Continue the existing [sheet, collection, adjudication and score workflow](review-scorecards.md).
Private reviewer material retains full admission context; scorecards add descriptive admission
information without changing the model-quality metric population. Admission does not turn missing or
failed outputs into successful assessments, supply qualified reviewers, resolve their disagreement
or establish a model/legal release threshold.

Historical collection/scoring checks frozen relationships without claiming a new current-runtime
rerun. Existing public/private packet v1/v2 paths remain supported under their earlier meanings;
omitting `--admissions` does not silently create a decision. This versioned optional path is not a
new mandatory gate for all historical evaluation artifacts.
