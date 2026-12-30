# DOCX originals and extraction verification

E4 extends [private normalized-text cases](private-cases.md) with retained DOCX originals and
mechanically reproducible extraction. It reuses the existing Linux Python subprocess adapter.
[ADR 0021](../../docs/decisions/0021-private-docx-ingestion.md) and the
[research note](../../docs/research/original-extraction-verification.md) record the limits. No
provider call, credential, database, renderer or Word installation is involved.

## Import pinned originals

Keep every input/output outside Git or under ignored `.artifacts/`. Create existing owner-private
directories for artifacts and original storage. DOCX inputs must also be owner-private regular files
with no group/other permission bits. Paths must resolve without symlinks. The tool does not change
another file's permissions. New files are `0600`; artifacts never overwrite.

Start with E3's declaration fields: `id`, `version`, `title`, `jurisdiction`, `provenance`,
`classification`, `criteria` and optional `playbookText`. Keep their existing rights/use/exposure
attestations. Use `schemaVersion: 1` and `kind: "private-review-docx-input"`, replacing normalized
sources with pinned local originals. This fragment needs the other declaration fields:

```json
{
  "sources": [
    {
      "id": "contract",
      "path": "/private/intake/contract.docx",
      "sha256": "<exact original file SHA-256>",
      "byteLength": 12345
    }
  ]
}
```

Use the exact binary digest/length, not a text hash or filename. One `contract` and at most one
`amendment` are supported. Each original is bounded to 8 MiB. The evaluation limit remains 131072
aggregate extracted UTF-8 bytes; no truncation is performed. JSON artifacts remain bounded to 1 MiB,
including packets/collections, so a case may exceed the artifact limit even when source limits pass.

```sh
pnpm assessment:cases ingest-docx --input /private/case-docx-input.json \
  --originals /private/originals --out /private/case-sealed.json
```

The importer validates declarations and pinned byte identities, then runs the actual extractor twice
per source. Exact text and ordered warnings must agree. It records parser/adapter code, the fixed
Python runtime and Expat fingerprints, checking the implementation again before retention.

After the entire case validates, originals are retained as `<sha256>.docx`. Existing stored content
is reusable only when private and byte-identical; it is never overwritten. Content addressing is
neither filesystem immutability nor encryption. Later verification detects changed/deleted files. An
interruption or failed write may leave an original without a case artifact; no automatic cleanup
deletes those retained files. An existing output artifact is rejected before ingestion begins.

The private case has `schemaVersion: 2`, an E3-shaped derived normalized `input`, separate sealed
`originalExtractions` and `verificationReceipts` in source order, and explicit import semantics. Its
input hash identifies the exact manifest JSON; each original has its own binary digest. Sealed JSON
retains no source paths or original bytes. Keep the manifest separately if needed. Hashes do not
authenticate the author, establish permission or prove chronology.

## Verify and prepare

```sh
pnpm assessment:cases verify-docx --case /private/case-sealed.json \
  --originals /private/originals --out /private/verification.json
```

Verification rereads the retained original, checks its digest/length, reruns the exact declared
extractor/runtime and compares exact normalized text and warnings. Missing or changed bytes,
different text/warnings and implementation/runtime mismatches fail. JSON digest validation alone
cannot verify an absent binary. This writes a new mechanical record, leaving human fidelity **not
assessed**.

After parser/runtime changes, preserve old artifacts and deliberately ingest a new case version.
Inspect changed extraction and create matching references/observations. Do not edit historical
fingerprints to force reuse. Different original packages invalidate bindings even if text is equal.

```sh
pnpm assessment:cases prepare --case /private/case-sealed.json --cases /private/cases.json \
  --originals /private/originals --profile /private/profile.json --out /private/prepared.json
pnpm assessment:cases record --case /private/case-sealed.json --cases /private/cases.json \
  --originals /private/originals --profile /private/profile.json \
  --observation /private/observation.json --out /private/receipt-report.json
```

DOCX preparation/receipt inspection require `--originals` and repeat verification. Supply the same
full E3 case map to reproduce the inventory binding. Every DOCX case in that map is verified.
Normalized-text and DOCX cases may share an inventory; the existing family/exact-source overlap
checks still apply across development/release roles.

DOCX bindings and observations use `schemaVersion: 3`, `caseKind: "private-docx-extraction"` in the
binding, and E3 permission fields including `approvedFor: "private-offline-receipt-import"` and the
exact `privateCaseSha256`. The original hash/length/media type and extractor/configuration
identities propagate through the production manifest, context and evidence. Half-open UTF-8 ranges
remain offsets in extracted text; they are not DOCX binary offsets or editable Word anchors.

## Continue reviewer collection

Use E3 private plans (`schemaVersion: 2`, `privateCaseSha256` references) with either supported
private artifact version. Add `--originals` for DOCX-backed plan and packet preparation:

```sh
pnpm assessment:review seal --plan /private/plan-input.json --cases /private/cases.json \
  --originals /private/originals --profiles /private/profiles.json --out /private/plan-sealed.json
pnpm assessment:review packet --plan /private/plan-sealed.json --cases /private/cases.json \
  --originals /private/originals --profiles /private/profiles.json \
  --observations /private/observations.json --out /private/packet.json
```

Both verify the DOCX inventory before preparation. Individual sheets retain complete extracted text,
warnings, references and private original/extraction metadata. Sheet, collection, adjudication and
score commands retain the E2 flow. Historical collection/scoring validate frozen relationships
without reading originals or claiming a new rerun. Aggregate exports distinguish DOCX reproduction
records from operator-normalized text, leave human fidelity not assessed, and omit original bytes,
private paths, source text and names. Public v1 fixtures and E3 artifact v1 keep their earlier
semantics; they are not relabelled as original-verified.

## Interpret mechanical evidence

The [human fidelity workflow](extraction-fidelity.md) now exports exact original/text comparison
folders and preserves scoped human observations separately. E4 records below retain their original
mechanical-only meaning; attaching a review does not rewrite them as human-approved.

Reproduction means the identified parser produced the same text/warnings from the same original. It
does not prove complete legal content, faithful rendering or accepted Word revisions. The extractor
flattens layout/tables, includes insertions/move-to text, omits deletions/move-from text, omits
comments/headers/footers/notes, does not render numbering/images, uses cached field display text,
and selects alternate-content fallback. Warnings are not exhaustive: style-inherited numbering may
be omitted without a numbering warning.

Human comparison with the original and intended revision state remains a separate review. This
milestone records no such approval, rights verification, reviewer qualification, controlled account
acceptance, holdout certification or legal admission decision. Resource limits bound a subprocess;
they do not provide an operating-system security sandbox.
