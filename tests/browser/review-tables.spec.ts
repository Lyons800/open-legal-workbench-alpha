import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page, Request } from '@playwright/test';
import { parseContract, type ReviewTableDetail } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { get, unicodeQuote } from './support/api.js';
import {
  cellPath,
  changeCell,
  currentTable,
  seedTable,
  tableHref,
  tablePath,
} from './support/review-tables.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, signIn } from './support/ui.js';
import { batches, batchesPath, selectBatchCells } from './support/table-assistance-batches.js';

const workspace = (page: Page) =>
  page.getByRole('region', { name: 'Matter review tables', exact: true });
const inspector = (page: Page) =>
  page.getByRole('region', { name: 'Cell inspection', exact: true });
const cellButton = (page: Page, row: string, criterion: string) =>
  page.locator(`button[data-row-id="${row}"][data-criterion-id="${criterion}"]:visible`);
async function openTable(page: Page, detail: ReviewTableDetail) {
  await page.goto(tableHref(detail));
  await expect(
    workspace(page).getByRole('heading', { name: detail.table.title, exact: true }),
  ).toBeVisible();
}
async function openCell(page: Page, detail: ReviewTableDetail, row: string, index = 0) {
  await cellButton(page, row, detail.criteriaVersion.criteria[index]!.id).click();
  await expect(inspector(page)).toBeVisible();
}
async function authorAnswer(page: Page, text: string, spanId: string) {
  await inspector(page).getByRole('textbox', { name: 'Answer value', exact: true }).fill(text);
  await inspector(page).locator(`input[data-span-id="${spanId}"]`).check();
  await inspector(page)
    .getByRole('textbox', { name: 'Rationale', exact: true })
    .fill('Owned manual inspection of this exact extraction.');
}
async function revision(
  page: Page,
  detail: ReviewTableDetail,
  row: string,
  criterion: string,
  expected: number,
) {
  await expect
    .poll(
      async () =>
        (await currentTable(page, detail)).cells.find(
          (cell) => cell.rowDocumentVersionId === row && cell.criterionId === criterion,
        )?.revision,
    )
    .toBe(expected);
  await expect(
    inspector(page).getByRole('button', { name: 'Save answer', exact: true }),
  ).toBeEnabled();
}
async function noDisclosure(page: Page, text: string) {
  await expect
    .poll(() =>
      page.locator('body').evaluate((root, needle) => {
        const values = Array.from(root.querySelectorAll('input,textarea')).map((el) =>
          el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : '',
        );
        return (
          !(root.textContent ?? '').includes(needle) &&
          values.every((value) => !value.includes(needle))
        );
      }, text),
    )
    .toBe(true);
}
const focusAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

test('a supported table opens and keeps its manual evidence while Files refuses a mixed matter', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'legacy selected table scope');
  const matterId = seed.detail.table.matterId;
  await page.route(`**/api/matters/${matterId}/documents`, (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({
      status: 409,
      json: {
        error: { code: 'SOURCE_PROFILE_UNSUPPORTED', message: 'Owned mixed collection refusal.' },
      },
    });
  });
  await openTable(page, seed.detail);
  await openCell(page, seed.detail, seed.documentId);
  await expect(inspector(page).locator(`input[data-span-id="${seed.span.id}"]`)).toBeVisible();
  await expect(
    inspector(page).getByRole('textbox', { name: 'Answer value', exact: true }),
  ).toBeEnabled();
});

test('manual installation explains disabled selected-cell processing while exact-source manual saving remains available', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'disabled selected cells');
  await selectBatchCells(page, seed.detail, [0, 1]);
  await expect(
    batches(page).getByText(
      'Assistance is disabled on this installation. Your manual answers remain available.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    batches(page).getByRole('button', { name: 'Request 2 suggestions', exact: true }),
  ).toBeDisabled();
  await openCell(page, seed.detail, seed.documentId);
  await authorAnswer(page, 'Owned manual answer without configured processing.', seed.span.id);
  await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
  await revision(
    page,
    seed.detail,
    seed.documentId,
    seed.detail.criteriaVersion.criteria[0]!.id,
    1,
  );
  const table = await currentTable(page, seed.detail);
  expect(table.cells.filter((cell) => cell.revision === 1)).toHaveLength(1);
  expect(table.cells.every((cell) => cell.decision === null)).toBe(true);
  expect(
    (await get(page, 'table-assistance-batch-list', batchesPath(seed.detail))).batches,
  ).toEqual([]);
});

test('manual installation truthfully keeps assistance disabled and the human answer form usable', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'disabled assistance');
  await openTable(page, seed.detail);
  await openCell(page, seed.detail, seed.documentId);
  const assistance = page.getByRole('region', { name: 'Cell assistance', exact: true });
  await expect(
    assistance.getByText(
      'Assistance is disabled on this installation. You can still inspect saved requests and review the cell manually.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    assistance.getByRole('button', { name: 'Request assistance', exact: true }),
  ).toHaveCount(0);
  await expect(
    assistance.getByText('No assistance requested for this cell.', { exact: true }),
  ).toBeHidden();
  await assistance.getByText('Question and criteria version', { exact: true }).click();
  await expect(
    assistance.getByText(seed.detail.criteriaVersion.sha256, { exact: true }),
  ).toBeVisible();
  await authorAnswer(
    page,
    'Owned manually checked observation with optional assistance disabled.',
    seed.span.id,
  );
  await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
  await revision(
    page,
    seed.detail,
    seed.documentId,
    seed.detail.criteriaVersion.criteria[0]!.id,
    1,
  );
});

test('criteria authoring, immutable version reuse, exact-source correction and human decisions persist', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'complete table workflow');
  await page.goto(`/?matter=${seed.matter.id}&view=reviews`);
  await page.getByRole('button', { name: 'Criteria library', exact: true }).click();
  await page.getByRole('button', { name: 'New criteria set', exact: true }).click();
  const form = page.getByRole('form', { name: 'New criteria set', exact: true });
  await form
    .getByRole('textbox', { name: 'Criteria title', exact: true })
    .fill('Owned reusable notice questions');
  await form
    .getByRole('textbox', { name: 'Instructions', exact: true })
    .fill('Inspect the exact source, retaining uncertainty.');
  await form
    .getByRole('textbox', { name: 'Provenance', exact: true })
    .fill('Original synthetic browser questions.');
  await form
    .getByRole('textbox', { name: 'Question text', exact: true })
    .fill('What notice wording is present?');
  await form.getByRole('button', { name: 'Save criteria set', exact: true }).click();
  const saved = page.getByRole('region', { name: 'Saved criteria inspection', exact: true });
  await expect(
    saved.getByRole('heading', { name: 'Owned reusable notice questions', exact: true }),
  ).toBeVisible();
  const criteria = (
    await get(page, 'review-criteria-list', `/matters/${seed.matter.id}/criteria-sets`)
  ).sets.find((set) => set.title === 'Owned reusable notice questions')!;
  await saved.getByRole('button', { name: 'New version', exact: true }).click();
  await page
    .getByRole('form', { name: 'New criteria version', exact: true })
    .getByRole('textbox', { name: 'Instructions', exact: true })
    .fill('Version two preserves exact evidence and records uncertainty.');
  await page.getByRole('button', { name: 'Save new version', exact: true }).click();
  await expect(
    saved.getByRole('combobox', { name: 'Inspect criteria version', exact: true }),
  ).toHaveValue('2');
  for (const title of ['Owned first manually created table', 'Owned second reusable table']) {
    await page.getByRole('button', { name: 'Review tables', exact: true }).click();
    await page.getByRole('button', { name: 'New table', exact: true }).click();
    const create = page.getByRole('form', { name: 'New review table', exact: true });
    await create.getByRole('textbox', { name: 'Table title', exact: true }).fill(title);
    await create
      .getByRole('combobox', { name: 'Criteria set', exact: true })
      .selectOption(criteria.id);
    await create.getByRole('combobox', { name: 'Criteria version', exact: true }).selectOption('1');
    await create
      .getByRole('checkbox', {
        name:
          title === 'Owned first manually created table'
            ? 'Owned table source.txt'
            : 'Owned second table row.txt',
        exact: true,
      })
      .check();
    await create.getByRole('button', { name: 'Create table', exact: true }).click();
    await expect(workspace(page).getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  const tables = (
    await get(page, 'review-table-list', `/matters/${seed.matter.id}/review-tables`)
  ).tables.filter((table) => table.criteriaSetId === criteria.id);
  expect(tables).toHaveLength(2);
  expect(tables.map((table) => table.criteriaVersion)).toEqual([1, 1]);
  await page.getByRole('button', { name: 'Criteria library', exact: true }).click();
  await page
    .getByRole('complementary', { name: 'Saved criteria sets', exact: true })
    .getByRole('button', { name: /Owned reusable notice questions/u })
    .click();
  await saved.getByRole('button', { name: 'New version', exact: true }).click();
  await page
    .getByRole('form', { name: 'New criteria version', exact: true })
    .getByRole('textbox', { name: 'Instructions', exact: true })
    .fill('Version three was authored after both tables were saved.');
  await page.getByRole('button', { name: 'Save new version', exact: true }).click();
  await expect(
    saved.getByRole('combobox', { name: 'Inspect criteria version', exact: true }),
  ).toHaveValue('3');
  for (const table of tables) {
    const frozen = (await get(page, 'review-table-response', tablePath(seed.matter.id, table.id)))
      .table;
    expect(frozen.criteriaVersion.version).toBe(1);
    expect(frozen.criteriaVersion.instructions).toBe(
      'Inspect the exact source, retaining uncertainty.',
    );
  }
  const detail = (
    await get(
      page,
      'review-table-response',
      tablePath(
        seed.matter.id,
        tables.find((table) => table.title === 'Owned first manually created table')!.id,
      ),
    )
  ).table;
  await openTable(page, detail);
  await openCell(page, detail, seed.documentId);
  await authorAnswer(page, unicodeQuote, seed.span.id);
  await inspector(page).getByRole('button', { name: 'Show in source', exact: true }).click();
  await expect(inspector(page).locator('mark')).toHaveText(unicodeQuote);
  await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
  const criterion = detail.criteriaVersion.criteria[0]!.id;
  await revision(page, detail, seed.documentId, criterion, 1);
  await inspector(page)
    .getByRole('combobox', { name: 'Decision', exact: true })
    .selectOption('accepted');
  await inspector(page)
    .getByRole('textbox', { name: 'Reviewer note', exact: true })
    .fill('Owned exact answer reviewed.');
  await inspector(page).getByRole('button', { name: 'Record decision', exact: true }).click();
  await revision(page, detail, seed.documentId, criterion, 2);
  await inspector(page).getByRole('button', { name: 'Lock cell', exact: true }).click();
  await expect(
    inspector(page).getByRole('button', { name: 'Save answer', exact: true }),
  ).toBeDisabled();
  await expect(
    inspector(page).getByRole('button', { name: 'Record decision', exact: true }),
  ).toBeDisabled();
  await inspector(page).getByRole('button', { name: 'Unlock cell', exact: true }).click();
  await revision(page, detail, seed.documentId, criterion, 4);
  await authorAnswer(page, 'Owned corrected wording', seed.span.id);
  await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
  await revision(page, detail, seed.documentId, criterion, 5);
  let cell = (await currentTable(page, detail)).cells[0]!;
  expect(cell.answerVersion).toBe(2);
  expect(cell.decision).toBeNull();
  await inspector(page).getByRole('button', { name: 'Clear answer', exact: true }).click();
  await revision(page, detail, seed.documentId, criterion, 6);
  await page.reload();
  await openCell(page, detail, seed.documentId);
  await expect(
    inspector(page).getByRole('textbox', { name: 'Answer value', exact: true }),
  ).toHaveValue('');
  await expect(inspector(page).getByText('Cell history (6)', { exact: true })).toBeVisible();
  await inspector(page).getByText('Cell history (6)', { exact: true }).click();
  await expect(inspector(page).getByText('Owned corrected wording', { exact: true })).toBeVisible();
  cell = (await currentTable(page, detail)).cells[0]!;
  expect(cell.answer).toEqual({ state: 'unanswered' });
  expect(cell.answerVersion).toBe(3);
  expect(cell.decision).toBeNull();
  expect((await currentTable(page, detail)).criteriaVersion.version).toBe(1);
});

test('typed false, date and declared choice answers retain their values and own-row citations', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'typed values');
  await openTable(page, seed.detail);
  for (const [index, value] of [
    [1, 'false'],
    [2, '2026-10-31'],
    [3, 'Ireland'],
  ] as const) {
    await openCell(page, seed.detail, seed.documentId, index);
    const field =
      index === 2
        ? inspector(page).locator('input[type="date"]')
        : inspector(page).getByRole('combobox', {
            name: index === 1 ? 'Answer (yes or no)' : 'Answer value',
            exact: true,
          });
    if (index === 2) await field.fill(value);
    else await field.selectOption(value);
    await inspector(page).locator(`input[data-span-id="${seed.span.id}"]`).check();
    await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
    await revision(
      page,
      seed.detail,
      seed.documentId,
      seed.detail.criteriaVersion.criteria[index]!.id,
      1,
    );
  }
  const detail = await currentTable(page, seed.detail);
  expect(
    [1, 2, 3]
      .map((index) =>
        detail.cells.find(
          (cell) =>
            cell.rowDocumentVersionId === seed.documentId &&
            cell.criterionId === detail.criteriaVersion.criteria[index]!.id,
        )!,
      )
      .map((cell) => (cell.answer.state === 'answered' ? cell.answer.value : null)),
  ).toEqual([
    { type: 'boolean', boolean: false },
    { type: 'date', date: '2026-10-31' },
    { type: 'choice', choice: 'Ireland' },
  ]);
  await openCell(page, seed.detail, seed.otherDocumentId);
  await expect(inspector(page).locator(`input[data-span-id="${seed.span.id}"]`)).toHaveCount(0);
  await expect(inspector(page).locator(`input[data-span-id="${seed.otherSpan.id}"]`)).toBeVisible();
  await inspector(page)
    .getByRole('combobox', { name: 'Observation type', exact: true })
    .selectOption('not-found');
  await inspector(page)
    .getByRole('textbox', { name: 'Inspection scope and rationale', exact: true })
    .fill('Owned complete extracted row inspected; the requested wording was not found.');
  await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
  await revision(
    page,
    seed.detail,
    seed.otherDocumentId,
    seed.detail.criteriaVersion.criteria[0]!.id,
    1,
  );
  await inspector(page)
    .getByRole('combobox', { name: 'Observation type', exact: true })
    .selectOption('interpretation');
  await inspector(page)
    .getByRole('textbox', { name: 'Rationale', exact: true })
    .fill('Owned unsupported reviewer interpretation, not an exact quote.');
  await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
  await revision(
    page,
    seed.detail,
    seed.otherDocumentId,
    seed.detail.criteriaVersion.criteria[0]!.id,
    2,
  );
});

for (const outcome of ['lost', 'delivered'] as const)
  test(`${outcome} cell acknowledgement settles while session revalidation hides the workspace`, async ({
    page,
  }) => {
    await signIn(page);
    const seed = await seedTable(page, `${outcome} acknowledgement`);
    await openTable(page, seed.detail);
    await openCell(page, seed.detail, seed.documentId);
    await authorAnswer(page, 'Owned acknowledgement answer', seed.span.id);
    const pathname = `/api${cellPath(seed.detail, seed.documentId, seed.detail.criteriaVersion.criteria[0]!.id)}/change`;
    const bodies: string[] = [];
    const capture = (request: Request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === pathname)
        bodies.push(request.postData()!);
    };
    page.on('request', capture);
    const save = await responseGate(page, pathname, 'POST');
    let session: Awaited<ReturnType<typeof responseGate>> | undefined;
    try {
      await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
      const committed = parseContract('review-table-mutation', (await save.captured()).body);
      session = await responseGate(page, '/api/session', 'GET');
      await focusAgain(page);
      await session.captured();
      await expect(inspector(page)).not.toBeVisible();
      if (outcome === 'lost') {
        const failure = page.waitForEvent(
          'requestfailed',
          (request) => request.method() === 'POST' && new URL(request.url()).pathname === pathname,
        );
        await save.abortDelivery();
        await failure;
      } else {
        const delivered = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' && new URL(response.url()).pathname === pathname,
        );
        await save.release();
        await (await delivered).finished();
      }
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await session.release();
      {
        const retry = page.getByRole('button', { name: 'Retry same operation', exact: true });
        await expect(retry).toBeEnabled();
        await expect(
          page.getByRole('button', { name: 'Criteria library', exact: true }),
        ).toBeDisabled();
        const received = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' && new URL(response.url()).pathname === pathname,
        );
        await retry.click();
        const replay = parseContract('review-table-mutation', await (await received).json());
        expect(replay.replay).toBe(true);
        expect(replay.receipt).toEqual(committed.receipt);
        expect(bodies).toHaveLength(2);
        expect(bodies[1]).toBe(bodies[0]);
      }
      await expect(
        page.getByRole('button', { name: 'Retry same operation', exact: true }),
      ).toHaveCount(0);
      expect((await currentTable(page, seed.detail)).table.revision).toBe(1);
      await expect(
        page.getByRole('button', { name: 'Criteria library', exact: true }),
      ).toBeEnabled();
    } finally {
      page.off('request', capture);
      await save.dispose();
      await session?.dispose();
    }
  });

for (const source of ['uncited row', 'criteria context'] as const)
  test(`${source} revocation removes the entire table and its unsaved cell draft`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const seed = await seedTable(page, `${source} revocation`);
    await openTable(page, seed.detail);
    await openCell(page, seed.detail, seed.documentId);
    const confidential = `Owned confidential ${source} draft`;
    await authorAnswer(page, confidential, seed.span.id);
    await control.setSourceAccess(
      seed.matter.id,
      source === 'uncited row' ? seed.otherDocumentId : seed.dependencyId,
      false,
    );
    await focusAgain(page);
    await expect(
      page.getByRole('alert').filter({ hasText: 'Review work is unavailable' }),
    ).toBeVisible();
    await noDisclosure(page, confidential);
    await noDisclosure(page, seed.detail.table.title);
    expect(
      (await get(page, 'review-table-list', `/matters/${seed.matter.id}/review-tables`)).tables,
    ).toEqual([]);
    const denied = await page.request.get(`/api${tablePath(seed.matter.id, seed.detail.table.id)}`);
    expect(denied.status()).toBe(404);
  });

test('a selected source revoked before first criteria save evicts the unsaved confidential draft', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'unsaved criteria lineage');
  await page.goto(`/?matter=${seed.matter.id}&view=reviews`);
  await page.getByRole('button', { name: 'Criteria library', exact: true }).click();
  await page.getByRole('button', { name: 'New criteria set', exact: true }).click();
  const form = page.getByRole('form', { name: 'New criteria set', exact: true });
  await form
    .getByRole('textbox', { name: 'Criteria title', exact: true })
    .fill('Owned confidential unsaved criteria');
  await form.getByRole('checkbox', { name: 'Owned criteria context.txt', exact: true }).check();
  await control.setSourceAccess(seed.matter.id, seed.dependencyId, false);
  await focusAgain(page);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Review work is unavailable' }),
  ).toBeVisible();
  await noDisclosure(page, 'Owned confidential unsaved criteria');
});

test('a lost cell save blocks same-document Back and competing navigation until exact replay', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'pending table navigation');
  await page.goto(`/?matter=${seed.matter.id}&view=overview`);
  await page
    .getByRole('navigation', { name: 'Matter sections', exact: true })
    .getByRole('link', { name: 'Reviews', exact: true })
    .click();
  await page.getByRole('button', { name: 'Review tables', exact: true }).click();
  await workspace(page)
    .getByRole('link', { name: new RegExp(seed.detail.table.title, 'u') })
    .click();
  await openCell(page, seed.detail, seed.documentId);
  await authorAnswer(page, 'Owned pending navigation answer', seed.span.id);
  const gate = await responseGate(
    page,
    `/api${cellPath(seed.detail, seed.documentId, seed.detail.criteriaVersion.criteria[0]!.id)}/change`,
    'POST',
  );
  try {
    await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await gate.abortDelivery();
    const retry = page.getByRole('button', { name: 'Retry same operation', exact: true });
    await expect(retry).toBeEnabled();
    const pendingUrl = page.url();
    await page.goBack();
    await expect(page).toHaveURL(pendingUrl);
    await expect(retry).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Review cases', exact: true })).toBeDisabled();
    const myWork = page.getByRole('link', { name: 'My work', exact: true });
    await expect(myWork).toHaveAttribute('aria-disabled', 'true');
    await myWork.click({ force: true });
    await expect(page).toHaveURL(pendingUrl);
    await retry.click();
    await expect(retry).toHaveCount(0);
    expect((await currentTable(page, seed.detail)).table.revision).toBe(1);
    await myWork.click();
    await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
  } finally {
    await gate.dispose();
  }
});

test('returning to a retained criteria draft reauthorizes its sources across review modes', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'criteria mode access');
  await page.goto(`/?matter=${seed.matter.id}&view=reviews`);
  await page.getByRole('button', { name: 'Criteria library', exact: true }).click();
  await page.getByRole('button', { name: 'New criteria set', exact: true }).click();
  const form = page.getByRole('form', { name: 'New criteria set', exact: true });
  await form
    .getByRole('textbox', { name: 'Criteria title', exact: true })
    .fill('Owned confidential mode-switch draft');
  await form.getByRole('checkbox', { name: 'Owned criteria context.txt', exact: true }).check();
  await page.getByRole('button', { name: 'Review tables', exact: true }).click();
  await expect(
    workspace(page).getByRole('region', { name: 'Saved review tables', exact: true }),
  ).toBeVisible();
  const needle = 'Owned confidential mode-switch draft';
  await noDisclosure(page, needle);
  await page.locator('.review-tables').evaluate((root, text) => {
    const state = { forbidden: false };
    const contains = (node: Node) => {
      if ((node.textContent ?? '').includes(text)) return true;
      const fields =
        node instanceof Element ? [node, ...node.querySelectorAll('input,textarea')] : [];
      return fields.some(
        (element) =>
          (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
          element.value.includes(text),
      );
    };
    const observer = new MutationObserver((records) => {
      state.forbidden ||= contains(root);
      for (const record of records)
        for (const node of record.addedNodes) state.forbidden ||= contains(node);
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    Object.assign(window, { tableDisclosureWatch: { observer, state } });
  }, needle);
  const gate = await responseGate(page, `/api/matters/${seed.matter.id}/review-tables`, 'GET');
  const observed = async () =>
    page.evaluate(() => {
      const watch = (
        window as Window & {
          tableDisclosureWatch?: { observer: MutationObserver; state: { forbidden: boolean } };
        }
      ).tableDisclosureWatch;
      if (!watch) throw new Error('The table disclosure observer is missing.');
      return watch.state.forbidden;
    });
  try {
    await control.setSourceAccess(seed.matter.id, seed.dependencyId, false);
    await page.getByRole('button', { name: 'Criteria library', exact: true }).click();
    await gate.captured();
    await expect(
      page.getByRole('status', { name: 'Checking review table access', exact: true }),
    ).toBeVisible();
    await noDisclosure(page, needle);
    expect(await observed()).toBe(false);
    await gate.release();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Review work is unavailable' }),
    ).toBeVisible();
    await noDisclosure(page, needle);
    expect(await observed()).toBe(false);
  } finally {
    await gate.dispose();
    await page.evaluate(() =>
      (
        window as Window & { tableDisclosureWatch?: { observer: MutationObserver } }
      ).tableDisclosureWatch?.observer.disconnect(),
    );
  }
});

test('a stale same-cell save preserves the newer server answer and exposes a revision conflict', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'cell conflict');
  await openTable(page, seed.detail);
  await openCell(page, seed.detail, seed.documentId);
  await authorAnswer(page, 'Owned stale browser answer', seed.span.id);
  const criterion = seed.detail.criteriaVersion.criteria[0]!.id;
  await changeCell(page, seed.detail, seed.documentId, criterion, {
    kind: 'answer',
    expectedRevision: 0,
    answer: { state: 'interpretation', rationale: 'Owned newer server answer must survive.' },
  });
  await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Reload the current record before another change.' }),
  ).toBeVisible();
  const saved = (await currentTable(page, seed.detail)).cells.find(
    (cell) => cell.rowDocumentVersionId === seed.documentId && cell.criterionId === criterion,
  )!;
  expect(saved.revision).toBe(1);
  expect(saved.answer).toEqual({
    state: 'interpretation',
    rationale: 'Owned newer server answer must survive.',
  });
  await expect(page.getByRole('button', { name: 'Retry same operation', exact: true })).toHaveCount(
    0,
  );
  await openCell(page, seed.detail, seed.documentId);
  await expect(
    inspector(page).getByRole('textbox', { name: 'Rationale', exact: true }),
  ).toHaveValue('Owned newer server answer must survive.');
});

test('authorized focus return retains the exact cell draft, while a newer saved revision replaces it', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'retained cell draft');
  await changeCell(
    page,
    seed.detail,
    seed.documentId,
    seed.detail.criteriaVersion.criteria[0]!.id,
    {
      kind: 'answer',
      expectedRevision: 0,
      answer: {
        state: 'answered',
        value: { type: 'text', text: 'Owned initial saved answer' },
        spanIds: [seed.span.id],
        rationale: 'Owned initial inspection.',
      },
    },
  );
  await openTable(page, seed.detail);
  await openCell(page, seed.detail, seed.documentId);
  await inspector(page)
    .getByRole('textbox', { name: 'Reviewer note', exact: true })
    .fill('Owned unsaved reviewer note');
  await authorAnswer(page, 'Owned unsaved tab-return correction', seed.span.id);
  const session = await responseGate(page, '/api/session', 'GET');
  try {
    await focusAgain(page);
    await session.captured();
    await expect(inspector(page)).not.toBeVisible();
    await session.release();
    await expect(
      inspector(page).getByRole('textbox', { name: 'Answer value', exact: true }),
    ).toHaveValue('Owned unsaved tab-return correction');
    await expect(
      inspector(page).getByRole('textbox', { name: 'Reviewer note', exact: true }),
    ).toHaveValue('Owned unsaved reviewer note');
    await expect(inspector(page).locator(`input[data-span-id="${seed.span.id}"]`)).toBeChecked();
    await changeCell(
      page,
      seed.detail,
      seed.documentId,
      seed.detail.criteriaVersion.criteria[0]!.id,
      {
        kind: 'answer',
        expectedRevision: 1,
        answer: {
          state: 'answered',
          value: { type: 'text', text: 'Owned newer saved source answer' },
          spanIds: [seed.span.id],
          rationale: 'Owned later revision.',
        },
      },
    );
    await focusAgain(page);
    await expect(
      inspector(page).getByRole('textbox', { name: 'Answer value', exact: true }),
    ).toHaveValue('Owned newer saved source answer');
    await expect(
      inspector(page).getByRole('textbox', { name: 'Reviewer note', exact: true }),
    ).toHaveValue('');
  } finally {
    await session.dispose();
  }
});

test('a visible unsaved answer cannot receive a decision for its older saved version', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'dirty answer decision');
  const criterion = seed.detail.criteriaVersion.criteria[0]!.id;
  await changeCell(page, seed.detail, seed.documentId, criterion, {
    kind: 'answer',
    expectedRevision: 0,
    answer: {
      state: 'answered',
      value: { type: 'text', text: 'Owned saved original answer' },
      spanIds: [seed.span.id],
      rationale: 'Owned saved inspection.',
    },
  });
  await openTable(page, seed.detail);
  await openCell(page, seed.detail, seed.documentId);
  await inspector(page)
    .getByRole('textbox', { name: 'Answer value', exact: true })
    .fill('Owned unsaved replacement answer');
  await expect(
    inspector(page).getByRole('button', { name: 'Record decision', exact: true }),
  ).toBeDisabled();
  const before = (await currentTable(page, seed.detail)).cells.find(
    (cell) => cell.rowDocumentVersionId === seed.documentId && cell.criterionId === criterion,
  )!;
  expect(before.decision).toBeNull();
  expect(before.answerVersion).toBe(1);
  await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
  await revision(page, seed.detail, seed.documentId, criterion, 2);
  await expect(
    inspector(page).getByRole('button', { name: 'Record decision', exact: true }),
  ).toBeEnabled();
  await inspector(page)
    .getByRole('combobox', { name: 'Decision', exact: true })
    .selectOption('accepted');
  await inspector(page).getByRole('button', { name: 'Record decision', exact: true }).click();
  await revision(page, seed.detail, seed.documentId, criterion, 3);
  const saved = (await currentTable(page, seed.detail)).cells.find(
    (cell) => cell.rowDocumentVersionId === seed.documentId && cell.criterionId === criterion,
  )!;
  expect(saved.answerVersion).toBe(2);
  expect(saved.decision?.answerVersion).toBe(2);
  expect(saved.answer.state === 'answered' ? saved.answer.value : null).toEqual({
    type: 'text',
    text: 'Owned unsaved replacement answer',
  });
});

test('lost criteria creation followed by dependency revocation evicts the frozen command and draft', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'criteria uncertain revocation');
  await page.goto(`/?matter=${seed.matter.id}&view=reviews`);
  await page.getByRole('button', { name: 'Criteria library', exact: true }).click();
  await page.getByRole('button', { name: 'New criteria set', exact: true }).click();
  const form = page.getByRole('form', { name: 'New criteria set', exact: true });
  await form
    .getByRole('textbox', { name: 'Criteria title', exact: true })
    .fill('Owned confidential uncertain criteria');
  await form
    .getByRole('textbox', { name: 'Provenance', exact: true })
    .fill('Owned source-derived criteria.');
  await form
    .getByRole('textbox', { name: 'Question text', exact: true })
    .fill('Owned restricted question wording');
  await form.getByRole('checkbox', { name: 'Owned criteria context.txt', exact: true }).check();
  const gate = await responseGate(page, `/api/matters/${seed.matter.id}/criteria-sets`, 'POST');
  try {
    await form.getByRole('button', { name: 'Save criteria set', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await gate.abortDelivery();
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toBeEnabled();
    await control.setSourceAccess(seed.matter.id, seed.dependencyId, false);
    await focusAgain(page);
    await expect(
      page.getByRole('alert').filter({ hasText: 'Review work is unavailable' }),
    ).toBeVisible();
    await noDisclosure(page, 'Owned confidential uncertain criteria');
    await noDisclosure(page, 'Owned restricted question wording');
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toHaveCount(0);
    await page.getByRole('link', { name: 'My work', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
  } finally {
    await gate.dispose();
  }
});

test('late save acknowledgement after sign-out cannot restore a private table or block fresh navigation', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'late table save logout');
  await openTable(page, seed.detail);
  await openCell(page, seed.detail, seed.documentId);
  await authorAnswer(page, 'Owned private late acknowledgement', seed.span.id);
  const gate = await responseGate(
    page,
    `/api${cellPath(seed.detail, seed.documentId, seed.detail.criteriaVersion.criteria[0]!.id)}/change`,
    'POST',
  );
  try {
    await inspector(page).getByRole('button', { name: 'Save answer', exact: true }).click();
    await gate.captured();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Open local workspace', exact: true }),
    ).toBeVisible();
    await gate.release();
    await noDisclosure(page, 'Owned private late acknowledgement');
    await noDisclosure(page, seed.detail.table.title);
    await page.getByRole('button', { name: 'Open local workspace', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'All matters', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'My work', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
  } finally {
    await gate.dispose();
  }
});

test('a schema-valid table response for a different identity is rejected before disclosure', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'wrong table response');
  const path = `/api${tablePath(seed.matter.id, seed.detail.table.id)}`;
  const matcher = (url: URL) => url.pathname === path;
  await page.route(matcher, async (route) => {
    const upstream = await route.fetch();
    const body = parseContract('review-table-response', await upstream.json());
    body.table.table.id = randomUUID();
    body.table.table.title = 'Owned foreign table should stay hidden';
    parseContract('review-table-response', body);
    await route.fulfill({ response: upstream, json: body });
    await upstream.dispose();
  });
  try {
    await page.goto(tableHref(seed.detail));
    await expect(
      page.getByRole('alert').filter({ hasText: 'Review work is unavailable' }),
    ).toBeVisible();
    await noDisclosure(page, 'Owned foreign table should stay hidden');
  } finally {
    await page.unroute(matcher);
  }
});

test('late exact table responses cannot replace a different selected table', async ({ page }) => {
  await signIn(page);
  const first = await seedTable(page, 'late first table');
  const second = await seedTable(page, 'late second table');
  const gate = await responseGate(
    page,
    `/api${tablePath(first.matter.id, first.detail.table.id)}`,
    'GET',
  );
  try {
    await page.goto(tableHref(first.detail));
    await gate.captured();
    await openTable(page, second.detail);
    await gate.release();
    await expect(
      workspace(page).getByRole('heading', { name: second.detail.table.title, exact: true }),
    ).toBeVisible();
    await noDisclosure(page, first.detail.table.title);
    expect(new URL(page.url()).searchParams.get('table')).toBe(second.detail.table.id);
  } finally {
    await gate.dispose();
  }
});

test('an unavailable explicit table stays unavailable without falling back to another saved table', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'missing exact table');
  await page.goto(`/?matter=${seed.matter.id}&view=reviews&table=${randomUUID()}`);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Review work is unavailable' }),
  ).toBeVisible();
  await noDisclosure(page, seed.detail.table.title);
});

test('populated review tables support keyboard inspection and usable desktop, tablet and phone layouts', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'responsive table');
  await changeCell(
    page,
    seed.detail,
    seed.documentId,
    seed.detail.criteriaVersion.criteria[0]!.id,
    {
      kind: 'answer',
      expectedRevision: 0,
      answer: {
        state: 'answered',
        value: { type: 'text', text: unicodeQuote },
        spanIds: [seed.span.id],
        rationale: 'Owned responsive review observation.',
      },
    },
  );
  await openTable(page, seed.detail);
  const first = page.locator('[data-grid-cell]').first();
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-grid-cell]').nth(1)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(first).toBeFocused();
  const capture =
    process.env.LEGAL_BROWSER_TABLE_CAPTURE === '1' && surface === 'built' && !process.env.CI;
  const directory = resolve('.artifacts/review-tables-design');
  if (capture) await mkdir(directory, { recursive: true });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoOverflow(page);
    if (capture)
      await page.screenshot({ path: resolve(directory, `table-${width}.png`), fullPage: true });
    await openCell(page, seed.detail, seed.documentId);
    await expect(
      inspector(page).getByRole('textbox', { name: 'Answer value', exact: true }),
    ).toHaveValue(unicodeQuote);
    await expectNoOverflow(page);
    if (width === 390) {
      const bounds = await inspector(page)
        .getByRole('button', { name: 'Save answer', exact: true })
        .boundingBox();
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
    }
    if (capture)
      await page.screenshot({
        path: resolve(directory, `inspection-${width}.png`),
        fullPage: true,
      });
    if (width === 390) {
      await inspector(page).getByRole('button', { name: 'Back to table', exact: true }).click();
      await expect(
        cellButton(page, seed.documentId, seed.detail.criteriaVersion.criteria[0]!.id),
      ).toBeFocused();
    }
    await openTable(page, seed.detail);
  }
  await page.getByRole('button', { name: 'Criteria library', exact: true }).click();
  await page.getByRole('button', { name: 'New criteria set', exact: true }).click();
  await page
    .getByRole('form', { name: 'New criteria set', exact: true })
    .getByRole('textbox', { name: 'Criteria title', exact: true })
    .fill('Owned reusable review criteria');
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoOverflow(page);
    if (capture)
      await page.screenshot({ path: resolve(directory, `criteria-${width}.png`), fullPage: true });
  }
});
