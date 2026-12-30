# Matter workspace UI and UX audit

Scope covers Overview, Files, Assistant and the source reader in the mixed-document preview. The
Harbour Studio agreement is synthetic. The review used the public product tours and the working
preview. It did not use private customer workspaces.

## Reference patterns

- [Harvey’s workspace redesign](https://www.harvey.ai/blog/a-more-unified-harvey-experience) and
  [composer](https://www.harvey.ai/blog/raising-the-bar-with-harvey) put the question first, with
  source and prompt actions close to it. The preview uses its existing typography, navigation,
  permissions and document types.
- [Legora Agent](https://legora.com/product/agent) and
  [Lists](https://legora.com/blog/introducing-lists) show how a compact working view can keep
  documents and the assistant close together. The preview pairs individual claims with their exact
  passages.

## Findings and changes

| Friction                                                                  | Change                                                                                                                            | How to check                                                                                         |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| The full inventory appeared on three screens.                             | Overview shows the four latest files and counts. Files owns the inventory. Assistant lists readable and excluded files on demand. | Compare the three sections and open the file count in Assistant.                                     |
| A blank question box offered little guidance.                             | Add a file from the composer or insert an editable prompt. The source menu explains scope.                                        | Choose Key dates, edit it and press Enter. Shift+Enter adds a line.                                  |
| Repeated text made answers harder to scan.                                | Each claim has a numbered source button. Copy includes the filenames and PDF page references.                                     | Ask for the notice period, final design delivery date and travel budget. Check the three references. |
| Opening a source displaced the entire answer.                             | Wide views keep the answer beside the reader. Narrow views use the whole width for the source. Back restores citation focus.      | Switch between the agreement, delivery schedule and budget. Confirm each exact highlight.            |
| File browsing and full-text search were hard to distinguish.              | Typing filters names. Search looks inside all readable files. Type and sort controls apply to the file list.                      | Filter to TXT, sort by name, open a file and return. Search for text inside a PDF.                   |
| Extra branding and repeated navigation consumed space on smaller screens. | One matter header and a short row of section links leave room for the work.                                                       | Open the navigation drawer and switch sections at phone and tablet widths.                           |

## Boundaries

The local assistant accepts synthetic files only. It considers all readable files and receives up to
32 passages per question. Each question stands alone. Answers are temporary and can be cleared by a
change in source access or inventory. File filters do not restrict the assistant. The controls
expose only supported actions. External research, live connectors, saved mixed-file conversations
and autonomous workflows are outside this review.
