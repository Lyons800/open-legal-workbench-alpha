import { randomUUID } from 'node:crypto';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { createMatter, get, post, unicodeText, uploadText } from './support/api.js';
import {
  assistant,
  assistantAction,
  assistantHref,
  createManualNote,
  currentNote,
  notesPath,
  openAssistantDocuments,
  openAssistantHistory,
} from './support/matter-assistant.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, signIn } from './support/ui.js';

test('manual notes remain usable without execution and retain edited versions after reload', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'manual matter notes');
  const documentId = await uploadText(
    page,
    matter.id,
    'Owned manual installation source.txt',
    unicodeText,
  );
  await page.goto(assistantHref(matter.id));
  await openAssistantDocuments(page);
  await assistant(page).locator(`input[type="checkbox"][data-document-id="${documentId}"]`).check();
  await page.keyboard.press('Escape');
  await expect(
    assistant(page).getByText(
      'Assistance is disabled on this installation. You can still write manual notes and inspect saved work.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    assistant(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toBeDisabled();
  await assistant(page).getByRole('button', { name: 'Discard question', exact: true }).click();
  await assistantAction(page, 'New note');
  await assistant(page)
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill('Owned manual note');
  await assistant(page)
    .getByRole('textbox', { name: 'Note body', exact: true })
    .fill('Owned manual note with no model origin.');
  const saving = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${notesPath(matter.id)}` &&
      response.request().method() === 'POST',
  );
  await assistant(page).getByRole('button', { name: 'Save note', exact: true }).click();
  const created = parseContract('matter-note-mutation', await (await saving).json());
  expect(created.note.versions[0]!.origin).toBeNull();
  expect(created.note.versions[0]!.sources).toEqual([]);
  await assistant(page).getByRole('button', { name: 'Edit note', exact: true }).click();
  await assistant(page)
    .getByRole('textbox', { name: 'Note body', exact: true })
    .fill('Owned revised manual note.');
  await assistant(page).getByRole('button', { name: 'Save new version', exact: true }).click();
  await expect(
    assistant(page).getByText('Owned revised manual note.', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    assistant(page).getByText('Owned revised manual note.', { exact: true }),
  ).toBeVisible();
  const note = await currentNote(page, matter.id, created.note.id);
  expect(note.latestVersion).toBe(2);
  expect(note.versions.map((version) => version.body)).toEqual([
    'Owned manual note with no model origin.',
    'Owned revised manual note.',
  ]);
  expect(
    note.versions.every((version) => version.origin === null && version.sources.length === 0),
  ).toBe(true);
});

test('a lost note-save acknowledgement reconciles the exact body once and does not make another version', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'manual note unknown acknowledgement');
  await page.goto(assistantHref(matter.id));
  await assistantAction(page, 'New note');
  await assistant(page)
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill('Owned uncertain save');
  await assistant(page)
    .getByRole('textbox', { name: 'Note body', exact: true })
    .fill('Owned exact body survives uncertain acknowledgement.');
  const path = `/api${notesPath(matter.id)}`;
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  const commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  try {
    await assistant(page).getByRole('button', { name: 'Save note', exact: true }).click();
    const original = parseContract('matter-note-mutation', (await gate.captured()).body);
    await gate.abortDelivery();
    await expect(
      assistant(page).getByRole('button', { name: 'Retry same request', exact: true }),
    ).toBeEnabled();
    await assistant(page).getByRole('button', { name: 'Retry same request', exact: true }).click();
    await expect(
      assistant(page).getByRole('heading', { name: 'Owned uncertain save', exact: true }),
    ).toBeVisible();
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    expect((await currentNote(page, matter.id, original.note.id)).latestVersion).toBe(1);
    expect((await get(page, 'matter-note-list', notesPath(matter.id))).notes).toHaveLength(1);
  } finally {
    await gate.dispose();
  }
});

test('concurrent revision and background refresh preserve a dirty note draft and refuse stale overwrite', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'note concurrent revision');
  const note = await createManualNote(
    page,
    matter.id,
    'Owned concurrent note',
    'Owned initial version.',
  );
  await page.goto(assistantHref(matter.id, { noteId: note.id }));
  await assistant(page).getByRole('button', { name: 'Edit note', exact: true }).click();
  const draft = assistant(page).getByRole('textbox', { name: 'Note body', exact: true });
  await draft.fill('Owned dirty draft must remain available.');
  await post(
    page,
    'matter-note-mutation',
    `${notesPath(matter.id)}/${note.id}/versions`,
    {
      operationId: randomUUID(),
      expectedVersion: 1,
      title: 'Owned concurrent note',
      body: 'Owned second version from a separate editor.',
    },
    200,
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(draft).toHaveValue('Owned dirty draft must remain available.');
  await expect(
    assistant(page).getByRole('button', { name: 'Save new version', exact: true }),
  ).toBeDisabled();
  await expect(draft).toHaveValue('Owned dirty draft must remain available.');
  const current = await currentNote(page, matter.id, note.id);
  expect(current.latestVersion).toBe(2);
  expect(current.versions[1]!.body).toBe('Owned second version from a separate editor.');
});

test('manual note inspectors support keyboard and narrow-screen return without overflow', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'manual note responsive');
  const note = await createManualNote(
    page,
    matter.id,
    'Owned responsive note',
    'Owned responsive note body.',
  );
  for (const width of [1440, 1051, 1050, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(assistantHref(matter.id));
    await openAssistantHistory(page, 'notes');
    const row = assistant(page).getByRole('button', { name: /Owned responsive note/u });
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(
      assistant(page).getByRole('heading', { name: 'Owned responsive note', exact: true }),
    ).toBeVisible();
    await expectNoOverflow(page);
    await assistant(page).getByRole('button', { name: 'Edit note', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(
      assistant(page).getByRole('textbox', { name: 'Note body', exact: true }),
    ).toBeEnabled();
    await expectNoOverflow(page);
    await assistant(page).getByRole('button', { name: 'Discard draft', exact: true }).click();
    if (width <= 1050) {
      await assistant(page).getByRole('button', { name: 'Back to assistant', exact: true }).click();
      await expect(
        assistant(page).getByRole('heading', { name: 'Requests', exact: true }),
      ).toBeFocused();
    }
  }
  expect((await currentNote(page, matter.id, note.id)).latestVersion).toBe(1);
});
