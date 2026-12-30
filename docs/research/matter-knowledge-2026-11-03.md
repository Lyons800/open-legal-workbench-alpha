# Matter knowledge: research and implementation gaps

Reviewed 3 November 2026 against source `318f2b8d4e1efc2c9183505c085ec6b1feb7942c`. This research
informs the [proposed milestone](../plans/matter-knowledge.md); it does not describe an implemented
search system. Three independent agents audited architecture, current competitor documentation and
the existing UX/delivery boundaries. The recommendation below is our synthesis.

## Current gap

The application has immutable DOCX/TXT sources, exact evidence, human review, criteria Library,
review tables, optional assistance, personal tasks and attributed notes. Its Assistant deliberately
uses complete text from one through four explicitly selected extraction versions, at most 65,536
UTF-8 bytes; it has no automatic retrieval or implicit conversation context. Source content search
is absent and PDF input is explicitly refused. The current Files and directory filters are not a
document-content search engine.

Manual notes already accept up to four exact source bindings, but the New note browser flow is
source-free. Only an Assistant-derived origin currently contains literal citation spans. A human
evidence-backed note therefore needs an explicit new provenance contract; neither pasted quotation
text nor a source binding alone constitutes a validated citation. See
[ADR 0061](../decisions/0061-matter-assistant-and-saved-notes.md),
`packages/contracts/src/matter-assistant.ts`, `apps/web/src/assistant/use-assistant.ts`, and the
document extractor's existing PDF refusal.

## Current primary sources

| Source                                                                                                                                                                          | Supported observation                                                                                                                                                                       | Limit and consequence                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Harvey getting started](https://help.harvey.ai/articles/getting-started-with-harvey)                                                                                           | Documents questions, drafting and links to exact sources within threads; distinguishes navigation search for saved objects.                                                                 | Its 29 October update warns that Harvey II rollout changes account experience. Object search is not evidence of document-content retrieval.                                          |
| [Harvey Vault release notes](https://help.harvey.ai/release-notes/category/vault)                                                                                               | The 26 August release describes finding relevant documents from an attached full Vault without manual file selection; 14 October documents starting threads and review tables from a Vault. | Vendor-documented releases, not measured retrieval accuracy. Public category summaries are readable; individual detail pages can require authentication.                             |
| [Harvey Vault](https://www.harvey.ai/platform/vault)                                                                                                                            | Describes repositories, cited reports, tables and knowledge collections.                                                                                                                    | Marketing scope and scale claims are not this project's acceptance targets.                                                                                                          |
| [Harvey document-processing releases](https://help.harvey.ai/release-notes/category/document-processing)                                                                        | Describes PDF, image, email and spreadsheet capabilities, including citation-related workflows.                                                                                             | Confirms the importance of input coverage, not PDF/OCR reading-order fidelity or our ability to reproduce it.                                                                        |
| [Legora Tabular Review](https://legora.com/product/tabular-review)                                                                                                              | Presents document rows, question columns, expandable source reasoning and an embedded Assistant.                                                                                            | Much of this workflow already exists here; another table surface is a lower priority than source discovery.                                                                          |
| [Legora Editor](https://legora.com/product/editor)                                                                                                                              | Connects Assistant/review outputs to editable work products, underlying citations and styled Word export.                                                                                   | Public product description, not a tested export round trip. It supports a connected evidence-to-work-product journey.                                                                |
| [Legora integrations](https://legora.com/product/integrations)                                                                                                                  | Describes precedent discovery, drafting and versioned save-back with source permissions and audit trails.                                                                                   | Availability and functionality vary by integration. A logo does not establish a usable connector.                                                                                    |
| [Legora legal research](https://legora.com/product/legal-research)                                                                                                              | The live page describes publisher/official sources, attorney editors and a proprietary ontology.                                                                                            | Different scope from private matter search. Older indexed snippets must not be treated as current verified-law guarantees.                                                           |
| [Legora/Conga announcement](https://legora.com/newsroom/legora-and-conga-integrate-to-bring-enterprise-contracts-into-the-agentic-operating-system-for-legal-work)              | The 2 November announcement separates ingestion, save-back and natural-language search into rollout phases.                                                                                 | Announced integration work is not necessarily generally available or one completed workflow.                                                                                         |
| [PostgreSQL 17 text-search controls](https://www.postgresql.org/docs/17/textsearch-controls.html) and [index types](https://www.postgresql.org/docs/17/textsearch-indexes.html) | Native query parsing, lexical normalization, ranking and GIN indexes provide a first self-hosted search candidate.                                                                          | Lexemes and positions are not evidence byte offsets. Generated headlines are not safe canonical evidence or HTML to inject into the browser.                                         |
| [LegalBench-RAG paper](https://arxiv.org/abs/2408.10343) and [author repository](https://github.com/zeroentropy-ai/legalbenchrag)                                               | Separates retrieval evaluation from generated-answer evaluation and measures precisely located passages.                                                                                    | Repository code licensing does not settle every underlying corpus's rights. Public benchmark performance does not establish UK/Ireland legal usefulness or confidentiality behavior. |

Public product pages and release notes were inspected; no authenticated competitor tenant, live
integration, vendor performance benchmark or professional legal evaluation was tested. This is
research about product scope and engineering choices, not permission to ingest those sites or
redistribute a benchmark corpus.

## Recommendation and alternatives

Prioritize **find evidence across a matter → inspect its exact source → save it → deliberately
attach human-selected evidence to a versioned note**. This connects existing owners and helps a
lawyer who does not already know the relevant filename. It provides useful manual work without a
model account or pilot firm and creates a measurable foundation for later retrieval-assisted
answers. The final note step must distinguish selected quotations from support for edited prose.

Bounded born-digital PDF intake is next for source coverage. Run its parser/license/isolation and
reading-order comparison in parallel, but do not make a second format a prerequisite for the first
search workflow. Scanned PDFs and OCR need their own profile and evaluation.

Retrieved-context Assistant answers follow an explicit retrieval manifest and evaluation decision;
do not silently change the existing full-source request meaning. Professional work-product delivery,
Word integration, connectors, collaboration and configurable workflows follow their own owned
boundaries. External legal research additionally needs rights, jurisdiction coverage,
authority/currency handling and local professional evaluation.

## Technical implications to measure

Start with existing PostgreSQL and exact extraction text. Compare bounded literal/phrase behavior
with lexical search on owned representative examples before fixing query syntax and ranking. Keep
canonical UTF-8 passage intervals separate from normalized index terms. Authorization must precede
ranking, counts and snippets; use no corpus-wide ranking statistics influenced by denied sources.
Record accessible search coverage, caps, query/index profile and explicit limitations.

Use owned synthetic fixtures for repeatability and private permissioned cases for later qualified
assessment. Measure passage recall at a fixed result budget, source diversity, repeated-clause
ambiguity, no-match behavior, indexing lag and query latency at declared corpus sizes. Publish the
corpus, workload, environment, method and observed results; do not invent throughput or quality
targets from vendor claims. Choose release thresholds before evaluating a held-out set. Legal
support, extraction fidelity and retrieval quality remain separate measurements.
