import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { get, assertSpan } from './support/api.js';
import { signIn, expectNoOverflow } from './support/ui.js';
import { responseGate } from './support/response-gate.js';
import { captureWorkspaceWidths } from './support/workspace-captures.js';
import { editorView, placeEditorRange, recheckEditor } from './support/editor-continuity.js';
import { seedRetrieval } from './support/matter-retrieval.js';
import {
  conversation,
  conversationPath,
  conversationHref,
  previewConversation,
  chooseConversationProcessor,
  startConversation,
  conversationResult,
} from './support/matter-conversations.js';

test('a real follow-up keeps chronological messages and inherited exact evidence, with explicit context and stable links', async ({
  page,
  control,
  surface,
}, testInfo) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation continuity');
  await page.goto(`/?matter=${seed.matter.id}&view=assistant`);
  await page
    .getByRole('region', { name: 'Matter assistant', exact: true })
    .getByRole('button', { name: 'More actions', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'New conversation', exact: true }).click();
  await expect(
    conversation(page).getByRole('heading', { name: 'Work through this matter.', exact: true }),
  ).toBeVisible();
  await captureWorkspaceWidths(page, surface, 'conversation-empty');
  const first = await previewConversation(page, seed.matter.id);
  const admitted = await startConversation(page, seed.matter.id, first.conversation.id);
  const answered = await conversationResult(
    page,
    seed.matter.id,
    first.conversation.id,
    admitted.turn.id,
  );
  assertSpan(answered.result.spans[0]!, seed.text, answered.result.spans[0]!.quote);
  await expect(
    conversation(page).getByRole('textbox', { name: 'Follow-up question', exact: true }),
  ).toBeVisible();
  await captureWorkspaceWidths(page, surface, 'conversation-answered-followup');
  const followup = await previewConversation(page, seed.matter.id, 'And why?');
  expect(followup.plan.retrieval.outcome).toBe('no-searchable-terms');
  expect(followup.plan.outcome).toBe('ready');
  expect(followup.plan.history).toHaveLength(1);
  expect(followup.plan.history[0]!.run.id).toBe(admitted.run.id);
  expect(followup.plan.passages).toEqual(first.plan.passages);
  await conversation(page)
    .getByRole('button', { name: 'Inspect conversation context', exact: true })
    .click();
  const context = conversation(page).getByRole('dialog', {
    name: 'Conversation context preview',
    exact: true,
  });
  await expect(context.getByText(/Earlier messages · 1/u)).toBeVisible();
  await expect(context.locator('pre')).toHaveJSProperty('textContent', seed.text);
  await captureWorkspaceWidths(page, surface, 'conversation-followup-context');
  await page.keyboard.press('Escape');
  await expect(
    conversation(page).getByRole('button', { name: 'Inspect conversation context', exact: true }),
  ).toBeFocused();
  const second = await startConversation(page, seed.matter.id, first.conversation.id, false);
  await conversationResult(page, seed.matter.id, first.conversation.id, second.turn.id);
  await expect(
    conversation(page)
      .getByRole('article', { name: 'Turn 2', exact: true })
      .locator('.conversation-answer-text'),
  ).toBeInViewport({ ratio: 1 });
  await captureWorkspaceWidths(page, surface, 'conversation-second-completed');
  const secondTurn = conversation(page).getByRole('article', { name: 'Turn 2', exact: true });
  await secondTurn.getByRole('button', { name: 'View quotation', exact: true }).click();
  await expect(
    conversation(page)
      .getByRole('dialog', { name: 'Source quotation', exact: true })
      .locator('blockquote'),
  ).toHaveJSProperty('textContent', answered.result.spans[0]!.quote);
  await page.keyboard.press('Escape');
  await expect(
    secondTurn.getByRole('button', { name: 'View quotation', exact: true }),
  ).toBeFocused();
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 1000 });
  const phoneSource = secondTurn.getByRole('button', { name: 'Show in source', exact: true });
  await phoneSource.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      phoneSource.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return hit !== null && element.contains(hit);
      }),
    )
    .toBe(true);
  const thread = conversation(page).getByLabel('Conversation turns', { exact: true });
  const sourceScroll = await thread.evaluate((element) => element.scrollTop);
  await phoneSource.click();
  await expect(conversation(page).locator('mark')).toHaveJSProperty(
    'textContent',
    answered.result.spans[0]!.quote,
  );
  await conversation(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  await expect(phoneSource).toBeFocused();
  await expect.poll(() => thread.evaluate((element) => element.scrollTop)).toBe(sourceScroll);
  const inspectContext = secondTurn.getByRole('button', { name: 'Inspect context', exact: true });
  await inspectContext.click();
  await expect(
    conversation(page).getByRole('heading', { name: 'Turn 2 context', exact: true }),
  ).toBeFocused();
  await conversation(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  await expect(inspectContext).toBeFocused();
  const scrollMetrics = () =>
    thread.evaluate((element) => {
      const composer = document.querySelector('.conversation-composer');
      const dimensions = (box: DOMRect | undefined) =>
        box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
      return {
        top: element.scrollTop,
        height: element.scrollHeight,
        client: element.clientHeight,
        width: element.clientWidth,
        box: dimensions(element.getBoundingClientRect()),
        composer: dimensions(composer?.getBoundingClientRect()),
        font: getComputedStyle(element).font,
      };
    });
  const beforeMetrics = await scrollMetrics();
  const beforeRecheck = await thread.evaluate((element) => element.scrollTop);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    conversation(page).getByRole('article', { name: 'Turn 2', exact: true }),
  ).toBeVisible();
  await testInfo.attach('same-owner-scroll-metrics', {
    body: JSON.stringify({ before: beforeMetrics, after: await scrollMetrics() }),
    contentType: 'application/json',
  });
  await expect.poll(() => thread.evaluate((element) => element.scrollTop)).toBe(beforeRecheck);
  if (originalViewport) await page.setViewportSize(originalViewport);
  expect(await control.matterAssistantRequestCount(admitted.run.id)).toBe(1);
  expect(await control.matterAssistantRequestCount(second.run.id)).toBe(1);
  const href = page.url();
  await page.reload();
  await expect(conversation(page).getByRole('article')).toHaveCount(2);
  expect(page.url()).toBe(href);
  const turn = conversation(page).getByRole('article', { name: 'Turn 2', exact: true });
  await turn.getByRole('button', { name: 'Show in source', exact: true }).click();
  await expect(conversation(page).locator('mark')).toHaveJSProperty(
    'textContent',
    answered.result.spans[0]!.quote,
  );
  await captureWorkspaceWidths(page, surface, 'conversation-exact-source');
  await conversation(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  await expect(turn.getByRole('button', { name: 'Show in source', exact: true })).toBeFocused();
  await expectNoOverflow(page);
  await page
    .getByRole('navigation', { name: 'Matter sections', exact: true })
    .getByRole('link', { name: 'Files', exact: true })
    .click();
  await page
    .getByRole('navigation', { name: 'Matter sections', exact: true })
    .getByRole('link', { name: 'Assistant', exact: true })
    .click();
  await expect
    .poll(() => new URL(page.url()).searchParams.get('conversationTurn'))
    .toBe(second.turn.id);
  await conversation(page).getByRole('button', { name: 'History', exact: true }).click();
  await expect(
    conversation(page).getByRole('button', { name: /What notice period applies/u }),
  ).toBeVisible();
});

test('a fresh no-match cannot dispatch, and editing an inspected context invalidates the exact preview', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation no match');
  await page.goto(conversationHref(seed.matter.id));
  const missed = await previewConversation(page, seed.matter.id, 'quasarhyperlien');
  expect(missed.plan.outcome).toBe('no-matches');
  await expect(
    conversation(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toHaveCount(0);
  const matched = await previewConversation(page, seed.matter.id);
  await chooseConversationProcessor(page);
  await expect(
    conversation(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toBeEnabled();
  await conversation(page).getByRole('textbox').fill('What payment terms apply?');
  const dirtyHref = page.url();
  const disabledFiles = page
    .getByRole('navigation', { name: 'Matter sections', exact: true })
    .getByRole('link', { name: 'Files', exact: true });
  await expect(disabledFiles).toHaveAttribute('aria-disabled', 'true');
  await disabledFiles.focus();
  await page.keyboard.press('Enter');
  expect(page.url()).toBe(dirtyHref);
  await expect(conversation(page).getByRole('textbox')).toHaveValue('What payment terms apply?');
  await expect(
    conversation(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toHaveCount(0);
  await expect(
    conversation(page).getByRole('button', { name: 'Inspect conversation context', exact: true }),
  ).toBeDisabled();
  await conversation(page).getByRole('button', { name: 'Discard question', exact: true }).click();
  await expect(conversation(page).getByRole('textbox')).toHaveValue(matched.plan.question);
});

test('processing denial is visible with the processor picker closed and does not erase readable history', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation processing');
  await page.goto(conversationHref(seed.matter.id));
  const plan = await previewConversation(page, seed.matter.id);
  const first = await startConversation(page, seed.matter.id, plan.conversation.id);
  await conversationResult(page, seed.matter.id, plan.conversation.id, first.turn.id);
  await control.revokeMatterProcessing(seed.matter.id);
  await previewConversation(page, seed.matter.id, 'And why?');
  await chooseConversationProcessor(page);
  await expect(
    conversation(page).getByText(
      'Processing approval is required for every source in this conversation.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    conversation(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toBeDisabled();
  await expect(
    conversation(page).getByRole('article', { name: 'Turn 1', exact: true }),
  ).toBeVisible();
});

test('a lost first-preview create acknowledgement survives a same-owner focus recheck and replays exact commands', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation create acknowledgement');
  await page.goto(conversationHref(seed.matter.id));
  await conversation(page).getByRole('textbox').fill('What notice period applies?');
  const path = `/api${conversationPath(seed.matter.id)}`,
    commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  try {
    await conversation(page).getByRole('button', { name: 'Preview context', exact: true }).click();
    const created = parseContract('matter-conversation-response', (await gate.captured()).body);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(
      conversation(page).getByText('Recording the exact request…', { exact: true }),
    ).toBeVisible();
    await gate.abortDelivery();
    await expect(
      conversation(page).getByRole('button', { name: 'Retry same request', exact: true }),
    ).toBeEnabled();
    await conversation(page)
      .getByRole('button', { name: 'Retry same request', exact: true })
      .click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get('conversation'))
      .toBe(created.conversation.id);
    await expect
      .poll(() => new URL(page.url()).searchParams.get('conversationPlan'))
      .not.toBeNull();
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    expect(
      (await get(page, 'matter-conversation-list', conversationPath(seed.matter.id))).conversations,
    ).toHaveLength(1);
  } finally {
    await gate.dispose();
  }
});

test('a lost turn acknowledgement replays its exact inspected context without another dispatch', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation admission acknowledgement');
  await page.goto(conversationHref(seed.matter.id));
  const plan = await previewConversation(page, seed.matter.id);
  await chooseConversationProcessor(page);
  const path = `/api${conversationPath(seed.matter.id, plan.conversation.id)}/turns`,
    commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  try {
    await conversation(page).getByRole('button', { name: 'Request answer', exact: true }).click();
    const admitted = parseContract(
      'matter-conversation-turn-response',
      (await gate.captured()).body,
    );
    await gate.abortDelivery();
    await conversation(page)
      .getByRole('button', { name: 'Retry same request', exact: true })
      .click();
    await conversationResult(page, seed.matter.id, plan.conversation.id, admitted.turn.id);
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    expect(await control.matterAssistantRequestCount(admitted.run.id)).toBe(1);
  } finally {
    await gate.dispose();
  }
});

test('revoking an uncited source evicts the entire thread and inspector before delayed reads finish', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation authority union');
  await page.goto(conversationHref(seed.matter.id));
  const plan = await previewConversation(page, seed.matter.id);
  const first = await startConversation(page, seed.matter.id, plan.conversation.id);
  await conversationResult(page, seed.matter.id, plan.conversation.id, first.turn.id);
  await conversation(page).getByRole('button', { name: 'Show in source', exact: true }).click();
  await expect(conversation(page).locator('mark')).toBeVisible();
  await control.setSourceAccess(seed.matter.id, seed.documentIds[0]!, false);
  const gate = await responseGate(
    page,
    `/api${conversationPath(seed.matter.id, plan.conversation.id)}`,
    'GET',
    { all: true },
  );
  try {
    const concealed = await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      const owner = document.querySelector('[aria-label="Matter conversation"]');
      return owner ? getComputedStyle(owner).display : 'none';
    });
    expect(concealed).toBe('none');
    await gate.captured();
    await expect(conversation(page).getByRole('article')).toHaveCount(0);
    await expect(conversation(page).locator('mark')).toHaveCount(0);
    await gate.release();
    await expect(
      conversation(page).getByText(
        'This conversation or one of its sources is unavailable. Refresh to check current access.',
        { exact: true },
      ),
    ).toBeVisible();
  } finally {
    await gate.dispose();
    await control.setSourceAccess(seed.matter.id, seed.documentIds[0]!, true);
  }
});

test('a failed turn is visible but excluded from a successful follow-up context', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation failed continuation');
  await control.configureMatterAssistantResponse(seed.matter.id, { mode: 'http-error' });
  await page.goto(conversationHref(seed.matter.id));
  const plan = await previewConversation(page, seed.matter.id);
  const first = await startConversation(page, seed.matter.id, plan.conversation.id);
  await expect
    .poll(
      async () =>
        (
          await get(
            page,
            'matter-conversation-turn-response',
            `${conversationPath(seed.matter.id, plan.conversation.id)}/turns/${first.turn.id}`,
          )
        ).run.status,
    )
    .toBe('failed');
  await page.reload();
  await expect(conversation(page).getByText(/This request was failed/u)).toBeVisible();
  await control.configureMatterAssistantResponse(seed.matter.id, { mode: 'valid' });
  const followup = await previewConversation(page, seed.matter.id);
  expect(followup.plan.history[0]!.contextDisposition).toBe('excluded-failed');
  expect(followup.plan.dependencies).toEqual(plan.plan.dependencies);
  const next = await startConversation(page, seed.matter.id, plan.conversation.id);
  await conversationResult(page, seed.matter.id, plan.conversation.id, next.turn.id);
});

test('reading upward during a held follow-up preserves the earlier reading position when the answer completes', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation reading position');
  await page.goto(conversationHref(seed.matter.id));
  const first = await previewConversation(page, seed.matter.id);
  const admitted = await startConversation(page, seed.matter.id, first.conversation.id);
  await conversationResult(page, seed.matter.id, first.conversation.id, admitted.turn.id);
  await page.setViewportSize({ width: 390, height: 1000 });
  await control.configureMatterAssistantResponse(seed.matter.id, { hold: true });
  await previewConversation(page, seed.matter.id, 'And why?');
  const second = await startConversation(page, seed.matter.id, first.conversation.id, false);
  await expect.poll(() => control.matterAssistantRequestCount(second.run.id)).toBe(1);
  const thread = conversation(page).getByLabel('Conversation turns', { exact: true });
  await expect
    .poll(() => thread.evaluate((element) => element.scrollHeight - element.clientHeight))
    .toBeGreaterThan(32);
  await thread.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(
    conversation(page).getByRole('heading', { name: 'What notice period applies?', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await control.releaseMatterAssistantResponse(second.run.id);
  await expect
    .poll(
      async () =>
        (
          await get(
            page,
            'matter-conversation-turn-response',
            `${conversationPath(seed.matter.id, first.conversation.id)}/turns/${second.turn.id}`,
          )
        ).run.status,
    )
    .toBe('completed');
  await expect(
    conversation(page)
      .getByRole('article', { name: 'Turn 2', exact: true })
      .locator('.conversation-answer-text'),
  ).toHaveCount(1);
  await expect.poll(() => thread.evaluate((element) => element.scrollTop)).toBe(0);
  await expect(
    conversation(page).getByRole('heading', { name: 'What notice period applies?', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  expect(await control.matterAssistantRequestCount(second.run.id)).toBe(1);
});

// Unknown receipts do not release uncertainty by resending; cancellations retain real
// dispatching budget holds, so the cancellation scenario remains last in its fresh cohort.
test('unknown outcomes reload without resending and require a new conversation', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation unknown');
  await control.configureMatterAssistantResponse(seed.matter.id, { hold: true });
  await page.goto(conversationHref(seed.matter.id));
  const plan = await previewConversation(page, seed.matter.id);
  const first = await startConversation(page, seed.matter.id, plan.conversation.id);
  await expect.poll(() => control.matterAssistantRequestCount(first.run.id)).toBe(1);
  await control.expireMatterAssistantLease(first.run.id);
  await expect
    .poll(
      async () =>
        (
          await get(
            page,
            'matter-conversation-turn-response',
            `${conversationPath(seed.matter.id, plan.conversation.id)}/turns/${first.turn.id}`,
          )
        ).run.phase,
      { timeout: 15000 },
    )
    .toBe('unknown');
  await control.releaseMatterAssistantResponse(first.run.id);
  await page.reload();
  await expect(
    conversation(page).getByText(/The last request has an unknown outcome/u),
  ).toBeVisible();
  await expect(conversation(page).getByRole('textbox')).toBeDisabled();
  await expect(
    conversation(page).getByRole('button', { name: 'Cancel request', exact: true }),
  ).toHaveCount(0);
  expect(await control.matterAssistantRequestCount(first.run.id)).toBe(1);
  await conversation(page).getByRole('button', { name: 'New conversation', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('conversation')).toBeNull();
});

test('cancellation permits a new attempt while retaining source restrictions and exact cancellation replay', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation cancellation');
  await control.configureMatterAssistantResponse(seed.matter.id, { hold: true });
  await page.goto(conversationHref(seed.matter.id));
  const plan = await previewConversation(page, seed.matter.id);
  const first = await startConversation(page, seed.matter.id, plan.conversation.id);
  await expect.poll(() => control.matterAssistantRequestCount(first.run.id)).toBe(1);
  const path = `/api${conversationPath(seed.matter.id, plan.conversation.id)}/turns/${first.turn.id}/cancel`,
    commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  try {
    await conversation(page).getByRole('button', { name: 'Cancel request', exact: true }).click();
    await gate.captured();
    await gate.abortDelivery();
    await conversation(page)
      .getByRole('button', { name: 'Retry same request', exact: true })
      .click();
    await expect(conversation(page).getByText(/This request was cancelled/u)).toBeVisible();
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    await control.releaseMatterAssistantResponse(first.run.id);
    await control.configureMatterAssistantResponse(seed.matter.id, { mode: 'valid' });
    const followup = await previewConversation(page, seed.matter.id);
    expect(followup.plan.history[0]!.contextDisposition).toBe('excluded-cancelled');
    expect(followup.plan.dependencies).toEqual(plan.plan.dependencies);
    const next = await startConversation(page, seed.matter.id, plan.conversation.id);
    await conversationResult(page, seed.matter.id, plan.conversation.id, next.turn.id);
    expect(await control.matterAssistantRequestCount(first.run.id)).toBe(1);
  } finally {
    await gate.dispose();
  }
});

test('editor continuity retains a backward Unicode question selection, caret and scroll through same-owner rechecks', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'question editor continuity');
  await page.goto(conversationHref(seed.matter.id));
  const field = conversation(page).getByRole('textbox', { name: 'Question', exact: true });
  const unicode = 'e\u0301 👩🏽‍⚖️';
  const prose = Array.from({ length: 30 }, (_, i) => `Owned line ${i}: ${unicode} notice.`).join(
    '\n',
  );
  await field.fill(prose);
  const start = prose.indexOf(unicode),
    end = start + unicode.length;
  const before = await placeEditorRange(field, start, end, 'backward', 96);
  expect(before.top).toBeGreaterThan(0);
  await recheckEditor(page, seed.matter.id, field, { repeat: true });
  await expect(field).toBeFocused();
  expect(await editorView(field)).toEqual(before);
  await page.keyboard.insertText('§');
  const edited = prose.slice(0, start) + '§' + prose.slice(end);
  await expect(field).toHaveValue(edited);
  const caret = edited.indexOf('notice');
  const beforeCaret = await placeEditorRange(field, caret, caret, 'none', 48);
  await recheckEditor(page, seed.matter.id, field);
  await expect(field).toBeFocused();
  expect(await editorView(field)).toEqual(beforeCaret);
  await page.keyboard.insertText('exact ');
  await expect(field).toHaveValue(edited.slice(0, caret) + 'exact ' + edited.slice(caret));
});

test('editor continuity never takes focus from a deliberate action during the access recheck', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'question editor focus choice');
  await page.goto(conversationHref(seed.matter.id));
  const field = conversation(page).getByRole('textbox', { name: 'Question', exact: true });
  await field.fill('Owned question with Café e\u0301 👩🏽‍⚖️.');
  const before = await placeEditorRange(field, 6, 14, 'backward');
  const actions = conversation(page).getByRole('button', {
    name: 'More conversation actions',
    exact: true,
  });
  await recheckEditor(page, seed.matter.id, field, {
    duringCheck: async () => {
      await actions.click();
      await page.keyboard.press('Escape');
      await expect(actions).toBeFocused();
    },
  });
  await expect(actions).toBeFocused();
  expect(await editorView(field)).toEqual(before);
});

test('editor continuity observes pointer and keyboard intent while a held outer session check suspends Activity', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'editor outer session continuity');
  await page.goto(conversationHref(seed.matter.id));
  const field = conversation(page).getByRole('textbox', { name: 'Question', exact: true });
  const value = 'Owned outer-session question e\u0301 👩🏽‍⚖️.';
  await field.fill(value);
  for (const choice of ['none', 'pointer', 'keyboard'] as const) {
    const before = await placeEditorRange(field, 6, 19, 'backward');
    const gate = await responseGate(page, '/api/session', 'GET', { all: true });
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await gate.captured()).status).toBe(200);
      await expect(page.getByText('Opening workspace', { exact: true })).toBeVisible();
      await expect(field).toBeHidden();
      if (choice === 'pointer')
        await page.getByRole('heading', { name: 'Recent matters', exact: true }).click();
      else if (choice === 'keyboard') await page.keyboard.press('Escape');
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
      await gate.release();
      await expect(field).toBeVisible();
      expect(await editorView(field)).toEqual(before);
      if (choice === 'none') await expect(field).toBeFocused();
      else await expect(field).not.toBeFocused();
    } finally {
      await gate.dispose();
    }
  }
});

test('editor continuity never carries an unsaved question into a different actual session principal', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'editor session owner boundary');
  await page.goto(conversationHref(seed.matter.id));
  const field = conversation(page).getByRole('textbox', { name: 'Question', exact: true });
  const privateQuestion = 'Owned first-principal unsaved text e\u0301 👩🏽‍⚖️.';
  await field.fill(privateQuestion);
  await placeEditorRange(field, 6, 21, 'backward');
  const peer = await control.createPeerSession(seed.matter.id);
  await page.context().addCookies([
    {
      name: 'legal_local_session',
      value: peer.token,
      url: new URL(page.url()).origin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  const gate = await responseGate(page, '/api/session', 'GET', { all: true });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const captured = await gate.captured();
    expect(parseContract('session', captured.body).principal.id).toBe(peer.principalId);
    await expect(field).toBeHidden();
    await gate.release();
    await expect(page.getByText('Synthetic browser peer solicitor', { exact: true })).toBeVisible();
    await expect(field).toHaveValue('');
    const current = await editorView(field);
    expect(current.start).toBe(0);
    expect(current.end).toBe(0);
    await expect(field).not.toBeFocused();
    expect(
      await page
        .locator('input,textarea')
        .evaluateAll(
          (elements, text) =>
            elements.some(
              (element) =>
                (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
                element.value.includes(text),
            ),
          privateQuestion,
        ),
    ).toBe(false);
  } finally {
    await gate.dispose();
  }
});

test('editor continuity does not replay a synthetically active composition selection or focus', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'editor composition guard');
  await page.goto(conversationHref(seed.matter.id));
  const field = conversation(page).getByRole('textbox', { name: 'Question', exact: true });
  const value = 'Owned native question e\u0301 👩🏽‍⚖️.';
  await field.fill(value);
  const before = await placeEditorRange(field, 6, 12, 'backward');
  // This exercises the composition guard only. It does not emulate an OS IME candidate session.
  await field.dispatchEvent('compositionstart', { data: 'あ' });
  await recheckEditor(page, seed.matter.id, field);
  await expect(field).toHaveValue(value);
  await expect(field).not.toBeFocused();
  const after = await editorView(field);
  expect({ start: after.start, end: after.end, direction: after.direction }).not.toEqual({
    start: before.start,
    end: before.end,
    direction: before.direction,
  });
  await field.focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText('確定');
  await expect(field).toHaveValue(value + '確定');
});
