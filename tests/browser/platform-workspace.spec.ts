import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import {
  contractResponse,
  createMatter,
  get,
  seedReview,
  textFilename,
  unicodeQuote,
  uploadDocx,
  uploadText,
} from './support/api.js';
import { responseGate } from './support/response-gate.js';
import { captureWorkspaceWidths } from './support/workspace-captures.js';
import {
  draftFinding,
  expectNoOverflow,
  finding,
  reviews,
  signIn,
  sourceButton,
} from './support/ui.js';

const overview = (page: Page) => page.getByRole('region', { name: 'Matter overview', exact: true });
const matterSections = (page: Page) =>
  page.getByRole('navigation', { name: 'Matter sections', exact: true });
const homePath = (id: string) => `/api/matters/${id}/home`;

async function usePeerCookie(page: Page, token: string) {
  await page.context().addCookies([
    {
      name: 'legal_local_session',
      value: token,
      url: new URL(page.url()).origin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

async function expectNoPrivateFormValue(page: Page, needle: string) {
  expect(await page.locator('body').textContent()).not.toContain(needle);
  expect(
    await page
      .locator('input,textarea')
      .evaluateAll(
        (elements, protectedText) =>
          elements.some(
            (element) =>
              (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
              element.value.includes(protectedText),
          ),
        needle,
      ),
  ).toBe(false);
}

async function location(
  page: Page,
  expected: { matter?: string; view?: string; document?: string; review?: string },
) {
  await expect
    .poll(() => {
      const query = new URL(page.url()).searchParams;
      return Object.fromEntries(
        ['matter', 'view', 'document', 'review']
          .filter((key) => query.has(key))
          .map((key) => [key, query.get(key)]),
      );
    })
    .toEqual(expected);
}

async function showOverview(page: Page) {
  await matterSections(page).getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(overview(page)).toBeVisible();
}

/** Watch all DOM, including hidden Activity trees, for an obsolete snapshot reappearing. */
async function forbidTransientText(page: Page, needle: string) {
  await page.evaluate((protectedText) => {
    const state = { disclosed: false };
    const observer = new MutationObserver((records) => {
      state.disclosed ||= (document.body.textContent ?? '').includes(protectedText);
      for (const record of records)
        for (const node of record.addedNodes)
          state.disclosed ||= (node.textContent ?? '').includes(protectedText);
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    Object.assign(window, { platformSnapshotWatch: { observer, state } });
  }, needle);
  return () =>
    page.evaluate(() => {
      const watch = (
        window as Window & {
          platformSnapshotWatch?: {
            observer: MutationObserver;
            state: { disclosed: boolean };
          };
        }
      ).platformSnapshotWatch;
      if (!watch) throw new Error('Owned snapshot observer is missing.');
      watch.observer.disconnect();
      return watch.state.disclosed;
    });
}

test('the matter directory and overview resume real files and reviews at exact routes', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform directory and resume');
  const docxName = 'Owned platform agreement.docx';
  const docxId = await uploadDocx(page, seed.matter.id, docxName);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'All matters', exact: true })).toBeVisible();
  await location(page, {});
  const search = page
    .getByRole('region', { name: 'All matters', exact: true })
    .getByRole('textbox', { name: 'Filter matters', exact: true });
  await search.fill(seed.matter.reference);
  const matterLink = page
    .getByRole('main')
    .getByRole('link')
    .filter({ hasText: seed.matter.title });
  await expect(matterLink).toHaveCount(1);
  await expect(matterLink).toHaveAttribute('href', `/?matter=${seed.matter.id}&view=overview`);
  if (
    surface === 'built' &&
    process.env.LEGAL_BROWSER_PLATFORM_CAPTURE === '1' &&
    !process.env.CI
  ) {
    const directory = resolve(import.meta.dirname, '../../.artifacts/platform-workspace');
    await mkdir(directory, { recursive: true });
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(matterLink).toBeVisible();
      await expectNoOverflow(page);
      await page.screenshot({ path: resolve(directory, `${width}-all-matters.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await search.fill('No owned matter matches this literal phrase');
  await expect(matterLink).toHaveCount(0);
  await captureWorkspaceWidths(page, surface, 'matters-filtered-empty');
  await search.fill(seed.matter.reference);
  await matterLink.click();
  await location(page, { matter: seed.matter.id, view: 'overview' });
  await expect(overview(page)).toBeVisible();
  const sourceLink = overview(page).getByRole('link', { name: docxName, exact: true });
  const reviewLink = overview(page).getByRole('link', {
    name: seed.detail.review.title,
    exact: true,
  });
  await expect(sourceLink).toHaveAttribute(
    'href',
    `/?matter=${seed.matter.id}&view=sources&document=${docxId}`,
  );
  await expect(reviewLink).toHaveAttribute(
    'href',
    `/?matter=${seed.matter.id}&view=reviews&review=${seed.detail.review.id}`,
  );
  const opened = page.context().waitForEvent('page');
  await sourceLink.click({ modifiers: ['Control'] });
  const separate = await opened;
  try {
    await expect(
      separate.getByLabel(`Extracted text of ${docxName}`, { exact: true }),
    ).toBeVisible();
    await location(page, { matter: seed.matter.id, view: 'overview' });
    await location(separate, { matter: seed.matter.id, view: 'sources', document: docxId });
  } finally {
    await separate.close();
  }
  if (
    surface === 'built' &&
    process.env.LEGAL_BROWSER_PLATFORM_CAPTURE === '1' &&
    !process.env.CI
  ) {
    const directory = resolve(import.meta.dirname, '../../.artifacts/platform-workspace');
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(sourceLink).toBeVisible();
      await expect(reviewLink).toBeVisible();
      await expectNoOverflow(page);
      await page.screenshot({ path: resolve(directory, `${width}-overview.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await sourceLink.click();
  await location(page, { matter: seed.matter.id, view: 'sources', document: docxId });
  await expect(page.getByLabel(`Extracted text of ${docxName}`, { exact: true })).toBeVisible();
  await captureWorkspaceWidths(page, surface, 'files-populated');
  await page.reload();
  await expect(page.getByLabel(`Extracted text of ${docxName}`, { exact: true })).toBeVisible();
  await showOverview(page);
  await reviewLink.click();
  await location(page, {
    matter: seed.matter.id,
    view: 'reviews',
    review: seed.detail.review.id,
  });
  await expect(finding(page)).toBeVisible();
  await page.reload();
  await expect(finding(page)).toBeVisible();
  await captureWorkspaceWidths(page, surface, 'reviews-populated');
});

test('browser history restores sections and exact objects while hidden review drafts survive', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform history');
  await page.goto(`/?matter=${seed.matter.id}&view=overview`);
  await overview(page).getByRole('link', { name: seed.detail.review.title, exact: true }).click();
  await expect(finding(page)).toBeVisible();
  await draftFinding(page, unicodeQuote, 'Owned platform continuation draft');
  await showOverview(page);
  await expect(reviews(page)).toBeHidden();
  await page.goBack();
  await location(page, {
    matter: seed.matter.id,
    view: 'reviews',
    review: seed.detail.review.id,
  });
  await expect(
    reviews(page).getByRole('textbox', { name: 'Finding title', exact: true }),
  ).toHaveValue('Owned platform continuation draft');
  await page.goForward();
  await expect(overview(page)).toBeVisible();
  await page.goto(`/?matter=${seed.matter.id}`);
  await expect(page.getByRole('region', { name: 'Matter sources', exact: true })).toBeVisible();
  await expect(overview(page)).toBeHidden();
  await page.goto(`/?matter=${seed.matter.id}&view=reviews`);
  await expect(reviews(page)).toBeVisible();
});

test('refresh reauthorizes overview files and removes a review whose full input is no longer readable', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform source restriction');
  await page.goto(`/?matter=${seed.matter.id}&view=overview`);
  await expect(overview(page).getByRole('link', { name: textFilename, exact: true })).toBeVisible();
  await expect(
    overview(page).getByRole('link', { name: seed.detail.review.title, exact: true }),
  ).toBeVisible();
  const gate = await responseGate(page, homePath(seed.matter.id), 'GET');
  try {
    await control.setSourceAccess(seed.matter.id, seed.documentId, false);
    const refreshedResponse = page.waitForResponse(
      (response) => new URL(response.url()).pathname === homePath(seed.matter.id),
    );
    await overview(page).getByRole('button', { name: 'Refresh overview', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    // A pending authoritative read must hide the old snapshot, including hidden DOM.
    expect(await overview(page).textContent()).not.toContain(textFilename);
    expect(await overview(page).textContent()).not.toContain(seed.detail.review.title);
    await gate.release();
    const refreshed = await contractResponse('matter-home', await refreshedResponse, 200);
    expect(refreshed.files.total).toBe(1);
    expect(refreshed.reviews.total).toBe(0);
    expect(refreshed.ingestions.total).toBe(1);
    expect(refreshed.files.items.map((item) => item.id)).toEqual([seed.uncitedDocumentId]);
    expect(refreshed.reviews.items).toEqual([]);
    expect(refreshed.ingestions.items.map((item) => item.documentId)).toEqual([
      seed.uncitedDocumentId,
    ]);
    await expect(overview(page).getByRole('link', { name: textFilename, exact: true })).toHaveCount(
      0,
    );
    await expect(
      overview(page).getByRole('link', { name: seed.detail.review.title, exact: true }),
    ).toHaveCount(0);
    await expect(
      overview(page).getByRole('link', { name: 'Owned uncited input.txt', exact: true }),
    ).toBeVisible();
  } finally {
    await gate.dispose();
    await control.setSourceAccess(seed.matter.id, seed.documentId, true);
  }
});

test('an older successful home snapshot cannot repopulate a different selected matter', async ({
  page,
}) => {
  await signIn(page);
  const older = await createMatter(page, 'platform stale original');
  const olderFilename = 'Owned obsolete home snapshot.txt';
  await uploadText(page, older.id, olderFilename, 'Owned obsolete home source.');
  const newer = await createMatter(page, 'platform current selection');
  const newerFilename = 'Owned current home snapshot.txt';
  await uploadText(page, newer.id, newerFilename, 'Owned current home source.');
  await page.goto(`/?matter=${older.id}&view=sources`);
  const gate = await responseGate(page, homePath(older.id), 'GET');
  try {
    await matterSections(page).getByRole('link', { name: 'Overview', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await page
      .getByRole('navigation', { name: 'Matters', exact: true })
      .getByRole('link')
      .filter({ has: page.getByText(newer.reference, { exact: true }) })
      .click();
    await expect(
      overview(page).getByRole('link', { name: newerFilename, exact: true }),
    ).toBeVisible();
    const observed = await forbidTransientText(page, olderFilename);
    await gate.release();
    await expect(
      overview(page).getByRole('link', { name: olderFilename, exact: true }),
    ).toHaveCount(0);
    await expect(
      overview(page).getByRole('link', { name: newerFilename, exact: true }),
    ).toBeVisible();
    expect(await observed()).toBe(false);
  } finally {
    await gate.dispose();
  }
});

test('a home transport failure stays local and recovers from the real persisted snapshot', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform failed home read');
  await page.goto(`/?matter=${seed.matter.id}&view=sources`);
  // Activity visibility can supersede an already-started home read. Fail every
  // concurrent delivery so an obsolete request cannot consume the fault alone.
  const gate = await responseGate(page, homePath(seed.matter.id), 'GET', { all: true });
  try {
    await matterSections(page).getByRole('link', { name: 'Overview', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await gate.abortDelivery();
    await expect(overview(page).getByRole('alert')).toBeVisible();
    await expect(
      matterSections(page).getByRole('link', { name: 'Files', exact: true }),
    ).toBeVisible();
  } finally {
    await gate.dispose();
  }
  await overview(page).getByRole('button', { name: 'Refresh overview', exact: true }).click();
  await expect(
    overview(page).getByRole('link', { name: seed.detail.review.title, exact: true }),
  ).toBeVisible();
});

test('focus after session revocation evicts matter names and cached home content', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform revoked home');
  const filename = 'Owned home content after revoked session.txt';
  await uploadText(page, seed.matter.id, filename, 'Owned revoked home fixture.');
  await page.goto(`/?matter=${seed.matter.id}&view=overview`);
  await expect(overview(page).getByRole('link', { name: filename, exact: true })).toBeVisible();
  await control.revokeSessions();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByRole('button', { name: 'Open local workspace', exact: true }),
  ).toBeVisible();
  await expect(overview(page)).toHaveCount(0);
  for (const needle of [filename, seed.matter.title, seed.detail.review.title])
    expect(await page.locator('body').textContent()).not.toContain(needle);
});

test('a changed authenticated subject cannot inherit an unsaved finding even with identical source access', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform peer identity boundary');
  await page.goto(`/?matter=${seed.matter.id}&view=reviews&review=${seed.detail.review.id}`);
  await expect(finding(page)).toBeVisible();
  const privateTitle = 'Owned unsaved finding belongs only to its original subject';
  await draftFinding(page, unicodeQuote, privateTitle);
  const peer = await control.createPeerSession(seed.matter.id);
  await usePeerCookie(page, peer.token);
  const switched = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/session' && response.status() === 200,
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect((await contractResponse('session', await switched, 200)).principal.id).toBe(
    peer.principalId,
  );
  await expect(page.getByText('Synthetic browser peer solicitor', { exact: true })).toBeVisible();
  await expect(finding(page)).toBeVisible();
  const persisted = await get(
    page,
    'review-response',
    `/matters/${seed.matter.id}/reviews/${seed.detail.review.id}`,
  );
  expect(persisted.review.findings).toHaveLength(1);
  expect(persisted.review.review.inputDocuments).toHaveLength(2);
  await expectNoPrivateFormValue(page, privateTitle);
});

test('a delayed source-list read cannot restore an obsolete exact document target after browser Back', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform delayed document target');
  const currentName = 'Owned uncited input.txt';
  await page.goto(`/?matter=${seed.matter.id}&view=sources&document=${seed.uncitedDocumentId}`);
  await expect(page.getByLabel(`Extracted text of ${currentName}`, { exact: true })).toBeVisible();
  const gate = await responseGate(page, `/api/matters/${seed.matter.id}/documents`, 'GET');
  try {
    await control.setSourceAccess(seed.matter.id, seed.documentId, false);
    // The already rendered source row is stale; its authoritative re-read excludes this input.
    await sourceButton(page, textFilename).click();
    await location(page, {
      matter: seed.matter.id,
      view: 'sources',
      document: seed.documentId,
    });
    expect((await gate.captured()).status).toBe(200);
    await page.goBack();
    await location(page, {
      matter: seed.matter.id,
      view: 'sources',
      document: seed.uncitedDocumentId,
    });
    await expect(
      page.getByLabel(`Extracted text of ${currentName}`, { exact: true }),
    ).toBeVisible();
    const observed = await forbidTransientText(page, unicodeQuote);
    await gate.release();
    await expect(
      page.getByLabel(`Extracted text of ${currentName}`, { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel(`Extracted text of ${textFilename}`, { exact: true })).toHaveCount(
      0,
    );
    expect(await observed()).toBe(false);
  } finally {
    await gate.dispose();
    await control.setSourceAccess(seed.matter.id, seed.documentId, true);
  }
});

test('an unsaved review form clears its saved-case target and an exact case link opens that case', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform saved case and new form');
  await page.goto(`/?matter=${seed.matter.id}&view=reviews&review=${seed.detail.review.id}`);
  await expect(finding(page)).toBeVisible();
  await reviews(page).getByRole('button', { name: 'Create a review', exact: true }).click();
  await reviews(page)
    .getByRole('textbox', { name: 'Review name', exact: true })
    .fill('Owned unsaved new review');
  await location(page, { matter: seed.matter.id, view: 'reviews' });
  await showOverview(page);
  await overview(page).getByRole('link', { name: seed.detail.review.title, exact: true }).click();
  await location(page, {
    matter: seed.matter.id,
    view: 'reviews',
    review: seed.detail.review.id,
  });
  await expect(finding(page)).toBeVisible();
  await expect(
    reviews(page).getByRole('textbox', { name: 'Review name', exact: true, includeHidden: true }),
  ).toHaveCount(0);
});

test('an open matter form is hidden and disabled during session recheck and cannot follow a changed subject', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform private matter form');
  await page.goto(`/?matter=${seed.matter.id}&view=overview`);
  await expect(overview(page)).toBeVisible();
  await page.getByRole('button', { name: 'Create matter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a matter', exact: true });
  const privateName = 'Owned private matter draft from the original account';
  const privateReference = 'OWNED-PRIVATE-MATTER-FORM';
  await dialog.getByRole('textbox', { name: 'Matter name', exact: true }).fill(privateName);
  await dialog.getByRole('textbox', { name: 'Reference', exact: true }).fill(privateReference);
  const peer = await control.createPeerSession(seed.matter.id);
  await usePeerCookie(page, peer.token);
  const gate = await responseGate(page, '/api/session', 'GET');
  try {
    const switched = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/session',
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(dialog).toBeHidden();
    const hiddenDialog = page.getByRole('dialog', {
      name: 'Create a matter',
      exact: true,
      includeHidden: true,
    });
    await expect(
      hiddenDialog.getByRole('button', { name: 'Create matter', exact: true, includeHidden: true }),
    ).toBeDisabled();
    await expect(
      hiddenDialog.getByRole('textbox', { name: 'Matter name', exact: true, includeHidden: true }),
    ).toBeDisabled();
    await gate.release();
    expect((await contractResponse('session', await switched, 200)).principal.id).toBe(
      peer.principalId,
    );
    await expect(page.getByText('Synthetic browser peer solicitor', { exact: true })).toBeVisible();
    await expectNoPrivateFormValue(page, privateName);
    await expectNoPrivateFormValue(page, privateReference);
    await page.getByRole('button', { name: 'Create matter', exact: true }).click();
    await expect(dialog.getByRole('textbox', { name: 'Matter name', exact: true })).toHaveValue('');
    await expect(dialog.getByRole('textbox', { name: 'Reference', exact: true })).toHaveValue('');
  } finally {
    await gate.dispose();
  }
});

test('rechecking the same identity temporarily closes a matter dialog and preserves its unsubmitted fields', async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Create matter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a matter', exact: true });
  await dialog
    .getByRole('textbox', { name: 'Matter name', exact: true })
    .fill('Owned continuing matter draft');
  await dialog
    .getByRole('textbox', { name: 'Reference', exact: true })
    .fill('OWNED-CONTINUING-DRAFT');
  const gate = await responseGate(page, '/api/session', 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(dialog).toBeHidden();
    await gate.release();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Matter name', exact: true })).toHaveValue(
      'Owned continuing matter draft',
    );
    await expect(dialog.getByRole('textbox', { name: 'Reference', exact: true })).toHaveValue(
      'OWNED-CONTINUING-DRAFT',
    );
    await expect(dialog.getByRole('button', { name: 'Create matter', exact: true })).toBeEnabled();
  } finally {
    await gate.dispose();
  }
});

test('a committed old-account matter response delivered after identity recheck cannot navigate or restore its form', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'platform late matter creation');
  await page.goto(`/?matter=${seed.matter.id}&view=overview`);
  await expect(overview(page)).toBeVisible();
  const peer = await control.createPeerSession(seed.matter.id);
  await page.getByRole('button', { name: 'Create matter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a matter', exact: true });
  const privateName = 'Owned matter committed by the previous subject';
  await dialog.getByRole('textbox', { name: 'Matter name', exact: true }).fill(privateName);
  await dialog
    .getByRole('textbox', { name: 'Reference', exact: true })
    .fill(`LATE-${seed.matter.id}`);
  const gate = await responseGate(page, '/api/matters', 'POST');
  try {
    await dialog.getByRole('button', { name: 'Create matter', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(201);
    const created = parseContract('matter-response', captured.body).matter;
    expect(created.title).toBe(privateName);
    await usePeerCookie(page, peer.token);
    const switched = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/session',
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await contractResponse('session', await switched, 200)).principal.id).toBe(
      peer.principalId,
    );
    await expect(page.getByText('Synthetic browser peer solicitor', { exact: true })).toBeVisible();
    await expectNoPrivateFormValue(page, privateName);
    const observed = await forbidTransientText(page, privateName);
    await gate.release();
    await location(page, { matter: seed.matter.id, view: 'overview' });
    await expect(overview(page)).toBeVisible();
    await expect(dialog).toBeHidden();
    await expectNoPrivateFormValue(page, privateName);
    expect(
      (await get(page, 'matter-list', '/matters')).matters.some((item) => item.id === created.id),
    ).toBe(false);
    expect(await observed()).toBe(false);
  } finally {
    await gate.dispose();
  }
});
