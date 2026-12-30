import { test, expect } from './fixtures.js';
import {
  assistant,
  assistantHref,
  notesPath,
  openAssistantQuestion,
  seedAssistant,
  startAssistantQuestion,
  waitForAssistantResult,
} from './support/matter-assistant.js';
import { get } from './support/api.js';
import { signIn } from './support/ui.js';

test('forwarded localhost retains exact assistant citations and explicit human notes under built CSP', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'forwarded assistant');
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  await openAssistantQuestion(page, seed.matter.id, seed.sources);
  const run = await startAssistantQuestion(page, seed.matter.id);
  const result = await waitForAssistantResult(page, seed.matter.id, run.id);
  await assistant(page)
    .getByRole('button', { name: 'Show in source', exact: true })
    .first()
    .click();
  await expect(assistant(page).locator('mark')).toHaveText(result.spans[0]!.quote);
  await assistant(page).getByRole('button', { name: 'Save as note', exact: true }).click();
  await assistant(page)
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill('Owned forwarded note');
  await assistant(page)
    .getByRole('textbox', { name: 'Note body', exact: true })
    .fill('Owned explicit forwarded human note.');
  await assistant(page).getByRole('button', { name: 'Save note', exact: true }).click();
  await expect(
    assistant(page).getByRole('heading', { name: 'Owned forwarded note', exact: true }),
  ).toBeVisible();
  const notes = await get(page, 'matter-note-list', notesPath(seed.matter.id));
  expect(notes.notes).toHaveLength(1);
  expect(notes.notes[0]!.origin?.resultId).toBe(result.id);
  await page.goto(assistantHref(seed.matter.id, { noteId: notes.notes[0]!.noteId }));
  await expect(
    assistant(page).getByText('Owned explicit forwarded human note.', { exact: true }),
  ).toBeVisible();
  expect(await control.matterAssistantRequestCount(run.id)).toBe(1);
});
