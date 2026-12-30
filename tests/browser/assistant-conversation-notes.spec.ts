import type { Page } from '@playwright/test';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { get, post, contractResponse } from './support/api.js';
import { signIn, expectNoOverflow } from './support/ui.js';
import { assistant, assistantHref, expectAssistantEvicted } from './support/matter-assistant.js';
import type { BrowserControl } from './support/control.js';
import { responseGate } from './support/response-gate.js';
import { captureWorkspaceWidths } from './support/workspace-captures.js';
import { editorView, placeEditorRange, recheckEditor } from './support/editor-continuity.js';
import { seedRetrieval } from './support/matter-retrieval.js';
import {
  conversation,
  conversationHref,
  conversationPath,
  previewConversation,
  startConversation,
  conversationResult,
} from './support/matter-conversations.js';

const notePath = (matterId: string, noteId?: string) =>
  `/matters/${matterId}/notes-v3${noteId ? `/${noteId}` : ''}`;
const noteDraft = (page: Page) =>
  conversation(page).getByRole('form', { name: 'Conversation note draft', exact: true });
async function seedAnswered(page: Page, control: BrowserControl, label: string, followup = false) {
  const seed = await seedRetrieval(page, control, label);
  await page.goto(conversationHref(seed.matter.id));
  const plan = await previewConversation(page, seed.matter.id);
  const first = await startConversation(page, seed.matter.id, plan.conversation.id);
  let answered = await conversationResult(
    page,
    seed.matter.id,
    plan.conversation.id,
    first.turn.id,
  );
  if (followup) {
    await previewConversation(page, seed.matter.id, 'And why?');
    const second = await startConversation(page, seed.matter.id, plan.conversation.id, false);
    answered = await conversationResult(page, seed.matter.id, plan.conversation.id, second.turn.id);
  }
  return { seed, plan, first, answered };
}
async function beginDraft(page: Page, number = 1) {
  await conversation(page)
    .getByRole('article', { name: `Turn ${number}`, exact: true })
    .getByRole('button', { name: 'Save as note', exact: true })
    .click();
  await expect(
    noteDraft(page).getByRole('heading', { name: 'Save answer as a note', exact: true }),
  ).toBeFocused();
}
async function saveDraft(page: Page, matterId: string, conversationId: string, turnId: string) {
  const waiting = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname ===
        `/api${conversationPath(matterId, conversationId)}/turns/${turnId}/notes`,
  );
  await noteDraft(page).getByRole('button', { name: 'Save note', exact: true }).click();
  const saved = await contractResponse('matter-note-mutation-v3', await waiting, 201);
  await expect.poll(() => new URL(page.url()).searchParams.get('note')).toBe(saved.note.id);
  return saved;
}

test('an edited follow-up becomes a note only on explicit save, retaining exact citations and six inherited sources across revisions', async ({
  page,
  control,
  surface,
}) => {
  await signIn(page);
  const { seed, plan, answered } = await seedAnswered(
    page,
    control,
    'conversation note exact',
    true,
  );
  expect((await get(page, 'matter-note-list-v3', notePath(seed.matter.id))).notes).toEqual([]);
  await beginDraft(page, 2);
  const saveEntry = conversation(page)
    .getByRole('article', { name: 'Turn 2', exact: true })
    .getByRole('button', { name: 'Save as note', exact: true });
  await noteDraft(page).getByRole('button', { name: 'Cancel draft', exact: true }).click();
  await expect(saveEntry).toBeFocused();
  await beginDraft(page, 2);
  await noteDraft(page).getByRole('button', { name: 'Discard draft', exact: true }).click();
  await expect(saveEntry).toBeFocused();
  await beginDraft(page, 2);
  await expect(noteDraft(page).getByText(/Other messages stay private/u)).toBeVisible();
  const body = 'Owned human interpretation after inspecting the original notice quotation.';
  await noteDraft(page)
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill('Reviewed matter notice');
  await noteDraft(page).getByRole('textbox', { name: 'Note body', exact: true }).fill(body);
  await captureWorkspaceWidths(page, surface, 'conversation-note-draft');
  await noteDraft(page)
    .getByRole('button', { name: 'Inspect original context', exact: true })
    .click();
  await expect(
    conversation(page).getByRole('heading', { name: 'Turn 2 context', exact: true }),
  ).toBeFocused();
  await conversation(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  await expect(
    noteDraft(page).getByRole('button', { name: 'Inspect original context', exact: true }),
  ).toBeFocused();
  const sourceReads: string[] = [];
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname.includes(`/notes-v3/`) &&
      new URL(request.url()).pathname.includes('/sources/')
    )
      sourceReads.push(request.url());
  });
  const saved = await saveDraft(page, seed.matter.id, plan.conversation.id, answered.turn.id);
  const first = saved.note.versions[0]!;
  expect(first.schemaVersion).toBe(3);
  if (first.schemaVersion !== 3) throw new Error('Expected exact conversation note.');
  expect(first.body).toBe(body);
  expect(first.sources).toHaveLength(6);
  expect(first.origin).toMatchObject({
    conversationId: plan.conversation.id,
    turnId: answered.turn.id,
    resultId: answered.result.id,
    resultContentSha256: answered.result.contentSha256,
    savedRevision: 2,
    savedHeadTurnId: answered.turn.id,
    answer: answered.result.answer,
    spans: answered.result.spans,
  });
  expect(first.origin.contextSources).toEqual(answered.result.sources);
  await expect(assistant(page).getByText(body, { exact: true })).toBeVisible();
  expect(sourceReads).toHaveLength(0);
  const listed = await get(page, 'matter-note-list-v3', notePath(seed.matter.id));
  expect(listed.notes[0]).toMatchObject({ sourceCount: 6, schemaVersion: 3 });
  expect(Object.keys(listed.notes[0]!)).not.toContain('body');
  expect(Object.keys(listed.notes[0]!)).not.toContain('origin');
  await captureWorkspaceWidths(page, surface, 'conversation-saved-note');
  await assistant(page).getByText('Original answer and citations', { exact: true }).click();
  await assistant(page).getByRole('button', { name: 'Show in source', exact: true }).click();
  await expect(assistant(page).locator('mark')).toHaveJSProperty(
    'textContent',
    answered.result.spans[0]!.quote,
  );
  expect(sourceReads).toHaveLength(1);
  await captureWorkspaceWidths(page, surface, 'conversation-note-exact-source');
  await assistant(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  await expect(
    assistant(page).getByRole('button', { name: 'Show in source', exact: true }),
  ).toBeFocused();
  const bindings = assistant(page).locator('.assistant-saved-note > .assistant-bindings');
  await bindings.locator('summary').click();
  await bindings
    .locator('li')
    .filter({ has: page.getByText(seed.documentIds[0]!, { exact: true }) })
    .getByRole('button', { name: 'Inspect source', exact: true })
    .click();
  await expect(
    assistant(page)
      .getByRole('complementary', { name: 'Exact source', exact: true })
      .locator('[data-document-version-id]'),
  ).toHaveAttribute('data-document-version-id', seed.documentIds[0]!);
  await expect(assistant(page).locator('mark')).toHaveCount(0);
  expect(sourceReads).toHaveLength(2);
  await assistant(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  await assistant(page).getByRole('button', { name: 'Edit note', exact: true }).click();
  await expect(
    assistant(page).getByText(/edits are not automatically checked against them/u),
  ).toBeVisible();
  await assistant(page)
    .getByRole('textbox', { name: 'Note body', exact: true })
    .fill('A later human revision retains every original source restriction.');
  const revisionPath = `/api${notePath(seed.matter.id, saved.note.id)}/versions`,
    revisionCommands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === revisionPath && request.method() === 'POST')
      revisionCommands.push(request.postDataJSON());
  });
  const revisionGate = await responseGate(page, revisionPath, 'POST', { sameOriginPost: true });
  try {
    await assistant(page).getByRole('button', { name: 'Save new version', exact: true }).click();
    await revisionGate.captured();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(
      assistant(page).getByText('Recording the exact request…', { exact: true }),
    ).toBeVisible();
    await revisionGate.abortDelivery();
    await assistant(page).getByRole('button', { name: 'Retry same request', exact: true }).click();
    await expect(
      assistant(page).getByRole('region', { name: 'Saved note', exact: true }),
    ).toBeVisible();
    expect(revisionCommands).toHaveLength(2);
    expect(revisionCommands[1]).toEqual(revisionCommands[0]);
  } finally {
    await revisionGate.dispose();
  }
  await expect(
    assistant(page).getByText('A later human revision retains every original source restriction.', {
      exact: true,
    }),
  ).toBeVisible();
  const revised = await get(page, 'matter-note-detail-v3', notePath(seed.matter.id, saved.note.id));
  expect(revised.latestVersion).toBe(2);
  expect(revised.versions[1]!.origin).toEqual(first.origin);
  expect(revised.versions[1]!.sources).toEqual(first.sources);
  await assistant(page)
    .getByRole('combobox', { name: 'Version history', exact: true })
    .selectOption('1');
  await expect(assistant(page).getByText(body, { exact: true })).toBeVisible();
  await expect(
    assistant(page).getByRole('button', { name: 'Edit note', exact: true }),
  ).toBeDisabled();
  await page.reload();
  await expect(
    assistant(page).getByText('A later human revision retains every original source restriction.', {
      exact: true,
    }),
  ).toBeVisible();
  await expectNoOverflow(page);
});

test('a lost note acknowledgement survives same-owner revalidation and retries the identical operation without another dispatch', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed, plan, answered } = await seedAnswered(page, control, 'conversation note receipt');
  await beginDraft(page);
  const path = `/api${conversationPath(seed.matter.id, plan.conversation.id)}/turns/${answered.turn.id}/notes`;
  const commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  try {
    await noteDraft(page).getByRole('button', { name: 'Save note', exact: true }).click();
    const saved = parseContract('matter-note-mutation-v3', (await gate.captured()).body);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(
      conversation(page).getByText('Recording the exact request…', { exact: true }),
    ).toBeVisible();
    await gate.abortDelivery();
    await conversation(page)
      .getByRole('button', { name: 'Retry same request', exact: true })
      .click();
    await expect.poll(() => new URL(page.url()).searchParams.get('note')).toBe(saved.note.id);
    await expect(
      assistant(page).getByRole('region', { name: 'Saved note', exact: true }),
    ).toBeVisible();
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    expect((await get(page, 'matter-note-list-v3', notePath(seed.matter.id))).notes).toHaveLength(
      1,
    );
    expect(await control.matterAssistantRequestCount(answered.run.id)).toBe(1);
  } finally {
    await gate.dispose();
  }
});

test('a changed conversation head preserves the draft and requires explicit inspection of its current binding', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed, plan, answered } = await seedAnswered(page, control, 'conversation note stale');
  await beginDraft(page);
  const prose = 'Owned draft survives a concurrent follow-up.';
  await noteDraft(page).getByRole('textbox', { name: 'Note body', exact: true }).fill(prose);
  const next = await post(
    page,
    'matter-conversation-plan-response',
    `${conversationPath(seed.matter.id, plan.conversation.id)}/plans`,
    {
      planId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      expectedRevision: 1,
      expectedHeadTurnId: answered.turn.id,
      question: 'And why?',
    },
    200,
  );
  const admitted = await post(
    page,
    'matter-conversation-turn-response',
    `${conversationPath(seed.matter.id, plan.conversation.id)}/turns`,
    {
      turnId: crypto.randomUUID(),
      runId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      expectedRevision: 1,
      expectedHeadTurnId: answered.turn.id,
      planId: next.plan.id,
      planSha256: next.plan.planSha256,
      profileId: answered.run.profileId,
      configurationSha256: answered.run.configurationSha256,
    },
    202,
  );
  await expect
    .poll(
      async () =>
        (
          await get(
            page,
            'matter-conversation-turn-response',
            `${conversationPath(seed.matter.id, plan.conversation.id)}/turns/${admitted.turn.id}`,
          )
        ).run.status,
    )
    .toBe('completed');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    noteDraft(page).getByRole('textbox', { name: 'Note body', exact: true }),
  ).toHaveValue(prose);
  await expect(
    noteDraft(page).getByRole('button', { name: 'Save note', exact: true }),
  ).toBeDisabled();
  await noteDraft(page)
    .getByRole('button', { name: 'Inspect current binding', exact: true })
    .click();
  await expect(noteDraft(page).locator('.assistant-bindings')).toHaveAttribute('open', '');
  const saved = await saveDraft(page, seed.matter.id, plan.conversation.id, answered.turn.id);
  expect(saved.note.versions[0]!.origin).toMatchObject({
    turnId: answered.turn.id,
    savedRevision: 2,
    savedHeadTurnId: admitted.turn.id,
  });
  expect(saved.note.versions[0]!.body).toBe(prose);
});

test('revoking an uncited source conceals and clears the unsaved note before another save', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed } = await seedAnswered(page, control, 'conversation note draft revocation');
  await beginDraft(page);
  const prose = 'Owned restricted unsaved prose.';
  await noteDraft(page).getByRole('textbox', { name: 'Note body', exact: true }).fill(prose);
  await control.setSourceAccess(seed.matter.id, seed.documentIds[0]!, false);
  try {
    const concealed = await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      const owner = document.querySelector('[aria-label="Matter conversation"]');
      return owner ? getComputedStyle(owner).display : 'none';
    });
    expect(concealed).toBe('none');
    await expect(
      conversation(page).getByText(
        'This conversation or one of its sources is unavailable. Refresh to check current access.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(noteDraft(page)).toHaveCount(0);
    await expect(page.getByText(prose, { exact: true })).toHaveCount(0);
    expect((await get(page, 'matter-note-list-v3', notePath(seed.matter.id))).notes).toEqual([]);
  } finally {
    await control.setSourceAccess(seed.matter.id, seed.documentIds[0]!, true);
  }
});

test('revoking an uncited source evicts every saved note version and its open exact-source inspector', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed, plan, answered } = await seedAnswered(
    page,
    control,
    'conversation note saved revocation',
  );
  await beginDraft(page);
  const saved = await saveDraft(page, seed.matter.id, plan.conversation.id, answered.turn.id);
  await assistant(page).getByText('Original answer and citations', { exact: true }).click();
  await assistant(page).getByRole('button', { name: 'Show in source', exact: true }).click();
  await expect(assistant(page).locator('mark')).toBeVisible();
  await control.setSourceAccess(seed.matter.id, seed.documentIds[0]!, false);
  const gate = await responseGate(page, `/api${notePath(seed.matter.id, saved.note.id)}`, 'GET', {
    all: true,
  });
  try {
    const concealed = await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      const owner = document.querySelector('[aria-label="Matter assistant"]');
      return owner ? getComputedStyle(owner).display : 'none';
    });
    expect(concealed).toBe('none');
    await gate.captured();
    await expect(
      assistant(page).getByRole('region', { name: 'Saved note', exact: true }),
    ).toHaveCount(0);
    await expect(assistant(page).locator('mark')).toHaveCount(0);
    await gate.release();
    await expectAssistantEvicted(page, [answered.result.answer!]);
    expect((await get(page, 'matter-note-list-v3', notePath(seed.matter.id))).notes).toEqual([]);
    await page.goto(assistantHref(seed.matter.id, { noteId: saved.note.id }));
    await expectAssistantEvicted(page, [answered.result.answer!]);
  } finally {
    await gate.dispose();
    await control.setSourceAccess(seed.matter.id, seed.documentIds[0]!, true);
  }
});

test('editor continuity preserves note title/body direction and field/form scroll without a heading focus reset', async ({
  page,
  control,
}) => {
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 700 });
  const { seed } = await seedAnswered(page, control, 'note editor continuity');
  await beginDraft(page);
  const title = noteDraft(page).getByRole('textbox', { name: 'Title', exact: true });
  const body = noteDraft(page).getByRole('textbox', { name: 'Note body', exact: true });
  const titleValue = 'Owned Café e\u0301 👩🏽‍⚖️ title';
  await title.fill(titleValue);
  const titleStart = titleValue.indexOf('e\u0301');
  const titleBefore = await placeEditorRange(
    title,
    titleStart,
    titleValue.indexOf(' title'),
    'backward',
  );
  await recheckEditor(page, seed.matter.id, title);
  await expect(title).toBeFocused();
  expect(await editorView(title)).toEqual(titleBefore);
  const unicode = 'e\u0301 👩🏽‍⚖️';
  const bodyValue = Array.from({ length: 100 }, (_, i) => `Owned note line ${i}: ${unicode}.`).join(
    '\n',
  );
  await body.fill(bodyValue);
  const start = bodyValue.indexOf(unicode),
    end = start + unicode.length;
  const before = await placeEditorRange(body, start, end, 'backward', 128, 64);
  expect(before.top).toBeGreaterThan(0);
  expect(before.formTop).toBeGreaterThan(0);
  await recheckEditor(page, seed.matter.id, body, { repeat: true });
  await expect(body).toBeFocused();
  expect(await editorView(body)).toEqual(before);
  await page.keyboard.insertText('Éire');
  await expect(body).toHaveValue(bodyValue.slice(0, start) + 'Éire' + bodyValue.slice(end));
  const actions = conversation(page).getByRole('button', {
    name: 'More conversation actions',
    exact: true,
  });
  const afterEdit = await editorView(body);
  await recheckEditor(page, seed.matter.id, body, {
    duringCheck: async () => {
      await actions.click();
      await page.keyboard.press('Escape');
      await expect(actions).toBeFocused();
    },
  });
  await expect(actions).toBeFocused();
  expect(await editorView(body)).toEqual(afterEdit);
  await noteDraft(page).getByRole('button', { name: 'Cancel draft', exact: true }).click();
  await beginDraft(page);
  await expect(body).not.toHaveValue(afterEdit.value);
});

test('editor continuity cannot restore an evicted note draft after source access is regained', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed } = await seedAnswered(page, control, 'note editor denied continuity');
  await beginDraft(page);
  const body = noteDraft(page).getByRole('textbox', { name: 'Note body', exact: true });
  const privateDraft = 'Owned restricted draft e\u0301 👩🏽‍⚖️ that must never return.';
  await body.fill(privateDraft);
  await placeEditorRange(body, 6, 21, 'backward');
  await control.setSourceAccess(seed.matter.id, seed.documentIds[0]!, false);
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(
      conversation(page).getByText(
        'This conversation or one of its sources is unavailable. Refresh to check current access.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(noteDraft(page)).toHaveCount(0);
  } finally {
    await control.setSourceAccess(seed.matter.id, seed.documentIds[0]!, true);
  }
  await conversation(page)
    .getByRole('button', { name: 'Refresh conversation', exact: true })
    .click();
  await expect(
    conversation(page).getByRole('article', { name: 'Turn 1', exact: true }),
  ).toBeVisible();
  await expect(noteDraft(page)).toHaveCount(0);
  await beginDraft(page);
  await expect(body).not.toHaveValue(privateDraft);
  await expect(
    noteDraft(page).getByRole('heading', { name: 'Save answer as a note', exact: true }),
  ).toBeFocused();
});
