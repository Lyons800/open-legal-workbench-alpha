import type { FidelityObservation, FidelityReview } from '@open-legal-workbench/contracts';

export const dimensionLabels: Record<FidelityObservation['checks'][number]['dimension'], string> = {
  'body-and-unicode': 'Body and Unicode',
  'reading-order-and-tables': 'Reading order and tables',
  'numbering-and-crossrefs': 'Numbering and cross-references',
  fields: 'Fields',
  'revisions-and-moves': 'Revisions and moves',
  'headers-and-footers': 'Headers and footers',
  notes: 'Footnotes and endnotes',
  comments: 'Comments',
  'drawings-and-textboxes': 'Drawings and text boxes',
  'hidden-and-alternate-content': 'Hidden and alternate content',
  'source-role': 'Source role',
};
export const checkLabels: Record<FidelityObservation['checks'][number]['status'], string> = {
  'not-assessed': 'Not assessed',
  'matches-for-scope': 'Matches for scope',
  discrepancy: 'Discrepancy',
  'not-applicable': 'Not applicable',
  'outside-scope': 'Outside scope',
};
export const statusLabels: Record<FidelityReview['status'], string> = {
  'not-reviewed': 'Not reviewed',
  partial: 'Partial review',
  'scope-reviewed-no-discrepancy': 'Scope reviewed, no discrepancy recorded',
  'sample-reviewed-no-discrepancy': 'Sample reviewed, no discrepancy recorded',
  'scope-reviewed-with-exclusions': 'Scope reviewed with exclusions',
  'discrepancies-recorded': 'Discrepancies recorded',
};
