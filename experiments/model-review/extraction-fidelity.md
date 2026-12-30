# Human extraction fidelity review

E5 creates private comparison folders and collects structured human observations for
[DOCX-backed cases](docx-cases.md). It opens no application and supplies no renderer: reviewers open
the original DOCX in their locally approved document app and compare the exact UTF-8 text locally.
[ADR 0022](../../docs/decisions/0022-human-extraction-fidelity.md) and the
[research note](../../docs/research/human-extraction-fidelity.md) describe the method and limits.

## Create the comparison folder

Use a sealed E4 DOCX case and its retained original store. All inputs and outputs stay outside Git
or in ignored `.artifacts/`, under existing owner-private directories without symlink paths. New
folders are `0700`, files `0600`, and an existing output is refused. Original files remain bounded
to 8 MiB; extracted source material retains its 131072 aggregate UTF-8 byte cap, and JSON artifacts
remain bounded to 1 MiB. Large packets or attached review collections may exceed the latter cap; no
data is silently dropped to make them fit.

Prepare a private assignment JSON with exactly these fields:

```json
{
  "reviewer": {
    "id": "reviewer-a",
    "name": "Reviewer name",
    "experience": "Relevant document-comparison experience, supplied by the reviewer"
  },
  "scope": {
    "id": "source-comparison-v1",
    "revisionState": "insertions-included-deletions-omitted",
    "revisionNotes": "Compare this extraction policy; record any inability to inspect it.",
    "contentScope": "Compare complete source text and identify omitted or altered content."
  }
}
```

Revision state may instead be `other` with explanatory notes, or `unknown`. Unknown scope remains
recordable but cannot become a completed comparison. Names, experience and scope are private
declarations; professional qualification, identity and independence are not verified.

```sh
pnpm assessment:fidelity packet --case /private/case-sealed.json \
  --assignment /private/assignment.json --originals /private/originals \
  --out /private/reviewer-a-packet
```

Export re-verifies the actual E4 originals and extractor before copying. The new folder contains
`packet.json`, `review.json`, `README.txt` and, for each source role, `contract.docx`,
`contract.txt` and `contract.warnings.json` (or `amendment.*`). The sealed packet binds the exact
case, assignment, source roles, original bytes, extraction artifacts, text and warnings. Its JSON
contains no original binary or intake path. Original and text files are copied byte-for-byte; text
is not normalized or reformatted. The manifest is written last; an interrupted export may leave an
incomplete folder, which is never silently reused or automatically deleted.

## Compare and record what was inspected

Open the supplied original read-only in a suitable locally approved application. Do not accept
revisions, update fields or save changes over these files. If the viewer updates displayed content
without saving, record that behavior and its effect on the comparison. Inspect other document
stories, comments and revision states as needed; a default page view may hide relevant material.

Edit `review.json` or a private copy. Each source records completion (`not-started`, `partial` or
`complete`), coverage (`whole-source`, `sample` or `unknown`), application/version, revision view,
view notes, and explicit original/text/warnings/exact-original comparison attestations. Views are
`no-markup`, `all-markup`, `original`, `other` or `unknown`. These record what the reviewer says
they saw; the tool cannot observe the application or displayed rendering.

Review all eleven dimensions: body/Unicode; reading order/tables; numbering/cross-references;
fields; revisions/moves; headers/footers; notes; comments; drawings/text boxes; hidden/alternate
content; and source role. Each check is `matches-for-scope`, `discrepancy`, `not-applicable`,
`not-assessed` or `outside-scope`, with a reason for every assessed label. Known feature warnings
prevent contradictory not-applicable labels. Warning absence never establishes absence of content.
Body and revision checks cannot be dismissed as outside scope or not applicable.

Every discrepancy needs a finding with a severity (`material`, `minor` or `unknown`), description
and original locator such as a heading, table cell or visible page. Original locators are reviewer
descriptions, not machine-verified Word anchors. A finding may optionally include
`extractionEvidence: {startByte, endByte, quote}` using exact half-open UTF-8 offsets, or null for
an omission without extracted text. Quote matching never normalizes Unicode or guesses an anchor.

A complete comparison requires known coverage/scope/view, application/version, all four attestations
and every dimension assessed. A tracked-change original view cannot claim to match the
insertion-included/deletion-omitted scope. Partial and discrepancy records remain valid. Sampling
and outside-scope checks remain visible and never become whole-source approval.

## Preserve the original submission

```sh
pnpm assessment:fidelity collect --bundle /private/reviewer-a-packet \
  --review /private/reviewer-a-packet/review.json --out /private/reviewer-a-record.json
```

Collection rereads the supplied DOCX/text/warning files against packet identities, then preserves
the exact structured submission and its canonical digest in a new sealed record. Changed material,
foreign reviewers/scopes or incompatible bindings fail. The advisory README is bounded/private, but
is not a content identity or a guarantee of correct instructions. Collection needs the packet's
actual files but does not rerun today's extractor; frozen records can later be validated without
originals or the current runtime. Retain earlier submissions rather than overwriting them.

Outcomes are derived from the checks: not reviewed, partial, scope reviewed without discrepancy,
sample reviewed without discrepancy, scope reviewed with exclusions, or discrepancies recorded. They
are scope-specific self-attestations, not objective fidelity scores or admission decisions.

A private summary manifest is `{ "files": ["/private/reviewer-a-record.json"] }`:

```sh
pnpm assessment:fidelity summary --case /private/case-sealed.json \
  --reviews /private/fidelity-records.json --out /private/fidelity-summary.json
```

Up to ten records from distinct declared reviewer IDs can be summarized for one exact case. Records,
scopes, coverage, discrepancy counts and opposing outcomes remain separate; no averaging or
adjudication replaces the originals. Summary exports omit names, experience, application strings,
notes, locators, source text and paths, retaining fixed labels, counts and digests.

## Attach observations to assessment review

For E2 packet preparation, supply a private mapping such as
`{ "comparison-case": ["/private/reviewer-a-record.json"] }` using the reference plan's case IDs:

```sh
pnpm assessment:review packet --plan /private/plan-sealed.json --cases /private/cases.json \
  --originals /private/originals --profiles /private/profiles.json \
  --observations /private/observations.json --fidelity /private/fidelity-map.json \
  --out /private/assessment-packet.json
```

Explicit attachments produce assessment packet v2; omission preserves v1. Each attached record must
match the exact DOCX case. Missing cases remain unassessed. New packet identities prevent old
assessment sheets from silently inheriting changed fidelity records. Individual assessment sheets
include the private observations; aggregate scorecards show separate summaries. Assessment quality
metrics and their population are unchanged, and no admission decision is made automatically.

E4 mechanical records remain immutable with human fidelity not assessed; E5 observations live
alongside them. Source-comparison experience is separate from E2 legal-review qualification. Actual
reviewer participation, intended-view correctness, permission, holdout independence, account
controls and legal acceptance remain outside synthetic test evidence.
