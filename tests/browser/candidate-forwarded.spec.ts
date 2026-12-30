import { test, expect } from './fixtures.js';
import {
  candidateInspection,
  candidates,
  openCandidate,
  seedCandidate,
  startCandidate,
  waitForCandidate,
} from './support/candidates.js';
import { expectNoOverflow, signIn } from './support/ui.js';
import {
  comparison,
  draftObservation,
  observationHistory,
  prepareComparison,
  saveObservation,
} from './support/candidate-comparisons.js';

test('forwarded localhost prepares and inspects a durable private candidate under the built CSP', async ({
  page,
  baseURL,
  control,
}) => {
  expect(new URL(baseURL ?? '').hostname).toBe('localhost');
  await signIn(page);
  const seed = await seedCandidate(page, 'forwarded candidate');
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  const inspection = await waitForCandidate(page, seed, run.id);
  await candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }).click();
  await expect(candidateInspection(page)).toContainText('Unapproved');
  expect(inspection.runId).toBe(run.id);
  expect(await control.candidateRequestCount(run.id)).toBe(1);
  await page.setViewportSize({ width: 390, height: 1000 });
  await expectNoOverflow(page);
});

test('forwarded localhost compares independent candidate text and saves a version-bound human observation under CSP', async ({
  page,
  baseURL,
  control,
}) => {
  expect(new URL(baseURL ?? '').hostname).toBe('localhost');
  await signIn(page);
  const { seed, run, workspace } = await prepareComparison(page, 'forwarded candidate comparison');
  await draftObservation(
    page,
    'matches-proposal',
    'Owned forwarded-origin text comparison observation.',
  );
  const record = await saveObservation(page, seed, run.id);
  expect(record.createdBy).toBe(control.principalId);
  expect(record.binding).toEqual(workspace.comparison.binding);
  await expect(observationHistory(page)).toContainText(record.notes);
  await expect(comparison(page)).toContainText('private and unapproved');
  await page.setViewportSize({ width: 390, height: 1000 });
  await expectNoOverflow(page);
});
