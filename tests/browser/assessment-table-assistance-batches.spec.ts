import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { get } from './support/api.js';
import { changeCell, currentTable, seedTable } from './support/review-tables.js';
import {
  assistance,
  assistancePath,
  configureCellAssistance,
  startCellAssistance,
  waitForCellResult,
} from './support/table-assistance.js';
import {
  batches,
  batchesPath,
  batchProgress,
  configureBatch,
  currentBatch,
  selectBatchCells,
  startBatch,
  waitForFinishedBatch,
} from './support/table-assistance-batches.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, signIn } from './support/ui.js';

test('explicit frozen selection submits only its two typed cells and never saves answers or decisions', async ({
  page,
  control,
}, testInfo) => {
  const directory = resolve('.artifacts/selected-cell-design');
  const capture = testInfo.project.name === 'batch-built-chromium';
  if (capture) await mkdir(directory, { recursive: true });
  async function inspectWidths(stage: 'confirmation' | 'progress') {
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.getByRole('main').evaluate((element) => element.scrollTo(0, 0));
      if (stage === 'progress') await batchProgress(page).scrollIntoViewIfNeeded();
      await expectNoOverflow(page);
      if (capture)
        await page.screenshot({
          path: resolve(directory, `${stage}-${width}.png`),
          fullPage: false,
        });
      if (stage === 'confirmation') {
        const request = batches(page).getByRole('button', {
          name: 'Request 2 suggestions',
          exact: true,
        });
        await request.scrollIntoViewIfNeeded();
        await expect(request).toBeInViewport();
        await expectNoOverflow(page);
        if (capture)
          await page.screenshot({
            path: resolve(directory, `confirmation-action-${width}.png`),
            fullPage: false,
          });
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('main').evaluate((element) => element.scrollTo(0, 0));
  }
  await signIn(page);
  const seed = await seedTable(page, 'selected typed suggestions');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await selectBatchCells(page, seed.detail, [1, 2]);
  await expect(
    batches(page).getByRole('heading', { name: 'Review 2 selected cells', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: /for assistance$/u }).filter({ visible: true }),
  ).toHaveCount(8);
  for (const checkbox of await page
    .getByRole('checkbox', { name: /for assistance$/u })
    .filter({ visible: true })
    .all())
    await expect(checkbox).toBeDisabled();
  expect(
    (await get(page, 'table-assistance-batch-list', batchesPath(seed.detail))).batches,
  ).toEqual([]);
  await configureBatch(page);
  await inspectWidths('confirmation');
  const batch = await startBatch(page, seed.detail, 2);
  expect(
    batch.cells.map(({ rowDocumentVersionId, criterionId, expectedCellRevision }) => ({
      rowDocumentVersionId,
      criterionId,
      expectedCellRevision,
    })),
  ).toEqual(
    expect.arrayContaining(
      [1, 2].map((index) => ({
        rowDocumentVersionId: seed.documentId,
        criterionId: seed.detail.criteriaVersion.criteria[index]!.id,
        expectedCellRevision: 0,
      })),
    ),
  );
  const finished = await waitForFinishedBatch(page, seed.detail, batch.id);
  expect(finished.counts).toMatchObject({ completed: 2, failed: 0, cancelled: 0 });
  for (const item of finished.cells) {
    const result = (
      await get(
        page,
        'table-assistance-result-response',
        `${assistancePath(seed.detail, item.run.id)}/result`,
      )
    ).result;
    expect(result.value).toEqual(
      item.criterionId === seed.detail.criteriaVersion.criteria[1]!.id
        ? { type: 'boolean', boolean: false }
        : { type: 'date', date: '2027-01-15' },
    );
    expect(await control.tableAssistanceRequestCount(item.run.id)).toBe(1);
  }
  expect(
    (await currentTable(page, seed.detail)).cells.every(
      (cell) => cell.revision === 0 && cell.answer.state === 'unanswered' && cell.decision === null,
    ),
  ).toBe(true);
  await page.reload();
  await batches(page)
    .getByText(/^Batch history · /u)
    .click();
  await batches(page)
    .getByRole('combobox', { name: 'Inspect saved batch', exact: true })
    .selectOption(batch.id);
  await expect(
    batchProgress(page).getByText('Finished · 2 results of 2', { exact: true }),
  ).toBeVisible();
  await inspectWidths('progress');
});

test('partial progress survives reload and a lost cancellation acknowledgement retries the same operation while retaining completed results', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'selected partial cancellation');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  // Observe the real serial worker; timestamps and random run IDs do not fix dispatch order.
  for (const criterion of seed.detail.criteriaVersion.criteria.slice(0, 2))
    await control.configureTableAssistanceResponse(
      seed.matter.id,
      seed.detail.table.id,
      seed.documentId,
      criterion.id,
      { hold: true },
    );
  await selectBatchCells(page, seed.detail, [0, 1]);
  await configureBatch(page);
  const batch = await startBatch(page, seed.detail, 2);
  try {
    let dispatchedRunId: string | undefined;
    await expect
      .poll(async () => {
        const requests = await Promise.all(
          batch.cells.map(async ({ run }) => ({
            id: run.id,
            count: await control.tableAssistanceRequestCount(run.id),
          })),
        );
        dispatchedRunId = requests.find(({ count }) => count === 1)?.id;
        return requests.map(({ count }) => count).sort();
      })
      .toEqual([0, 1]);
    const completed = batch.cells.find(({ run }) => run.id === dispatchedRunId)!;
    const held = batch.cells.find(({ run }) => run.id !== dispatchedRunId)!;
    await control.releaseTableAssistanceResponse(completed.run.id);
    await expect
      .poll(async () => (await currentBatch(page, seed.detail, batch.id)).counts.completed)
      .toBe(1);
    await expect.poll(() => control.tableAssistanceRequestCount(held.run.id)).toBe(1);
    await page.reload();
    await batches(page)
      .getByText(/^Batch history · /u)
      .click();
    await batches(page)
      .getByRole('combobox', { name: 'Inspect saved batch', exact: true })
      .selectOption(batch.id);
    await expect(batchProgress(page).getByText('1 pending of 2', { exact: true })).toBeVisible();
    const path = `/api${batchesPath(seed.detail)}/${batch.id}/cancel`;
    const commands: unknown[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === path && request.method() === 'POST')
        commands.push(request.postDataJSON());
    });
    const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
    try {
      await batchProgress(page)
        .getByRole('button', { name: 'Cancel remaining requests', exact: true })
        .click();
      const original = parseContract(
        'table-assistance-batch-response',
        (await gate.captured()).body,
      );
      expect(original.batch.cancelledAt).not.toBeNull();
      await control.releaseTableAssistanceResponse(held.run.id);
      await gate.abortDelivery();
      await expect(batches(page).getByText(/batch request outcome is unconfirmed/u)).toBeVisible();
      await batches(page)
        .getByRole('button', { name: 'Retry same batch request', exact: true })
        .click();
      await expect(
        batches(page).getByText(
          'Cancellation recorded. Requests already sent may still complete or incur cost.',
          { exact: true },
        ),
      ).toBeVisible();
      expect(commands).toHaveLength(2);
      expect(commands[1]).toEqual(commands[0]);
      const finished = await waitForFinishedBatch(page, seed.detail, batch.id);
      expect(finished.counts).toMatchObject({ completed: 1, cancelled: 1 });
      expect(finished.cells.find((item) => item.run.id === completed.run.id)!.run.status).toBe(
        'completed',
      );
      for (const item of finished.cells)
        expect(await control.tableAssistanceRequestCount(item.run.id)).toBe(1);
      expect(
        (await currentTable(page, seed.detail)).cells.every((cell) => cell.revision === 0),
      ).toBe(true);
    } finally {
      await gate.dispose();
    }
  } finally {
    // Release both responses even when dispatch/progress assertions or gate setup fail.
    await Promise.all(batch.cells.map(({ run }) => control.releaseTableAssistanceResponse(run.id)));
  }
});

test('batch inspection pins its exact child even when a newer standalone request exists for that cell', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'selected exact child inspection');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await selectBatchCells(page, seed.detail, [0]);
  await configureBatch(page);
  const batch = await startBatch(page, seed.detail, 1);
  await waitForFinishedBatch(page, seed.detail, batch.id);
  const inspect = batchProgress(page).getByRole('button', {
    name: 'Inspect Notice wording in Owned table source.txt',
    exact: true,
  });
  await inspect.click();
  await expect(
    assistance(page).getByRole('combobox', { name: 'Request history', exact: true }),
  ).toHaveValue(batch.cells[0]!.run.id);
  await configureCellAssistance(page);
  const newer = await startCellAssistance(page, seed.detail, seed.documentId);
  await waitForCellResult(page, seed.detail, newer.id);
  expect(newer.id).not.toBe(batch.cells[0]!.run.id);
  await expect(
    assistance(page).getByRole('combobox', { name: 'Request history', exact: true }),
  ).toHaveValue(newer.id);
  await inspect.click();
  await expect(
    assistance(page).getByRole('combobox', { name: 'Request history', exact: true }),
  ).toHaveValue(batch.cells[0]!.run.id);
  await expect(
    assistance(page).getByRole('region', { name: 'Assistance result', exact: true }),
  ).toBeVisible();
  expect(await control.tableAssistanceRequestCount(newer.id)).toBe(1);
  expect(await control.tableAssistanceRequestCount(batch.cells[0]!.run.id)).toBe(1);
});

test('batch entry and inspection preserve a dirty manual answer and an unsaved reviewer note through authority refresh', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'selected human draft guard');
  const criterion = seed.detail.criteriaVersion.criteria[0]!.id;
  await changeCell(page, seed.detail, seed.documentId, criterion, {
    kind: 'answer',
    expectedRevision: 0,
    answer: {
      state: 'answered',
      value: { type: 'text', text: 'Owned saved answer.' },
      rationale: 'Owned original observation.',
      spanIds: [seed.span.id],
    },
  });
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await selectBatchCells(page, seed.detail, [0]);
  await configureBatch(page);
  const batch = await startBatch(page, seed.detail, 1);
  await waitForFinishedBatch(page, seed.detail, batch.id);
  const inspect = batchProgress(page).getByRole('button', {
    name: 'Inspect Notice wording in Owned table source.txt',
    exact: true,
  });
  await inspect.click();
  const inspector = page.getByRole('region', { name: 'Cell inspection', exact: true });
  const answer = inspector.getByRole('textbox', { name: 'Answer value', exact: true });
  await answer.fill('Owned unsaved manual answer.');
  await expect(inspect).toBeDisabled();
  await expect(
    batches(page).getByRole('button', { name: 'Select cells for assistance', exact: true }),
  ).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(answer).toHaveValue('Owned unsaved manual answer.');
  await inspector.getByRole('button', { name: 'Discard answer edits', exact: true }).click();
  const note = inspector.getByRole('textbox', { name: 'Reviewer note', exact: true });
  await note.fill('Owned unsaved reviewer note.');
  await expect(inspect).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(note).toHaveValue('Owned unsaved reviewer note.');
  await expect(answer).toHaveValue('Owned saved answer.');
  expect(
    (await currentTable(page, seed.detail)).cells.find(
      (cell) => cell.rowDocumentVersionId === seed.documentId && cell.criterionId === criterion,
    )!.revision,
  ).toBe(1);
});

test('a lost batch enqueue acknowledgement freezes competing work and replays its identical selection and child runs once', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'selected enqueue acknowledgement');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await selectBatchCells(page, seed.detail, [0]);
  await configureBatch(page);
  const path = `/api${batchesPath(seed.detail)}`;
  const commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  try {
    await batches(page).getByRole('button', { name: 'Request 1 suggestions', exact: true }).click();
    const original = parseContract('table-assistance-batch-response', (await gate.captured()).body);
    await gate.abortDelivery();
    await expect(batches(page).getByText(/batch request outcome is unconfirmed/u)).toBeVisible();
    await expect(page.locator('button[data-grid-cell]:visible').first()).toBeDisabled();
    await batches(page)
      .getByRole('button', { name: 'Retry same batch request', exact: true })
      .click();
    await expect(
      batches(page).getByText('Original batch confirmed. No replacement requests were created.', {
        exact: true,
      }),
    ).toBeVisible();
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    const finished = await waitForFinishedBatch(page, seed.detail, original.batch.id);
    expect(finished.cells.map((item) => item.run.id)).toEqual(
      original.batch.cells.map((item) => item.run.id),
    );
    expect(
      (await get(page, 'table-assistance-batch-list', batchesPath(seed.detail))).batches,
    ).toHaveLength(1);
    expect(await control.tableAssistanceRequestCount(finished.cells[0]!.run.id)).toBe(1);
  } finally {
    await gate.dispose();
  }
});

for (const change of ['answer', 'lock'] as const) {
  test(`a selected cell ${change} after preview refuses the entire new batch without admitting its untouched sibling`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const seed = await seedTable(page, `selected atomic ${change} refusal`);
    await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
    await selectBatchCells(page, seed.detail, [0, 1]);
    await configureBatch(page);
    await expect(
      batches(page).getByRole('button', { name: 'Request 2 suggestions', exact: true }),
    ).toBeEnabled();
    const criterion = seed.detail.criteriaVersion.criteria[0]!.id;
    await changeCell(
      page,
      seed.detail,
      seed.documentId,
      criterion,
      change === 'lock'
        ? { kind: 'lock', expectedRevision: 0, locked: true }
        : {
            kind: 'answer',
            expectedRevision: 0,
            answer: {
              state: 'answered',
              value: { type: 'text', text: 'Owned concurrent answer.' },
              rationale: 'Owned concurrent reviewer.',
              spanIds: [seed.span.id],
            },
          },
    );
    const response = page.waitForResponse(
      (item) =>
        new URL(item.url()).pathname === `/api${batchesPath(seed.detail)}` &&
        item.request().method() === 'POST',
    );
    await batches(page).getByRole('button', { name: 'Request 2 suggestions', exact: true }).click();
    expect((await response).status()).toBe(409);
    await expect(
      batches(page).getByText(
        'A selected cell or processor changed. No new batch was admitted. Review the selection again.',
        { exact: true },
      ),
    ).toBeVisible();
    expect(
      (await get(page, 'table-assistance-batch-list', batchesPath(seed.detail))).batches,
    ).toEqual([]);
    const table = await currentTable(page, seed.detail);
    expect(table.cells.filter((cell) => cell.revision !== 0)).toHaveLength(1);
    if (change === 'lock') {
      await batches(page).getByRole('button', { name: 'Clear selection', exact: true }).click();
      await batches(page)
        .getByRole('button', { name: 'Select cells for assistance', exact: true })
        .click();
      await expect(
        page
          .getByRole('checkbox', {
            name: 'Select Notice wording in Owned table source.txt for assistance',
            exact: true,
          })
          .filter({ visible: true }),
      ).toBeDisabled();
    }
  });
}

for (const dependency of ['uncited-row', 'criteria-source'] as const) {
  test(`${dependency} revocation evicts saved batch content and fences a late authorized progress response`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const seed = await seedTable(page, `selected ${dependency} access`);
    await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
    await selectBatchCells(page, seed.detail, [0]);
    await configureBatch(page);
    const batch = await startBatch(page, seed.detail, 1);
    await waitForFinishedBatch(page, seed.detail, batch.id);
    await expect(batchProgress(page)).toBeVisible();
    const path = `/api${batchesPath(seed.detail)}/${batch.id}`;
    const gate = await responseGate(page, path, 'GET', { all: true });
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await gate.captured();
      await control.setSourceAccess(
        seed.matter.id,
        dependency === 'uncited-row' ? seed.otherDocumentId : seed.dependencyId,
        false,
      );
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(batches(page)).toHaveCount(0);
      await gate.release();
      await expect(batches(page)).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText(batch.id);
      await expect(assistance(page)).toHaveCount(0);
      for (const suffix of ['', `/${batch.id}`]) {
        const response = await page.request.get(`/api${batchesPath(seed.detail)}${suffix}`);
        expect(response.status()).toBe(404);
        await response.dispose();
      }
    } finally {
      await gate.dispose();
    }
  });
}

test('a delayed batch read cannot repopulate the signed-out workspace', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'selected late signed out reply');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await selectBatchCells(page, seed.detail, [0]);
  await configureBatch(page);
  const batch = await startBatch(page, seed.detail, 1);
  await waitForFinishedBatch(page, seed.detail, batch.id);
  const gate = await responseGate(page, `/api${batchesPath(seed.detail)}/${batch.id}`, 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await gate.captured();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Open local workspace', exact: true }),
    ).toBeVisible();
    await gate.release();
    await expect(batches(page)).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(batch.id);
  } finally {
    await gate.dispose();
  }
  expect(new URL(page.url()).pathname).toBe('/');
});
