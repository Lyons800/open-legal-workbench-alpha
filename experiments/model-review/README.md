# Assessment acceptance experiment

This is the offline preparation and engineering-evidence part of measured acceptance (E1). It uses
the production manifest/planner, Responses decoder and canonical evidence validator. It makes no
model request, reads no model credential and changes no application data. It is not a legal
benchmark or an accepted processor/account configuration.

The [research protocol](../../docs/research/assessment-evaluation.md) explains the source evidence,
qualified annotation, held-out release cases and workflow measures that later acceptance needs.
[ADR 0018](../../docs/decisions/0018-assessment-acceptance-evidence.md) records the boundary.

## Owned development corpus

`fixture-manifest.json` records original synthetic authorship, Apache-2.0 terms, exact case-file
hashes and the complete inventory. The ten cases contain nineteen literal contractual criteria. They
exercise amendments, scoped exceptions, missing text, Unicode, ambiguous quotations, malicious
source instructions, extraction limitations, four distinct jurisdiction profiles and the
ten-criterion maximum. Every clause is invented; its business thresholds are not statements of law.

These are public development inputs and provisional engineering annotations. They are not held out
from prompt authors; public availability means model-training exposure cannot be excluded. They have
not been reviewed by qualified lawyers and establish no UK/Ireland legal competence. The extraction
warnings are authored scenarios, not proof of an original DOCX extraction. No external legal corpus,
client document or provider response is copied into the fixtures.

Change a fixture deliberately, format it, update its raw-byte hash/length in the manifest and
inspect the new expectations. Do not silently regenerate a manifest to hide an unexpected change.
Keep sources' exact Unicode sequences; response matching must not normalize them into acceptance.

## Run the engineering probes

From the repository root, create a new private output directory:

```sh
assessment_output_dir="$(mktemp -d)"
pnpm assessment:acceptance run --out "$assessment_output_dir/engineering.json"
pnpm assessment:acceptance prepare \
  --fixture 02-ew-amendment-flips-notice \
  --out "$assessment_output_dir/prepared.json"
```

The package command builds the server first. The first command runs all ten cases; an optional
`--fixture ID` limits the run after validating the complete corpus inventory. Each deterministic
answer is explicitly fabricated. Checks exercise accepted exact evidence and expected rejection of
missing/duplicate/foreign criteria, fabricated or ambiguous citations and invalid protocol output.
An unexpected result fails the command. Keeping malicious text inside the source envelope proves its
placement, not a real model's resistance to it.

`prepare` records the exact binding for one fixture. Without `--profile`, it uses a reserved
`example.invalid` endpoint and a synthetic model identifier. No real account is selected and no
request is transmitted. Reports record fixture/implementation digests, exact UTF-8 and code-point
identities, source versions, context, prompt, schema, adapter, processor configuration and request
hashes. Source and compiled implementation fingerprints are separate, so a stale build cannot hide
behind a Git commit identifier.

Generated document, extraction, matter and run identifiers are deterministic synthetic identities.
They do not identify persisted application records or prove that an application run occurred.

Outputs are new files with mode `0600`; the existing parent directory must resolve without symlinks.
An existing output fails rather than being overwritten. Console output contains status and report
identity, not source text or raw responses. Keep generated reports outside Git.

## Inspect a private receipt later

Receipt inspection is offline. It is not permission to submit a request elsewhere. A later live run
needs explicit operator/account authorization, approved synthetic inputs, reviewed processing
controls and a defined spend limit. This experiment neither acquires credentials nor implements that
send.

For inspection, supply a private single-profile catalog using the existing
[processing descriptor](../../docs/processing-permissions.md), and prepare the same fixture with
that explicit catalog. Keep the catalog and observation outside the repository or under ignored
`.artifacts/`; do not put credential values in a catalog.

```sh
pnpm assessment:acceptance prepare \
  --fixture 02-ew-amendment-flips-notice \
  --profile /private/processor-catalog.json \
  --out /private/new-prepared.json

pnpm assessment:acceptance record \
  --fixture 02-ew-amendment-flips-notice \
  --profile /private/processor-catalog.json \
  --observation /private/observation.json \
  --out /private/new-receipt-report.json
```

The `record` output parent must be private to its owner. Input files must be bounded regular files,
without symlink components. The observation contains the exact prepared `binding`, the prepared
report's `implementation.sha256`, an operator permission attestation, reported timing/cost and a
canonical base64 encoding of the complete bounded response receipt. The executable tests show the
strict observation shape using fabricated private receipts; no recorded real response ships here.

| Observation field      | Required value                                                                                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion`        | `1`                                                                                                                                                                              |
| `binding`              | Exact `cases[0].binding` from the matching prepared report                                                                                                                       |
| `implementationSha256` | Exact prepared report `implementation.sha256`                                                                                                                                    |
| `permission`           | Nonempty `reference`, `approvedFor: "synthetic-public-fixtures"`, positive integer `spendLimitMicros`, and `currency` (`EUR`, `GBP` or `USD`); these are unverified declarations |
| `observed`             | Real UTC millisecond `recordedAt`, nullable nonnegative integer `latencyMs` and `costMicros`, and the same `currency` as the permission attestation                              |
| `receipt`              | Canonical bounded `base64`, integer `httpStatus` and nullable bounded `providerRequestId`                                                                                        |

Unknown fields are rejected. A cost micro-unit is one millionth of the declared currency unit; no
conversion, price estimate or invoice verification is performed. The report retains the attested
spend ceiling and currency without treating them as approved or enforced limits.

The importer recomputes the full binding before decoding the receipt. A changed fixture,
implementation, profile or request is a different observation. Malformed input and mismatches fail
without exporting payloads. A well-bound refusal or invalid response is recorded as such; it does
not become a completed assessment. Only production validation can yield a mechanically valid result.

The permission reference remains an **operator-supplied unverified attestation**. It grants no
authority and verifies no account control. Latency and cost remain operator-reported, with null for
unknown values. Token usage supplied by a valid receipt is not an invoice, residency or retention
proof. Every report retains account **not verified**, legal quality **not evaluated**, qualified
annotations **pending** and public-development fixture status. Reports omit source text, raw
responses, explanations, endpoint and credential references.

## Verification and pending gates

`pnpm check` includes behavioral tests for this experiment through the existing script-test runner.
The tests exercise actual production preparation/validation, exact and altered bindings, Unicode
ambiguity, unknown measurements, invalid observations, privacy and output non-overwrite. They
require a build, but no database, browser, model key or provider account.

The [E2 private review collection](review-scorecards.md) now adds frozen references, reviewer
sheets, preserved original ratings, adjudication and descriptive scorecards. It records unverified
qualification declarations, not actual professional verification or legal acceptance. Firm-baseline
correction-time studies remain planned. [E3 private case ingestion](private-cases.md) now accepts
separately declared normalized-text cases with inventory and versioned review bindings; no actual
private cases, verified holdout or reviewer participation are supplied. Legal-quality thresholds
require a qualified legal lead and must be fixed before seeing held-out results. Existing production
integration/browser tests retain their separate purpose; a successful engineering report completes
none of these later gates.
