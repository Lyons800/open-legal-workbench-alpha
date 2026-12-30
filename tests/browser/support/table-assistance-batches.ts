import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { ReviewTableDetail } from '@open-legal-workbench/contracts';
import { contractResponse, get } from './api.js';
import { BROWSER_PROCESSOR_ID } from './control.js';
import { tableHref, tablePath } from './review-tables.js';

export const batches = (page: Page) =>
  page.getByRole('region', { name: 'Selected-cell assistance', exact: true });
export const batchProgress = (page: Page) =>
  batches(page).getByRole('region', { name: 'Batch progress', exact: true });
export const batchesPath = (detail: ReviewTableDetail) =>
  `${tablePath(detail.table.matterId, detail.table.id)}/assistance-batches`;

export async function selectBatchCells(
  page: Page,
  detail: ReviewTableDetail,
  indexes: number[],
  filename = 'Owned table source.txt',
) {
  await page.goto(tableHref(detail));
  await batches(page)
    .getByRole('button', { name: 'Select cells for assistance', exact: true })
    .click();
  for (const index of indexes) {
    const question = detail.criteriaVersion.criteria[index]!.question;
    await page
      .getByRole('checkbox', {
        name: `Select ${question} in ${filename} for assistance`,
        exact: true,
      })
      .filter({ visible: true })
      .check();
  }
  await batches(page).getByRole('button', { name: 'Review selection', exact: true }).click();
}

export async function configureBatch(page: Page) {
  const select = batches(page).getByRole('combobox', { name: 'Batch processor', exact: true });
  const key = await select
    .locator('option')
    .filter({ hasText: BROWSER_PROCESSOR_ID })
    .getAttribute('value');
  expect(key).toMatch(new RegExp(`^${BROWSER_PROCESSOR_ID}:[a-f0-9]{64}$`));
  await select.selectOption(key);
  await expect(
    batches(page).getByText('browser-synthetic-model-v1', { exact: true }),
  ).toBeVisible();
}

export async function startBatch(page: Page, detail: ReviewTableDetail, count: number) {
  const path = `/api${batchesPath(detail)}`;
  const response = page.waitForResponse(
    (item) => new URL(item.url()).pathname === path && item.request().method() === 'POST',
  );
  await batches(page)
    .getByRole('button', { name: `Request ${count} suggestions`, exact: true })
    .click();
  return (await contractResponse('table-assistance-batch-response', await response, 200)).batch;
}

export async function currentBatch(page: Page, detail: ReviewTableDetail, id: string) {
  return (await get(page, 'table-assistance-batch-response', `${batchesPath(detail)}/${id}`)).batch;
}

export async function waitForFinishedBatch(page: Page, detail: ReviewTableDetail, id: string) {
  await expect.poll(async () => (await currentBatch(page, detail, id)).status).toBe('finished');
  return currentBatch(page, detail, id);
}
