import { test, expect } from './fixtures.js';
import { signIn } from './support/ui.js';
import { editorView, placeEditorRange, recheckEditor } from './support/editor-continuity.js';
import { seedRetrieval } from './support/matter-retrieval.js';
import {
  conversation,
  conversationHref,
  previewConversation,
  startConversation,
  conversationResult,
} from './support/matter-conversations.js';
test('forwarded localhost preserves exact multi-turn evidence and source inspection under built CSP', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation forwarded');
  await page.goto(conversationHref(seed.matter.id));
  const plan = await previewConversation(page, seed.matter.id);
  const first = await startConversation(page, seed.matter.id, plan.conversation.id);
  const result = await conversationResult(
    page,
    seed.matter.id,
    plan.conversation.id,
    first.turn.id,
  );
  const followup = await previewConversation(page, seed.matter.id, 'And why?');
  expect(followup.plan.history[0]!.result?.contentSha256).toBe(result.result.contentSha256);
  const second = await startConversation(page, seed.matter.id, plan.conversation.id, false);
  await conversationResult(page, seed.matter.id, plan.conversation.id, second.turn.id);
  await conversation(page)
    .getByRole('article', { name: 'Turn 2', exact: true })
    .getByRole('button', { name: 'Show in source', exact: true })
    .click();
  await expect(conversation(page).locator('mark')).toHaveJSProperty(
    'textContent',
    result.result.spans[0]!.quote,
  );
  expect(await control.matterAssistantRequestCount(first.run.id)).toBe(1);
  expect(await control.matterAssistantRequestCount(second.run.id)).toBe(1);
});

test('editor continuity preserves a backward Unicode question selection through forwarded same-owner authorization', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'forwarded editor continuity');
  await page.goto(conversationHref(seed.matter.id));
  const field = conversation(page).getByRole('textbox', { name: 'Question', exact: true });
  const value = 'Owned forwarded e\u0301 👩🏽‍⚖️ question';
  await field.fill(value);
  const start = value.indexOf('e\u0301');
  const before = await placeEditorRange(field, start, value.indexOf(' question'), 'backward');
  await recheckEditor(page, seed.matter.id, field);
  await expect(field).toBeFocused();
  expect(await editorView(field)).toEqual(before);
});
