import type { Response } from '@playwright/test';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { currentReview, get, seedReview, unicodeQuote, unicodeText } from './support/api.js';
import {
  assessmentPath,
  captureAssessmentWidths,
  configureAssessment,
  createAssessmentCaseThroughUI,
  criterionText,
  openAssessments,
  promotionForm,
  publishedAssessment,
  startAssessment,
  waitForPublished,
} from './support/assessments.js';
import { reviews, signIn } from './support/ui.js';
import { responseGate } from './support/response-gate.js';

test('owned assessment criteria, exact evidence and edited human promotion survive reload through the UI', async ({
  page,
  control,
}, info) => {
  await signIn(page);
  const creationGate = await responseGate(page, '/api/matters', 'POST');
  let sourcesGate: Awaited<ReturnType<typeof responseGate>> | undefined;
  const setup = createAssessmentCaseThroughUI(page);
  // Retain the original failure if an assertion stops setup before the helper settles.
  void setup.catch(() => {
    // The awaited setup below reports failures during the normal journey.
  });
  let seed: Awaited<ReturnType<typeof createAssessmentCaseThroughUI>>;
  try {
    const created = await creationGate.captured();
    expect(created.status).toBe(201);
    const matter = parseContract('matter-response', created.body).matter;
    sourcesGate = await responseGate(page, `/api/matters/${matter.id}/documents`, 'GET', {
      all: true,
    });
    await creationGate.release();
    expect((await sourcesGate.captured()).status).toBe(200);
    await expect(page.getByRole('heading', { name: matter.title, exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Upload source', exact: true }).first(),
    ).toBeDisabled();
    expect(
      (await page.requests()).filter(
        (request) =>
          new URL(request.url()).pathname === `/api/matters/${matter.id}/documents` &&
          request.method() === 'POST',
      ),
    ).toHaveLength(0);
    await sourcesGate.release();
    seed = await setup;
  } finally {
    await sourcesGate?.dispose();
    await creationGate.dispose();
  }
  await reviews(page).getByRole('button', { name: 'AI assessments', exact: true }).click();
  // Reading sources alone grants no processor permission.
  const denied = (
    await get(page, 'assessment-workspace-response', `${assessmentPath(seed)}/assessment-workspace`)
  ).workspace;
  expect(denied.profiles).toHaveLength(1);
  expect(denied.profiles[0]?.processingAllowed).toBe(false);
  await control.approveReviewProcessing(seed.matter.id, seed.detail.review.id);
  await openAssessments(page, seed);
  await configureAssessment(page, seed, [
    criterionText,
    'Check whether the amendment changes the synthetic notice period.',
  ]);
  await expect(
    page.getByText('Owned loopback TLS fixture', { exact: false }).first(),
  ).toBeVisible();
  await captureAssessmentWidths(page, info, 'configured-assessment');
  const run = await startAssessment(page, seed);
  const result = await waitForPublished(page, seed, run.id);
  expect(result.assessments).toHaveLength(2);
  expect(result.assessments[1]?.outcome).toBe('unassessed');
  expect(result.assessments[1]?.suggestion).toBeNull();
  expect(result.assessments[1]?.spanIds).toEqual([]);
  expect(result.warnings).toHaveLength(2);
  expect(
    result.warnings.some((row) =>
      row.warnings.includes('TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'),
    ),
  ).toBe(true);
  expect(result.assessments[0]?.criterionText).toBe(criterionText);
  await expect(publishedAssessment(page)).toBeVisible();
  await expect(
    publishedAssessment(page).getByRole('heading', { name: criterionText, exact: true }),
  ).toBeVisible();
  await expect(
    publishedAssessment(page)
      .getByText('Synthetic response; no legal-quality claim.', { exact: true })
      .first(),
  ).toBeVisible();
  await expect(publishedAssessment(page).getByText('Unassessed', { exact: true })).toBeVisible();
  await expect(
    publishedAssessment(page).getByRole('button', { name: 'Review suggestion', exact: true }),
  ).toHaveCount(1);
  await publishedAssessment(page).getByText('1 source extraction warning', { exact: true }).click();
  await expect(
    publishedAssessment(page).getByText(
      'This view contains extracted text. Page layout and page coordinates are not preserved.',
      { exact: true },
    ),
  ).toBeVisible();
  const spanId = result.assessments[0]?.spanIds[0];
  if (!spanId) throw new Error('The exact synthetic assessment evidence is missing.');
  const { evidence } = await get(
    page,
    'evidence-response',
    `/matters/${seed.matter.id}/documents/${seed.documentId}/evidence/${spanId}`,
  );
  expect(evidence.quote).toBe(unicodeText);
  expect(evidence.startByte).toBe(0);
  expect(evidence.endByte).toBe(Buffer.byteLength(unicodeText));
  expect(evidence.quote).toContain(unicodeQuote);
  expect(evidence.documentVersionId).toBe(seed.documentId);
  await publishedAssessment(page)
    .getByRole('button', { name: 'Review suggestion', exact: true })
    .first()
    .click();
  const title = 'Owned lawyer-edited assessment finding';
  await promotionForm(page)
    .getByRole('textbox', { name: 'Finding title', exact: true })
    .fill(title);
  await promotionForm(page)
    .getByRole('textbox', { name: 'Your finding', exact: true })
    .fill('A human edited this annotation after inspecting the exact synthetic evidence.');
  await captureAssessmentWidths(page, info, 'published-assessment-promotion');
  const pending = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api${assessmentPath(seed)}/assessments/${result.id}/promotions` &&
      response.request().method() === 'POST',
  );
  await promotionForm(page).getByRole('button', { name: 'Record finding', exact: true }).click();
  const receipt = await contractResponse(pending);
  expect(receipt.review.review.revision).toBe(1);
  expect(receipt.review.findings).toHaveLength(1);
  expect(receipt.review.findings[0]?.title).toBe(title);
  expect(receipt.review.findings[0]?.spanIds).toEqual(result.assessments[0]?.spanIds);
  await expect(
    publishedAssessment(page).getByText('Recorded as a finding', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await openAssessments(page, seed);
  await expect(publishedAssessment(page)).toBeVisible();
  await expect(
    publishedAssessment(page).getByText('Recorded as a finding', { exact: true }),
  ).toBeVisible();
  const workspace = (
    await get(page, 'assessment-workspace-response', `${assessmentPath(seed)}/assessment-workspace`)
  ).workspace;
  expect(workspace.results.map((row) => row.id)).toContain(result.id);
  expect(workspace.promotions.filter((row) => row.resultId === result.id)).toEqual([
    receipt.provenance,
  ]);
  expect(await control.assessmentRequestCount(run.id)).toBe(1);
});

async function contractResponse(pending: Promise<Response>) {
  const response = await pending;
  expect(response.status()).toBe(201);
  return parseContract('assessment-promotion-response', await response.json());
}

test('persisted assessment progress and exact request survive reload, and cancellation prevents late publication', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'assessment cancellation');
  await control.approveReviewProcessing(seed.matter.id, seed.detail.review.id);
  await control.configureAssessmentResponse(seed.matter.id, seed.detail.review.id, { hold: true });
  await openAssessments(page, seed);
  await configureAssessment(page, seed);
  const run = await startAssessment(page, seed);
  await expect
    .poll(() => control.assessmentRequestCount(run.id), {
      message: 'The real worker must reach the held TLS response.',
    })
    .toBe(1);
  const dispatch = (
    await get(page, 'assessment-run-response', `${assessmentPath(seed)}/runs/${run.id}`)
  ).run;
  expect(dispatch.phase).toBe('dispatching');
  await page.reload();
  await openAssessments(page, seed);
  await expect(
    reviews(page).getByText('Sending to processor', { exact: true }).first(),
  ).toBeVisible();
  await expect(reviews(page).getByText(criterionText, { exact: true }).first()).toBeVisible();
  const request = (
    await get(
      page,
      'assessment-run-request-response',
      `${assessmentPath(seed)}/runs/${run.id}/request-summary`,
    )
  ).request;
  expect(request.criteria.map((row) => row.text)).toEqual([criterionText]);
  expect(request.inputs.find((row) => row.documentVersionId === seed.documentId)?.role).toBe(
    'contract',
  );
  const cancellation = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${assessmentPath(seed)}/runs/${run.id}/cancel` &&
      response.request().method() === 'POST',
  );
  await reviews(page).getByRole('button', { name: 'Cancel assessment', exact: true }).click();
  expect((await cancellation).status()).toBe(200);
  await control.releaseAssessmentResponse(run.id);
  await expect(reviews(page).getByText('Cancelled', { exact: true }).first()).toBeVisible();
  const stopped = (
    await get(page, 'assessment-run-response', `${assessmentPath(seed)}/runs/${run.id}`)
  ).run;
  expect(stopped.status).toBe('cancelled');
  expect(stopped.resultId).toBeUndefined();
  expect(
    (
      await get(
        page,
        'assessment-workspace-response',
        `${assessmentPath(seed)}/assessment-workspace`,
      )
    ).workspace.results,
  ).toEqual([]);
  expect((await currentReview(page, seed)).findings).toHaveLength(1);
  expect(await control.assessmentRequestCount(run.id)).toBe(1);
});

test('an actual invalid-evidence response fails safely and retry creates a new durable assessment', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'invalid model evidence');
  await control.approveReviewProcessing(seed.matter.id, seed.detail.review.id);
  await control.configureAssessmentResponse(seed.matter.id, seed.detail.review.id, {
    mode: 'foreign',
  });
  await openAssessments(page, seed);
  await configureAssessment(page, seed, [
    criterionText,
    'Check the synthetic amendment separately.',
  ]);
  const failed = await startAssessment(page, seed);
  await expect
    .poll(
      async () =>
        (await get(page, 'assessment-run-response', `${assessmentPath(seed)}/runs/${failed.id}`))
          .run.status,
    )
    .toBe('failed');
  expect(
    (await get(page, 'assessment-run-response', `${assessmentPath(seed)}/runs/${failed.id}`)).run
      .errorCode,
  ).toBe('INVALID_EVIDENCE');
  await expect(publishedAssessment(page)).toHaveCount(0);
  await expect(reviews(page).getByText('Failed', { exact: true }).first()).toBeVisible();
  expect(await control.assessmentRequestCount(failed.id)).toBe(1);
  // Explicit user action is a new run; no hidden repair generation occurs.
  await reviews(page).getByRole('button', { name: 'Start a new assessment', exact: true }).click();
  const repeat = page.getByRole('form', { name: 'New AI assessment', exact: true });
  await expect(repeat.getByRole('textbox', { name: 'Criterion 1', exact: true })).toHaveValue(
    criterionText,
  );
  await expect(repeat.getByRole('textbox', { name: 'Criterion 2', exact: true })).toHaveValue(
    'Check the synthetic amendment separately.',
  );
  await repeat.getByRole('button', { name: 'Add criterion', exact: true }).click();
  await repeat
    .getByRole('textbox', { name: 'Criterion 3', exact: true })
    .fill('Check the third owned synthetic criterion.');
  const retried = await startAssessment(page, seed);
  expect(retried.id).not.toBe(failed.id);
  const summary = (
    await get(
      page,
      'assessment-run-request-response',
      `${assessmentPath(seed)}/runs/${retried.id}/request-summary`,
    )
  ).request;
  expect(summary.criteria).toHaveLength(3);
  expect(new Set(summary.criteria.map((criterion) => criterion.id)).size).toBe(3);
  await waitForPublished(page, seed, retried.id);
  expect(await control.assessmentRequestCount(failed.id)).toBe(1);
  expect(await control.assessmentRequestCount(retried.id)).toBe(1);
});
