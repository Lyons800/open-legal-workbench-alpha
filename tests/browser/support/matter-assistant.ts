import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type {
  MatterAssistantRunStatus,
  MatterNoteDetail,
  ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import { contractResponse, createMatter, get, post, unicodeText, uploadText } from './api.js';
import { BROWSER_PROCESSOR_ID } from './control.js';

export const assistant = (page: Page) =>
  page.getByRole('region', { name: 'Matter assistant', exact: true });

export async function openAssistantDocuments(page: Page) {
  const chooser = assistant(page).getByRole('button', { name: 'Choose documents', exact: true });
  if ((await chooser.getAttribute('aria-expanded')) !== 'true') await chooser.click();
}

export async function assistantAction(page: Page, name: 'New note' | 'Refresh') {
  await assistant(page).getByRole('button', { name: 'More actions', exact: true }).click();
  await assistant(page).getByRole('menuitem', { name, exact: true }).click();
}

export async function openAssistantHistory(page: Page, tab: 'requests' | 'notes' = 'requests') {
  const history = assistant(page).getByRole('button', { name: 'History', exact: true });
  if ((await history.getAttribute('aria-expanded')) !== 'true') await history.click();
  await assistant(page)
    .getByRole('button', { name: tab === 'notes' ? /^Saved notes/u : /^Requests/u })
    .click();
}
export const assistantPath = (matterId: string) => `/matters/${matterId}/assistant`;
export const assistantRunPath = (matterId: string, runId: string) =>
  `${assistantPath(matterId)}/runs/${runId}`;
export const notesPath = (matterId: string) => `/matters/${matterId}/notes`;
export const assistantHref = (
  matterId: string,
  selection?: { runId: string } | { noteId: string },
) =>
  `/?matter=${matterId}&view=assistant${selection ? ('runId' in selection ? `&run=${selection.runId}` : `&note=${selection.noteId}`) : ''}`;

/** Original synthetic source union: the second source is deliberately not cited by the peer. */
export async function seedAssistant(page: Page, label: string, duplicateNames = false) {
  const matter = await createMatter(page, label);
  const documentId = await uploadText(page, matter.id, 'Owned assistant source.txt', unicodeText);
  const uncitedDocumentId = await uploadText(
    page,
    matter.id,
    duplicateNames ? 'Owned assistant source.txt' : 'Owned assistant context.txt',
    'SYNTHETIC UNCITED ASSISTANT INPUT\nThis input remains a restriction even when no quotation cites it.\n',
  );
  const inputs = await get(page, 'review-table-input-list', `${assistantPath(matter.id)}/inputs`);
  const sources = [documentId, uncitedDocumentId].map((id) => {
    const item = inputs.items.find((entry) => entry.input.documentVersionId === id);
    if (!item) throw new Error('The exact owned assistant extraction is unavailable.');
    return item.input;
  });
  return { matter, documentId, uncitedDocumentId, sources };
}

export async function openAssistantQuestion(
  page: Page,
  matterId: string,
  sources: readonly ReviewInputDocument[],
  question = 'What exact notice wording is present in these selected sources?',
) {
  await page.goto(assistantHref(matterId));
  await assistant(page).getByRole('button', { name: 'New question', exact: true }).click();
  await assistant(page).getByRole('textbox', { name: 'Question', exact: true }).fill(question);
  await openAssistantDocuments(page);
  for (const source of sources) {
    await assistant(page)
      .locator(`input[type="checkbox"][data-document-id="${source.documentVersionId}"]`)
      .check();
  }
  await page.keyboard.press('Escape');
  await configureAssistantProcessor(page);
}

export async function configureAssistantProcessor(page: Page) {
  const chooser = assistant(page).getByRole('button', { name: 'Choose processor', exact: true });
  if ((await chooser.getAttribute('aria-expanded')) !== 'true') await chooser.click();
  const processor = assistant(page).getByRole('combobox', { name: 'Processor', exact: true });
  const value = await processor
    .locator('option')
    .filter({ hasText: BROWSER_PROCESSOR_ID })
    .getAttribute('value');
  expect(value).toMatch(new RegExp(`^${BROWSER_PROCESSOR_ID}:[a-f0-9]{64}$`));
  await processor.selectOption(value);
  await page.keyboard.press('Escape');
}

export async function startAssistantQuestion(page: Page, matterId: string) {
  const waiting = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api${assistantPath(matterId)}/runs`,
  );
  await assistant(page).getByRole('button', { name: 'Request answer', exact: true }).click();
  return (await contractResponse('matter-assistant-run-response', await waiting, 202)).run;
}

export async function waitForAssistantRun(
  page: Page,
  matterId: string,
  runId: string,
  status: MatterAssistantRunStatus['status'],
) {
  await expect
    .poll(
      async () =>
        (await get(page, 'matter-assistant-run-response', assistantRunPath(matterId, runId))).run
          .status,
    )
    .toBe(status);
  return (await get(page, 'matter-assistant-run-response', assistantRunPath(matterId, runId))).run;
}

export async function waitForAssistantResult(page: Page, matterId: string, runId: string) {
  await waitForAssistantRun(page, matterId, runId, 'completed');
  const { result } = await get(
    page,
    'matter-assistant-result-response',
    `${assistantRunPath(matterId, runId)}/result`,
  );
  return result;
}

export async function createManualNote(page: Page, matterId: string, title: string, body: string) {
  return (
    await post(
      page,
      'matter-note-mutation',
      notesPath(matterId),
      { noteId: randomUUID(), operationId: randomUUID(), title, body, sources: [], origin: null },
      201,
    )
  ).note;
}

export async function currentNote(
  page: Page,
  matterId: string,
  noteId: string,
): Promise<MatterNoteDetail> {
  return await get(page, 'matter-note-detail', `${notesPath(matterId)}/${noteId}`);
}

/** Examine hidden retained form values as well as visible prose after authoritative revocation. */
export async function expectAssistantEvicted(page: Page, protectedText: readonly string[]) {
  await expect
    .poll(() =>
      assistant(page).evaluate(
        (root, needles) => {
          const values = Array.from(root.querySelectorAll('input,textarea')).flatMap((element) =>
            element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
              ? [element.value]
              : [],
          );
          return needles.some((needle) =>
            [root.textContent ?? '', ...values].some((text) => text.includes(needle)),
          );
        },
        [...protectedText],
      ),
    )
    .toBe(false);
}
