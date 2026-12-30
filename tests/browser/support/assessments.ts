import { randomUUID } from 'node:crypto';
import type { Page, TestInfo } from '@playwright/test';
import { expect } from '@playwright/test';
import type {
  AssessmentResult,
  AssessmentRunStatus,
  Matter,
  ReviewDetail,
} from '@open-legal-workbench/contracts';
import {
  contractResponse,
  docxFilename,
  get,
  ownedDocx,
  textFilename,
  unicodeText,
  waitForDocument,
} from './api.js';
import { BROWSER_PROCESSOR_ID } from './control.js';
import {
  createReviewForm,
  escapeRegex,
  expectNoOverflow,
  reviews,
  section,
  sourceButton,
} from './ui.js';

export interface AssessmentCase {
  matter: Matter;
  detail: ReviewDetail;
  documentId: string;
  uncitedDocumentId: string;
}
export const criterionText = 'Check the exact notice wording in these synthetic inputs.';
export const assessmentPath = (seed: AssessmentCase) =>
  `/v2/matters/${seed.matter.id}/reviews/${seed.detail.review.id}`;
export const publishedAssessment = (page: Page) =>
  page.getByRole('region', { name: 'Published assessment', exact: true });
export const promotionForm = (page: Page) =>
  page.getByRole('form', { name: 'Record assessment finding', exact: true });

/** Primary journey setup uses the actual creation, upload, extraction and review UI. */
export async function createAssessmentCaseThroughUI(page: Page): Promise<AssessmentCase> {
  await page.getByRole('button', { name: 'Create matter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a matter', exact: true });
  await dialog
    .getByRole('textbox', { name: 'Matter name', exact: true })
    .fill(`Synthetic assessment ${randomUUID()}`);
  await dialog
    .getByRole('textbox', { name: 'Reference', exact: true })
    .fill(`ASSESS-${randomUUID()}`);
  await dialog.getByRole('combobox', { name: 'Jurisdiction', exact: true }).selectOption('ireland');
  const creation = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/matters' && response.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Create matter', exact: true }).click();
  const { matter } = await contractResponse('matter-response', await creation, 201);
  await expect(page.getByRole('heading', { name: matter.title, exact: true })).toBeVisible();
  const upload = async (filename: string, mimeType: string, buffer: Buffer) => {
    // File-input automation bypasses the disabled button; wait for the real workspace readiness.
    await expect(
      page.getByRole('button', { name: 'Upload source', exact: true }).first(),
    ).toBeEnabled();
    const pending = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/matters/${matter.id}/documents` &&
        response.request().method() === 'POST',
    );
    await page
      .getByLabel('Upload a DOCX or plain text source', { exact: true })
      .setInputFiles({ name: filename, mimeType, buffer });
    const { job } = await contractResponse('ingestion-response', await pending, 202);
    const id = await waitForDocument(page, matter.id, job.id);
    await expect(sourceButton(page, filename)).toBeVisible();
    return id;
  };
  const documentId = await upload(textFilename, 'text/plain', Buffer.from(unicodeText));
  const uncitedDocumentId = await upload(
    docxFilename,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ownedDocx(),
  );
  await section(page, 'Reviews');
  await reviews(page).getByRole('button', { name: 'Create a review', exact: true }).click();
  await reviews(page)
    .getByRole('textbox', { name: 'Review name', exact: true })
    .fill('Owned assisted two-source review');
  await reviews(page)
    .getByRole('textbox', { name: /Review instructions/u })
    .fill('Inspect both exact synthetic source versions.');
  for (const name of [textFilename, docxFilename])
    await reviews(page)
      .getByRole('checkbox', { name: new RegExp(escapeRegex(name), 'u') })
      .check();
  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/matters/${matter.id}/reviews` &&
      response.request().method() === 'POST',
  );
  await createReviewForm(page).getByRole('button', { name: 'Create review', exact: true }).click();
  const detail = (await contractResponse('review-response', await created, 201)).review;
  await expect(
    reviews(page).getByRole('heading', { name: detail.review.title, exact: true }),
  ).toBeVisible();
  return { matter, detail, documentId, uncitedDocumentId };
}

export async function openAssessments(page: Page, seed: AssessmentCase): Promise<void> {
  await page.goto(`/?matter=${seed.matter.id}&view=reviews`);
  await reviews(page)
    .getByRole('button', { name: new RegExp(escapeRegex(seed.detail.review.title), 'u') })
    .click();
  await expect(
    reviews(page).getByRole('heading', { name: seed.detail.review.title, exact: true }),
  ).toBeVisible();
  await reviews(page).getByRole('button', { name: 'AI assessments', exact: true }).click();
}

export async function configureAssessment(
  page: Page,
  seed: AssessmentCase,
  criteria: readonly string[] = [criterionText],
): Promise<void> {
  await reviews(page).getByRole('button', { name: 'New assessment', exact: true }).click();
  const form = page.getByRole('form', { name: 'New AI assessment', exact: true });
  await expect(form).toBeVisible();
  await form
    .getByRole('combobox', { name: 'Processor', exact: true })
    .selectOption(BROWSER_PROCESSOR_ID);
  await form
    .getByRole('combobox', { name: 'Contract source', exact: true })
    .selectOption(seed.documentId);
  for (let index = 0; index < criteria.length; index++) {
    if (index) await form.getByRole('button', { name: 'Add criterion', exact: true }).click();
    await form
      .getByRole('textbox', { name: `Criterion ${index + 1}`, exact: true })
      .fill(criteria[index]!);
  }
  await expect(form.getByRole('button', { name: 'Start assessment', exact: true })).toBeEnabled();
}

export async function startAssessment(
  page: Page,
  seed: AssessmentCase,
): Promise<AssessmentRunStatus> {
  const pending = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${assessmentPath(seed)}/runs` &&
      response.request().method() === 'POST',
  );
  await page
    .getByRole('form', { name: 'New AI assessment', exact: true })
    .getByRole('button', { name: 'Start assessment', exact: true })
    .click();
  return (await contractResponse('assessment-run-response', await pending, 202)).run;
}

export async function waitForPublished(
  page: Page,
  seed: AssessmentCase,
  runId: string,
): Promise<AssessmentResult> {
  let resultId: string | undefined;
  await expect
    .poll(
      async () => {
        const { run } = await get(
          page,
          'assessment-run-response',
          `${assessmentPath(seed)}/runs/${runId}`,
        );
        expect(
          ['failed', 'cancelled'],
          'The real assessment worker must publish its owned response.',
        ).not.toContain(run.status);
        resultId = run.resultId;
        return run.status;
      },
      { timeout: 20000, message: 'The separate real assessment worker must publish.' },
    )
    .toBe('completed');
  if (!resultId) throw new Error('Published assessment has no immutable result.');
  return (
    await get(page, 'assessment-result-response', `${assessmentPath(seed)}/assessments/${resultId}`)
  ).result;
}

export async function captureAssessmentWidths(
  page: Page,
  info: TestInfo,
  label: string,
): Promise<void> {
  for (const [name, width] of [
    ['desktop', 1440],
    ['tablet', 768],
    ['mobile', 390],
  ] as const) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoOverflow(page);
    const action =
      label === 'configured-assessment'
        ? page
            .getByRole('form', { name: 'New AI assessment', exact: true })
            .getByRole('button', { name: 'Start assessment', exact: true })
        : promotionForm(page).getByRole('button', { name: 'Record finding', exact: true });
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeEnabled();
    await expect(action).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`${label}-${name}.png`), fullPage: true });
    // The responsive layout moves scrolling from .review-main to .reviews-layout.
    // Reset the heading's actual scroll ancestors, including programmatically scrolled clips.
    const heading = page.locator('.review-content-heading').getByRole('heading', { level: 2 });
    await heading.scrollIntoViewIfNeeded();
    await heading.evaluate((element) => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement)
        ancestor.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    });
    await expect
      .poll(() =>
        heading.evaluate((element) => {
          for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement)
            if (ancestor.scrollTop !== 0 || ancestor.scrollLeft !== 0) return false;
          return window.scrollX === 0 && window.scrollY === 0;
        }),
      )
      .toBe(true);
    await expect(heading).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`${label}-top-${name}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}
