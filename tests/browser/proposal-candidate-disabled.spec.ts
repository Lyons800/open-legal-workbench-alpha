import { test, expect } from './fixtures.js';
import {
  candidates,
  candidateWorkspace,
  openCandidate,
  seedCandidate,
} from './support/candidates.js';
import { signIn } from './support/ui.js';

test('the default installation explains unavailable candidate preparation without enqueueing work', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate execution disabled');
  await openCandidate(page, seed);
  expect((await candidateWorkspace(page, seed)).executionEnabled).toBe(false);
  await expect(candidates(page)).toContainText('not configured');
  await expect(
    candidates(page).getByRole('button', { name: 'Prepare candidate', exact: true }),
  ).toBeDisabled();
  expect((await candidateWorkspace(page, seed)).runs).toEqual([]);
});
