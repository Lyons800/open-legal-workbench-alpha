import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { get } from './support/api.js';
import {
  cellPath,
  changeCell,
  currentTable,
  seedTable,
  tableHref,
  tablePath,
} from './support/review-tables.js';
import {
  assistance,
  assistedAnswer,
  assistancePath,
  openAssistedCell,
  configureCellAssistance,
  startCellAssistance,
  waitForCellResult,
  prepareAssistedAnswer,
} from './support/table-assistance.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, signIn } from './support/ui.js';

test('an empty batch read completing during the first cell pointer press preserves its click target', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'first cell pointer press');
  const criterion = seed.detail.criteriaVersion.criteria[0]!;
  const capture =
    process.env.LEGAL_BROWSER_TABLE_CAPTURE === '1' && surface === 'built' && !process.env.CI;
  const directory = resolve('.artifacts/review-tables-design');
  if (capture) await mkdir(directory, { recursive: true });
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const gate = await responseGate(
      page,
      `/api${tablePath(seed.matter.id, seed.detail.table.id)}/assistance-batches`,
      'GET',
    );
    try {
      await page.goto(tableHref(seed.detail));
      const captured = await gate.captured();
      expect(captured.status).toBe(200);
      expect(parseContract('table-assistance-batch-list', captured.body).batches).toEqual([]);
      const cell = page.locator(
        `button[data-row-id="${seed.documentId}"][data-criterion-id="${criterion.id}"]:visible`,
      );
      const checking = page.getByText('Checking saved batches and selected source access…', {
        exact: true,
      });
      await expect(cell).toBeVisible();
      await expect(checking).toBeVisible();
      await expectNoOverflow(page);
      if (capture)
        await page.screenshot({
          path: resolve(directory, `batch-checking-${width}.png`),
          fullPage: true,
        });
      await cell.scrollIntoViewIfNeeded();
      const before = await cell.boundingBox();
      if (!before) throw new Error('The first cell must have a pointer target.');
      await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
      await page.mouse.down();
      await gate.release();
      await expect(checking).toBeHidden();
      expect(
        await cell.boundingBox(),
        `Completing an empty batch read must preserve cell geometry at ${width}px.`,
      ).toEqual(before);
      await page.mouse.up();
      const inspector = page.getByRole('region', { name: 'Cell inspection', exact: true });
      await expect(inspector).toBeVisible();
      await expect(assistance(page)).toBeVisible();
      await expect(
        inspector.getByRole('heading', { name: criterion.question, exact: true }),
      ).toBeVisible();
      await expect(
        inspector.getByText('Owned table source.txt · Cell revision 0 · Editable', { exact: true }),
      ).toBeVisible();
      await expectNoOverflow(page);
    } finally {
      await page.mouse.up();
      await gate.dispose();
    }
  }
});

test('processing revoked after preflight rejects a new request without evicting readable human work', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'cell processing preflight race');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await openAssistedCell(page, seed.detail, seed.documentId);
  await configureCellAssistance(page);
  await expect(
    assistance(page).getByRole('button', { name: 'Request assistance', exact: true }),
  ).toBeEnabled();
  await control.revokeTableProcessing(seed.matter.id, seed.detail.table.id);
  const rejected = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/assistance-runs'),
  );
  await assistance(page).getByRole('button', { name: 'Request assistance', exact: true }).click();
  expect((await rejected).status()).toBe(403);
  await expect(
    assistance(page).getByRole('button', { name: 'Request assistance', exact: true }),
  ).toBeDisabled();
  const inspector = page.getByRole('region', { name: 'Cell inspection', exact: true });
  await expect(inspector.getByRole('textbox', { name: 'Answer value', exact: true })).toBeEnabled();
  await expect(inspector.getByRole('textbox', { name: 'Answer value', exact: true })).toHaveValue(
    '',
  );
  expect(
    (
      await get(
        page,
        'table-assistance-run-list',
        `${cellPath(seed.detail, seed.documentId, seed.detail.criteriaVersion.criteria[0]!.id)}/assistance-runs`,
      )
    ).runs,
  ).toEqual([]);
});

test('an expired dispatched lease becomes honest unknown status and is never automatically sent twice', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'cell dispatch unknown');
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
  await control.expireTableAssistanceLease(run.id);
  await expect
    .poll(
      async () =>
        (await get(page, 'table-assistance-run-response', assistancePath(seed.detail, run.id))).run
          .phase,
      { timeout: 15_000 },
    )
    .toBe('unknown');
  await expect(
    assistance(page).getByText(
      'The processor may have received this request. It will not be sent again automatically; cost may remain unsettled.',
      { exact: true },
    ),
  ).toBeVisible();
  await control.releaseTableAssistanceResponse(run.id);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    assistance(page).getByText(
      'The processor may have received this request. It will not be sent again automatically; cost may remain unsettled.',
      { exact: true },
    ),
  ).toBeVisible();
  expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
  expect((await currentTable(page, seed.detail)).cells.every((cell) => cell.revision === 0)).toBe(
    true,
  );
});

test('an authorized colleague can inspect a request but a denied cancellation refreshes their reading access', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'colleague cancellation');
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
  const peer = await control.createPeerSession(seed.matter.id);
  await page.context().addCookies([
    {
      name: 'legal_local_session',
      value: peer.token,
      url: new URL(page.url()).origin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  await openAssistedCell(page, seed.detail, seed.documentId);
  const rejected = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${assistancePath(seed.detail, run.id)}/cancel` &&
      response.request().method() === 'POST',
  );
  await assistance(page).getByRole('button', { name: 'Cancel request', exact: true }).click();
  expect((await rejected).status()).toBe(404);
  await expect(
    page
      .getByRole('region', { name: 'Cell inspection', exact: true })
      .getByRole('textbox', { name: 'Answer value', exact: true }),
  ).toBeEnabled();
  await expect(assistance(page)).toBeVisible();
  await expect(
    assistance(page).getByText('Only the person who requested assistance can cancel it.', {
      exact: true,
    }),
  ).toBeVisible();
  await control.releaseTableAssistanceResponse(run.id);
  await waitForCellResult(page, seed.detail, run.id);
  expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
});

test('lost enqueue acknowledgement freezes navigation and retries the identical run and operation', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'assistance enqueue unknown');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await openAssistedCell(page, seed.detail, seed.documentId);
  await configureCellAssistance(page);
  const path = `/api${cellPath(seed.detail, seed.documentId, seed.detail.criteriaVersion.criteria[0]!.id)}/assistance-runs`;
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  const commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  try {
    await assistance(page).getByRole('button', { name: 'Request assistance', exact: true }).click();
    const original = parseContract('table-assistance-run-response', (await gate.captured()).body);
    await gate.abortDelivery();
    await expect(assistance(page).getByText(/request outcome is unconfirmed/u)).toBeVisible();
    const other = page.locator(
      `button[data-row-id="${seed.otherDocumentId}"][data-criterion-id="${seed.detail.criteriaVersion.criteria[0]!.id}"]:visible`,
    );
    await expect(other).toBeDisabled();
    await assistance(page).getByRole('button', { name: 'Retry same request', exact: true }).click();
    await expect(
      assistance(page).getByText(
        'The original request is confirmed. No replacement request was created.',
        { exact: true },
      ),
    ).toBeVisible();
    await waitForCellResult(page, seed.detail, original.run.id);
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    expect(await control.tableAssistanceRequestCount(original.run.id)).toBe(1);
    expect((await get(page, 'table-assistance-run-list', path.slice(4))).runs).toHaveLength(1);
    expect((await currentTable(page, seed.detail)).cells.every((cell) => cell.revision === 0)).toBe(
      true,
    );
  } finally {
    await gate.dispose();
  }
});

test('lost save acknowledgement replays the exact human answer once and retains immutable provenance', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'assistance save unknown');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await openAssistedCell(page, seed.detail, seed.documentId);
  await configureCellAssistance(page);
  const run = await startCellAssistance(page, seed.detail, seed.documentId);
  const result = await waitForCellResult(page, seed.detail, run.id);
  await prepareAssistedAnswer(
    page,
    'Owned exact human review retained across acknowledgement loss.',
  );
  await assistedAnswer(page)
    .getByRole('textbox', { name: 'Reviewed answer value', exact: true })
    .fill('Owned reviewed replacement value.');
  const path = `/api${assistancePath(seed.detail, run.id)}/save`;
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  const commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  try {
    await assistedAnswer(page)
      .getByRole('button', { name: 'Save reviewed answer', exact: true })
      .click();
    const original = parseContract('table-assistance-save-mutation', (await gate.captured()).body);
    expect(original.replay).toBe(false);
    await gate.abortDelivery();
    await expect(assistance(page).getByText(/request outcome is unconfirmed/u)).toBeVisible();
    await expect(
      assistedAnswer(page).getByRole('textbox', { name: 'Reviewed answer value', exact: true }),
    ).toBeDisabled();
    await assistance(page).getByRole('button', { name: 'Retry same request', exact: true }).click();
    await expect(
      assistance(page).getByText('Saved assistance provenance (1)', { exact: true }),
    ).toBeVisible();
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    const saves = await get(
      page,
      'table-assistance-save-history',
      `${cellPath(seed.detail, seed.documentId, run.criterionId)}/assistance-saves`,
    );
    expect(saves.saves).toHaveLength(1);
    expect(saves.saves[0]).toEqual(original.provenance);
    expect(saves.saves[0]!.resultContentSha256).toBe(result.contentSha256);
    expect(
      (await currentTable(page, seed.detail)).cells.find(
        (cell) =>
          cell.rowDocumentVersionId === seed.documentId && cell.criterionId === run.criterionId,
      )!.revision,
    ).toBe(1);
    expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
  } finally {
    await gate.dispose();
  }
});

test('a concurrent target answer prevents saving an older suggestion without retargeting', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'assistance stale save');
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await openAssistedCell(page, seed.detail, seed.documentId);
  await configureCellAssistance(page);
  const run = await startCellAssistance(page, seed.detail, seed.documentId);
  await waitForCellResult(page, seed.detail, run.id);
  await prepareAssistedAnswer(page, 'Owned human draft based on revision zero.');
  await changeCell(page, seed.detail, seed.documentId, run.criterionId, {
    kind: 'answer',
    expectedRevision: 0,
    answer: {
      state: 'answered',
      value: { type: 'text', text: 'Owned concurrent answer wins.' },
      rationale: 'Owned concurrent reviewer inspected another exact source span.',
      spanIds: [seed.span.id],
    },
  });
  const rejected = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${assistancePath(seed.detail, run.id)}/save` &&
      response.request().method() === 'POST',
  );
  await assistedAnswer(page)
    .getByRole('button', { name: 'Save reviewed answer', exact: true })
    .click();
  expect((await rejected).status()).toBe(409);
  await expect(
    assistance(page).getByText(/remains inspectable and cannot overwrite this cell/u),
  ).toBeVisible();
  await expect(
    assistance(page).getByRole('button', { name: 'Review suggestion for saving', exact: true }),
  ).toBeDisabled();
  const table = await currentTable(page, seed.detail);
  const cell = table.cells.find(
    (item) => item.rowDocumentVersionId === seed.documentId && item.criterionId === run.criterionId,
  )!;
  expect(cell.revision).toBe(1);
  expect(cell.answer).toMatchObject({
    state: 'answered',
    value: { type: 'text', text: 'Owned concurrent answer wins.' },
  });
  expect(
    (
      await get(
        page,
        'table-assistance-save-history',
        `${cellPath(seed.detail, seed.documentId, run.criterionId)}/assistance-saves`,
      )
    ).saves,
  ).toEqual([]);
});

for (const dependency of ['uncited-row', 'criteria-source'] as const) {
  test(`${dependency} revocation evicts retained suggestions, drafts and saved citation access`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const seed = await seedTable(page, `assistance ${dependency} revocation`);
    await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
    await openAssistedCell(page, seed.detail, seed.documentId);
    await configureCellAssistance(page);
    const run = await startCellAssistance(page, seed.detail, seed.documentId);
    const result = await waitForCellResult(page, seed.detail, run.id);
    await prepareAssistedAnswer(
      page,
      'Owned sensitive reviewed draft must disappear after source revocation.',
    );
    const path = `/api${assistancePath(seed.detail, run.id)}/result`;
    if (dependency === 'criteria-source') {
      await assistedAnswer(page)
        .getByRole('button', { name: 'Save reviewed answer', exact: true })
        .click();
      await expect(
        assistance(page).getByText('Saved assistance provenance (1)', { exact: true }),
      ).toBeVisible();
    }
    const gate = await responseGate(page, path, 'GET', { all: true });
    try {
      // Refresh reads may already be in flight when current source authority changes.
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await gate.captured();
      await control.setSourceAccess(
        seed.matter.id,
        dependency === 'uncited-row' ? seed.otherDocumentId : seed.dependencyId,
        false,
      );
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(assistance(page)).toHaveCount(0);
      await gate.release();
      await expect(assistance(page)).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText('Owned suggested wording.');
      await expect(page.locator('textarea')).toHaveCount(0);
      for (const suffix of ['', '/result']) {
        const response = await page.request.get(
          `/api${assistancePath(seed.detail, run.id)}${suffix}`,
        );
        expect(response.status()).toBe(404);
        await response.dispose();
      }
      const evidence = await page.request.get(
        `/api/matters/${seed.matter.id}/documents/${seed.documentId}/evidence/${result.spans[0]!.id}`,
      );
      expect(evidence.status()).toBe(404);
      await evidence.dispose();
    } finally {
      await gate.dispose();
    }
  });
}

for (const destination of ['other-cell', 'sign-out'] as const) {
  test(`a delayed assistance result cannot return after ${destination}`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const seed = await seedTable(page, `late assistance ${destination}`);
    await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
    await openAssistedCell(page, seed.detail, seed.documentId);
    await configureCellAssistance(page);
    const run = await startCellAssistance(page, seed.detail, seed.documentId);
    await waitForCellResult(page, seed.detail, run.id);
    const gate = await responseGate(
      page,
      `/api${assistancePath(seed.detail, run.id)}/result`,
      'GET',
    );
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await gate.captured();
      if (destination === 'other-cell') {
        await page
          .locator(
            `button[data-row-id="${seed.otherDocumentId}"][data-criterion-id="${run.criterionId}"]:visible`,
          )
          .click();
        await expect(
          assistance(page).getByText('No assistance requested for this cell.', { exact: true }),
        ).toBeVisible();
      } else {
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await expect(
          page.getByRole('button', { name: 'Open local workspace', exact: true }),
        ).toBeVisible();
      }
      await gate.release();
      await expect(page.locator('body')).not.toContainText('Owned suggested wording.');
      await expect(assistedAnswer(page)).toHaveCount(0);
      if (destination === 'other-cell')
        await expect(
          assistance(page).getByText('No assistance requested for this cell.', { exact: true }),
        ).toBeVisible();
      else await expect(assistance(page)).toHaveCount(0);
    } finally {
      await gate.dispose();
    }
  });
}
