# 0007 Document engine selection

Status: Proposed

## Question

Which engine can support a complete native browser workflow and dependable Word interoperability
under our version, evidence, collaboration and distribution rules?

## Candidates

Compare Docxodus as a permissive document-engine candidate. SuperDoc's current release requires a
separate rights decision: its AGPL editor depends on a proprietary DOCX engine whose published terms
restrict this comparison. OpenContracts is a corpus/annotation substrate rather than a demonstrated
equivalent edit/export engine. An HTML/rich-text editor plus conversion does not establish a
faithful DOCX model.

## Required experiment

Use 30 to 50 appropriately permissioned or owned fixtures with tables, numbering, headers, notes,
fields, Unicode, multiple reviewers and inherited revisions/comments. Open, inspect, edit a targeted
passage, preserve inherited review state, accept or reject the new batch, export and reopen in Word
Windows, Mac and web. Measure unintended semantic and visual changes, anchor stability, conflicts
and performance.

Choose one authoritative edit transaction owner. Serialize mutations against a version initially;
simultaneous collaborative edits require additional evidence. Keep document-engine versions aligned
between browser and server. Reprocessing must not rewrite the evidence underlying historical
citations.

## Exit

Record technical results, reproducible fixtures, engine/runtime versions, licence implications and
operational footprint. Select or reject with evidence. Do not place either editor in the default
dependency graph before this decision.

## Bounded spike, 26 October 2026

The [measured report](../research/document-engines.md) and
[isolated reproducible harness](../../experiments/document-engines/README.md) retain 40 original
synthetic fixtures, exact package/source metadata and structured results. Docxodus 14.2.0 completed
200 operations in each of two configurations with selected preservation checks passing, but its
persistent anchors generated OpenXML validation errors in all 160 mutated exports. Disabling them
removed those errors while changed-paragraph anchors failed to survive reopen. Tracked workflows
also changed the document-wide tracking setting. The bundled LibreOffice development build supplied
only a no-edit normalization control. No SuperDoc engine was executed after the license gate arose.

No engine is adopted. Resolve the anchor/export tradeoff, save policy and complete supply-chain
rights before another bounded Docxodus browser experiment. Word Windows/Mac/web, visual fidelity,
font resolution, collaboration, concurrency and production browser integration remain pending.
Historical platform evidence remains version-bound and independent of engine-generated anchors.
