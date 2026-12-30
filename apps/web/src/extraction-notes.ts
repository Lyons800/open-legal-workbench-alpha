/** Keep the parser's exact codes in provenance; reading notes explain their effect on this view. */
const notes: Readonly<Record<string, string>> = {
  TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES:
    'This view contains extracted text. Page layout and page coordinates are not preserved.',
  TABLES_FLATTENED_TO_TEXT_WITHOUT_LAYOUT:
    'Table cells appear as text separated by tabs; table layout is not preserved.',
  TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED:
    'Tracked changes are present. Insertions are included and deletions are omitted in this extraction.',
  COMMENTS_OMITTED: 'Document comments are not included in this extraction.',
  HEADERS_AND_FOOTERS_OMITTED: 'Headers and footers are not included in this extraction.',
  FOOTNOTES_AND_ENDNOTES_OMITTED: 'Footnotes and endnotes are not included in this extraction.',
  EXTERNAL_RELATIONSHIPS_NOT_FETCHED: 'Linked external content was not fetched.',
  ALTERNATE_CONTENT_FALLBACK_ONLY:
    'Only fallback text is included where Word provides alternate content.',
  ALTERNATIVE_DOCUMENT_PARTS_OMITTED:
    'Alternative document parts are not included in this extraction.',
  FIELD_RESULTS_ONLY_NOT_RECALCULATED:
    'Word fields show their saved results and have not been recalculated.',
  HIDDEN_TEXT_INCLUDED: 'Text marked as hidden in Word is included in this extraction.',
  IMAGES_AND_DRAWINGS_NOT_RENDERED: 'Images and drawings are not shown in this text view.',
  LIST_NUMBERING_NOT_RENDERED: 'Automatic list numbering is not included in this extraction.',
  TEXT_BOXES_FLATTENED: 'Text boxes appear as text without their original layout.',
  NO_TEXT_FOUND: 'No readable text was found in this source.',
};

export function extractionNote(code: string): string {
  return notes[code] ?? code;
}
