import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { BROWSER_PROCESSOR_ID } from './control.js';
import { contractResponse, get } from './api.js';
export const conversation = (page: Page) =>
  page.getByRole('region', { name: 'Matter conversation', exact: true });
export const conversationPath = (matterId: string, id?: string) =>
  `/matters/${matterId}/assistant/conversations${id ? `/${id}` : ''}`;
export const conversationHref = (matterId: string, id?: string) =>
  `/?matter=${matterId}&view=assistant&mode=conversation${id ? `&conversation=${id}` : ''}`;
export async function previewConversation(
  page: Page,
  matterId: string,
  question = 'What notice period applies?',
) {
  const field = conversation(page).getByRole('textbox');
  await field.fill(question);
  const waiting = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.startsWith(`/api${conversationPath(matterId)}/`) &&
      new URL(response.url()).pathname.endsWith('/plans'),
  );
  await conversation(page).getByRole('button', { name: 'Preview context', exact: true }).click();
  const value = await contractResponse('matter-conversation-plan-response', await waiting, 200);
  await expect
    .poll(() => new URL(page.url()).searchParams.get('conversationPlan'))
    .toBe(value.plan.id);
  await expect(field).toHaveValue(question);
  return value;
}
export async function chooseConversationProcessor(page: Page) {
  await conversation(page)
    .getByRole('button', { name: 'Choose conversation processor', exact: true })
    .click();
  const select = conversation(page).getByRole('combobox', { name: 'Processor', exact: true });
  const value = await select
    .locator('option')
    .filter({ hasText: BROWSER_PROCESSOR_ID })
    .getAttribute('value');
  expect(value).toMatch(new RegExp(`^${BROWSER_PROCESSOR_ID}:[a-f0-9]{64}$`));
  await select.selectOption(value);
  await page.keyboard.press('Escape');
}
export async function startConversation(page: Page, matterId: string, id: string, choose = true) {
  if (choose) await chooseConversationProcessor(page);
  const waiting = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api${conversationPath(matterId, id)}/turns`,
  );
  await conversation(page).getByRole('button', { name: 'Request answer', exact: true }).click();
  return await contractResponse('matter-conversation-turn-response', await waiting, 202);
}
export async function conversationResult(page: Page, matterId: string, id: string, turnId: string) {
  const path = `${conversationPath(matterId, id)}/turns/${turnId}`;
  await expect
    .poll(async () => (await get(page, 'matter-conversation-turn-response', path)).run.status)
    .toBe('completed');
  const value = await get(page, 'matter-conversation-result-response', `${path}/result`);
  await expect(
    conversation(page)
      .getByRole('article', { name: `Turn ${value.turn.number}`, exact: true })
      .getByText(value.result.answer ?? value.result.explanation, { exact: true })
      .first(),
  ).toBeVisible();
  return value;
}
