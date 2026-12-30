import { test, expect } from './fixtures.js';
import { signIn } from './support/ui.js';
import {
  retrieval,
  seedRetrieval,
  previewRetrieval,
  startRetrieval,
  retrievalResult,
} from './support/matter-retrieval.js';
test('forwarded localhost retains the inspected retrieval plan, exact citations and source authorization under built CSP', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'forwarded');
  const plan = await previewRetrieval(page, seed.matter.id);
  const run = await startRetrieval(page, seed.matter.id);
  const response = await retrievalResult(page, seed.matter.id, run.id);
  expect(response.plan.planSha256).toBe(plan.planSha256);
  await retrieval(page).getByRole('button', { name: 'Show in source', exact: true }).click();
  await expect(retrieval(page).locator('mark')).toHaveJSProperty(
    'textContent',
    response.result.spans[0]!.quote,
  );
  expect(await control.matterAssistantRequestCount(run.id)).toBe(1);
});
