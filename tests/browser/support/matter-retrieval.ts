import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { BrowserControl } from './control.js';
import { createMatter, uploadText, post, get, contractResponse, unicodeText } from './api.js';
import { BROWSER_PROCESSOR_ID } from './control.js';
export const retrieval = (page: Page) =>
  page.getByRole('region', { name: 'Matter retrieval assistant', exact: true });
export const retrievalPath = (matterId: string) => `/matters/${matterId}/assistant/retrieval`;
export const retrievalHref = (matterId: string) =>
  `/?matter=${matterId}&view=assistant&mode=retrieval`;
export async function seedRetrieval(
  page: Page,
  control: BrowserControl,
  label: string,
  approve = true,
) {
  const matter = await createMatter(page, `retrieval ${label}`);
  const documentIds: string[] = [];
  for (let index = 0; index < 5; index++)
    documentIds.push(
      await uploadText(
        page,
        matter.id,
        `Owned unrelated source ${index}.txt`,
        `SYNTHETIC OWNED CONTEXT ${index}\nThe account reference is A-${index}.`,
      ),
    );
  const text = `${unicodeText}The notice period is 30 days.\n`;
  const target = await uploadText(page, matter.id, 'Owned notice source.txt', text);
  documentIds.push(target);
  await expect
    .poll(
      async () =>
        (
          await post(
            page,
            'source-search-response',
            `/matters/${matter.id}/source-search`,
            { query: 'notice' },
            200,
          )
        ).coverage,
    )
    .toEqual({ total: 6, ready: 6, pending: 0, failed: 0, capped: false });
  if (approve)
    for (let offset = 0; offset < documentIds.length; offset += 4)
      await control.approveMatterProcessing(matter.id, documentIds.slice(offset, offset + 4));
  return { matter, documentIds, target, text };
}
export async function previewRetrieval(
  page: Page,
  matterId: string,
  question = 'What notice period applies?',
) {
  await page.goto(retrievalHref(matterId));
  await retrieval(page).getByRole('textbox', { name: 'Question', exact: true }).fill(question);
  const waiting = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api${retrievalPath(matterId)}/plans`,
  );
  await retrieval(page).getByRole('button', { name: 'Find passages', exact: true }).click();
  return (await contractResponse('matter-retrieval-plan-response', await waiting, 200)).plan;
}
export async function chooseRetrievalProcessor(page: Page) {
  await retrieval(page).getByRole('button', { name: 'Choose processor', exact: true }).click();
  const processor = retrieval(page).getByRole('combobox', { name: 'Processor', exact: true });
  const value = await processor
    .locator('option')
    .filter({ hasText: BROWSER_PROCESSOR_ID })
    .getAttribute('value');
  expect(value).toMatch(new RegExp(`^${BROWSER_PROCESSOR_ID}:[a-f0-9]{64}$`));
  await processor.selectOption(value);
  await page.keyboard.press('Escape');
}
export async function startRetrieval(page: Page, matterId: string) {
  await chooseRetrievalProcessor(page);
  const waiting = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api${retrievalPath(matterId)}/runs`,
  );
  await retrieval(page).getByRole('button', { name: 'Request answer', exact: true }).click();
  return (await contractResponse('matter-retrieval-run-response', await waiting, 202)).run;
}
export async function retrievalResult(page: Page, matterId: string, runId: string) {
  await expect
    .poll(
      async () =>
        (
          await get(
            page,
            'matter-retrieval-run-response',
            `${retrievalPath(matterId)}/runs/${runId}`,
          )
        ).run.status,
    )
    .toBe('completed');
  return await get(
    page,
    'matter-retrieval-result-response',
    `${retrievalPath(matterId)}/runs/${runId}/result`,
  );
}
