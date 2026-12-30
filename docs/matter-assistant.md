# Matter assistant and saved notes

Open a matter's **Assistant** section to ask about selected document versions or keep editable
notes. The [implementation decision](decisions/0061-matter-assistant-and-saved-notes.md),
[delivery plan](plans/matter-assistant-notes.md) and
[primary-source research](research/matter-assistant-2026-11-03.md) explain the boundaries. This is
selected-source assistance, not general legal research or a document editor. The
[delivery record](matter-assistant-delivery.md) records verification and remaining gates.

## Ask and inspect

Choose **New question**, select one through four ready DOCX/text extraction versions, and write the
question. The request uses their complete text, up to 65,536 UTF-8 bytes in total; it refuses excess
rather than silently truncating. Each question is independent. Earlier answers and notes are not
included implicitly, and no tools or external research are available to the model.

Source selection triggers current access/processor preflight. Inspect a configured processor before
requesting an answer. Reading a document does not grant processing permission. Changing the selected
sources resets that processor selection so a later request cannot inherit obsolete consent.

A saved request retains exact inputs and observed progress across reload. Cancellation is a
persisted request and does not establish that a dispatched processor performed no work or incurred
no cost. A possibly sent request without a durable response has an unknown outcome and is not
silently sent again. If an admission acknowledgement is lost, the UI retains the same operation and
request for explicit reconciliation.

An answer is a machine suggestion. Open its citations to inspect the exact normalized extraction and
matched passage. Byte coordinates are half-open UTF-8 offsets, not Word/page editing positions. A
matched quotation proves location in the selected extraction; it does not establish that the passage
supports the conclusion, that extraction was complete or that the answer is legally correct.
Unassessed, failure, cancellation and unknown outcomes retain their distinct meanings.

## Save and revise a note

**Save as note** opens an editable title/body form; a result never creates a note automatically.
Save explicitly after reviewing the suggestion and sources. The note retains its original request,
result identity/digest, original answer and matched citations, plus every selected source reference.

Later edits append attributed versions using an expected-version check. Old versions remain
inspectable. A concurrent edit conflicts rather than overwriting the other version. A lost save
acknowledgement keeps the exact command for reconciliation; replay does not append another version.
Titles are bounded to 200 characters, bodies to 12,000, and a note to one hundred versions.

The original answer's citations appear separately from current note prose. Editing prose does not
newly validate its claims or remove source restrictions. The original source set and origin remain
fixed across every revision; create a new note to establish a different lineage.

**New note** creates manually authored work without a processor or source selection. The product
supports source-free notes and optional exact source bindings at the API. It does not infer a source
citation from text pasted by a person.

### Attach captured evidence

In a new human-authored note, open **Attach saved evidence**, choose an exact source version and
select quotations already captured in Files. Select up to sixteen quotations. The authoritative
preflight resolves their full source union, including restrictions inherited from review tables or
assessments; at most four complete source versions and 65,536 UTF-8 bytes of quotations can be
attached. Excess selections are refused, not shortened. Saving needs no processor or model
configuration.

The saved note displays **Human-selected evidence** separately from its prose and from any machine
answer provenance. **Show in source** opens the exact original document/extraction occurrence using
the note owner's complete authorization boundary. Repeated quotations are distinguished by their
UTF-8 byte ranges. Pasting or editing note prose does not create a verified citation or establish
that a selected passage supports a conclusion.

Evidence IDs, quotations, byte ranges, hashes and the complete source set stay fixed across later
prose revisions. Create a new note to select different evidence. This flow does not modify the
lineage of an existing source-free or Assistant-origin note. The compatibility and persistence
decision is [ADR 0063](decisions/0063-human-evidence-backed-notes.md).

## Access and interface behavior

The complete source union restricts requests, results, source inspections, notes, version history
and operation replays. Revocation of an uncited selected source can hide all the derived work. A
readable citation document alone cannot authorize the result or note. Editable prose is not a way to
remove inherited restrictions.

The browser keeps question/note drafts and unresolved commands scope-bound, hides cached content
during authoritative rechecks, and evicts forbidden content on access loss/sign-out. A late response
cannot repopulate another selected matter, run or note. On narrow screens, Back returns to the
request/note ledger and restores keyboard focus. Dirty drafts require deliberate discard; uncertain
writes must be reconciled before competing commands.

## Configuration and API

Manual notes and retained authorized history need no model configuration. Optional execution uses
`LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED=1` in the API and the separate model worker, a configured
profile with explicit budget, and current firm/matter/source processing approvals. The ordinary API
never resolves model credentials. This subject shares the existing currency guard, outstanding
reservations and concurrent-dispatch admission with assessments and table assistance. Reservations
are operator declarations, not provider prices or guaranteed invoice ceilings.

The assembled manual release refuses this execution flag, even an explicit `0`. Packaged recovery
exercises persisted synthetic histories without enabling execution or contacting a provider. No real
model account has been accepted by this delivery's synthetic tests.

Routes under `/api/matters/:matterId`:

| Method and path                                  | Meaning                                                        |
| ------------------------------------------------ | -------------------------------------------------------------- |
| `GET /assistant/inputs`                          | Bounded metadata-only exact input picker.                      |
| `POST /assistant/preflight`                      | Current complete-source access and processor declarations.     |
| `GET`, `POST /assistant/runs`                    | Authorized request history or durable admission.               |
| `GET /assistant/runs/:runId`                     | Exact current status.                                          |
| `POST /assistant/runs/:runId/cancel`             | Idempotent requester cancellation.                             |
| `GET /assistant/runs/:runId/result`              | Immutable validated result with exact run binding.             |
| `GET /assistant/runs/:runId/sources/:documentId` | Exact source inspection under the complete request union.      |
| `GET`, `POST /notes`                             | Authorized latest-note list or explicit creation.              |
| `GET /notes/:noteId`                             | Coherent attributed note history.                              |
| `POST /notes/:noteId/versions`                   | Expected-version revision with an immutable operation receipt. |
| `GET /notes/:noteId/sources/:documentId`         | Exact source inspection under the complete note union.         |

Create/cancel/revise commands use explicit operation UUIDs. Same-operation changed intent conflicts.
Creation retains separate run/note identities. All contracts are additive v1 named schemas; existing
review/table wire meanings remain unchanged. Lists are bounded to one hundred accessible records;
exact persisted links do not silently select another record when unavailable.

The explicit `/notes-v2` boundary adds `GET` list/detail, `POST` human-evidence creation,
`POST /notes-v2/evidence-preflight`, `POST /notes-v2/:noteId/versions` and
`GET /notes-v2/:noteId/sources/:documentId`. New named contracts accept unchanged legacy note
versions and the new `schemaVersion: 2` human-evidence version. Old v1 lists exclude the new format,
and old v1 detail, revision and source routes refuse it instead of hiding its provenance. Legacy
manual/Assistant creation remains available through its unchanged command; v2 reads and revisions
handle all three note types. No existing named v1 schema is widened.

## Verification limits

Isolated database, owned HTTPS and built-CSP/Vite/forwarded browser tests use synthetic sources and
responses. They establish the tested engineering behavior. Real provider controls, qualified
UK/Ireland legal usefulness, extraction fidelity, native Word and independent firm operation retain
separate acceptance gates. Exact source/CI/artifact evidence belongs to the topic delivery record
and draft PR.
