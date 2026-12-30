import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { ReviewTableDetail, TableAssistanceRunStatus } from '@open-legal-workbench/contracts';
import { get, contractResponse } from './api.js';
import { BROWSER_PROCESSOR_ID } from './control.js';
import { cellPath, tableHref, tablePath } from './review-tables.js';

export const assistance = (page: Page) =>
  page.getByRole('region', { name: 'Cell assistance', exact: true });
export const assistedAnswer = (page: Page) =>
  page.getByRole('form', { name: 'Reviewed assistance answer', exact: true });
export const assistancePath = (detail: ReviewTableDetail, runId: string) =>
  `${tablePath(detail.table.matterId, detail.table.id)}/assistance-runs/${runId}`;
export async function openAssistedCell(
  page: Page,
  detail: ReviewTableDetail,
  row: string,
  index = 0,
) {
  await page.goto(tableHref(detail));
  await page
    .locator(
      `button[data-row-id="${row}"][data-criterion-id="${detail.criteriaVersion.criteria[index]!.id}"]:visible`,
    )
    .click();
  await expect(assistance(page)).toBeVisible();
  await expect(
    assistance(page).getByRole('combobox', { name: 'Processor', exact: true }),
  ).toBeVisible();
}
export async function configureCellAssistance(page: Page) {
  const select = assistance(page).getByRole('combobox', { name: 'Processor', exact: true });
  const option = select.locator('option').filter({ hasText: BROWSER_PROCESSOR_ID });
  const key = await option.getAttribute('value');
  expect(key).toMatch(new RegExp(`^${BROWSER_PROCESSOR_ID}:[a-f0-9]{64}$`));
  await select.selectOption(key);
  await expect(
    assistance(page)
      .locator('.cell-processor-disclosure')
      .getByText('browser-synthetic-model-v1', { exact: true }),
  ).toBeVisible();
}
export async function startCellAssistance(
  page: Page,
  detail: ReviewTableDetail,
  row: string,
  index = 0,
) {
  const path = `/api${cellPath(detail, row, detail.criteriaVersion.criteria[index]!.id)}/assistance-runs`;
  const response = page.waitForResponse(
    (item) => new URL(item.url()).pathname === path && item.request().method() === 'POST',
  );
  await assistance(page).getByRole('button', { name: 'Request assistance', exact: true }).click();
  return (await contractResponse('table-assistance-run-response', await response, 200)).run;
}
export async function waitForCellRun(
  page: Page,
  detail: ReviewTableDetail,
  runId: string,
  status: TableAssistanceRunStatus['status'],
) {
  await expect
    .poll(
      async () =>
        (await get(page, 'table-assistance-run-response', assistancePath(detail, runId))).run
          .status,
    )
    .toBe(status);
  return (await get(page, 'table-assistance-run-response', assistancePath(detail, runId))).run;
}
export async function waitForCellResult(page: Page, detail: ReviewTableDetail, runId: string) {
  await waitForCellRun(page, detail, runId, 'completed');
  const { result } = await get(
    page,
    'table-assistance-result-response',
    `${assistancePath(detail, runId)}/result`,
  );
  await expect(
    assistance(page).getByRole('region', { name: 'Assistance result', exact: true }),
  ).toBeVisible();
  return result;
}
export async function prepareAssistedAnswer(page: Page, rationale: string) {
  await assistance(page)
    .getByRole('button', { name: 'Review suggestion for saving', exact: true })
    .click();
  await assistedAnswer(page)
    .getByRole('textbox', { name: 'Your review rationale', exact: true })
    .fill(rationale);
}
