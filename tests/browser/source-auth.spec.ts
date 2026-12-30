import { test, expect } from './fixtures.js';
import { seedReview, textFilename, unicodeQuote } from './support/api.js';
import { responseGate } from './support/response-gate.js';
import {
  finding,
  locateQuote,
  openReview,
  openEvidence,
  reviews,
  section,
  showSource,
  signIn,
  sourceButton,
} from './support/ui.js';

test('source revalidation hides text, retains the exact Unicode draft on allow and evicts it on denial', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'source revalidation');
  await openReview(page, seed);
  const source = await showSource(page, textFilename);
  await locateQuote(page, unicodeQuote);
  const draft = page.getByRole('textbox', { name: 'Exact text from the source', exact: true });
  await expect(draft).toHaveValue(unicodeQuote);
  await section(page, 'Reviews');
  await expect(finding(page)).toBeVisible();
  const gate = await responseGate(
    page,
    `/api/matters/${seed.matter.id}/documents/${seed.documentId}`,
    'GET',
    { all: true },
  );
  try {
    await section(page, 'Sources');
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toBeHidden();
    await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toHaveCount(0);
    await gate.release();
    expect(gate.responses().every((response) => response.status === 200)).toBe(true);
    await expect(source).toBeVisible();
    await expect(draft).toHaveValue(unicodeQuote);
    await expect(
      page.getByRole('heading', { name: 'Selected passage', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toBeEnabled();
  } finally {
    await gate.dispose();
  }
  try {
    await section(page, 'Reviews');
    // Reviews also reads every input document. Finish that authorized re-entry before revocation.
    await expect(finding(page)).toBeVisible();
    await control.setSourceAccess(seed.matter.id, seed.documentId, false);
    // Correlate the new request, rather than a late response from a prior authorized read.
    const deniedRequest = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname ===
          `/api/matters/${seed.matter.id}/documents/${seed.documentId}` &&
        request.method() === 'GET',
    );
    await section(page, 'Sources');
    const deniedResponse = await (await deniedRequest).response();
    expect(deniedResponse?.status()).toBe(404);
    await expect(page.getByLabel(`Extracted text of ${textFilename}`, { exact: true })).toHaveCount(
      0,
    );
    await expect(
      page.getByLabel('Extracted text of Owned uncited input.txt', { exact: true }),
    ).toHaveCount(0);
    // An exact document URL remains unavailable after denial; only an explicit choice may retarget it.
    await expect.poll(() => new URL(page.url()).searchParams.get('document')).toBe(seed.documentId);
    await expect(
      page.getByRole('region', { name: 'Source reader', exact: true }).getByRole('alert'),
    ).toContainText('The requested resource is unavailable.');
    await expect(
      page.getByRole('textbox', { name: 'Exact text from the source', includeHidden: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: 'Selected passage', exact: true, includeHidden: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Save evidence', includeHidden: true }),
    ).toHaveCount(0);
    await expect
      .poll(() =>
        page.locator('.source-workspace').evaluate(
          (root, deniedText) => {
            const text = root.textContent ?? '';
            const values = Array.from(root.querySelectorAll('input,textarea')).map((element) =>
              element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
                ? element.value
                : '',
            );
            return deniedText.every(
              (needle) =>
                !text.includes(needle) && values.every((value) => !value.includes(needle)),
            );
          },
          [textFilename, unicodeQuote],
        ),
      )
      .toBe(true);
    await sourceButton(page, 'Owned uncited input.txt').click();
    await expect(
      page.getByLabel('Extracted text of Owned uncited input.txt', { exact: true }),
    ).toBeVisible();
    await expect
      .poll(() => new URL(page.url()).searchParams.get('document'))
      .toBe(seed.uncitedDocumentId);
    await openEvidence(page);
    await page.getByText('Locate a quotation', { exact: true }).click();
    await expect(
      page.getByRole('textbox', { name: 'Exact text from the source', exact: true }),
    ).toHaveValue('');
    await expect(
      page.getByRole('heading', { name: 'Selected passage', exact: true, includeHidden: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Save evidence', includeHidden: true }),
    ).toHaveCount(0);
  } finally {
    await control.setSourceAccess(seed.matter.id, seed.documentId, true);
  }
});

test('review revalidation hides cached titles and quotes while keeping its unsaved decision note', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'review revalidation');
  await openReview(page, seed);
  await finding(page)
    .getByRole('textbox', { name: /Decision note/u })
    .fill('Owned preserved decision-note draft.');
  await section(page, 'Sources');
  const gate = await responseGate(
    page,
    `/api/matters/${seed.matter.id}/reviews/${seed.detail.review.id}`,
    'GET',
    { all: true },
  );
  try {
    await section(page, 'Reviews');
    expect((await gate.captured()).status).toBe(200);
    await expect(
      reviews(page).getByRole('heading', { name: seed.detail.review.title, exact: true }),
    ).toHaveCount(0);
    await expect(finding(page)).toHaveCount(0);
    await gate.release();
    expect(gate.responses().every((response) => response.status === 200)).toBe(true);
    await expect(finding(page)).toBeVisible();
    await expect(finding(page).getByRole('textbox', { name: /Decision note/u })).toHaveValue(
      'Owned preserved decision-note draft.',
    );
  } finally {
    await gate.dispose();
  }
});

test('a failed sign out evicts both sections and a real retry revokes the persisted session', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'sign out recovery');
  await openReview(page, seed);
  await finding(page)
    .getByRole('textbox', { name: /Decision note/u })
    .fill('Owned private note before sign out.');
  await showSource(page, textFilename);
  await locateQuote(page, unicodeQuote);
  // This test intentionally induces a network failure, never a fabricated success.
  await page.route(
    '**/api/auth/logout',
    async (route) => {
      await route.abort('connectionreset');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry sign out', exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Open local workspace', exact: true }),
  ).toBeDisabled();
  await expect(page.locator('.reviews-area,.source-text')).toHaveCount(0);
  expect(
    await page
      .locator('input,textarea')
      .evaluateAll((elements) =>
        elements.some((element) =>
          element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
            ? element.value.includes('Owned private note') || element.value.includes('Café')
            : false,
        ),
      ),
  ).toBe(false);
  const stillActive = await page.request.get('/api/session');
  expect(stillActive.status()).toBe(200);
  await stillActive.dispose();
  const retry = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/auth/logout' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Retry sign out', exact: true }).click();
  expect((await retry).status()).toBe(200);
  await expect(
    page.getByRole('button', { name: 'Open local workspace', exact: true }),
  ).toBeEnabled();
  const revoked = await page.request.get('/api/session');
  expect(revoked.status()).toBe(401);
  await revoked.dispose();
});

test('authoritative session revocation followed by focus clears both cached sections and drafts', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'session revocation');
  await openReview(page, seed);
  await finding(page)
    .getByRole('textbox', { name: /Decision note/u })
    .fill('Owned revoked-session note.');
  await showSource(page, textFilename);
  await locateQuote(page, unicodeQuote);
  await control.revokeSessions();
  const expired = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/session' && response.status() === 401,
  );
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
  });
  await expired;
  await expect(
    page.getByRole('button', { name: 'Open local workspace', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.reviews-area,.source-text')).toHaveCount(0);
  await expect(
    page.getByRole('textbox', { name: 'Exact text from the source', includeHidden: true }),
  ).toHaveCount(0);
  expect(
    await page
      .locator('input,textarea')
      .evaluateAll((elements) =>
        elements.some((element) =>
          element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
            ? element.value.includes('Owned revoked-session note') || element.value.includes('Café')
            : false,
        ),
      ),
  ).toBe(false);
});
