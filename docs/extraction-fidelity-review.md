# Extraction fidelity in the source workspace

Open a ready DOCX source and select **Extraction fidelity**. The workspace loads the retained
original and exact extracted text after checking current source access. On a wide screen they appear
beside each other; narrower screens use **Original preview** and **Extracted text** pane controls.
**Preview zoom** defaults to fitting the page width. Choose 100%, 150% or 200% to inspect details;
larger pages scroll inside the preview.

The embedded DOCX preview is approximate. Pagination, fonts, fields, revisions, drawings and
document stories can differ from Word. Links and embedded content are inactive. Use **Download exact
original DOCX** to inspect unsupported features in an approved local application, and record that
application's actual version and revision display. The original file and extraction remain
immutable.

Review extraction notes, describe the content scope and intended revision state, then record
coverage and completion. Assess the eleven checks individually. Every assessed result needs a
reason; leave uncertain features unassessed or outside scope where permitted. Complete means
complete for the declared scope, not certified fidelity. Known parser warnings prevent contradictory
not-applicable labels.

For a discrepancy, describe its original location and what differs. Optionally locate an exact
extracted passage. Matching preserves literal Unicode and whitespace; repeated passages need more
context. The saved anchor addresses half-open UTF-8 bytes, while the original locator remains a
human description. Mark the corresponding feature check as a discrepancy.

Save the observation with the applicable attestations and preview-limitation acknowledgment. **Saved
fidelity reviews** retains each record, authenticated author ID, date, scope, findings and full
original/extraction binding. It does not select an authoritative reviewer or reconcile disagreement.
Legal acceptance and reviewer qualification remain separate.

If a save's outcome is uncertain, the form freezes the submitted values. **Retry saving review**
recovers the same record without creating a duplicate. A definitive validation error allows
correction. Refreshing or returning to this workspace rechecks access before displaying content;
losing access removes its comparison and draft. Saved history is bounded to one hundred records per
source, with no mutable edit or deletion endpoint.

This production workflow is separate from the private offline
[E5 comparison bundles](../experiments/model-review/extraction-fidelity.md). It does not import or
export those bundles, bind private evaluation cases, change scorecards or automatically admit a
source to a legal evaluation. See [ADR 0023](decisions/0023-web-extraction-fidelity.md) for
contracts, authorization, persistence and preview isolation.
