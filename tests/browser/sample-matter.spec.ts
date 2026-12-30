import { randomUUID } from 'node:crypto';
import { parseContract } from '@open-legal-workbench/contracts';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { contractResponse, get, post } from './support/api.js';
import { expectNoOverflow, signIn } from './support/ui.js';

async function emptyDirectory(page: Page) {
  // The controller shares a firm with other tests. Isolate its initial directory and reference,
  // keeping real creation, permissions, file ingestion, search and conflict handling.
  const reference = `QA-${randomUUID()}`;
  const directory = { reference, empty: true, creations: 0, uploads: 0 };
  await page.route('**/api/matters', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') {
      if (directory.empty) return route.fulfill({ json: { matters: [] } });
      return route.continue();
    }
    const input = parseContract('create-matter-input', request.postDataJSON() as unknown);
    expect(input.reference).toBe('OLW-SAMPLE-001');
    directory.creations++;
    directory.empty = false;
    return route.continue({ postData: JSON.stringify({ ...input, reference }) });
  });
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/documents')) directory.uploads++;
  });
  await signIn(page);
  return directory;
}

test('a local user can opt in to a searchable sample once without a model', async ({ page }) => {
  const directory = await emptyDirectory(page);
  const { reference } = directory;
  const add = page.getByRole('button', { name: 'Add sample matter', exact: true });
  await expect(add).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create a matter', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expectNoOverflow(page);
  expect(directory).toMatchObject({ creations: 0, uploads: 0 });

  const created = page.waitForResponse(
    (r) => r.url().endsWith('/api/matters') && r.request().method() === 'POST',
  );
  await add.click();
  const { matter } = await contractResponse('matter-response', await created, 201);
  await expect(page.getByRole('heading', { name: matter.title, exact: true })).toBeVisible();
  expect(directory).toMatchObject({ creations: 1, uploads: 2 });
  const search = () =>
    post(
      page,
      'source-search-response',
      `/matters/${matter.id}/source-search`,
      { query: 'notice' },
      200,
    );
  await expect.poll(async () => (await search()).coverage.ready, { timeout: 20_000 }).toBe(2);
  const hits = (await search()).items;
  expect(hits).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        filename: 'Services agreement.docx',
        quote: expect.stringContaining('30 days'),
      }),
      expect.objectContaining({
        filename: 'Amendment.txt',
        quote: expect.stringContaining('14 days'),
      }),
    ]),
  );

  await page.goto('/');
  await expect(
    page.getByRole('main').getByRole('link').filter({ hasText: reference }),
  ).toBeVisible();
  await expect(add).toHaveCount(0);
  // A stale tab must never add another pair of files to the existing matter.
  directory.empty = true;
  await page.reload();
  await add.click();
  await expect(page.getByRole('alert')).toContainText('Refresh');
  expect(directory).toMatchObject({ creations: 2, uploads: 2 });
  expect(
    (await get(page, 'matter-list', '/matters')).matters.filter((m) => m.reference === reference),
  ).toEqual([matter]);
});

test('an interrupted second upload leaves the saved sample available for inspection', async ({
  page,
}) => {
  const directory = await emptyDirectory(page);
  await page.route('**/api/matters/*/documents', (route) => {
    const input = parseContract('upload-document-input', route.request().postDataJSON() as unknown);
    return input.filename === 'Amendment.txt' ? route.abort() : route.continue();
  });
  const add = page.getByRole('button', { name: 'Add sample matter', exact: true });
  await add.click();
  await expect(page.getByRole('alert')).toContainText('The sample matter was saved');
  await expect(add).toHaveCount(0);
  await page.getByRole('link', { name: 'Refresh matters', exact: true }).click();
  await expect(
    page.getByRole('main').getByRole('link').filter({ hasText: directory.reference }),
  ).toBeVisible();
  await expect(add).toHaveCount(0);
  expect(directory).toMatchObject({ creations: 1, uploads: 2 });
});
