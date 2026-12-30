# Broader DOCX and Microsoft Word acceptance

Checked 29 October 2026. This research defines the next acceptance boundary after
[exact candidate text comparison](../decisions/0043-candidate-comparison-observations.md). The
[acceptance experiment](../../experiments/document-engines/acceptance-proof/README.md) is a separate
consumer of the owned document runtime. Its mechanical results and offline Word observations do not
enable product artifact approval, download, export or general editing.

## Evidence that must remain separate

Microsoft's
[WordprocessingML structure](https://learn.microsoft.com/en-us/office/open-xml/word/structure-of-a-wordprocessingml-document)
describes distinct main, header, footer, note, comment and other stories. Main-text equality can
miss content in those stories and cannot establish layout. Run properties, relationships, styles and
binary objects also need preservation checks outside the edited range. The existing exact-package
validator remains authoritative for the bounded mutation profile; an engine reopening its own output
is a different observation.

Microsoft's
[SDK validation example](https://learn.microsoft.com/en-us/office/open-xml/word/how-to-validate-a-word-processing-document)
checks Open XML errors, while the [SDK description](https://github.com/dotnet/Open-XML-SDK)
describes low-level package and markup operations. Our engineering inference is that package/schema
validity, independent preservation, native Word appearance and human legal review require separate
evidence. Neither a zero-error SDK result nor a successful ZIP parse establishes Word acceptance.
Validator version, target format, complete finding count and any processing settings must accompany
a schema result. A validator supplied by the editing engine is not an independent preservation
oracle.

The new corpus must preserve existing fixtures and historical reports. Use owned synthetic files or
explicitly permissioned later cases, record provenance and exact bytes, and disclose the actual
positive/refusal denominator. A feature appearing in a preserved part is not permission to edit it.
In particular, broader corpus coverage does not expand the product's ordinary-main-body/single-run
binding contract or its current output ceiling.

## Native Word observation matrix

The user's first available native environment is **Word on macOS**. Record each required case
separately for **Word on Windows**, **Word on macOS** and **Word for the web**. A result for one
surface or build does not fill another cell; pending Windows/web cells must not erase completed Mac
observations. Record unavailable or unsupported operations explicitly rather than silently dropping
them from the denominator. The following is the recommended native operator protocol; the
experiment's versioned packet and checklist define the exact implemented record.

| Area                  | Required observation                                                                                                                                                                  | Refusal or incomplete evidence                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and opening  | Rehash the supplied original and final candidate, open those exact copies normally, record every prompt and whether recovery or repair was offered or used.                           | Hash mismatch, unreadable file, recovery, repair or file-validation error prevents a positive normal-open observation.                       |
| Complete appearance   | Inspect every page in the platform's paginated/print view and the edit location; inspect all relevant stories, tables, numbering, sections, images, glyphs and headers/footers.       | Clipping, overlap, missing glyphs/content, unexpected reflow or an uninspected relevant story requires attention or an incomplete result.    |
| Review history        | Use all-reviewer markup and inspect inherited insertions, deletions, moves, formatting changes and comment anchors/text where present. Also inspect the intended final display state. | Hidden review categories, missing inherited content or inaccessible comments cannot support a full positive observation.                     |
| Fields and references | Record field-display/update settings and inspect cached results first. Test deliberate updates, bookmarks, cross-references and any table of contents on a separate disposable copy.  | A broken reference, unexpected field result or unavailable update operation remains explicit; it is not repaired in the submitted candidate. |
| Save and reopen       | Save a disposable copy, close it, reopen it normally, record prompts and inspect relevant content again. Hash the resulting round-trip file separately.                               | Failed save/reopen or unexplained changes remain findings. The saved copy never replaces the candidate under review.                         |
| Evidence and coverage | Retain complete page/feature coverage notes and locally hashed evidence files, with operator identity and observation time.                                                           | Missing coverage or supporting evidence leaves the required cell incomplete; a generic “looks good” note is insufficient.                    |

The checklist requires relevant features to be inspected, not a blanket claim about all Word
features. An intentional longer replacement can legitimately reflow subsequent pages. Record the
observed page counts and explain the affected layout; do not require page-count equality as a
substitute for assessing preservation. Appearance, editable structure and legal correctness remain
separate judgments.

## First native run: Word on macOS

Use the experiment's offline packet and review template on the user's licensed Mac. The Linux host
does not operate that Word session. This is a concrete operator procedure, not a report that it has
already been run:

1. Verify the packet and source/candidate hashes, and stage local disposable copies before opening
   them. Keep the bound originals untouched and avoid automatic cloud synchronization. Capture the
   actual application version/build and licence type from **Word > About Word**, following
   Microsoft's
   [version-identification guidance](https://support.microsoft.com/en-us/office/lifecycle/lc-account/about-office-what-version-of-office-am-i-using).
   Record macOS version, locale, fonts and relevant print settings. An installed or updateable Word
   version is not evidence of a successful case.
2. Open both local copies normally. Capture any corruption, repair, validation, compatibility or
   permission message verbatim in the private observations. Use **Print Layout** and **All Markup**
   with all relevant reviewer and change filters enabled, as recommended by Microsoft's
   [Mac review guidance](https://support.microsoft.com/en-us/accessibility/word/use-a-screen-reader-to-track-and-review-changes-in-a-document-in-word).
   Inspect comments in their pane, including anchors and long content; do not rely only on page
   balloons. Record the actual UI and unavailable controls rather than borrowing Windows menus.
3. Inspect every page and relevant feature in the packet checklist. For supplementary native
   preview, Microsoft's
   [Mac printing guide](https://support.microsoft.com/en-us/word/print-a-document-in-word-for-mac)
   uses **File > Print** and the preview page arrows; **Show Quick Preview** is available under
   **Copies & Pages** when needed. Inspecting the preview does not require sending a print job.
   Capture local evidence and explain intended edit reflow, font substitutions and any discrepancy.
4. On a separate disposable copy, deliberately update the required fields and record the scope.
   Microsoft's
   [Mac keyboard reference](https://support.microsoft.com/en-us/accessibility/word/keyboard-shortcuts-in-word)
   lists **F9** for selected-field updates and notes that function-key behavior can conflict with
   Mac settings. Use the observed native command or appropriate function-key modifier if necessary;
   do not change global keyboard settings merely to execute a checklist. Selecting the body does not
   demonstrate that every other story or table field was updated. Inspect required locations
   explicitly and retain missing coverage.
5. Save a new local DOCX name, close and reopen that copy, then recheck prompts, pages and review
   content. Microsoft's
   [Mac save guide](https://support.microsoft.com/en-us/word/save-a-file-in-office-for-mac)
   documents **File > Save As** and **On My Mac** for a separate local destination. Preserve the
   submitted candidate and bind the round-trip DOCX and evidence files separately. Record findings
   in the packet's Mac observation and import it through the offline validation command.

The Windows legal-blackline instructions below describe supplementary Windows behavior, not a Mac
menu recipe. No Compare command is required to fill this first Mac checklist. Broader coverage and
other native platforms remain separately visible after a Mac observation is recorded.

## View, history and environment controls

Microsoft's current
[Track Changes guidance](https://support.microsoft.com/en-gb/word/training/track-changes-in-word)
distinguishes markup visibility from actual acceptance/rejection and documents web tracking. A clean
display does not show that inherited revisions were preserved or removed. Comments have their own
review behavior. Record the review mode, selected reviewer filters, visible change categories,
balloon/inline settings and print-markup choice. Do not use accept-all/reject-all on the supplied
files. Existing tracked-native proof results remain a separate experimental capability, not product
tracked delivery.

Microsoft's Windows-specific
[legal blackline workflow](https://support.microsoft.com/en-us/word/compare-document-differences-using-the-legal-blackline-option)
can create a third comparison document, with configurable text/formatting/comment options. Its
handling of existing tracked changes means the comparison cannot prove inherited native-carrier
preservation. If used, retain it only as supplementary evidence, record its options, and choose a
new document as the destination. Never let comparison overwrite either bound input.

Microsoft's [field-update guidance](https://support.microsoft.com/en-au/word/update-fields) shows
that some updates need explicit actions, including separate handling of table fields. Record whether
fields were updated, the scope and method, and printing/update settings; a cached result and a
freshly recomputed result are different observations. Do not update fields or external resources in
the immutable test input to make a failed case appear successful.

Microsoft's
[font-picker documentation](https://support.microsoft.com/en-us/office/fonts/use-the-modern-font-picker-in-office)
explains that substituted missing fonts can change layout. Record requested and available fonts,
substitutions, cloud-font availability and any unresolved warnings, alongside Word version/build, OS
version, locale, relevant proofing language, page setup and print/render settings. Fixture font
names grant no rights to embed or redistribute proprietary font binaries. A positive observation is
limited to the recorded environment; missing fonts do not become an accepted baseline by omission.

Microsoft's
[Protected View guidance](https://support.microsoft.com/en-us/office/collab-files/what-is-protected-view)
distinguishes provenance/location restrictions from file-validation failures and notes that cloud
fonts may be unavailable there. Record the exact prompt and mode. An ordinary provenance banner is
not itself evidence of a preservation defect, but a blocked editing mode cannot establish a save
test. Do not weaken global trust policy or enable active content to clear a checklist. A
[repair/recovery attempt](https://support.microsoft.com/en-us/word/open-a-document-after-a-file-corruption-error)
is a separate diagnostic; successful repair does not retroactively satisfy normal opening.

Microsoft's
[AutoSave documentation](https://support.microsoft.com/en-us/office/collab-files/what-is-autosave)
explains that cloud-stored files may save changes automatically. Stage separate disposable copies
before an update or round-trip action, record the relevant setting and verify original/candidate
hashes again after the session. Any resulting bytes receive a separate identity and must not
silently replace the input.

Microsoft's generic
[browser-versus-desktop comparison](https://support.microsoft.com/en-us/word/differences-between-using-a-document-in-the-browser-and-in-word)
still includes legacy Word Web App behavior, including statements inconsistent with the more
specific current tracking guidance. It motivates separate platform checks but is not reliable as a
complete current capability table. Record actual observed build behavior and unavailable commands;
do not infer current support from that older list.

## Exact bindings and human records

A review packet should bind the corpus manifest and case identity, exact original and final SHA-256
and lengths, operation payload/hash, engine/build identity, capability/profile identity, ordered
derivation and independent validation receipts, and fresh final-byte reopen evidence. Bind the Word
observation to that packet's digest, not a filename, “latest” candidate or engine checkpoint hash.
Moving the packet to another machine must not change those identities.

The operator record must preserve platform/build/environment, settings, complete checklist outcomes,
coverage, findings and notes, attribution, time and the hashes/lengths of referenced local evidence.
Any round-trip DOCX has its own hash, operation/settings lineage and findings. Byte equality is not
assumed after a native Word save; byte differences are not automatically waived either.
Independently inspect the resulting package and explain changes before making any stronger
round-trip claim.

Positive records require every required check and relevant feature to be covered with no unresolved
issue, matching packet bindings and retained evidence. Missing native observations remain missing;
they cannot be converted into passes by CLI tests, browser screenshots, Linux PDF rendering or a
normalized-text observation. A human record is an attributed attestation, not cryptographic proof of
who operated Word or of legal suitability. Mechanical integrity of that record and its supporting
files does not certify its truth. Corrections should be new records, preserving earlier findings.

## What can run here

Read-only discovery on this Linux x86-64 host found no connected Codex Word session and no native
Word executable. The current host can run the owned corpus, pinned compiled engine, independent
package/text checks and receipt/binding regressions. It cannot honestly record a native Word
Windows/macOS result. Word for the web needs an actual authorized account/environment and a separate
upload action; no corpus, candidate or private file is uploaded by this milestone.

A bundled LibreOffice render may supplement local layout investigation, with every rendered page
inspected. It remains labelled with its own renderer/build/font settings and cannot fill a Word
cell. Follow the document skill's bundled-runtime rule for that optional experiment: resolve the
absolute bundled binary through `load_workspace_dependencies`, never use a desktop-installed
LibreOffice as a fallback. No render is required to establish a machine-only package result, and no
render is asserted by this research note.

Microsoft's
[unattended Office guidance](https://learn.microsoft.com/en-us/office/client-developer/integration/considerations-unattended-automation-office-microsoft-365-for-unattended-rpa)
notes that even separately licensed unattended use retains interactive-product assumptions and does
not support noninteractive server automation. This milestone does not introduce COM automation on a
shared server, redistribute Office, claim Office licensing rights, or upload files to a hosted
converter. A licensed interactive operator on each target surface is the next concrete native gate.
The offline harness can prepare exact synthetic packets now while leaving those observations
explicitly pending.

Broader Word observations inform the later supported-profile decision. They do not themselves
authorize artifact approval/export, adopt a general editor, prove accessibility or collaborative
editing, or establish supported self-host assembly. Those capabilities retain their separate
authorization, implementation and acceptance decisions.
