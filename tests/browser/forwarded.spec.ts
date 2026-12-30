import { sourceReaderInteractionCases } from './support/source-reader-interactions.js';
import { test, expect } from './fixtures.js';
import type { Page } from '@playwright/test';
import { createMatter, get, post, uploadText, seedReview } from './support/api.js';
import { expectNoOverflow, finding, openReview, reviews, signIn } from './support/ui.js';
import {
  completeScopedReview,
  fidelity,
  fidelityPath,
  fidelityWorkspace,
  openFidelity,
  seedFidelity,
} from './support/fidelity.js';
import { contractResponse, docxQuote } from './support/api.js';
import { readBrowserRuntime } from './support/control.js';
import { section } from './support/ui.js';
import { createTask, currentTask, taskHref } from './support/tasks.js';
import { currentTable, seedTable, tableHref } from './support/review-tables.js';

test('forwarded localhost saves an exact-source manual table answer under the built CSP', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'forwarded manual table');
  const response = await page.goto(tableHref(seed.detail));
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'");
  await page
    .locator(
      `button[data-row-id="${seed.documentId}"][data-criterion-id="${seed.detail.criteriaVersion.criteria[0]!.id}"]:visible`,
    )
    .click();
  const cell = page.getByRole('region', { name: 'Cell inspection', exact: true });
  await cell
    .getByRole('textbox', { name: 'Answer value', exact: true })
    .fill('Owned forwarded manual answer');
  await cell.locator(`input[data-span-id="${seed.span.id}"]`).check();
  await cell.getByRole('button', { name: 'Save answer', exact: true }).click();
  await expect.poll(async () => (await currentTable(page, seed.detail)).table.revision).toBe(1);
  await page.reload();
  await expect(
    page.getByRole('button', {
      name: /Owned table source.txt: Notice wording: Owned forwarded manual answer/u,
    }),
  ).toBeVisible();
});

const overview = (page: Page) => page.getByRole('region', { name: 'Matter overview', exact: true });

test('forwarded localhost resumes and completes exact personal tasks under the built CSP', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'forwarded personal work');
  const task = await createTask(page, seed.matter.id, {
    title: 'Owned forwarded review follow-up',
    reviewId: seed.detail.review.id,
    instructions: 'Owned forwarded task, with full review source restrictions.',
  });
  const response = await page.goto(taskHref(task));
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'");
  await expect(page.getByRole('heading', { name: task.title, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mark complete', exact: true }).click();
  await expect.poll(async () => (await currentTask(page, task)).status).toBe('done');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Reopen task', exact: true })).toBeVisible();
});

test('forwarded localhost uses real browser authentication, reviews and responsive create entry', async ({
  page,
  baseURL,
}) => {
  expect(new URL(baseURL ?? '').hostname).toBe('localhost');
  await signIn(page);
  const seed = await seedReview(page, 'forwarded preview');
  await openReview(page, seed);
  expect((await get(page, 'session', '/session')).mode).toBe('local-development');
  await expect(finding(page)).toBeVisible();
  await reviews(page).getByRole('button', { name: 'Create a review', exact: true }).click();
  await expect(
    reviews(page).getByRole('textbox', { name: 'Review name', exact: true }),
  ).toBeVisible();
  await expect(
    reviews(page).getByRole('checkbox', { name: /Owned Unicode source/u }),
  ).toBeVisible();
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(reviews(page).getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await expectNoOverflow(page);
  }
  await reviews(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(finding(page)).toBeVisible();
  await expect
    .poll(() => new URL(page.url()).searchParams.get('review'))
    .toBe(seed.detail.review.id);
  await expectNoOverflow(page);
});

test('forwarded localhost compares the real original DOCX and saves a bound fidelity observation', async ({
  page,
}) => {
  await signIn(page);
  const source = await seedFidelity(page, 'forwarded fidelity comparison');
  await openFidelity(page, source);
  await expect(
    page
      .frameLocator('iframe[title="Original DOCX preview"]')
      .getByText(docxQuote, { exact: true }),
  ).toBeVisible();
  await completeScopedReview(page);
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${fidelityPath(source)}/fidelity-reviews` &&
      response.request().method() === 'POST',
  );
  await fidelity(page).getByRole('button', { name: 'Save fidelity review', exact: true }).click();
  const { record } = await contractResponse('fidelity-review-response', await saved, 201);
  expect((await fidelityWorkspace(page, source)).records).toEqual([record]);
  expect(record.status).toBe('scope-reviewed-no-discrepancy');
  const exportedResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${fidelityPath(source)}/fidelity-export` &&
      response.request().method() === 'GET',
  );
  const downloadEvent = page.waitForEvent('download');
  await fidelity(page).getByRole('button', { name: 'Export review history', exact: true }).click();
  const exported = await contractResponse('fidelity-export', await exportedResponse, 200);
  const download = await downloadEvent;
  expect(await download.failure()).toBeNull();
  expect(download.suggestedFilename()).toBe(`web-fidelity-${source.documentId}.json`);
  expect(exported.records).toEqual([record]);
  expect(exported.semantics.admission).toBe('not-assessed');
});

test('forwarded localhost opens a real overview and exact review link under the built CSP', async ({
  page,
}) => {
  const origin = readBrowserRuntime().origins.forwarded;
  await page.goto(origin);
  await page.getByRole('button', { name: 'Open local workspace', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'All matters', exact: true })).toBeVisible();
  const seed = await seedReview(page, 'platform forwarded matter');
  const response = await page.goto(`${origin}/?matter=${seed.matter.id}&view=overview`);
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'");
  await expect(overview(page)).toBeVisible();
  await overview(page).getByRole('link', { name: seed.detail.review.title, exact: true }).click();
  await expect(finding(page)).toBeVisible();
  expect(new URL(page.url()).origin).toBe(origin);
  await section(page, 'Files');
  await expectNoOverflow(page);
});

test('forwarded localhost searches exact matter content and saves its source-bound passage', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'forwarded content search');
  const filename = 'Owned forwarded content.txt';
  const documentId = await uploadText(
    page,
    matter.id,
    filename,
    '\uFEFFNotice period Café 😀.\nRepeated notice.\nRepeated notice.',
  );
  await expect
    .poll(
      async () =>
        (
          await post(
            page,
            'source-search-response',
            `/matters/${matter.id}/source-search`,
            {
              query: 'notice period',
            },
            200,
          )
        ).coverage.ready,
    )
    .toBe(1);
  const response = await page.goto(`/?matter=${matter.id}&view=sources&document=${documentId}`);
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'");
  await page.getByRole('button', { name: 'Search file content', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Search file content', exact: true })
    .fill('notice period');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: `Open passage in ${filename}`, exact: true }).click();
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/matters/${matter.id}/documents/${documentId}/evidence` &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Save evidence', exact: true }).click();
  const { evidence } = await contractResponse('evidence-response', await saved, 201);
  const hit = (
    await post(
      page,
      'source-search-response',
      `/matters/${matter.id}/source-search`,
      {
        query: 'notice period',
      },
      200,
    )
  ).items[0]!;
  expect(evidence.quoteSha256).toBe(hit.quoteSha256);
  expect(evidence.extractionVersionId).toBe(hit.extractionVersionId);
  const reopened = await get(
    page,
    'evidence-response',
    `/matters/${matter.id}/documents/${documentId}/evidence/${evidence.id}`,
  );
  expect(reopened.evidence).toEqual(evidence);
  expect(new URL(page.url()).searchParams.has('query')).toBe(false);
  await expectNoOverflow(page);
});

sourceReaderInteractionCases();
