import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import {
  concurrentDecision,
  currentReview,
  get,
  reviewPath,
  seedReview,
  unicodeQuote,
} from './support/api.js';
import { responseGate } from './support/response-gate.js';
import {
  createReviewForm,
  draftFinding,
  expectReviewEvicted,
  finding,
  observeForbiddenReviewContent,
  openReview,
  reviews,
  section,
  signIn,
} from './support/ui.js';

test('a selected review remains usable while the Files collection refuses a mixed matter', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'legacy selected review scope');
  await openReview(page, seed);
  await page.route(`**/api/matters/${seed.matter.id}/documents`, (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({
      status: 409,
      json: {
        error: { code: 'SOURCE_PROFILE_UNSUPPORTED', message: 'Owned mixed collection refusal.' },
      },
    });
  });
  await reviews(page).getByRole('button', { name: 'Create a review', exact: true }).click();
  const form = createReviewForm(page);
  await expect(form.getByText('Choose one to eight DOCX or TXT documents.')).toBeVisible();
  await form
    .getByRole('textbox', { name: 'Review name', exact: true })
    .fill('Owned selected-format review');
  await form.getByRole('checkbox', { name: /Owned Unicode source/u }).check();
  const response = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/matters/${seed.matter.id}/reviews` &&
      response.request().method() === 'POST',
  );
  await form.getByRole('button', { name: 'Create review', exact: true }).click();
  const created = await response;
  expect(created.status()).toBe(201);
  const review = parseContract('review-response', await created.json()).review.review;
  expect(review.inputDocuments.map((source) => source.documentVersionId)).toEqual([
    seed.documentId,
  ]);
});

test('a real concurrent 409 preserves the finding draft and selected exact passage', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'revision conflict');
  await openReview(page, seed);
  const title = 'Owned draft survives a conflict';
  await draftFinding(page, unicodeQuote, title);
  const concurrent = await concurrentDecision(page, seed, 'retained', 'Owned concurrent decision.');
  expect(concurrent.review.revision).toBe(2);
  const conflict = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${reviewPath(seed)}/findings` &&
      response.request().method() === 'POST',
  );
  await reviews(page).getByRole('button', { name: 'Save finding', exact: true }).click();
  const rejected = await conflict;
  expect(rejected.status()).toBe(409);
  const failure: unknown = await rejected.json();
  expect(failure).toEqual({
    error: {
      code: 'REVISION_CONFLICT',
      message: 'This review changed. Refresh it before recording your decision.',
    },
  });
  await expect(
    reviews(page).getByRole('status').filter({ hasText: 'draft has been kept' }),
  ).toBeVisible();
  await expect(
    reviews(page).getByRole('button', { name: 'Save finding', exact: true }),
  ).toBeEnabled();
  await expect(
    reviews(page).getByRole('textbox', { name: 'Finding title', exact: true }),
  ).toHaveValue(title);
  await expect(
    reviews(page).getByRole('textbox', { name: 'Your finding', exact: true }),
  ).toHaveValue(`Owned draft: ${title}.`);
  await expect(reviews(page).getByRole('checkbox', { name: /Café/u })).toBeChecked();
  expect((await currentReview(page, seed)).findings).toHaveLength(1);
  await reviews(page).getByRole('button', { name: 'Save finding', exact: true }).click();
  await expect(finding(page, title)).toBeVisible();
  const result = await currentReview(page, seed);
  expect(result.review.revision).toBe(3);
  expect(result.findings).toHaveLength(2);
  expect(result.findings.filter((item) => item.title === title)).toHaveLength(1);
  expect(result.findings.find((item) => item.title === title)?.spanIds).toEqual([seed.span.id]);
  expect(result.decisions).toEqual(concurrent.decisions);
});

test('a committed finding response settles while Reviews is hidden and produces one finding', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'hidden completion');
  await openReview(page, seed);
  const title = 'Owned hidden completion';
  await draftFinding(page, unicodeQuote, title);
  const gate = await responseGate(page, `/api${reviewPath(seed)}/findings`, 'POST');
  try {
    await reviews(page).getByRole('button', { name: 'Save finding', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(201);
    const committed = parseContract('review-response', captured.body).review;
    expect(committed.review.revision).toBe(2);
    expect(
      (await currentReview(page, seed)).findings.filter((item) => item.title === title),
    ).toHaveLength(1);
    await section(page, 'Sources');
    await gate.release();
    // Inspect hidden DOM before returning: completion must actually settle while hidden.
    await expect(
      page.getByRole('textbox', { name: 'Finding title', exact: true, includeHidden: true }),
    ).toHaveCount(0);
    await section(page, 'Reviews');
    await expect(finding(page, title)).toBeVisible();
    await expect(
      reviews(page).getByRole('button', { name: 'Add finding', exact: true }),
    ).toBeEnabled();
    const persisted = await currentReview(page, seed);
    expect(persisted.review.revision).toBe(2);
    expect(persisted.findings).toHaveLength(2);
    expect(persisted.findings.filter((item) => item.title === title)).toHaveLength(1);
  } finally {
    await gate.dispose();
  }
});

test('an older successful POST cannot transiently replace a newer real read', async ({ page }) => {
  await signIn(page);
  const seed = await seedReview(page, 'stale response');
  await openReview(page, seed);
  const item = seed.detail.findings[0];
  if (!item) throw new Error('Owned finding is missing.');
  const gate = await responseGate(
    page,
    `/api${reviewPath(seed)}/findings/${item.id}/decisions`,
    'POST',
  );
  try {
    await finding(page)
      .getByRole('textbox', { name: /Decision note/u })
      .fill('Older owned POST decision.');
    await finding(page).getByRole('button', { name: 'Retain finding', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(201);
    expect(parseContract('review-response', captured.body).review.review.revision).toBe(2);
    await section(page, 'Sources');
    const newer = await concurrentDecision(
      page,
      seed,
      'dismissed',
      'Newer owned authoritative decision.',
    );
    expect(newer.review.revision).toBe(3);
    await section(page, 'Reviews');
    await expect(
      finding(page).getByRole('button', { name: 'Dismiss finding', exact: true }),
    ).toBeDisabled();
    await expect(
      finding(page).getByText('Newer owned authoritative decision.', { exact: true }),
    ).toHaveCount(1);
    await reviews(page).evaluate((root) => {
      const state = { regressed: false };
      const observer = new MutationObserver(() => {
        state.regressed ||= !(root.textContent ?? '').includes(
          'Newer owned authoritative decision.',
        );
      });
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
      Object.assign(window, { staleReviewWatch: { observer, state } });
    });
    await gate.release();
    await expect(reviews(page).getByRole('article')).toHaveAttribute('aria-busy', 'false');
    await expect(
      finding(page).getByRole('button', { name: 'Dismiss finding', exact: true }),
    ).toBeDisabled();
    expect(
      await page.evaluate(() => {
        const watch = (
          window as Window & {
            staleReviewWatch?: { observer: MutationObserver; state: { regressed: boolean } };
          }
        ).staleReviewWatch;
        if (!watch) throw new Error('Stale response observer is missing.');
        watch.observer.disconnect();
        return watch.state.regressed;
      }),
      'No transient older decision snapshot may replace the newer history.',
    ).toBe(false);
    expect(await currentReview(page, seed)).toEqual(newer);
  } finally {
    await gate.dispose();
  }
});

test('an uncited input revocation evicts hidden review DOM and an older POST cannot restore it', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'uncited lineage denial');
  await openReview(page, seed);
  await draftFinding(page, unicodeQuote, 'Owned unsaved restricted draft');
  const item = seed.detail.findings[0];
  if (!item) throw new Error('Owned finding is missing.');
  const gate = await responseGate(
    page,
    `/api${reviewPath(seed)}/findings/${item.id}/decisions`,
    'POST',
  );
  try {
    await finding(page)
      .getByRole('textbox', { name: /Decision note/u })
      .fill('Owned unsaved restricted note');
    await finding(page).getByRole('button', { name: 'Retain finding', exact: true }).click();
    expect((await gate.captured()).status).toBe(201);
    expect((await currentReview(page, seed)).review.revision).toBe(2);
    await section(page, 'Sources');
    // The finding cites only source one; source two still restricts the complete review.
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
    await section(page, 'Reviews');
    const protectedText = [
      seed.detail.review.title,
      'Notice wording',
      unicodeQuote,
      'Owned unsaved restricted draft',
      'Owned unsaved restricted note',
    ];
    await expectReviewEvicted(page, protectedText);
    const finish = await observeForbiddenReviewContent(page, protectedText);
    const received = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api${reviewPath(seed)}/findings/${item.id}/decisions` &&
        response.request().method() === 'POST',
    );
    await gate.release();
    const delivered = await received;
    expect(delivered.status()).toBe(201);
    await delivered.finished();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        }),
    );
    // A browser read after release provides a deterministic event boundary; no timed sleep.
    await expect
      .poll(async () => {
        const response = await page.request.get(`/api${reviewPath(seed)}`);
        try {
          return response.status();
        } finally {
          await response.dispose();
        }
      })
      .toBe(404);
    await expectReviewEvicted(page, protectedText);
    expect(await finish(), 'The old success must never reinsert denied text or draft values.').toBe(
      false,
    );
    const cited = await get(
      page,
      'document-response',
      `/matters/${seed.matter.id}/documents/${seed.documentId}`,
    );
    expect(cited.document.id).toBe(seed.documentId);
  } finally {
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, true);
    await gate.dispose();
  }
});

test('a delayed successful create reauthorizes instead of inserting a newly denied review', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'create freshness');
  await openReview(page, seed);
  await reviews(page).getByRole('button', { name: 'Create a review', exact: true }).click();
  const title = 'Owned delayed creation';
  await reviews(page).getByRole('textbox', { name: 'Review name', exact: true }).fill(title);
  await reviews(page)
    .getByRole('checkbox', { name: /Owned uncited input/u })
    .check();
  const gate = await responseGate(page, `/api/matters/${seed.matter.id}/reviews`, 'POST');
  try {
    await createReviewForm(page)
      .getByRole('button', { name: 'Create review', exact: true })
      .click();
    const captured = await gate.captured();
    expect(captured.status).toBe(201);
    const created = parseContract('review-response', captured.body).review;
    expect(
      (
        await get(
          page,
          'review-response',
          `/matters/${seed.matter.id}/reviews/${created.review.id}`,
        )
      ).review,
    ).toEqual(created);
    await section(page, 'Sources');
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
    const sourceRead = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/matters/${seed.matter.id}/review-source-options` &&
        response.request().method() === 'GET',
    );
    await section(page, 'Reviews');
    // Wait for the real source-list revalidation to finish before releasing old success.
    expect((await sourceRead).status()).toBe(200);
    await expect(
      reviews(page).getByRole('checkbox', { name: /Owned Unicode source/u }),
    ).toBeVisible();
    await expect(reviews(page).getByRole('checkbox', { name: /Owned uncited input/u })).toHaveCount(
      0,
    );
    const denial = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/matters/${seed.matter.id}/reviews/${created.review.id}` &&
        response.request().method() === 'GET',
    );
    await gate.release();
    expect((await denial).status()).toBe(404);
    await expect(
      reviews(page).getByRole('textbox', { name: 'Review name', exact: true }),
    ).toHaveValue('');
    await expect(
      createReviewForm(page).getByRole('button', { name: 'Create review', exact: true }),
    ).toBeDisabled();
    await expect(reviews(page).getByRole('button', { name: new RegExp(title, 'u') })).toHaveCount(
      0,
    );
    await expect(reviews(page).getByRole('heading', { name: title, exact: true })).toHaveCount(0);
  } finally {
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, true);
    await gate.dispose();
  }
});
