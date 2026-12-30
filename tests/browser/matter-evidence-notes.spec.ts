import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { parseContract } from '@open-legal-workbench/contracts';
import type { SourceSpan } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { createMatter, get, post, saveSpan, uploadText } from './support/api.js';
import {
  assistant,
  assistantAction,
  assistantHref,
  expectAssistantEvicted,
} from './support/matter-assistant.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, signIn } from './support/ui.js';
import type { BrowserSurface } from './support/control.js';

const path = (matterId: string) => `/matters/${matterId}/notes-v2`;
const quote = 'Café e\u0301 € 😀 <script>literal</script> notice';
async function seed(page: Page, label: string) {
  const matter = await createMatter(page, label);
  const text = `\uFEFFSYNTHETIC OWNED NOTE SOURCE\n${quote}\nSecond paragraph.\n${quote}\n`;
  const doc = await uploadText(page, matter.id, 'Owned duplicate.txt', text);
  const other = await uploadText(
    page,
    matter.id,
    'Owned duplicate.txt',
    'SYNTHETIC SECOND SOURCE\nSeparate human-selected clause.\n',
  );
  const startByte = Buffer.from(text).lastIndexOf(Buffer.from(quote));
  const evidence = (
    await post(page, 'evidence-response', `/matters/${matter.id}/documents/${doc}/evidence`, {
      startByte,
      endByte: startByte + Buffer.byteLength(quote),
    })
  ).evidence;
  const second = await saveSpan(page, matter.id, other, 'Separate human-selected clause.');
  return { matter, doc, other, evidence, second, text };
}
async function begin(page: Page, matterId: string, title = 'Owned evidence note') {
  await page.goto(assistantHref(matterId));
  await assistantAction(page, 'New note');
  await assistant(page).getByRole('textbox', { name: 'Title', exact: true }).fill(title);
  await assistant(page)
    .getByRole('textbox', { name: 'Note body', exact: true })
    .fill('Human interpretation remains separate from literal quotations.');
  await assistant(page)
    .locator('summary')
    .filter({ hasText: /^Attach saved evidence/u })
    .click();
}
async function choose(page: Page, doc: string, span: SourceSpan) {
  await assistant(page)
    .getByRole('combobox', { name: 'Evidence source', exact: true })
    .selectOption(doc);
  const input = assistant(page).locator(`input[data-evidence-id="${span.id}"]`);
  await expect(input).toBeEnabled();
  await input.check();
  await expect(
    assistant(page).getByRole('region', { name: 'Selected evidence', exact: true }),
  ).toContainText(span.quote);
  await expect(
    assistant(page).getByRole('button', { name: 'Save note', exact: true }),
  ).toBeEnabled();
}
async function save(page: Page, matterId: string) {
  const response = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${path(matterId)}` &&
      response.request().method() === 'POST',
  );
  await assistant(page).getByRole('button', { name: 'Save note', exact: true }).click();
  const result = parseContract('matter-note-mutation-v2', await (await response).json());
  await expect(
    assistant(page).getByRole('region', { name: 'Human-selected evidence', exact: true }),
  ).toBeVisible();
  return result.note;
}
async function capture(page: Page, surface: BrowserSurface, state: string) {
  if (
    surface !== 'built' ||
    process.env.LEGAL_BROWSER_EVIDENCE_NOTES_CAPTURE !== '1' ||
    process.env.CI
  )
    return;
  const original = page.viewportSize();
  const directory = resolve('.artifacts/evidence-notes-design');
  await mkdir(directory, { recursive: true });
  try {
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        const surface = document.querySelector('.assistant-workspace');
        surface?.scrollTo(0, 0);
        window.scrollTo(0, 0);
      });
      if (state === 'picker' || state === 'empty-picker')
        await assistant(page)
          .getByRole('region', { name: 'Attach saved evidence', exact: true })
          .evaluate((element) => element.scrollIntoView({ block: 'start' }));
      await expectNoOverflow(page);
      await page.screenshot({ path: resolve(directory, `${state}-${width}.png`), fullPage: true });
    }
  } finally {
    if (original) await page.setViewportSize(original);
  }
}

test('an unavailable attachment can be removed without losing the note draft or its caret', async ({
  page,
}) => {
  await signIn(page);
  const { matter, doc, evidence } = await seed(page, 'note attachment profile changed');
  const title = 'Owned note with unavailable evidence';
  await begin(page, matter.id, title);
  await choose(page, doc, evidence);

  let evidenceWrites = 0;
  let refusedRechecks = 0;
  const deliverRefusal = Promise.withResolvers<void>();
  const refusal = {
    status: 409,
    json: {
      error: {
        code: 'SOURCE_PROFILE_UNSUPPORTED',
        message: 'Saved notes in this view support DOCX and TXT sources. Review your selection.',
      },
    },
  };
  await page.route(`**/api${path(matter.id)}`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    evidenceWrites++;
    await deliverRefusal.promise;
    return route.fulfill(refusal);
  });
  await page.route(`**/api${path(matter.id)}/evidence-preflight`, async (route) => {
    refusedRechecks++;
    return route.fulfill(refusal);
  });

  const ui = assistant(page);
  const saveButton = ui.getByRole('button', { name: 'Save note', exact: true });
  const recovery = ui.getByRole('region', { name: 'Unavailable attachments', exact: true });
  const staleProof = await responseGate(page, `/api${path(matter.id)}/evidence-preflight`, 'POST', {
    sameOriginPost: true,
  });
  try {
    await saveButton.click();
    await expect.poll(() => evidenceWrites).toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await staleProof.captured()).status).toBe(200);
    deliverRefusal.resolve();
    await expect(page.getByText('Recording the exact request…', { exact: true })).toHaveCount(0);
    await staleProof.release();
  } finally {
    deliverRefusal.resolve();
    await staleProof.dispose();
  }
  await expect(recovery.getByRole('alert')).toHaveText(refusal.json.error.message);
  await expect(ui.getByText(evidence.quote, { exact: true })).toHaveCount(0);
  await expect(saveButton).toBeDisabled();
  expect(evidenceWrites).toBe(1);

  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => refusedRechecks).toBeGreaterThan(0);
  await expect(recovery.getByRole('alert')).toHaveText(refusal.json.error.message);
  await expect(saveButton).toBeDisabled();
  const editor = ui.getByRole('textbox', { name: 'Note body', exact: true });
  const prose = await editor.inputValue();
  await expect(editor).toBeEditable();
  await editor.evaluate((element: HTMLTextAreaElement) =>
    element.setSelectionRange(4, 11, 'backward'),
  );
  const detach = recovery.getByRole('button', { name: 'Remove attached evidence', exact: true });
  await detach.focus();
  await page.keyboard.press('Enter');
  await expect(recovery).toHaveCount(0);
  await expect(editor).toBeFocused();
  await expect(editor).toBeInViewport();
  await expect(editor).toHaveValue(prose);
  expect(
    await editor.evaluate((element: HTMLTextAreaElement) => [
      element.selectionStart,
      element.selectionEnd,
      element.selectionDirection,
    ]),
  ).toEqual([4, 11, 'backward']);
  await expect(ui.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(title);
  await expect(saveButton).toBeEnabled();
  expect(evidenceWrites).toBe(1);

  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/matters/${matter.id}/notes` &&
      response.request().method() === 'POST',
  );
  await saveButton.click();
  const note = parseContract('matter-note-mutation', await (await saved).json()).note;
  expect(note.versions[0]?.body).toBe(prose);
  expect(note.versions[0]?.sources).toEqual([]);
  expect(evidenceWrites).toBe(1);
});

test('human notes preserve exact repeated Unicode evidence, duplicate source identities and immutable revisions', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const seedValue = await seed(page, 'human evidence exact versions');
  const { matter, doc, other, evidence, second } = seedValue;
  await begin(page, matter.id);
  await choose(page, doc, evidence);
  await choose(page, other, second);
  await capture(page, surface, 'picker');
  const created = await save(page, matter.id);
  const first = created.versions[0]!;
  expect(first.schemaVersion).toBe(2);
  if (first.schemaVersion !== 2) throw new Error('Expected owned evidence note.');
  expect(first.origin).toBeNull();
  expect(first.evidence).toEqual([evidence, second].sort((a, b) => a.id.localeCompare(b.id)));
  expect(first.sources).toHaveLength(2);
  const human = assistant(page).getByRole('region', {
    name: 'Human-selected evidence',
    exact: true,
  });
  await expect(human.locator('.assistant-source-identity strong')).toHaveText([
    'Owned duplicate.txt',
    'Owned duplicate.txt',
  ]);
  await capture(page, surface, 'saved-note');
  await human
    .locator(`[data-evidence-id="${evidence.id}"]`)
    .getByRole('button', { name: 'Show in source', exact: true })
    .click();
  const source = assistant(page).getByRole('complementary', { name: 'Exact source', exact: true });
  await expect(source.locator('mark')).toHaveText(quote);
  await expect(source.locator('[data-document-version-id]')).toHaveAttribute(
    'data-document-version-id',
    doc,
  );
  await capture(page, surface, 'exact-source');
  await source.getByRole('button', { name: 'Back to work', exact: true }).click();
  await expect(
    human
      .locator(`[data-evidence-id="${evidence.id}"]`)
      .getByRole('button', { name: 'Show in source', exact: true }),
  ).toBeFocused();
  await assistant(page).getByRole('button', { name: 'Edit note', exact: true }).click();
  await expect(
    assistant(page).getByRole('combobox', { name: 'Evidence source', exact: true }),
  ).toHaveCount(0);
  await assistant(page)
    .getByRole('textbox', { name: 'Note body', exact: true })
    .fill('Revised human prose does not alter exact evidence.');
  await capture(page, surface, 'revision');
  await assistant(page).getByRole('button', { name: 'Save new version', exact: true }).click();
  await expect(
    assistant(page).getByText('Revised human prose does not alter exact evidence.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  const current = await get(page, 'matter-note-detail-v2', `${path(matter.id)}/${created.id}`);
  expect(current.latestVersion).toBe(2);
  expect(current.versions[1]!.schemaVersion).toBe(2);
  if (current.versions[1]!.schemaVersion !== 2)
    throw new Error('Expected owned evidence revision.');
  expect(current.versions[1]!.evidence).toEqual(first.evidence);
  expect(current.versions[1]!.sources).toEqual(first.sources);
  await expect(human.locator('[data-evidence-id]')).toHaveCount(2);
});

test('empty evidence picker teaches capture while plain manual notes remain source-free', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'empty evidence picker');
  const doc = await uploadText(
    page,
    matter.id,
    'Owned uncaptured.txt',
    'SYNTHETIC UNCAPTURED SOURCE',
  );
  await begin(page, matter.id, 'Owned source-free note');
  await assistant(page)
    .getByRole('combobox', { name: 'Evidence source', exact: true })
    .selectOption(doc);
  await expect(
    assistant(page).getByText(
      'No saved evidence is available for this exact source. Capture a passage in Files first.',
      { exact: true },
    ),
  ).toBeVisible();
  await capture(page, surface, 'empty-picker');
  const saving = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/matters/${matter.id}/notes` &&
      response.request().method() === 'POST',
  );
  await assistant(page).getByRole('button', { name: 'Save note', exact: true }).click();
  const result = parseContract('matter-note-mutation', await (await saving).json());
  expect(result.note.versions[0]!.sources).toEqual([]);
  expect(result.note.versions[0]!.schemaVersion).toBe(1);
});

test('lost evidence-note acknowledgement retries the exact receipt without another note', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const { matter, doc, evidence } = await seed(page, 'evidence note unknown receipt');
  await begin(page, matter.id);
  await choose(page, doc, evidence);
  const gate = await responseGate(page, `/api${path(matter.id)}`, 'POST', { sameOriginPost: true });
  const inputs: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === `/api${path(matter.id)}` && request.method() === 'POST')
      inputs.push(request.postDataJSON());
  });
  try {
    await assistant(page).getByRole('button', { name: 'Save note', exact: true }).click();
    const original = parseContract('matter-note-mutation-v2', (await gate.captured()).body);
    await gate.abortDelivery();
    await expect(
      assistant(page).getByRole('button', { name: 'Retry same request', exact: true }),
    ).toBeEnabled();
    await capture(page, surface, 'unknown-save');
    await assistant(page).getByRole('button', { name: 'Retry same request', exact: true }).click();
    await expect(
      assistant(page).getByRole('region', { name: 'Human-selected evidence', exact: true }),
    ).toBeVisible();
    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toEqual(inputs[0]);
    expect((await get(page, 'matter-note-list-v2', path(matter.id))).notes).toHaveLength(1);
    expect(
      (await get(page, 'matter-note-detail-v2', `${path(matter.id)}/${original.note.id}`))
        .latestVersion,
    ).toBe(1);
  } finally {
    await gate.dispose();
  }
});

test('a delayed evidence preflight cannot attach quotations to a replacement draft', async ({
  page,
}) => {
  await signIn(page);
  const { matter, doc, evidence } = await seed(page, 'evidence note draft intent race');
  await begin(page, matter.id);
  await assistant(page)
    .getByRole('combobox', { name: 'Evidence source', exact: true })
    .selectOption(doc);
  const input = assistant(page).locator(`input[data-evidence-id="${evidence.id}"]`);
  await expect(input).toBeEnabled();
  const gate = await responseGate(page, `/api${path(matter.id)}/evidence-preflight`, 'POST', {
    sameOriginPost: true,
  });
  try {
    await input.check();
    expect((await gate.captured()).status).toBe(200);
    await assistant(page).getByRole('button', { name: 'Discard draft', exact: true }).click();
    await assistantAction(page, 'New note');
    await assistant(page)
      .getByRole('textbox', { name: 'Title', exact: true })
      .fill('Replacement note');
    await gate.release();
    await expect(
      assistant(page).getByRole('region', { name: 'Selected evidence', exact: true }),
    ).toHaveCount(0);
    await expect(assistant(page).getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      'Replacement note',
    );
  } finally {
    await gate.dispose();
  }
});

test('source revocation evicts selected quotations and dirty prose before another save', async ({
  page,
  control,
  surface,
}) => {
  await signIn(page);
  const { matter, doc, evidence } = await seed(page, 'evidence note selected revocation');
  await begin(page, matter.id);
  await choose(page, doc, evidence);
  await control.setSourceAccess(matter.id, doc, false);
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expectAssistantEvicted(page, [
      quote,
      'Human interpretation remains separate from literal quotations.',
    ]);
    await expect(
      assistant(page).getByRole('button', { name: 'Save note', exact: true }),
    ).toHaveCount(0);
    await capture(page, surface, 'unavailable');
  } finally {
    await control.setSourceAccess(matter.id, doc, true);
  }
});

test('evidence note compare-and-swap preserves dirty prose when a concurrent revision arrives', async ({
  page,
}) => {
  await signIn(page);
  const { matter, doc, evidence } = await seed(page, 'evidence note revision conflict');
  await begin(page, matter.id);
  await choose(page, doc, evidence);
  const note = await save(page, matter.id);
  await assistant(page).getByRole('button', { name: 'Edit note', exact: true }).click();
  const body = assistant(page).getByRole('textbox', { name: 'Note body', exact: true });
  await body.fill('Owned evidence note dirty revision.');
  await post(
    page,
    'matter-note-mutation-v2',
    `${path(matter.id)}/${note.id}/versions`,
    {
      operationId: randomUUID(),
      expectedVersion: 1,
      title: 'Concurrent evidence note',
      body: 'Saved concurrently.',
    },
    200,
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(body).toHaveValue('Owned evidence note dirty revision.');
  await expect(
    assistant(page).getByRole('button', { name: 'Save new version', exact: true }),
  ).toBeDisabled();
  const current = await get(page, 'matter-note-detail-v2', `${path(matter.id)}/${note.id}`);
  expect(current.latestVersion).toBe(2);
  if (current.versions[1]!.schemaVersion !== 2)
    throw new Error('Expected owned evidence revision.');
  expect(current.versions[1]!.evidence).toEqual([evidence]);
});

test('human evidence notes can refresh over large sources without applying model context limits', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'human note large full source');
  const doc = await uploadText(
    page,
    matter.id,
    'Owned large source.txt',
    `SYNTHETIC LARGE HUMAN SOURCE\n${'Owned ordinary paragraph.\n'.repeat(4000)}Unique human quotation beyond model context.`,
  );
  const evidence = await saveSpan(
    page,
    matter.id,
    doc,
    'Unique human quotation beyond model context.',
  );
  await begin(page, matter.id, 'Human note over a large source');
  await choose(page, doc, evidence);
  await assistantAction(page, 'Refresh');
  await expect(assistant(page).getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
    'Human note over a large source',
  );
  await expect(
    assistant(page).getByRole('region', { name: 'Selected evidence', exact: true }),
  ).toContainText(evidence.quote);
  await expect(
    assistant(page).getByRole('button', { name: 'Save note', exact: true }),
  ).toBeEnabled();
  const note = await save(page, matter.id);
  expect(note.versions[0]!.schemaVersion).toBe(2);
});
