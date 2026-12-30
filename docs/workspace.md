# Matters workspace

The firm workspace opens at **All matters**. It lists the matters your current account can access;
filter by title, reference or jurisdiction, create a matter, or open its overview. The sidebar keeps
firm navigation separate from the selected matter's **Overview**, **Files**, **Assistant**,
**Reviews** and **Tasks**. **My work** collects your authorized personal tasks across matters. The
[tasks guide](tasks.md) explains saved status, due dates, exact review subjects and recovery. Within
Reviews, **Review tables** and **Criteria library** provide source-bound manual comparison and
versioned question reuse; see the [review-table guide](review-tables.md).

The standard server enables the [mixed workspace](unified-local-workspace.md). Overview lists up to
four recent files with counts. Use Files for the full authorized inventory and Reviews to resume
cases. Typing in Files filters filenames. Submitting searches within readable content across the
matter. File filters do not constrain Assistant. The local mixed-file question flow only appears
when configured. Use Conversation history to reopen a saved mixed-file chat, including in matters
with PDFs. The shortcut to the earlier notes and question workflows only appears in non-PDF matters.
Those workflows have their own eligibility rules.

When the server does not advertise mixed reads, the earlier overview shows up to five recent entries
per list for files, reviews and your uploads. Its observation time and refresh control describe that
snapshot. In either profile, membership alone cannot reveal restricted sources or dependent reviews.

Open a file or review directly from its row. These are real links that can be copied or opened in a
new tab. Browser Back and Forward restore the addressed section and object. Existing source links
continue to work:

| Address                                                        | Working surface                  |
| -------------------------------------------------------------- | -------------------------------- |
| `/`                                                            | All matters                      |
| `/?matter=<matter UUID>`                                       | Existing Files entry             |
| `/?matter=<matter UUID>&view=overview`                         | Matter overview                  |
| `/?matter=<matter UUID>&view=sources&document=<document UUID>` | Exact original/extraction source |
| `/?matter=<matter UUID>&view=reviews`                          | Reviews entry                    |
| `/?matter=<matter UUID>&view=reviews&review=<review UUID>`     | Named review case                |
| `/?matter=<matter UUID>&view=reviews&table=<table UUID>`       | Exact manual review table        |

A document link identifies its immutable source version. A review link identifies the case and loads
its current authorized revision; it is not a frozen review snapshot or approval. URLs grant no
access, and an unavailable explicit target is not silently replaced with another source or matter.

Switching between sections within one matter retains the current source/review selection and unsaved
review form. Reloading, leaving the matter or switching accounts does not save a draft; record a
finding or save the review before doing so. Account changes discard prior-account form values even
when both accounts can read the same matter. Starting a new review clears the saved-case URL; Cancel
returns to the previously selected review when there was one.

Focus and visibility changes recheck the session and matter directory. Cached content is hidden
while access is checked; overview entry and refresh also reauthorize its resources. An open Create
Matter dialog temporarily closes during revalidation, retaining its unsubmitted fields only for the
same account. Obsolete creation responses cannot navigate or restore a prior account's content. A
request already sent may have committed even if its response is discarded: check All matters before
repeating an uncertain creation. Reads remain observations rather than continuous revocation
notifications, and downloaded copies cannot be recalled.

At tablet and phone widths the global rail opens from the navigation control. Overview resources
stack on the phone; Files and Reviews retain their focused working panes. All workflow data in the
regression suite is owned synthetic material. This workspace does not add general agents, legal
research, a library, a general editor or connectors. See the
[platform plan](plans/legal-os-platform.md) for those boundaries and
[ADR 0025](decisions/0025-matter-home.md) for the authorized read contract.

## Reading sources

Files opens the document with its evidence inspector closed on desktop. Select text or choose
**Evidence** to open it; **Close evidence** restores reading space without clearing the selected
passage. On smaller screens use **Text** and **Evidence** tabs. An uncertain save keeps its recovery
controls available before another save can be sent.

**Extraction notes** expands the parser's reading limitations and can be closed again. A short
limitation remains visible when collapsed; the full parser codes and immutable versions remain in
**Source details**. For DOCX, **Compare original** opens the existing extraction fidelity workspace.
Extracted text does not reproduce Word layout. These controls do not approve or edit the document.

## Preparing a document candidate

Inside a saved review's **Edit proposals**, select the current saved version and choose **Prepare
candidate** beneath the original/replacement comparison. Preparation checks the exact DOCX target,
then shows saved worker phases and attempts. The original stays unchanged and every prepared
candidate remains private and unapproved. Execution requires the operator's optional profile and
worker; “not configured” leaves saved history available.

**Cancel preparation** prevents publication if cancellation wins. If completion wins, the workspace
shows the ready candidate and explains that it remains unapproved. An unconfirmed response offers
**Retry saved preparation** or **Retry cancellation**, reusing that request. Resolve it before
changing the proposal. After a reload, inspect saved preparation history before starting another
request; unacknowledged local intent is held only in memory. Once enqueue is acknowledged, editing
is available again; changing the proposal or review stops unfinished preparation.

**Inspect candidate** shows its version, byte counts and validation record. **Validation details**
contains exact identifiers and hashes. The record does not approve legal content or verify
appearance in Word. There is no artifact download or approval action in this slice. **Preparation
history** is scoped to the displayed proposal version; the newest request is selected initially,
with older requests explicitly selectable. Focus/visibility rechecks access before revealing saved
content.

## Comparing and reviewing a prepared candidate

Select a completed preparation to open **Compare prepared text**. The workspace independently
extracts its saved DOCX text and compares the complete result with the exact original-text
replacement. Read the original passage, proposed replacement and prepared document text; **Full
original extracted text** and **Text extraction limits** retain the context and omissions. Text
matching does not verify formatting, legal content or Word appearance.

Choose **Matches proposal** when the full-text check matches, or **Needs attention** and explain the
issue in **Reviewer notes**. **Save observation** records your authenticated identity and the exact
candidate, final-byte hash, proposal version and comparison. Observations append to history. A
historical candidate's observations remain attached to that historical version.

The first saved observation freezes the comparison and its extractor provenance. Refresh rechecks
access and reads that same comparison; it does not silently reinterpret existing observations with a
newer parser. **Exact comparison binding** exposes the hashes and extractor identity. The candidate
remains private and unapproved; there is no artifact approval or download action.

If a response is unconfirmed, **Retry saved observation** reuses its exact request. Resolve it
before changing the proposal or selected preparation. Unsaved notes and unconfirmed intent are held
only in memory; after a reload, inspect saved observations before submitting a new operation.

### Retrieved questions

In Assistant, open **More actions → Find in matter** to search the matter's accessible initial
DOCX/TXT extraction versions. Enter a question and choose **Find passages**. This saves an exact
preview without calling a model. Inspect the passage chip and its coverage, choose an approved
processor, then explicitly request the answer. Incomplete indexing or a capped search scope cannot
submit; a search miss does not establish that a legal provision is absent.

The preview and request have distinct exact links. Returning from Files restores the selected
preview or request. Citations open the full canonical extraction at the quoted byte range. Search
scope and provenance identifies the frozen versions, selected context and query profile. Documents
added later require a new preview. History and notes are not automatically sent with a question.

Every considered source remains an access and processing dependency, including uncited sources.
Retrieved answers cannot yet become notes: the existing note contract cannot preserve that larger
source union. The selected-document Assistant and human-authored evidence notes retain their
existing save workflows.
