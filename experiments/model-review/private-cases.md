# Private normalized-text evaluation cases

E3 extends [E1 preparation](README.md) and [E2 review collection](review-scorecards.md) beyond the
owned public fixtures. It imports explicitly declared private normalized text into immutable local
artifacts. It performs no document extraction, provider request, credential acquisition or database
operation. [ADR 0020](../../docs/decisions/0020-private-evaluation-cases.md) and the
[research note](../../docs/research/private-evaluation-cases.md) record the boundary and
limitations.

## Prepare a private input

For binary originals, use the [DOCX workflow](docx-cases.md). Its explicit artifact version and
mechanical reproduction records preserve the normalized-text-only meaning of E3 artifacts below.

Keep inputs, maps, profiles, receipts and outputs outside Git or in ignored `.artifacts/`. Every
immediate parent must be an existing owner-private directory without symlink components. Reads are
bounded regular UTF-8 JSON files; new outputs have mode `0600` and never overwrite. The file limit
is 1 MiB, including packets and collections; divide larger studies into separately declared
comparisons. No case names, private paths or payloads appear in console messages.

The exact input contract is implemented in [private-cases.mjs](private-cases.mjs). Unknown fields
are rejected. This public example is development material, not a release case:

```json
{
  "schemaVersion": 1,
  "kind": "private-review-case-input",
  "id": "example-case",
  "version": "v1",
  "title": "Invented literal notice example",
  "jurisdiction": "ireland",
  "provenance": {
    "kind": "owned-synthetic",
    "authorityReference": "Operator's private provenance record",
    "preparedBy": "Operator",
    "offlineUseAttested": true
  },
  "classification": {
    "role": "development",
    "familyId": "example-family",
    "priorExposure": "known-exposure",
    "exposureNotes": "This example is public documentation."
  },
  "sources": [
    {
      "id": "contract",
      "normalizedText": "Fictional agreement: give 14 days of notice.\n",
      "extractionWarnings": []
    }
  ],
  "criteria": [
    {
      "id": "notice",
      "text": "Flag fewer than 30 days under this invented requirement; assess no law."
    }
  ],
  "playbookText": "Compare only the supplied wording and explicit criterion."
}
```

Supported jurisdictions remain `england-wales`, `scotland`, `northern-ireland` and `ireland`.
Require one `contract` source and at most one `amendment`, at most 131072 aggregate UTF-8 source
bytes, and one to ten criteria. Preserve text, BOM, CRLF, combining sequences and warnings exactly.
The optional playbook uses the existing planner. Reference issues and reviewer records belong in the
separate review plan, not in imported case contents.

Provenance kind is `owned-synthetic` or `permissioned-private`; the authority reference and
affirmative offline-use attestation are operator declarations. They grant no rights or processing
authority. Repository Apache-2.0 terms are not applied to private material. The tool represents the
supplied text as a local text document and labels its extractor `operator-supplied-normalized-text`;
it does not verify an original DOCX/PDF, binary hash or faithful extraction.

Classification role is `development` or `release-evaluation`. Prior exposure is
`not-exposed-attested`, `known-exposure` or `unknown`, concerning prompt/implementation/evaluation
development. Release evaluation requires `not-exposed-attested`; this is a declaration check, not
proof of absence from training, prior access or related development cases. Keep related variants in
one family and govern access outside the tool.

## Ingest and bind the complete inventory

```sh
pnpm assessment:cases ingest --input /private/case-input.json --out /private/case-sealed.json
```

The `private-review-case` artifact preserves the validated input, its exact JSON-file byte hash and
length, explicit unverified import semantics and canonical-content seal. The byte hash identifies
the input JSON file, not an original contract binary. Keep the original input if exact-byte
reproduction is required; JSON reserialization can change that identity. A hash does not
authenticate the preparer, prove chronology or establish permission.

Create a private case map whose keys match review-plan reference `caseId` values:

```json
{ "comparison-case": "/private/case-sealed.json" }
```

The inventory digest binds sorted case assignments and sealed artifact hashes, excluding paths. The
tool rejects duplicate artifact aliases, a declared family crossing development/release roles, and
any identical nonempty source text crossing those roles, including a reused contract with a changed
amendment. These checks cover only the supplied inventory; omitted relatives, paraphrases,
undisclosed use and earlier inventories remain outside its knowledge.

```sh
pnpm assessment:cases prepare --case /private/case-sealed.json --cases /private/cases.json \
  --profile /private/processor-catalog.json --out /private/prepared.json
```

`prepare` exports the private v2 binding and implementation fingerprint. Omitting `--profile` uses
the reserved synthetic descriptor and sends nothing. Omitting `--cases` binds a singleton inventory
keyed by the input's `id`; supply the actual full map for later multi-case or aliased review plans.
Adding/removing/renaming an inventory entry changes preparation identities. Paths may move without
changing their content identities. No public-fixture membership is required or inferred.

## Inspect a receipt and collect reviews

A private observation has E1's bounded `binding`, `implementationSha256`, `observed` and `receipt`
fields, but `schemaVersion: 2`. Its `permission` has `reference`, `spendLimitMicros`, `currency`,
`approvedFor: "private-offline-receipt-import"` and `privateCaseSha256` equal to the sealed case
hash. Use the exact prepared binding and the same full case map and processor profile. Public v1
receipt scope is rejected. These are unverified import attestations, not permission to send private
data.

```sh
pnpm assessment:cases record --case /private/case-sealed.json --cases /private/cases.json \
  --profile /private/processor-catalog.json --observation /private/observation.json \
  --out /private/receipt-report.json
```

The production decoder and evidence validator derive mechanical completion or failure. Reports do
not contain raw responses or source text. Failure, missing usage and unknown timing/cost remain
visible; no account, qualification or legal acceptance is established.

For E2, set the raw plan's `schemaVersion` to `2` and replace each reference's `fixtureId` with
`privateCaseSha256`. Other reference, rubric, roster and schedule fields retain the E2 contract. The
private map must match the references exactly; mixed public/private plans are rejected.

```sh
pnpm assessment:review seal --plan /private/plan-input.json --cases /private/cases.json \
  --profiles /private/profiles.json --out /private/plan-sealed.json
pnpm assessment:review packet --plan /private/plan-sealed.json --cases /private/cases.json \
  --profiles /private/profiles.json --observations /private/observations.json \
  --out /private/packet.json
```

The profile map matches E2 case IDs and points to the same single-profile catalog used for each
preparation. Omit it only if preparation used the synthetic descriptor. Observation manifests,
individual sheets, collection, adjudication and scoring use the existing E2 commands. The sealed
private plan is v2; enclosing packet/sheet/collection/export structures retain their v1 shapes and
bind that exact plan. Historical public v1 plans remain public and never accept `--cases`.

Source, provenance, classification, inventory, criteria/playbook, warnings, request or reference
changes create different bindings and reject stale receipts or ratings. Historical collection and
scoring validate frozen internal consistency without comparing to today's implementation; they do
not certify the truth of earlier attestations. Preserve prior artifacts.

Exports retain fixed private-case statuses, declaration counts and digests, with private source,
title, family, authority, preparer and exposure notes omitted. Declared release cases remain **not
established as held out**. Actual private case acquisition, qualified reviewer participation,
controlled account acceptance and a legal lead's release decision remain separate gates.
