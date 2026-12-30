# Ace-informed workspace design

The user requested the UI work at [Ace Design](https://acedesign.io/) as the new reference. This
topic starts from matter Assistant head `6d44627a365e03e3d6db4d7f5cd79a349b3d112c` in draft PR #53.
It changes presentation of existing workflows and keeps their product behavior and authority.

## Research and direction

Inspected public [Lightbound](https://acedesign.io/work/lightbound) and
[Langdock](https://acedesign.io/work/langdock) case-study screens. Lightbound describes one
workspace for agents, documents and team work; Langdock describes a unified enterprise AI
environment. These are portfolio presentations, not evidence of authenticated product behavior.

The useful observed visual mechanisms are a narrow labelled sidebar, quiet selection, a rounded
white working frame, a compact contextual top strip, generous reading space, fine neutral seams and
small contextual controls. Preserve those as one system across all implemented destinations. Source
identity, actual extraction warnings and revision/recovery states remain explicit. A model answer
does not acquire legal correctness from its appearance.

The supplied reference pins the visual world. The Operate direction seed `seed:6bc9706da466289c`
assigns the third structural candidate, source/document pairing. The product's other viable views
are an assistant-first workspace, full-width review table, note editor, personal work queue, firm
Library and matter directory. Their existing tasks determine composition; unrelated aesthetic
challengers do not override the user's specific reference.

## Implementation boundaries

- Shared neutral tokens, native controls, typography and shell establish the new direction.
- Matter and source headers, source selection, reader and evidence panes form the first complete
  reference workflow. Existing responsive panes and modal navigation remain operable.
- Tables, tasks, Library, reviews and Assistant inherit the same navigation and component grammar.
- Existing locally shipped fonts and icons remain; no dependency, hosted font, competitor logo,
  screenshot plate, backend, contract, database or model configuration change is needed.
- Keep the current product name and truthful workflow copy. Do not add mock navigation, search,
  integrations, account controls or processing capabilities to resemble a portfolio screenshot.

## Delivery and verification

Record actual synthetic before/after views and exact-source binding. Run formatting, types, lint,
boundaries, contracts, build and existing unit tests. Exercise the complete isolated built-CSP, Vite
and forwarded browser cohorts with zero retries. Verify keyboard focus, source text selection, long
metadata, dirty/uncertain operations, phone Back and responsive inspection. No development database
reset or reseeding is authorized.

An independent actual-diff review and fresh rendered finish review precede handoff. The documenter
updates DESIGN.md and its sidecar from the final implementation; a reference choice is not pixel
comp approval. Commit the coherent presentation changes on a separate topic, open a draft PR on #53
and check its final-head CI. Deployment, model sends and merging remain separate actions.
