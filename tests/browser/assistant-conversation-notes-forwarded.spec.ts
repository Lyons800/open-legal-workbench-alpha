import { test, expect } from './fixtures.js';
import { contractResponse } from './support/api.js';
import { signIn, expectNoOverflow } from './support/ui.js';
import { assistant } from './support/matter-assistant.js';
import { seedRetrieval } from './support/matter-retrieval.js';
import {
  conversation,
  conversationHref,
  conversationPath,
  previewConversation,
  startConversation,
  conversationResult,
} from './support/matter-conversations.js';
test('forwarded localhost saves an edited conversation note and inspects its inherited exact citation under built CSP', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'conversation note forwarded');
  await page.goto(conversationHref(seed.matter.id));
  const plan = await previewConversation(page, seed.matter.id),
    first = await startConversation(page, seed.matter.id, plan.conversation.id);
  const result = await conversationResult(
    page,
    seed.matter.id,
    plan.conversation.id,
    first.turn.id,
  );
  await conversation(page).getByRole('button', { name: 'Save as note', exact: true }).click();
  await conversation(page)
    .getByRole('textbox', { name: 'Note body', exact: true })
    .fill('Owned human note saved through forwarded localhost.');
  const waiting = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname ===
        `/api${conversationPath(seed.matter.id, plan.conversation.id)}/turns/${first.turn.id}/notes`,
  );
  await conversation(page).getByRole('button', { name: 'Save note', exact: true }).click();
  const saved = await contractResponse('matter-note-mutation-v3', await waiting, 201);
  expect(saved.note.versions[0]!.sources).toHaveLength(6);
  await expect(
    assistant(page).getByText('Owned human note saved through forwarded localhost.', {
      exact: true,
    }),
  ).toBeVisible();
  await assistant(page).getByText('Original answer and citations', { exact: true }).click();
  await assistant(page).getByRole('button', { name: 'Show in source', exact: true }).click();
  await expect(assistant(page).locator('mark')).toHaveJSProperty(
    'textContent',
    result.result.spans[0]!.quote,
  );
  await expectNoOverflow(page);
  expect(await control.matterAssistantRequestCount(first.run.id)).toBe(1);
});
