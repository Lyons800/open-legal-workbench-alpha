# Human comparison of DOCX originals and extracted text

Research checked **27 October 2026**. This note informs E5 under
[ADR 0022](../decisions/0022-human-extraction-fidelity.md), extending
[mechanical extraction verification](original-extraction-verification.md). It concerns an offline
human review record over exact original and extraction identities. It does not introduce a document
renderer, Word integration, automatic legal admission or a fidelity accuracy threshold. No client
document or external corpus was acquired for this research.

## Primary sources

These primary sources were opened on 27 October 2026. The checklist and record design below are our
engineering application of their distinctions; the sources do not validate this implementation.

| Source                                                                                                                                                                                                               | Relevant evidence                                                                                                        | Limit of inference                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Ecma International, [ECMA-376](https://ecma-international.org/publications-and-standards/standards/ecma-376/)                                                                                                        | The format has separate markup, packaging and compatibility parts.                                                       | A package hash, selected XML or a rendered view alone does not establish full format coverage.    |
| Microsoft, [WordprocessingML structure](https://learn.microsoft.com/en-us/office/open-xml/word/structure-of-a-wordprocessingml-document)                                                                             | Document stories include main content, comments, notes, headers, footers and text boxes.                                 | Complete main-story text does not establish complete document content.                            |
| Microsoft, [tracked-change views](https://support.microsoft.com/en-us/word/training/track-changes-in-word)                                                                                                           | Revision display choices differ; hiding markup does not accept or reject revisions.                                      | A displayed final-looking view does not establish the intended agreement state.                   |
| Microsoft, [numbering properties](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.numberingproperties?view=openxml-3.0.1)                                                         | Numbering derives from definitions and styles and appears before literal paragraph text.                                 | Literal text comparison can miss numbering and cross-reference changes.                           |
| Microsoft, [field code](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.fieldcode?view=openxml-3.0.1) and [field updates](https://support.microsoft.com/en-us/word/update-fields) | Field instructions are distinct from display results; results can need updates, including separate table-field handling. | Opening or printing a document can present a field state different from stored extraction text.   |
| Microsoft, [WordprocessingML tables](https://learn.microsoft.com/en-us/office/open-xml/word/working-with-wordprocessingml-tables)                                                                                    | Tables arrange content into rows and columns with layout and cell properties.                                            | Matching flattened words does not establish preservation of row, column or heading relationships. |
| Microsoft, [hidden text](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.vanish?view=openxml-3.0.1)                                                                               | Hidden-text display depends on formatting, style inheritance and application settings.                                   | A passage invisible in one application view may still be present in extracted text.               |

## Bind the comparison before recording a judgment

Export a private comparison bundle only after E4 rereads the retained original and reruns its
declared extractor. The bundle holds the exact original DOCX and exact extracted UTF-8 text as
separate files, with the recorded warnings and a frozen packet identifying the source, case,
extraction, mechanical verification and review assignment. Verify file identities when importing the
completed sheet. A matching sheet seal without the corresponding checked files would not establish
that the review bundle still contains the expected material.

The reviewer opens the exact bundled original in a locally approved application and compares it with
the bundled text. Record application/version, relevant display state, field-update behavior, whether
the original and text were opened, and whether warnings were inspected. The tool does not launch
that application or observe what the reviewer saw. These statements remain self-attestations; binary
and record hashes do not authenticate identity, qualifications, chronology or observed acts.

Keep the retained original unchanged. If an application refreshes fields, changes revision state or
saves a different binary, distinguish that view or derivative from the pinned original. Do not
replace the retained original or silently treat revised content as the old extraction. A changed
source or extraction needs a new version and another bound review.

## Declare the comparison scope

The assignment states its intended revision state and content scope before the review. Record
whole-source, sample or unknown comparison coverage explicitly. A reviewer can assess a declared
scope without claiming that all other document content was faithfully extracted. Sampling,
unassessed checks and scope exclusions must remain visible in the derived status.

Use a fixed checklist rather than deriving questions only from emitted warnings:

1. Main-body wording, Unicode, omissions, duplication and reading order.
2. Tables, merged cells and the relationships between headings, rows and values.
3. Numbering, clause labels and cross-references, including inherited numbering.
4. Field instructions, stored display results and the chosen update behavior.
5. Insertions, deletions and moves against the intended revision state.
6. Headers and footers, including content that differs by section.
7. Footnotes and endnotes and their connection to body passages.
8. Comments and other review material within the declared scope.
9. Drawings, images and text boxes, including text not represented as body paragraphs.
10. Hidden text and alternate-content behavior under the recorded view.
11. Source role, so contract and amendment are compared with their own originals rather than each
    other's extracted text.

Each check records a match, discrepancy, not-applicable, not-assessed or outside-scope label, with a
reason for every assessed label. Not-applicable requires a reason for the feature's absence or
irrelevance; absence of an extractor warning cannot supply that conclusion automatically.
Outside-scope is an explicit exclusion, not successful coverage. Not-assessed includes uncertainty
and inability to inspect the relevant view. An observed discrepancy is not converted to a match
merely because the extractor's documented policy explains it.

Findings retain a human-readable original locator and description. An optional extraction anchor
must match exact half-open UTF-8 byte offsets and quoted text in the frozen extraction. Original
page/section/table descriptions are reviewer statements, not machine-validated DOCX anchors. A
correct extraction quote does not demonstrate that omitted original content was inspected.

## Separate human records from admission and model evaluation

Derive descriptive review states from the recorded scope, attestations and checklist. A partial or
sample comparison cannot become whole-source fidelity approval. Scope exclusions remain visible even
when all inspected material matches. A whole-source record with no recorded discrepancy means the
supplied reviewer declared that outcome under the specified conditions; it is not an objective
error-free extraction guarantee.

Retain every completed record separately. Multiple reviewer records can disagree without one
silently superseding another. E5 does not add adjudication, select a winning opinion or admit a case
automatically. Model-quality collection and scorecards may carry bound records and report their
counts, but those records do not change issue-coverage denominators, reviewer qualification, legal
acceptance or model correctness. No numeric fidelity threshold follows from these sources.

Historical collection validates frozen record relationships without requiring today's parser or the
original bundle files. It must not claim a fresh mechanical rerun or new human observation. Existing
E4 cases and extraction receipts retain their original human-fidelity-not-assessed semantics; attach
later records separately rather than editing historical artifacts.

Private bundle files, reviewer details, application descriptions, locators and findings remain
outside Git or in ignored owner-private storage. Aggregate exports retain bounded status/count
information rather than source text or free-form reviewer content. Tests use owned synthetic
packages and fabricated attestations; they do not establish actual reviewer participation.
