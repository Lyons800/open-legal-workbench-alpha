import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test, expect } from './fixtures.js';
import { get } from './support/api.js';
import { currentTable, seedTable, cellPath } from './support/review-tables.js';
import {
  assistance,
  assistedAnswer,
  assistancePath,
  openAssistedCell,
  configureCellAssistance,
  startCellAssistance,
  waitForCellResult,
  waitForCellRun,
  prepareAssistedAnswer,
} from './support/table-assistance.js';
import { expectNoOverflow, signIn } from './support/ui.js';

test('exact-source boolean suggestion needs an explicit reviewed save and retains ordinary evidence and provenance after reload', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'assisted human save');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await openAssistedCell(page, seed.detail, seed.documentId, 1);
  await configureCellAssistance(page);
  const run = await startCellAssistance(page, seed.detail, seed.documentId, 1);
  const result = await waitForCellResult(page, seed.detail, run.id);
  expect(result.outcome).toBe('suggested');
  expect(result.value).toEqual({ type: 'boolean', boolean: false });
  expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
  let cell = (await currentTable(page, seed.detail)).cells.find(
    (item) => item.criterionId === run.criterionId && item.rowDocumentVersionId === seed.documentId,
  )!;
  expect(cell.answer).toEqual({ state: 'unanswered' });
  expect(cell.revision).toBe(0);
  const resultRegion = assistance(page).getByRole('region', {
    name: 'Assistance result',
    exact: true,
  });
  await resultRegion
    .getByRole('button', { name: 'Show citation 1 in source', exact: true })
    .click();
  await expect(
    page.getByRole('region', { name: 'Cell inspection', exact: true }).locator('mark'),
  ).toHaveText(result.spans[0]!.quote);
  await prepareAssistedAnswer(
    page,
    'Owned human inspected the exact source and retained a negative observation.',
  );
  await expect(
    assistedAnswer(page).getByRole('combobox', {
      name: 'Reviewed answer (yes or no)',
      exact: true,
    }),
  ).toHaveValue('false');
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${assistancePath(seed.detail, run.id)}/save` &&
      response.request().method() === 'POST',
  );
  await assistedAnswer(page)
    .getByRole('button', { name: 'Save reviewed answer', exact: true })
    .click();
  expect((await saved).status()).toBe(200);
  await expect(
    assistance(page).getByText('Saved assistance provenance (1)', { exact: true }),
  ).toBeVisible();
  cell = (await currentTable(page, seed.detail)).cells.find(
    (item) => item.criterionId === run.criterionId && item.rowDocumentVersionId === seed.documentId,
  )!;
  expect(cell.answer.state).toBe('answered');
  if (cell.answer.state === 'answered') {
    expect(cell.answer.value).toEqual({ type: 'boolean', boolean: false });
    expect(cell.answer.spanIds).toEqual(result.spans.map((span) => span.id));
  }
  expect(cell.decision).toBeNull();
  expect(cell.locked).toBe(false);
  const history = await get(
    page,
    'table-assistance-save-history',
    `${cellPath(seed.detail, seed.documentId, run.criterionId)}/assistance-saves`,
  );
  expect(history.saves).toHaveLength(1);
  expect(history.saves[0]).toMatchObject({
    resultId: result.id,
    resultContentSha256: result.contentSha256,
    sourceCellRevision: 0,
    appliedCellRevision: 1,
    answerVersion: 1,
    savedBy: control.principalId,
  });
  await page.reload();
  await page
    .locator(
      `button[data-row-id="${seed.documentId}"][data-criterion-id="${run.criterionId}"]:visible`,
    )
    .click();
  await expect(
    page
      .getByRole('region', { name: 'Cell inspection', exact: true })
      .getByRole('combobox', { name: 'Answer (yes or no)', exact: true }),
  ).toHaveValue('false');
  await expect(
    assistance(page).getByText('Saved assistance provenance (1)', { exact: true }),
  ).toBeVisible();
  await assistance(page).getByText('Saved assistance provenance (1)', { exact: true }).click();
  await assistance(page)
    .getByRole('button', { name: 'Show saved citation 1 in source', exact: true })
    .click();
  await expect(
    page.getByRole('region', { name: 'Cell inspection', exact: true }).locator('mark'),
  ).toHaveText(result.spans[0]!.quote);
});

test('held assistance shows durable progress and cancellation never writes a human answer', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'assistance cancellation');
  const criterion = seed.detail.criteriaVersion.criteria[0]!.id;
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await control.configureTableAssistanceResponse(
    seed.matter.id,
    seed.detail.table.id,
    seed.documentId,
    criterion,
    { hold: true },
  );
  await openAssistedCell(page, seed.detail, seed.documentId);
  await configureCellAssistance(page);
  const run = await startCellAssistance(page, seed.detail, seed.documentId);
  await expect.poll(() => control.tableAssistanceRequestCount(run.id)).toBe(1);
  await expect(
    assistance(page).getByRole('button', { name: 'Cancel request', exact: true }),
  ).toBeEnabled();
  await assistance(page).getByRole('button', { name: 'Cancel request', exact: true }).click();
  await control.releaseTableAssistanceResponse(run.id);
  await waitForCellRun(page, seed.detail, run.id, 'cancelled');
  await expect(
    assistance(page).getByText(
      'Cancellation prevents this request from publishing a suggestion. It cannot undo a submission already sent to the processor.',
      { exact: true },
    ),
  ).toBeVisible();
  expect(
    (await currentTable(page, seed.detail)).cells.every(
      (cell) => cell.revision === 0 && cell.answer.state === 'unanswered',
    ),
  ).toBe(true);
  expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
});

test('date and declared-choice suggestions retain edited typed values in the reviewed form and saved cell', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'assisted typed widgets');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  for (const index of [2, 3]) {
    await openAssistedCell(page, seed.detail, seed.documentId, index);
    await configureCellAssistance(page);
    const run = await startCellAssistance(page, seed.detail, seed.documentId, index);
    const result = await waitForCellResult(page, seed.detail, run.id);
    expect(result.value).toEqual(
      index === 2 ? { type: 'date', date: '2027-01-15' } : { type: 'choice', choice: 'Ireland' },
    );
    await prepareAssistedAnswer(
      page,
      'Owned human checked source and corrected the typed suggestion.',
    );
    const field =
      index === 2
        ? assistedAnswer(page).getByLabel('Reviewed answer value', { exact: true })
        : assistedAnswer(page).getByRole('combobox', {
            name: 'Reviewed answer value',
            exact: true,
          });
    if (index === 2) {
      await expect(field).toHaveValue('2027-01-15');
      await field.fill('2027-02-28');
    } else {
      await expect(field).toHaveValue('Ireland');
      await field.selectOption('England and Wales');
    }
    await assistedAnswer(page)
      .getByRole('button', { name: 'Save reviewed answer', exact: true })
      .click();
    await expect(
      assistance(page).getByText('Saved assistance provenance (1)', { exact: true }),
    ).toBeVisible();
    const cell = (await currentTable(page, seed.detail)).cells.find(
      (item) =>
        item.rowDocumentVersionId === seed.documentId && item.criterionId === run.criterionId,
    )!;
    expect(cell.answer).toMatchObject({
      state: 'answered',
      value:
        index === 2
          ? { type: 'date', date: '2027-02-28' }
          : { type: 'choice', choice: 'England and Wales' },
    });
    expect(cell.revision).toBe(1);
    expect(cell.decision).toBeNull();
    expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
  }
});

for (const mode of ['foreign', 'refusal', 'unassessed'] as const) {
  test(`${mode} response does not become a source-backed human answer`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const seed = await seedTable(page, `assistance ${mode}`);
    const criterion = seed.detail.criteriaVersion.criteria[0]!.id;
    await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
    await control.configureTableAssistanceResponse(
      seed.matter.id,
      seed.detail.table.id,
      seed.documentId,
      criterion,
      { mode },
    );
    await openAssistedCell(page, seed.detail, seed.documentId);
    await configureCellAssistance(page);
    const run = await startCellAssistance(page, seed.detail, seed.documentId);
    if (mode === 'unassessed') {
      const result = await waitForCellResult(page, seed.detail, run.id);
      expect(result.outcome).toBe('unassessed');
      await expect(
        assistance(page).getByRole('heading', { name: 'No source-backed suggestion', exact: true }),
      ).toBeVisible();
      await expect(assistance(page).getByText(/does not establish legal absence/u)).toBeVisible();
    } else {
      await waitForCellRun(page, seed.detail, run.id, 'failed');
      await expect(assistance(page).getByText(/did not publish a suggestion/u)).toBeVisible();
    }
    await expect(
      assistance(page).getByRole('button', { name: 'Review suggestion for saving', exact: true }),
    ).toHaveCount(0);
    expect((await currentTable(page, seed.detail)).cells.every((cell) => cell.revision === 0)).toBe(
      true,
    );
    expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
    await expect(page.locator('body')).not.toContainText('owned private diagnostic');
  });
}

test('processing approval is distinct from reading, while a saved result can still be reviewed after processing is revoked', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'assistance processing boundary');
  await openAssistedCell(page, seed.detail, seed.documentId);
  await configureCellAssistance(page);
  await expect(
    assistance(page).getByRole('button', { name: 'Request assistance', exact: true }),
  ).toBeDisabled();
  await expect(assistance(page).getByText(/Processing approval is required/u)).toBeVisible();
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    assistance(page).getByRole('button', { name: 'Request assistance', exact: true }),
  ).toBeEnabled();
  const run = await startCellAssistance(page, seed.detail, seed.documentId);
  await waitForCellResult(page, seed.detail, run.id);
  await control.revokeTableProcessing(seed.matter.id, seed.detail.table.id);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    assistance(page).getByRole('button', { name: 'Request assistance', exact: true }),
  ).toBeDisabled();
  await prepareAssistedAnswer(
    page,
    'Owned reviewer independently inspected the historical source-backed suggestion.',
  );
  await assistedAnswer(page)
    .getByRole('textbox', { name: 'Reviewed answer value', exact: true })
    .fill('Owned human-edited answer after source inspection.');
  await assistedAnswer(page)
    .getByRole('button', { name: 'Save reviewed answer', exact: true })
    .click();
  await expect(
    assistance(page).getByText('Saved assistance provenance (1)', { exact: true }),
  ).toBeVisible();
  expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
});

test('assistance inspector remains usable at desktop, tablet and phone widths', async ({
  page,
  control,
}, testInfo) => {
  await signIn(page);
  const seed = await seedTable(page, 'assistance responsive');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await openAssistedCell(page, seed.detail, seed.documentId);
  await configureCellAssistance(page);
  const run = await startCellAssistance(page, seed.detail, seed.documentId);
  await waitForCellResult(page, seed.detail, run.id);
  const directory = resolve('.artifacts/table-assistance-design');
  await mkdir(directory, { recursive: true });
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoOverflow(page);
    await assistance(page)
      .getByRole('button', { name: 'Review suggestion for saving', exact: true })
      .focus();
    await expect(
      assistance(page).getByRole('button', { name: 'Review suggestion for saving', exact: true }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(assistedAnswer(page)).toBeVisible();
    await expectNoOverflow(page);
    if (testInfo.project.name === 'built-chromium')
      await page.screenshot({ path: resolve(directory, `inspector-${width}.png`), fullPage: true });
    await assistedAnswer(page)
      .getByRole('button', { name: 'Discard reviewed draft', exact: true })
      .click();
  }
});
