import type { Page } from '@playwright/test';
import type { BrowserControl } from './support/control.js';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import {
  concurrentDecision,
  currentReview,
  get,
  post,
  seedReview,
  unicodeQuote,
} from './support/api.js';
import {
  assessmentPath,
  configureAssessment,
  openAssessments,
  promotionForm,
  publishedAssessment,
  startAssessment,
  waitForPublished,
} from './support/assessments.js';
import { responseGate } from './support/response-gate.js';
import {
  draftFinding,
  expectReviewEvicted,
  finding,
  observeForbiddenReviewContent,
  openReview,
  reviews,
  section,
  signIn,
} from './support/ui.js';

test('processing approval revoked after preflight rejects dispatch and preserves readable review drafts', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'processing permission changed');
  await control.approveReviewProcessing(seed.matter.id, seed.detail.review.id);
  await openReview(page, seed);
  const title = 'Owned manual draft survives processing denial';
  await draftFinding(page, unicodeQuote, title);
  await reviews(page).getByRole('button', { name: 'AI assessments', exact: true }).click();
  const criteria = 'Check this exact synthetic clause without discarding manual work.';
  await configureAssessment(page, seed, [criteria]);
  const path = assessmentPath(seed);
  const preflight = (
    await get(page, 'assessment-workspace-response', `${path}/assessment-workspace`)
  ).workspace;
  expect(preflight.profiles[0]?.processingAllowed).toBe(true);

  // Revoke only disclosure permission through the actual operator repository, after the UI check.
  await control.revokeReviewProcessing(seed.matter.id, seed.detail.review.id);
  const rejected = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${path}/runs` &&
      response.request().method() === 'POST',
  );
  const form = page.getByRole('form', { name: 'New AI assessment', exact: true });
  await form.getByRole('button', { name: 'Start assessment', exact: true }).click();
  const failure = await rejected;
  expect(failure.status()).toBe(403);
  const error: unknown = await failure.json();
  expect(error).toMatchObject({ error: { code: 'PROCESSING_DENIED' } });
  await expect(form.getByRole('textbox', { name: 'Criterion 1', exact: true })).toHaveValue(
    criteria,
  );
  await expect(
    form.getByText('Processing approval is required for the complete source set.', { exact: true }),
  ).toBeVisible();
  await expect(form.getByRole('button', { name: 'Start assessment', exact: true })).toBeDisabled();
  await expect(
    reviews(page).getByRole('heading', { name: seed.detail.review.title, exact: true }),
  ).toBeVisible();
  expect((await get(page, 'assessment-run-list', `${path}/runs`)).runs).toEqual([]);
  const current = (await get(page, 'assessment-workspace-response', `${path}/assessment-workspace`))
    .workspace;
  expect(current.profiles[0]?.processingReason).toBe('approval-required');
  expect(current.results).toEqual([]);
  for (const id of [seed.documentId, seed.uncitedDocumentId])
    expect(
      (await get(page, 'document-response', `/matters/${seed.matter.id}/documents/${id}`)).document
        .documentVersion.id,
    ).toBe(id);

  await reviews(page).getByRole('button', { name: 'Findings', exact: true }).click();
  await expect(finding(page)).toBeVisible();
  await expect(
    reviews(page).getByRole('textbox', { name: 'Finding title', exact: true }),
  ).toHaveValue(title);
  await expect(
    reviews(page).getByRole('textbox', { name: 'Your finding', exact: true }),
  ).toHaveValue(`Owned draft: ${title}.`);
  await expect(reviews(page).getByRole('checkbox', { name: /Café/u })).toBeChecked();
  expect((await currentReview(page, seed)).findings).toHaveLength(1);
});

async function prepared(page: Page, control: BrowserControl, label: string) {
  const seed = await seedReview(page, label);
  await control.approveReviewProcessing(seed.matter.id, seed.detail.review.id);
  await openAssessments(page, seed);
  await configureAssessment(page, seed);
  const run = await startAssessment(page, seed);
  const result = await waitForPublished(page, seed, run.id);
  await expect(publishedAssessment(page)).toBeVisible();
  return { seed, run, result };
}

async function editSuggestion(page: Page, title: string) {
  await publishedAssessment(page)
    .getByRole('button', { name: 'Review suggestion', exact: true })
    .click();
  await promotionForm(page)
    .getByRole('textbox', { name: 'Finding title', exact: true })
    .fill(title);
  await promotionForm(page)
    .getByRole('textbox', { name: 'Your finding', exact: true })
    .fill(`Owned human annotation: ${title}.`);
}

test('a real promotion revision conflict preserves the edited annotation and canonical evidence', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed, run, result } = await prepared(page, control, 'promotion CAS');
  const title = 'Owned promotion draft survives conflict';
  await editSuggestion(page, title);
  const changed = await concurrentDecision(
    page,
    seed,
    'retained',
    'Owned concurrent partner decision.',
  );
  expect(changed.review.revision).toBe(2);
  const path = `/api${assessmentPath(seed)}/assessments/${result.id}/promotions`;
  const rejected = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === path && response.request().method() === 'POST',
  );
  await promotionForm(page).getByRole('button', { name: 'Record finding', exact: true }).click();
  expect((await rejected).status()).toBe(409);
  await expect(
    promotionForm(page).getByRole('textbox', { name: 'Finding title', exact: true }),
  ).toHaveValue(title);
  await expect(
    promotionForm(page).getByRole('textbox', { name: 'Your finding', exact: true }),
  ).toHaveValue(`Owned human annotation: ${title}.`);
  await expect(
    promotionForm(page).getByRole('button', { name: 'Record finding', exact: true }),
  ).toBeEnabled();
  expect((await currentReview(page, seed)).findings).toHaveLength(1);
  const accepted = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === path && response.request().method() === 'POST',
  );
  await promotionForm(page).getByRole('button', { name: 'Record finding', exact: true }).click();
  const receipt = parseContract('assessment-promotion-response', await (await accepted).json());
  expect(receipt.review.review.revision).toBe(3);
  expect(receipt.review.findings).toHaveLength(2);
  expect(receipt.review.findings.find((row) => row.title === title)?.spanIds).toEqual(
    result.assessments[0]?.spanIds,
  );
  expect(receipt.review.decisions).toEqual(changed.decisions);
  expect(await control.assessmentRequestCount(run.id)).toBe(1);
});

test('a committed promotion with a delayed acknowledgement settles once while the panel is hidden', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed, result } = await prepared(page, control, 'promotion lost acknowledgement');
  const title = 'Owned idempotent promotion';
  await editSuggestion(page, title);
  const path = `/api${assessmentPath(seed)}/assessments/${result.id}/promotions`;
  const gate = await responseGate(page, path, 'POST');
  try {
    const sent = page.waitForRequest(
      (request) => new URL(request.url()).pathname === path && request.method() === 'POST',
    );
    await promotionForm(page).getByRole('button', { name: 'Record finding', exact: true }).click();
    const input = parseContract('promote-assessment-input', (await sent).postDataJSON() as unknown);
    const capture = await gate.captured();
    expect(capture.status).toBe(201);
    const committed = parseContract('assessment-promotion-response', capture.body);
    // Retry the actual identical operation after its first DB commit but before its browser ACK.
    const retried = await post(
      page,
      'assessment-promotion-response',
      `${assessmentPath(seed)}/assessments/${result.id}/promotions`,
      input,
    );
    expect(retried).toEqual(committed);
    await section(page, 'Sources');
    await gate.release();
    await expect(
      page.getByRole('form', {
        name: 'Record assessment finding',
        exact: true,
        includeHidden: true,
      }),
    ).toHaveCount(0);
    await section(page, 'Reviews');
    await reviews(page).getByRole('button', { name: 'AI assessments', exact: true }).click();
    await expect(
      publishedAssessment(page).getByText('Recorded as a finding', { exact: true }),
    ).toBeVisible();
    const persisted = await currentReview(page, seed);
    expect(persisted.findings.filter((finding) => finding.title === title)).toHaveLength(1);
    expect(persisted.findings).toHaveLength(2);
    const workspace = (
      await get(
        page,
        'assessment-workspace-response',
        `${assessmentPath(seed)}/assessment-workspace`,
      )
    ).workspace;
    expect(workspace.promotions.filter((item) => item.resultId === result.id)).toEqual([
      committed.provenance,
    ]);
  } finally {
    await gate.dispose();
  }
});

test('uncited-source revocation evicts assessment, promotion draft and delayed committed response without transient disclosure', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed, result } = await prepared(page, control, 'assessment all-source restriction');
  const title = 'Owned confidential promotion draft';
  await editSuggestion(page, title);
  const path = `/api${assessmentPath(seed)}/assessments/${result.id}/promotions`;
  const gate = await responseGate(page, path, 'POST');
  try {
    await promotionForm(page).getByRole('button', { name: 'Record finding', exact: true }).click();
    expect((await gate.captured()).status).toBe(201);
    await section(page, 'Sources');
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
    await section(page, 'Reviews');
    const protectedText = [
      title,
      'Owned synthetic assessment for browser engineering verification.',
      'Owned synthetic suggestion',
      unicodeQuote,
    ];
    await expectReviewEvicted(page, protectedText);
    const observed = await observeForbiddenReviewContent(page, protectedText);
    await gate.release();
    expect(
      await observed(),
      'An old authorized response must never reinsert denied assessment content.',
    ).toBe(false);
    await expectReviewEvicted(page, protectedText);
    // The still-authorized original and its human span remain readable; machine selections inherit the result's complete lineage.
    const original = await page.request.get(
      `/api/matters/${seed.matter.id}/documents/${seed.documentId}`,
    );
    try {
      expect(original.status()).toBe(200);
    } finally {
      await original.dispose();
    }
    const generatedId = result.assessments[0]?.spanIds[0];
    if (!generatedId) throw new Error('Generated exact evidence is missing.');
    const denied = await page.request.get(
      `/api/matters/${seed.matter.id}/documents/${seed.documentId}/evidence/${generatedId}`,
    );
    try {
      expect(denied.status()).toBe(404);
    } finally {
      await denied.dispose();
    }
  } finally {
    await gate.dispose();
  }
});
