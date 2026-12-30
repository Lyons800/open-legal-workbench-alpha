# Document-first Ace workspace refinement

Baseline: `c0b736efc79f0784b9ddd032f015669add62638e`, the matter-intelligence planning topic in
draft #59. This is a presentation and browser-state change over the existing product. The separate
retrieval evaluation in draft #60 does not become an automatic Assistant capability here.

## Reference and resulting behavior

The user asked for a closer match to Ace's working layouts and less competing text. Reviewed public
[Lightbound](https://acedesign.io/work/lightbound), [Langdock](https://acedesign.io/work/langdock),
[Twin](https://acedesign.io/work/twin) and [Teamloom](https://acedesign.io/work/teamloom) portfolio
pages. Rendered Lightbound navigation and table layouts, Langdock's detail workspace and Teamloom's
inbox as reference screenshots. These portfolio examples establish composition and craft references,
not authenticated behavior or performance evidence. No competitor images, branding or code ship in
the application.

Files now gives the document the primary reading area. The desktop evidence inspector starts closed,
opens on text selection or through Evidence, and can close without discarding a draft. Recovered
passages and uncertain saves start open. Saving and uncertain reconciliation prevent closing that
desktop inspector; the existing smaller-screen Text/Evidence tabs remain available.

Extraction notes now occupy a compact strip, expand on request and close with keyboard focus
restored. Tracked-change treatment and other prioritized material limitations remain visible in the
collapsed summary. The full explanation list and exact parser codes remain available. The same
component serves the Assistant's exact-source inspector. Compare original names the existing DOCX
fidelity entry point; Source details uses a labelled information icon on small screens.

The Assistant has a compact header, quieter history ledger, centered working column and question
entry before source selection. Scope limits and citation version labels use progressive disclosure.
Full source bindings, processor disclosure, extraction limitations and unknown outcomes remain
inspectable. Manual notes, independent full-source questions and explicit human saves retain their
existing semantics. No new model, connector, PDF, export or document-approval capability is implied.

The [design system](../DESIGN.md), development-only sidecar and [workspace guide](workspace.md)
record the current composition and controls. Assets remain local and the API, migrations, wire
schemas, authorization and worker execution logic are unchanged.

## Verification boundary

The new browser scenarios exercise reopening and keyboard dismissal at 1440/820/390, unchanged
canonical text, tracked-change disclosure, draft retention, close-focus return and opening the
inspector after exact Unicode selection without creating evidence. The same scenarios are included
in built-CSP, Vite and forwarded localhost cohorts. Existing source-revocation, uncertain-save,
fidelity and Assistant tests remain the authority for those behaviors.

Final repository, browser and independent rendered-review outcomes belong to this topic's draft PR
and its exact head. Synthetic before/after captures and controller logs are private development
artifacts under `.artifacts/ace-document-workspace`; they do not establish comparative usability,
legal quality, firm deployment acceptance or production performance. No deployment, database
reseeding or real model request is part of this refinement.
