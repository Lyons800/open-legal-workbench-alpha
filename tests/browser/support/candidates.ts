import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { CandidateStatus } from '@open-legal-workbench/contracts';
import { expect } from '@playwright/test';
import {
  contractResponse,
  createMatter,
  docxQuote,
  get,
  ownedUnsupportedPreviewDocx,
  post,
  reviewPath,
  saveSpan,
  uploadDocx,
  uploadText,
  waitForDocument,
  type SeededReview,
} from './api.js';
import { openReview, reviews } from './ui.js';

export const candidateReplacement = 'The notice period is 60 days.';
export const candidates = (page: Page) =>
  page.getByRole('region', { name: 'Candidate preparation', exact: true });
export const candidateInspection = (page: Page) =>
  page.getByRole('region', { name: 'Candidate inspection', exact: true });
export const candidatePath = (seed: SeededReview) => `${reviewPath(seed)}/candidate-preparations`;

/** Real ingestion and immutable proposal setup; the optional worker fixture is explicitly synthetic. */
export async function seedCandidate(page: Page, label: string, unsupportedTarget = false) {
  const matter = await createMatter(page, label);
  let documentId: string;
  if (unsupportedTarget) {
    const { job } = await post(
      page,
      'ingestion-response',
      `/matters/${matter.id}/documents`,
      {
        filename: 'Owned alternate DOCX main part.docx',
        mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        contentBase64: ownedUnsupportedPreviewDocx('alternate-main').toString('base64'),
      },
      202,
    );
    documentId = await waitForDocument(page, matter.id, job.id);
  } else documentId = await uploadDocx(page, matter.id);
  const uncitedDocumentId = await uploadText(
    page,
    matter.id,
    'Owned uncited candidate input.txt',
    'SYNTHETIC UNCITED CANDIDATE INPUT\nThis source remains part of the review lineage.\n',
  );
  const span = await saveSpan(page, matter.id, documentId, docxQuote);
  const { review: created } = await post(page, 'review-response', `/matters/${matter.id}/reviews`, {
    title: `Synthetic ${label} review`,
    documentIds: [documentId, uncitedDocumentId],
  });
  const { review: detail } = await post(
    page,
    'review-response',
    `/matters/${matter.id}/reviews/${created.review.id}/findings`,
    {
      title: 'Notice wording',
      details: 'Owned synthetic finding for durable candidate browser behavior.',
      spanIds: [span.id],
      expectedRevision: created.review.revision,
    },
  );
  return saveCandidateProposal(page, { matter, documentId, uncitedDocumentId, span, detail });
}

export async function saveCandidateProposal(page: Page, seed: SeededReview) {
  const { workspace } = await post(
    page,
    'edit-proposal-mutation-response',
    `${reviewPath(seed)}/edit-proposals`,
    {
      operationId: randomUUID(),
      expectedRevision: seed.detail.review.revision,
      findingId: seed.detail.findings[0]!.id,
      spanId: seed.span.id,
      replacementText: candidateReplacement,
      rationale: 'Owned candidate preparation regression; no document fidelity claim.',
    },
  );
  seed.detail.review = workspace.review;
  return { ...seed, proposal: workspace.proposals[0]!, version: workspace.versions[0]! };
}

export async function openCandidate(page: Page, seed: SeededReview) {
  await openReview(page, seed);
  await showCandidate(page);
}

export async function showCandidate(page: Page) {
  await reviews(page).getByRole('button', { name: 'Edit proposals', exact: true }).click();
  await page
    .getByRole('region', { name: 'Edit proposals', exact: true })
    .getByRole('button', { name: 'Proposal for Notice wording', exact: true })
    .click();
  await expect(candidates(page)).toBeVisible();
}

export async function startCandidate(page: Page, seed: SeededReview): Promise<CandidateStatus> {
  const response = page.waitForResponse(
    (item) =>
      new URL(item.url()).pathname === `/api${candidatePath(seed)}` &&
      item.request().method() === 'POST',
  );
  await candidates(page).getByRole('button', { name: 'Prepare candidate', exact: true }).click();
  return (await contractResponse('candidate-run-response', await response, 202)).run;
}

export async function candidateWorkspace(page: Page, seed: SeededReview) {
  return (await get(page, 'candidate-workspace-response', `${candidatePath(seed)}/workspace`))
    .workspace;
}

export async function waitForCandidate(page: Page, seed: SeededReview, runId: string) {
  await expect
    .poll(async () => {
      const { run } = await get(page, 'candidate-run-response', `${candidatePath(seed)}/${runId}`);
      expect(['failed', 'cancelled']).not.toContain(run.status);
      return run.phase;
    })
    .toBe('committed');
  return (
    await get(page, 'candidate-inspection-response', `${candidatePath(seed)}/${runId}/inspection`)
  ).candidate;
}
