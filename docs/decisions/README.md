# Architecture decisions

Accepted decisions govern this implementation. Proposed decisions record an experiment or a choice
that remains open. Change an accepted decision with a superseding record and the evidence that
motivated it.

| Record                                                    | Status                                         | Subject                                                                                         |
| --------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [0001](0001-modular-monolith.md)                          | Accepted                                       | Product and process boundaries                                                                  |
| [0002](0002-repository-and-contracts.md)                  | Accepted                                       | Repository and shared contracts                                                                 |
| [0003](0003-authorized-actions.md)                        | Accepted                                       | Authorized human and agent actions                                                              |
| [0004](0004-document-evidence-identity.md)                | Accepted                                       | Immutable documents and evidence identity                                                       |
| [0005](0005-execution-and-runtime.md)                     | Accepted boundary, runtime open                | Durable work and runtime adapters                                                               |
| [0006](0006-license-and-dependencies.md)                  | Accepted                                       | Original-code licence and dependency gates                                                      |
| [0007](0007-document-engine-adoption.md)                  | Proposed                                       | Browser document-engine adoption                                                                |
| [0008](0008-persistence.md)                               | Accepted, bounded development slice            | PostgreSQL, immutable versions and execution                                                    |
| [0009](0009-first-web-workspace.md)                       | Accepted for local development                 | Browser, HTTP and extraction composition                                                        |
| [0010](0010-identity.md)                                  | Accepted, protocol-tested                      | OIDC identities, persisted sessions and explicit provisioning                                   |
| [0011](0011-ingestion-worker.md)                          | Accepted, bounded extraction                   | Durable ingestion worker, fencing and recovery                                                  |
| [0012](0012-evidence-backed-reviews.md)                   | Implemented, bounded human review              | Versioned review inputs, findings and attributed decisions                                      |
| [0013](0013-browser-regressions.md)                       | Accepted testing boundary                      | Owned browser runtime, regression scenarios and CI                                              |
| [0014](0014-processing-permission.md)                     | Implemented permission boundary                | Configuration-bound processor approval and audited policy                                       |
| [0015](0015-durable-model-review.md)                      | Implemented execution infrastructure           | Durable dispatch, unvalidated receipts and conservative recovery                                |
| [0016](0016-validated-assessments.md)                     | Implemented backend boundary                   | Versioned assessments, exact protocol binding and human promotion                               |
| [0017](0017-browser-assessment-review.md)                 | Implemented browser boundary                   | Criteria, protected view lifecycle and human assessment inspection                              |
| [0018](0018-assessment-acceptance-evidence.md)            | Accepted experiment boundary                   | Offline preparation, deterministic probes and private acceptance evidence                       |
| [0019](0019-qualified-review-collection.md)               | Accepted collection boundary                   | Private reviewer records, adjudication and descriptive scorecards                               |
| [0020](0020-private-evaluation-cases.md)                  | Accepted private-case boundary                 | Normalized-text private cases, provenance and versioned evaluation binding                      |
| [0021](0021-private-docx-ingestion.md)                    | Accepted original/extraction boundary          | Private DOCX originals and mechanical extraction verification                                   |
| [0022](0022-human-extraction-fidelity.md)                 | Accepted fidelity review boundary              | Human comparison packets and scoped extraction observations                                     |
| [0023](0023-web-extraction-fidelity.md)                   | Implemented browser fidelity boundary          | Authorized original/text comparison and immutable scoped reviews                                |
| [0024](0024-web-fidelity-admission.md)                    | Accepted admission boundary                    | Complete web histories and exact offline private-case admission                                 |
| [0025](0025-matter-home.md)                               | Accepted bounded home boundary                 | Authorized matter overview and global/local workspace navigation                                |
| [0027](0027-source-bound-edit-proposals.md)               | Accepted exact proposal boundary               | Immutable extraction-bound edit versions, decisions and command reconciliation                  |
| [0029](0029-structural-docx-proof.md)                     | Accepted bounded proof; engine no-go           | Exact structural targets and independent package-delta evidence                                 |
| [0031](0031-live-session-structural-mapping.md)           | Accepted bounded experiment                    | Same-live-session source mapping through a compiled experimental runtime                        |
| [0033](0033-saved-literal-candidate-proof.md)             | Accepted bounded experiment                    | Saved untracked literal candidates, exact package checks and explicit declaration adapter       |
| [0035](0035-tracked-native-batch-proof.md)                | Accepted bounded experiment                    | Native revision receipts, selective decisions and original tracking settings                    |
| [0037](0037-proposal-docx-target-inspection.md)           | Implemented bounded inspection                 | Read-only current-proposal DOCX provenance and reauthorized target disclosure                   |
| [0039](0039-confined-docx-runtime-proof.md)               | Implemented experimental boundary              | Separate Node/WASM namespace, descriptor, hard resource and read-only projection proof          |
| [0040](0040-confined-literal-candidate-proof.md)          | Implemented bounded experiment                 | Confined raw mutation/save, independent final-byte validation and fresh confined reopen         |
| [0041](0041-durable-unapproved-candidate-preparation.md)  | Implemented opt-in backend boundary            | Exact frozen preparation, fenced leases, private produced recovery and unapproved publication   |
| [0042](0042-browser-candidate-preparation.md)             | Implemented browser boundary                   | Exact preparation intent, observed progress, cancellation reconciliation and private inspection |
| [0043](0043-candidate-comparison-observations.md)         | Implemented text-review boundary               | Independent final text, frozen comparison and exact attributed human observations               |
| [0044](0044-docx-word-acceptance.md)                      | Implemented; adoption blocked                  | Broader owned DOCX measurements, exact native Word packets and conservative human evidence      |
| [0045](0045-personal-matter-tasks.md)                     | Accepted and implemented                       | Personal matter tasks, full review lineage, revisioned writes and exact retry receipts          |
| [0046](0046-manual-review-tables.md)                      | Accepted for implementation                    | Versioned criteria, exact-source manual tables, per-cell decisions, locks and history           |
| [0047](0047-native-release-recovery.md)                   | Implemented bounded native proof               | Complete runtime union, allowlisted bundle and isolated restore/upgrade rehearsal               |
| [0048](0048-container-clean-runner.md)                    | Accepted for implementation                    | Pinned confined container image, independent runner transfer and fresh-volume restore           |
| [0049](0049-procless-container-parser.md)                 | Accepted for implementation                    | Proc-less container parser, checked descriptor closure and final-process kernel attestation     |
| [0050](0050-compose-administration.md)                    | Accepted for implementation                    | Verified Compose package, owned explicit administration and same-schema artifact replacement    |
| [0051](0051-independent-administrator-acceptance.md)      | Implemented; firm acceptance pending           | Private exact-bound administrator observations and conservative independent acceptance gates    |
| [0052](0052-encrypted-recovery-custody.md)                | Accepted for bounded implementation            | Pinned offline recipient encryption, authenticated recovery and separate key custody            |
| [0053](0053-authorized-criteria-library-discovery.md)     | Accepted for implementation                    | Authorized cross-matter discovery and exact inspection of existing matter-owned criteria        |
| [0054](0054-governed-firm-criteria-and-exact-adoption.md) | Implemented governed knowledge boundary        | Explicit publisher policy, immutable publication, withdrawal and exact matter adoption          |
| [0055](0055-bounded-docx-failure-observations.md)         | Implemented; verification pending              | Private exact-bound failure checkpoints without widening confinement or preservation profiles   |
| [0056](0056-schema14-packaged-upgrades.md)                | Implemented; topic-head proof required         | Original schema-13 package upgrade, retained recovery and schema-14 encrypted restore           |
| [0057](0057-published-criteria-review-table-workflow.md)  | Implemented; topic-head proof required         | Atomic exact-publication adoption and document-bound manual table creation                      |
| [0058](0058-durable-table-cell-assistance.md)             | Implemented backend; topic-head proof required | Durable exact-cell assistance, captured receipts and cited typed suggestions                    |
| [0059](0059-table-assistance-human-save.md)               | Implemented; topic-head proof required         | Browser inspection, exact human save and complete saved evidence lineage                        |
| [0060](0060-selected-cell-assistance-batches.md)          | Implemented; topic-head proof required         | Durable explicitly selected cells, atomic admission, independent progress and exact replay      |

| [0061](0061-matter-assistant-and-saved-notes.md) | Accepted implementation; topic-head proof
required | Exact matter questions, durable cited answers and editable notes with immutable source
origin |

| [0062](0062-matter-source-content-search.md) | Accepted implementation; topic-head proof required
| Authorized matter content search, rebuildable projection and exact ordinary evidence capture |

Each new record should state context, decision, alternatives, consequences and verification. Include
the scope of evidence; a library's advertised capability is not a successful integration test.

| [0063](0063-human-evidence-backed-notes.md) | Accepted for implementation; topic-head proof
required | Deliberate human evidence selection, exact frozen source union and compatible versioned
notes |

| [0064](0064-retrieval-evaluation.md) | Implemented offline evaluation; runtime contract proposed |
Actual lexical adapter, exact owned relevance spans, fixed budgets and separate public evaluation |

| [0065](0065-automatic-matter-retrieval.md) | Implemented on topic; integrated proof required |
Immutable exact-scope retrieval plans, bounded actual excerpts and durable source-bound answers |

[0066](0066-matter-conversations.md): private multi-turn conversations; implementation and
verification in progress.

[0067](0067-conversation-answer-notes.md): explicit answered-turn publication, frozen source union,
immutable selected-answer provenance and editable human notes; exact-head verification required.

[0068](0068-conversation-editor-continuity.md): transient same-owner question/note caret, selection
and scroll restoration after current authorization, without changing concealment or native undo.

[0069](0069-native-source-selection-continuity.md): native canonical-source selection, stable-text
highlights, explicit compatibility fallback and source-owned range lifecycle; acceptance pending.

[0070](0070-pdf-workflow-contracts.md): proposed complete born-digital PDF workflow contracts;
versioned mixed coverage, page-cited assistance/saved work and gated parser/renderer adoption.

[0071](0071-source-inspection-continuity.md): fresh-authority exact Search inspection,
reading-anchor and focus-intent continuation; topic verification in progress.

[0074](0074-versioned-document-read-contracts.md): proposed explicit mixed-document intake/read
contracts; retained originals, truthful representation states and operation identity remain
admission-gated.

[0075](0075-scoped-document-upload-recovery.md): isolated scoped upload operation identity; exact
retry and authorized reconciliation, with schema-26 packaging and public admission gates open.

[0076](0076-authorized-mixed-source-reads.md): inactive authorized mixed-original inventory, exact
legacy metadata, page representation states and coherent bounded reads; consumer admission pending.

[0077](0077-native-source-interactions.md): native Search-preview selection, persistent source
identity and responsive Text/Evidence keyboard/focus behavior within the existing source owners.

[0078](0078-docker-preview.md) describes the local Docker preview, conversion and provider
boundaries.

[0079](0079-preview-accounts.md) covers first-admin setup, invitations and local password recovery.
