import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type {
  ChangeReviewTableCellInput,
  ReviewTableDetail,
} from '@open-legal-workbench/contracts';
import { createMatter, get, post, saveSpan, unicodeQuote, unicodeText, uploadText } from './api.js';

export const tablePath = (matterId: string, tableId: string) =>
  `/matters/${matterId}/review-tables/${tableId}`;
export const cellPath = (detail: ReviewTableDetail, row: string, criterion: string) =>
  `${tablePath(detail.table.matterId, detail.table.id)}/rows/${row}/cells/${criterion}`;
export const tableHref = (detail: ReviewTableDetail) =>
  `/?matter=${detail.table.matterId}&view=reviews&table=${detail.table.id}`;
export async function currentTable(page: Page, detail: ReviewTableDetail) {
  return (
    await get(page, 'review-table-response', tablePath(detail.table.matterId, detail.table.id))
  ).table;
}
export async function changeCell(
  page: Page,
  detail: ReviewTableDetail,
  row: string,
  criterion: string,
  change:
    | Omit<Extract<ChangeReviewTableCellInput, { kind: 'clear' }>, 'operationId'>
    | Omit<Extract<ChangeReviewTableCellInput, { kind: 'answer' }>, 'operationId'>
    | Omit<Extract<ChangeReviewTableCellInput, { kind: 'decision' }>, 'operationId'>
    | Omit<Extract<ChangeReviewTableCellInput, { kind: 'lock' }>, 'operationId'>,
) {
  return (
    await post(
      page,
      'review-table-mutation',
      `${cellPath(detail, row, criterion)}/change`,
      { operationId: randomUUID(), ...change },
      200,
    )
  ).table;
}

/** Owned manual examples, with one uncited row and one separate criteria dependency. */
export async function seedTable(page: Page, label: string) {
  const matter = await createMatter(page, label);
  const documentId = await uploadText(page, matter.id, 'Owned table source.txt', unicodeText);
  const otherDocumentId = await uploadText(
    page,
    matter.id,
    'Owned second table row.txt',
    'SYNTHETIC SECOND TABLE INPUT\nA separately authored row for exact binding checks.\n',
  );
  const dependencyId = await uploadText(
    page,
    matter.id,
    'Owned criteria context.txt',
    'SYNTHETIC CRITERIA SOURCE\nOwned instructions for a manual table, not a legal template.\n',
  );
  const span = await saveSpan(page, matter.id, documentId, unicodeQuote);
  const otherSpan = await saveSpan(
    page,
    matter.id,
    otherDocumentId,
    'A separately authored row for exact binding checks.',
  );
  const criteria = (
    await post(
      page,
      'review-criteria-mutation',
      `/matters/${matter.id}/criteria-sets`,
      {
        setId: randomUUID(),
        operationId: randomUUID(),
        title: `Owned ${label} criteria`,
        instructions: 'Inspect the exact supplied extraction and retain its limitations.',
        provenance: 'Original synthetic browser criteria authored for regression verification.',
        sourceDocumentIds: [dependencyId],
        criteria: [
          { id: randomUUID(), question: 'Notice wording', answerType: 'text' },
          { id: randomUUID(), question: 'Manual boolean observation', answerType: 'boolean' },
          { id: randomUUID(), question: 'Manual calendar date', answerType: 'date' },
          {
            id: randomUUID(),
            question: 'Declared jurisdiction choice',
            answerType: 'choice',
            choices: ['Ireland', 'England and Wales'],
          },
        ],
      },
      200,
    )
  ).criteria;
  const detail = (
    await post(
      page,
      'review-table-mutation',
      `/matters/${matter.id}/review-tables`,
      {
        tableId: randomUUID(),
        operationId: randomUUID(),
        title: `Owned ${label} table`,
        criteriaSetId: criteria.set.id,
        criteriaVersion: 1,
        documentIds: [documentId, otherDocumentId],
      },
      200,
    )
  ).table;
  return { matter, documentId, otherDocumentId, dependencyId, span, otherSpan, criteria, detail };
}
