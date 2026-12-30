# Original DOCX ingestion and extraction verification

Research checked **27 October 2026**. This note informs E4 under
[ADR 0021](../decisions/0021-private-docx-ingestion.md), extending the
[private-case provenance method](private-evaluation-cases.md) and the existing
[document-engine comparison](document-engines.md). It concerns a bounded offline extraction
workflow, not a Word renderer, editing-engine adoption or legal admission. No client document,
external corpus, provider response or third-party implementation was acquired for this research.

## Primary sources

The following primary sources were opened on 27 October 2026. The protocol below is our engineering
application of their distinctions; these sources do not certify this implementation.

| Source                                                                                                                                                                                                                                                                                                                                                                             | Relevant evidence                                                                                                                            | Limit of inference                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Ecma International, [ECMA-376](https://ecma-international.org/publications-and-standards/standards/ecma-376/)                                                                                                                                                                                                                                                                      | Office Open XML separates document markup, package conventions, compatibility and transitional features.                                     | Reading selected package XML is not full format validation, faithful rendering or coverage of every feature.                |
| Microsoft, [WordprocessingML document structure](https://learn.microsoft.com/en-us/office/open-xml/word/structure-of-a-wordprocessingml-document)                                                                                                                                                                                                                                  | Main text is one story; headers, footers, comments, notes and text boxes can hold other content.                                             | A successful main-body extraction cannot establish that every legally relevant passage was included.                        |
| Microsoft, [inserted runs](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.insertedrun?view=openxml-3.0.1), [deleted runs](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.deletedrun?view=openxml-3.0.1) and [Word revision views](https://support.microsoft.com/en-us/word/training/track-changes-in-word) | Revisions have explicit markup. Displaying incorporated changes differs from accepting or rejecting them.                                    | A text-selection policy is not a Word revision-acceptance transaction or proof of the intended agreement version.           |
| Microsoft, [field instructions](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.fieldcode?view=openxml-3.0.1) and [numbering properties](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.numberingproperties?view=openxml-3.0.1)                                                                             | Field instructions differ from display text. Numbering can derive from definition instances and paragraph styles, outside literal text flow. | Stored field results may be stale; plain text alone need not retain clause numbers or their inherited rules.                |
| Python, [XML security](https://docs.python.org/3/library/xml.html#xml-security) and [ZIP decompression pitfalls](https://docs.python.org/3/library/zipfile.html#decompression-pitfalls)                                                                                                                                                                                            | Untrusted XML and compressed containers can consume disproportionate resources. Parser behavior also depends on the installed Expat runtime. | File type or extension checks alone do not bound parsing; application limits do not constitute an operating-system sandbox. |

## Keep original, extraction and case identities distinct

Read a bounded DOCX as exact original bytes and verify the supplied length and SHA-256 before
extraction. Retain those bytes separately in the owner-private content-addressed original store; do
not rewrite the document or call a JSON input digest the original-document digest. Preserve the raw
import manifest's own byte identity separately from the original and extraction identities.

Reuse the existing bounded Python extractor through its TypeScript adapter. Record the extractor and
configuration identity, implementation fingerprints and declared runtime with the extraction.
Normalized text has its own exact UTF-8 byte identity and immutable warnings. Derive the case from
that extraction, keeping imported provenance, classification, criteria and playbook declarations
bound to the complete artifact set.

These identities answer different questions. Original hashes identify binary content; extraction
hashes identify text and its recorded context; case hashes identify evaluation inputs and
declarations. None authenticates an author, proves permission or timestamps an independent act.
Evidence offsets remain half-open UTF-8 byte ranges in the exact normalized text, never DOCX package
offsets, page coordinates or editable OOXML anchors.

## Verify reproduction without overstating fidelity

At ingestion, execute the bounded extractor twice against the same checked bytes and compare exact
normalized UTF-8 text, warnings and extraction fingerprints. Verification later rereads the retained
original, checks its binary identity, reruns the declared extractor/runtime and compares the same
results. Record a separate mechanical-verification receipt bound to the original, extraction and
implementation identities. Reject changed binaries, extraction outputs, warnings, runtimes and
bindings; never silently substitute a newly extracted version.

This establishes reproducibility under the recorded implementation and runtime. Two matching runs
can reproduce the same omission. A binary hash without the corresponding file cannot verify that an
extraction came from it. An internally consistent historical artifact is also not a present-day
rerun: historical collection and scoring must preserve that distinction.

Before live preparation or receipt inspection, require the original store and repeat mechanical
verification for every DOCX-backed case in the supplied private inventory. Bind original and
extraction identities into the real source manifest, planner context and resulting evidence as
distinct values; metadata attached only beside a normalized-text case would leave the production
preparation describing the wrong source representation.

## Preserve the extractor's material limits

The current extractor joins paragraphs, turns tables into text without layout, includes inserted and
move-to text, and omits deleted and move-from text. It does not render Word's revision views or
accept revisions. It omits comments, headers, footers, footnotes and endnotes; numbering is not
rendered, field display text is not recalculated, and images are not interpreted. Alternate content
uses its fallback only. Text boxes are flattened; hidden text may be included. These choices can
change the apparent scope or meaning of a legal passage.

Warnings describe detected features rather than a complete inventory. For example, numbering may be
inherited from styles even when the main document has no explicit numbering properties. Absence of a
warning therefore does not establish absence of the feature or legal completeness. Preserve warnings
in private review context and report mechanical verification separately from human fidelity review.

Human comparison with the original, appropriate revision state, omitted stories, clause numbering,
fields and table relationships remains **not assessed** by this workflow. That work needs a later
scoped review protocol bound to the exact original and extraction; it must not be inferred from
reproducible bytes, a supported quotation or a model assessment.

## Bounded private operation

Retain the existing archive/XML/resource limits and payload-free failures. No ZIP members are
extracted to disk and no external relationship is fetched. A subprocess with time and memory limits
does not isolate a compromised interpreter or native library from the host; deployment sandboxing
remains separate. Keep private inputs and originals outside Git or in ignored storage, reject
symlink paths, write new owner-private files without overwrite, and log no source text or private
paths.

Use synthetic DOCX files generated from owned XML for tests. Passing this workflow establishes no
actual private-case acquisition, rights, verified holdout status, qualified reviewer participation,
account controls or legal acceptance. Keep E3 normalized-text artifacts and earlier public fixture
artifacts valid under their original semantics.
