import { test, expect } from './fixtures.js';
import { seedReview } from './support/api.js';
import {
  configureAssessment,
  openAssessments,
  publishedAssessment,
  startAssessment,
  waitForPublished,
} from './support/assessments.js';
import { signIn } from './support/ui.js';
import { currentTable, seedTable } from './support/review-tables.js';
import {
  assistance,
  assistedAnswer,
  configureCellAssistance,
  openAssistedCell,
  prepareAssistedAnswer,
  startCellAssistance,
  waitForCellResult,
} from './support/table-assistance.js';
import {
  batches,
  batchProgress,
  configureBatch,
  selectBatchCells,
  startBatch,
  waitForFinishedBatch,
} from './support/table-assistance-batches.js';

test('forwarded localhost starts and inspects the real configured assessment under the built CSP', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'forwarded assessment');
  await control.approveReviewProcessing(seed.matter.id, seed.detail.review.id);
  await openAssessments(page, seed);
  await configureAssessment(page, seed);
  const run = await startAssessment(page, seed);
  const result = await waitForPublished(page, seed, run.id);
  await expect(publishedAssessment(page)).toBeVisible();
  expect(result.processor.requestedModel).toBe('browser-synthetic-model-v1');
  expect(await control.assessmentRequestCount(run.id)).toBe(1);
});

test('forwarded localhost inspects and explicitly saves a source-bound table suggestion under built CSP', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'forwarded cell assistance');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await openAssistedCell(page, seed.detail, seed.documentId, 1);
  await configureCellAssistance(page);
  const run = await startCellAssistance(page, seed.detail, seed.documentId, 1);
  const result = await waitForCellResult(page, seed.detail, run.id);
  expect(result.value).toEqual({ type: 'boolean', boolean: false });
  await prepareAssistedAnswer(page, 'Owned forwarded source inspection and explicit human save.');
  await assistedAnswer(page)
    .getByRole('button', { name: 'Save reviewed answer', exact: true })
    .click();
  await expect(
    assistance(page).getByText('Saved assistance provenance (1)', { exact: true }),
  ).toBeVisible();
  expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
});

test('forwarded localhost admits selected cells and inspects an exact child without automatic writes under built CSP', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'forwarded selected cells');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await selectBatchCells(page, seed.detail, [1]);
  await configureBatch(page);
  const batch = await startBatch(page, seed.detail, 1);
  const finished = await waitForFinishedBatch(page, seed.detail, batch.id);
  expect(finished.counts.completed).toBe(1);
  await expect(batches(page)).toBeVisible();
  await batchProgress(page)
    .getByRole('button', {
      name: 'Inspect Manual boolean observation in Owned table source.txt',
      exact: true,
    })
    .click();
  await expect(
    assistance(page).getByRole('combobox', { name: 'Request history', exact: true }),
  ).toHaveValue(batch.cells[0]!.run.id);
  await expect(
    assistance(page).getByRole('region', { name: 'Assistance result', exact: true }),
  ).toBeVisible();
  expect(
    (await currentTable(page, seed.detail)).cells.every(
      (cell) => cell.revision === 0 && cell.decision === null,
    ),
  ).toBe(true);
  expect(await control.tableAssistanceRequestCount(batch.cells[0]!.run.id)).toBe(1);
});
