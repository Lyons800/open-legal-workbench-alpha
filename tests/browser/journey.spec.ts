import { randomUUID } from 'node:crypto';
import { test, expect } from './fixtures.js';
import { captureWorkspaceWidths, workspaceCaptureEnabled } from './support/workspace-captures.js';
import {
  assertSpan,
  contractResponse,
  docxFilename,
  docxQuote,
  get,
  ownedDocx,
  textFilename,
  unicodeQuote,
  unicodeText,
  waitForDocument,
} from './support/api.js';
import {
  createReviewForm,
  draftFinding,
  finding,
  locateQuote,
  reviews,
  section,
  signIn,
  showSource,
} from './support/ui.js';

test('owned TXT and DOCX reach an evidence-backed two-source review entirely through the UI', async ({
  page,
  surface,
}) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Create matter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a matter', exact: true });
  const title = `Synthetic UI journey ${randomUUID()}`;
  await dialog.getByRole('textbox', { name: 'Matter name', exact: true }).fill(title);
  await dialog.getByRole('textbox', { name: 'Reference', exact: true }).fill(`UI-${randomUUID()}`);
  await dialog.getByRole('combobox', { name: 'Jurisdiction', exact: true }).selectOption('ireland');
  const matterResponse = page.waitForResponse(
    (response) => response.url().endsWith('/api/matters') && response.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Create matter', exact: true }).click();
  const { matter } = await contractResponse('matter-response', await matterResponse, 201);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  if (workspaceCaptureEnabled(surface)) {
    await expect(page.getByRole('region', { name: 'Matter sources', exact: true })).toBeVisible();
    await captureWorkspaceWidths(page, surface, 'files-empty');
    await section(page, 'Overview');
    await expect(page.getByRole('region', { name: 'Matter overview', exact: true })).toBeVisible();
    await captureWorkspaceWidths(page, surface, 'overview-empty');
    await section(page, 'Reviews');
    await expect(reviews(page)).toBeVisible();
    await captureWorkspaceWidths(page, surface, 'reviews-empty');
    await section(page, 'Files');
  }

  const upload = async (filename: string, mimeType: string, buffer: Buffer) => {
    const response = page.waitForResponse(
      (item) =>
        new URL(item.url()).pathname === `/api/matters/${matter.id}/documents` &&
        item.request().method() === 'POST',
    );
    await page
      .getByLabel('Upload a DOCX or plain text source', { exact: true })
      .setInputFiles({ name: filename, mimeType, buffer });
    const { job } = await contractResponse('ingestion-response', await response, 202);
    const documentId = await waitForDocument(page, matter.id, job.id);
    await expect(
      page
        .getByRole('region', { name: 'Matter sources' })
        .getByRole('button', { name: new RegExp(filename.replaceAll('.', '\\.')) }),
    ).toBeVisible();
    return documentId;
  };
  const textId = await upload(textFilename, 'text/plain', Buffer.from(unicodeText));
  const docxId = await upload(
    docxFilename,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ownedDocx(),
  );

  const keep = async (documentId: string, filename: string, quote: string) => {
    await showSource(page, filename);
    if (filename === textFilename) {
      await locateQuote(page, unicodeQuote);
      await page
        .getByRole('textbox', { name: 'Exact text from the source', exact: true })
        .fill('Repeated clause.');
      await page.getByRole('button', { name: 'Locate passage', exact: true }).click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'appears more than once' }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toHaveCount(0);
    }
    await locateQuote(page, quote);
    const response = page.waitForResponse(
      (item) =>
        new URL(item.url()).pathname ===
          `/api/matters/${matter.id}/documents/${documentId}/evidence` &&
        item.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save evidence', exact: true }).click();
    const { evidence } = await contractResponse('evidence-response', await response, 201);
    const { document } = await get(
      page,
      'document-response',
      `/matters/${matter.id}/documents/${documentId}`,
    );
    assertSpan(evidence, document.extractionVersion.normalizedText, quote);
    expect(evidence.documentVersionId).toBe(document.documentVersion.id);
    expect(evidence.extractionVersionId).toBe(document.extractionVersion.id);
    return evidence;
  };
  const textSpan = await keep(textId, textFilename, unicodeQuote);
  const docxSpan = await keep(docxId, docxFilename, docxQuote);
  await section(page, 'Reviews');
  await reviews(page).getByRole('button', { name: 'Create a review', exact: true }).click();
  await reviews(page)
    .getByRole('textbox', { name: 'Review name', exact: true })
    .fill('Owned two-source review');
  await reviews(page)
    .getByRole('textbox', { name: /Review instructions/u })
    .fill('Check only these owned synthetic sources.');
  await reviews(page)
    .getByRole('checkbox', { name: new RegExp(textFilename.replaceAll('.', '\\.')) })
    .check();
  await reviews(page)
    .getByRole('checkbox', { name: new RegExp(docxFilename.replaceAll('.', '\\.')) })
    .check();
  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/matters/${matter.id}/reviews` &&
      response.request().method() === 'POST',
  );
  await createReviewForm(page).getByRole('button', { name: 'Create review', exact: true }).click();
  const initial = (await contractResponse('review-response', await created, 201)).review;
  expect(initial.review.inputDocuments).toHaveLength(2);
  await expect(
    reviews(page).getByRole('heading', { name: initial.review.title, exact: true }),
  ).toBeVisible();
  await draftFinding(page, unicodeQuote, 'Notice wording');
  await reviews(page)
    .getByRole('checkbox', { name: new RegExp(docxQuote.replaceAll('.', '\\.')) })
    .check();
  await reviews(page).getByRole('button', { name: 'Save finding', exact: true }).click();
  const card = finding(page);
  await expect(card.getByText(unicodeQuote, { exact: true })).toBeVisible();
  await expect(card.getByText(docxQuote, { exact: true })).toBeVisible();
  await card.getByRole('textbox', { name: /Decision note/u }).fill('Owned retained decision.');
  await card.getByRole('button', { name: 'Retain finding', exact: true }).click();
  await expect(card.getByText('Retained', { exact: true }).first()).toBeVisible();
  await card.getByRole('textbox', { name: /Decision note/u }).fill('Owned dismissed decision.');
  await card.getByRole('button', { name: 'Dismiss finding', exact: true }).click();
  await expect(card.getByRole('button', { name: 'Dismiss finding', exact: true })).toBeDisabled();
  await card.getByRole('button', { name: 'Mark unreviewed', exact: true }).click();
  await expect(card.getByText('Unreviewed', { exact: true })).toBeVisible();
  await page.reload();
  await reviews(page)
    .getByRole('button', { name: /Owned two-source review/u })
    .click();
  await expect(finding(page).getByText(unicodeQuote, { exact: true })).toBeVisible();
  const persisted = (
    await get(page, 'review-response', `/matters/${matter.id}/reviews/${initial.review.id}`)
  ).review;
  expect(persisted.review.revision).toBe(4);
  expect(persisted.findings).toHaveLength(1);
  expect(persisted.findings[0]?.spanIds).toEqual([textSpan.id, docxSpan.id]);
  expect(persisted.decisions.map((item) => item.disposition)).toEqual([
    'retained',
    'dismissed',
    'unreviewed',
  ]);
  expect(persisted.decisions.map((item) => item.reviewRevision)).toEqual([2, 3, 4]);
});
