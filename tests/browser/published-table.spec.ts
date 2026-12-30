import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page, Route } from '@playwright/test';
import {
  parseContract,
  type PublishedReviewTableMutation,
  type ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import {
  createMatter,
  get,
  post,
  saveSpan,
  unicodeQuote,
  unicodeText,
  uploadDocx,
  uploadText,
} from './support/api.js';
import type { BrowserControl } from './support/control.js';
import { responseGate } from './support/response-gate.js';
import { currentTable, tableHref } from './support/review-tables.js';
import { expectNoOverflow, signIn } from './support/ui.js';

const firmHref = (id: string) => `/?view=library&scope=firm&item=${id}&version=1`;
const inspection = (page: Page) =>
  page.getByRole('region', { name: 'Firm criteria version', exact: true });
const form = (page: Page) =>
  page.getByRole('form', { name: 'Create table from published criteria', exact: true });
const summary = (page: Page) =>
  form(page).getByRole('region', { name: 'Review table summary', exact: true });
const tableWorkspace = (page: Page) =>
  page.getByRole('region', { name: 'Matter review tables', exact: true });
const inputPath = (matter: string) => `/api/matters/${matter}/review-table-inputs`;
const createPath = (matter: string) => `/api/matters/${matter}/review-tables/from-library`;
const focusAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const ordered = (inputs: readonly ReviewInputDocument[]) =>
  [...inputs].sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId));
// Identity, rather than a duplicate filename's position, selects the original being reviewed.
const sourceRow = (page: Page, id: string) =>
  form(page)
    .locator('.published-table-source')
    .filter({ has: page.getByText(id, { exact: true }) });

async function publisher<T>(control: BrowserControl, work: () => Promise<T>): Promise<T> {
  await control.setLibraryPublisher(true);
  try {
    return await work();
  } finally {
    await control.setLibraryPublisher(false);
  }
}

/** Real publication, identity policy, ingestion worker and metadata; no authorization mocks. */
async function seed(page: Page, control: BrowserControl, count = 2) {
  const label = `Owned workflow ${randomUUID().slice(0, 8)}`;
  const input = {
    itemId: randomUUID(),
    operationId: randomUUID(),
    title: `${label} criteria`,
    instructions: 'Inspect the exact owned source and preserve uncertainty.',
    provenance: 'Original synthetic workflow questions, not a legal precedent.',
    permissionStatement: 'Original fixture questions permitted for synthetic firm reuse.',
    authorshipAttested: true as const,
    criteria: [
      { id: randomUUID(), question: 'Owned notice wording', answerType: 'text' as const },
      { id: randomUUID(), question: 'Owned human observation', answerType: 'boolean' as const },
    ],
  };
  const publication = await publisher(control, () =>
    post(page, 'firm-criteria-mutation', '/library/firm-criteria', input, 200),
  );
  const matter = await createMatter(page, label);
  const documents: string[] = [];
  const names: string[] = [];
  for (let index = 0; index < count; index++) {
    const filename =
      count > 2 && index < 2
        ? `${label} duplicate.txt`
        : `${label} source ${index + 1}.${index === 1 && count === 2 ? 'docx' : 'txt'}`;
    names.push(filename);
    documents.push(
      index === 1 && count === 2
        ? await uploadDocx(page, matter.id, filename)
        : await uploadText(page, matter.id, filename, `${unicodeText}Owned version ${index}.\n`),
    );
  }
  const metadata = await get(
    page,
    'review-table-input-list',
    `/matters/${matter.id}/review-table-inputs`,
  );
  expect(metadata.items).toHaveLength(count);
  return { input, publication, matter, documents, names, metadata, title: `${label} table` };
}
type Seed = Awaited<ReturnType<typeof seed>>;

async function openForm(page: Page, fixture: Seed, matter = fixture.matter.id) {
  await page.goto(firmHref(fixture.input.itemId));
  await expect(
    inspection(page).getByRole('combobox', { name: 'Firm criteria version', exact: true }),
  ).toHaveValue('1');
  await expect(page.getByRole('button', { name: 'Publish criteria', exact: true })).toHaveCount(0);
  if (matter)
    await inspection(page)
      .getByRole('combobox', { name: 'Destination matter', exact: true })
      .selectOption(matter);
  await inspection(page).getByRole('button', { name: 'Create review table', exact: true }).click();
  await expect(
    form(page).getByRole('heading', { name: 'Create review table', exact: true }),
  ).toBeFocused();
}
async function choose(page: Page, fixture: Seed, ids = fixture.documents) {
  await form(page).getByRole('textbox', { name: 'Table title', exact: true }).fill(fixture.title);
  for (const id of ids) await sourceRow(page, id).getByRole('checkbox').check();
}
async function create(page: Page, fixture: Seed) {
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === createPath(fixture.matter.id) &&
      response.request().method() === 'POST',
  );
  await form(page).getByRole('button', { name: 'Create table', exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(200);
  const result = parseContract('published-review-table-mutation', await response.json());
  await expect(page).toHaveURL(tableHref(result.table));
  await expect(
    tableWorkspace(page).getByRole('heading', { name: fixture.title, exact: true }),
  ).toBeVisible();
  return result;
}
async function oneEffect(page: Page, fixture: Seed, result: PublishedReviewTableMutation) {
  const copies = await get(
    page,
    'review-criteria-list',
    `/matters/${fixture.matter.id}/criteria-sets`,
  );
  const tables = await get(
    page,
    'review-table-list',
    `/matters/${fixture.matter.id}/review-tables`,
  );
  expect(copies.sets.map((set) => set.id)).toEqual([result.origin.criteriaSetId]);
  expect(tables.tables.map((table) => table.id)).toEqual([result.table.table.id]);
  const { origin } = await get(
    page,
    'firm-criteria-adoption-response',
    `/matters/${fixture.matter.id}/criteria-sets/${result.origin.criteriaSetId}/library-origin`,
  );
  expect(origin).toEqual(result.origin);
}
async function withdraw(page: Page, control: BrowserControl, fixture: Seed, expectedRevision = 1) {
  return publisher(control, () =>
    post(
      page,
      'firm-criteria-mutation',
      `/library/firm-criteria/${fixture.input.itemId}/withdraw`,
      {
        operationId: randomUUID(),
        expectedRevision,
        version: 1,
        sha256: fixture.publication.firmCriteria.versions[0]!.sha256,
        note: 'Owned regression retirement; existing saved tables remain valid.',
      },
      200,
    ),
  );
}
async function noDisclosure(page: Page, needles: string[]) {
  await expect
    .poll(() =>
      page.locator('body').evaluate((root, protectedText) => {
        const values = Array.from(root.querySelectorAll('input,textarea')).map((node) =>
          node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement ? node.value : '',
        );
        return protectedText.every(
          (text) =>
            !(root.textContent ?? '').includes(text) &&
            values.every((value) => !value.includes(text)),
        );
      }, needles),
    )
    .toBe(true);
}
async function watchDisclosure(page: Page, needles: string[]) {
  await page.evaluate((protectedText) => {
    const state = { seen: false };
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const added of record.addedNodes)
          state.seen ||= protectedText.some((text) => (added.textContent ?? '').includes(text));
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    Object.assign(window, { workflowDisclosureWatch: { observer, state } });
  }, needles);
  return () =>
    page.evaluate(() => {
      const watch = (
        window as Window & {
          workflowDisclosureWatch?: { observer: MutationObserver; state: { seen: boolean } };
        }
      ).workflowDisclosureWatch;
      if (!watch) throw new Error('The owned disclosure observer is unavailable.');
      watch.observer.disconnect();
      return watch.state.seen;
    });
}

test('ordinary reader creates an exact two-source table, records human evidence and retains v1 after publication changes', async ({
  page,
  control,
}) => {
  await signIn(page);
  const fixture = await seed(page, control);
  const span = await saveSpan(page, fixture.matter.id, fixture.documents[0]!, unicodeQuote);
  expect((await get(page, 'firm-criteria-list', '/library/firm-criteria')).canPublish).toBe(false);
  await openForm(page, fixture);
  await choose(page, fixture);
  await expect(summary(page)).toContainText('2 documents × 2 questions · 4 unanswered cells');
  const result = await create(page, fixture);
  expect(result.table.table.inputDocuments).toEqual(
    ordered(fixture.metadata.items.map((row) => row.input)),
  );
  expect(result.table.cells).toHaveLength(4);
  expect(
    result.table.cells.every((cell) => cell.answer.state === 'unanswered' && cell.revision === 0),
  ).toBe(true);
  expect(result.origin.itemVersion).toBe(1);
  expect(result.origin.itemSha256).toBe(fixture.publication.firmCriteria.versions[0]!.sha256);
  expect(result.origin.criteriaSha256).toBe(result.table.criteriaVersion.sha256);
  expect(result.origin.criteriaSha256).not.toBe(result.origin.itemSha256);
  await oneEffect(page, fixture, result);
  const criterion = result.table.criteriaVersion.criteria[0]!.id;
  await page
    .locator(
      `button[data-row-id="${fixture.documents[0]}"][data-criterion-id="${criterion}"]:visible`,
    )
    .click();
  const cell = page.getByRole('region', { name: 'Cell inspection', exact: true });
  await cell.getByRole('textbox', { name: 'Answer value', exact: true }).fill(unicodeQuote);
  await cell.locator(`input[data-span-id="${span.id}"]`).check();
  await cell
    .getByRole('textbox', { name: 'Rationale', exact: true })
    .fill('Owned manual inspection, not an automated assessment.');
  await cell.getByRole('button', { name: 'Save answer', exact: true }).click();
  await expect
    .poll(
      async () =>
        (await currentTable(page, result.table)).cells.find(
          (row) =>
            row.rowDocumentVersionId === fixture.documents[0] && row.criterionId === criterion,
        )?.revision,
    )
    .toBe(1);
  await publisher(control, () => {
    const { itemId, ...authored } = fixture.input;
    return post(
      page,
      'firm-criteria-mutation',
      `/library/firm-criteria/${itemId}/versions`,
      {
        ...authored,
        operationId: randomUUID(),
        expectedRevision: 1,
        instructions: 'Owned later version must not retarget an existing table.',
      },
      200,
    );
  });
  await withdraw(page, control, fixture, 2);
  await page.reload();
  await expect(
    tableWorkspace(page).getByRole('heading', { name: fixture.title, exact: true }),
  ).toBeVisible();
  const retained = await currentTable(page, result.table);
  expect(retained.table).toMatchObject({
    criteriaVersion: 1,
    criteriaSha256: result.origin.criteriaSha256,
    inputDocuments: result.table.table.inputDocuments,
  });
  expect(retained.criteriaVersion).toEqual(result.table.criteriaVersion);
  expect(
    retained.cells.find(
      (row) => row.rowDocumentVersionId === fixture.documents[0] && row.criterionId === criterion,
    )?.answer,
  ).toMatchObject({
    state: 'answered',
    value: { type: 'text', text: unicodeQuote },
    spanIds: [span.id],
  });
  await oneEffect(page, fixture, result);
});

for (const mode of ['lost', 'malformed'] as const)
  test(`${mode} committed table response retains both exact operations and retry confirms one effect`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const fixture = await seed(page, control);
    await openForm(page, fixture);
    await choose(page, fixture);
    const requests: unknown[] = [];
    page.on('request', (request) => {
      if (
        new URL(request.url()).pathname === createPath(fixture.matter.id) &&
        request.method() === 'POST'
      )
        requests.push(request.postDataJSON());
    });
    let gate: Awaited<ReturnType<typeof responseGate>> | undefined;
    const committed: PublishedReviewTableMutation[] = [];
    const matcher = (url: URL) => url.pathname === createPath(fixture.matter.id);
    const handler = async (route: Route) => {
      if (route.request().method() !== 'POST' || committed.length) {
        await route.fallback();
        return;
      }
      const upstream = await route.fetch({
        headers: {
          ...(await route.request().allHeaders()),
          Origin: new URL(page.url()).origin,
          'Sec-Fetch-Site': 'same-origin',
        },
      });
      try {
        expect(upstream.status()).toBe(200);
        const actual = parseContract('published-review-table-mutation', await upstream.json());
        committed.push(actual);
        const corrupted = { ...actual, origin: { ...actual.origin, itemSha256: 'f'.repeat(64) } };
        parseContract('published-review-table-mutation', corrupted);
        await route.fulfill({ response: upstream, json: corrupted });
      } finally {
        await upstream.dispose();
      }
    };
    try {
      if (mode === 'lost')
        gate = await responseGate(page, createPath(fixture.matter.id), 'POST', {
          sameOriginPost: true,
        });
      else await page.route(matcher, handler);
      await form(page).getByRole('button', { name: 'Create table', exact: true }).click();
      if (gate) {
        const captured = await gate.captured();
        expect(captured.status).toBe(200);
        committed.push(parseContract('published-review-table-mutation', captured.body));
        await gate.abortDelivery();
        await gate.dispose();
        gate = undefined;
      }
      await expect(page.getByText(/The save outcome is unconfirmed/)).toBeVisible();
      expect(new URL(page.url()).searchParams.get('table')).toBeNull();
      await expect(
        form(page).getByRole('button', { name: 'Create table', exact: true }),
      ).toBeDisabled();
      await focusAgain(page);
      await expect(
        page.getByRole('button', { name: 'Retry saved request', exact: true }),
      ).toBeEnabled();
      await page.getByRole('button', { name: 'Retry saved request', exact: true }).click();
      await expect(page).toHaveURL(tableHref(committed[0]!.table));
      expect(requests).toHaveLength(2);
      expect(requests[1]).toEqual(requests[0]);
      const intent = parseContract('create-published-review-table-input', requests[0]);
      expect(
        new Set([
          intent.operationId,
          intent.adoptionOperationId,
          intent.tableId,
          intent.criteriaSetId,
        ]).size,
      ).toBe(4);
      await oneEffect(page, fixture, committed[0]!);
    } finally {
      await gate?.dispose();
      if (mode === 'malformed') await page.unroute(matcher, handler);
    }
  });

test('lost commit followed by withdrawal checks the original requested table without creating another', async ({
  page,
  control,
}) => {
  await signIn(page);
  const fixture = await seed(page, control);
  await openForm(page, fixture);
  await choose(page, fixture);
  const gate = await responseGate(page, createPath(fixture.matter.id), 'POST', {
    sameOriginPost: true,
  });
  try {
    await form(page).getByRole('button', { name: 'Create table', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(200);
    const result = parseContract('published-review-table-mutation', captured.body);
    await gate.abortDelivery();
    await gate.dispose();
    await expect(
      page.getByRole('button', { name: 'Retry saved request', exact: true }),
    ).toBeEnabled();
    await withdraw(page, control, fixture);
    await page.getByRole('button', { name: 'Retry saved request', exact: true }).click();
    await expect(
      page.getByText(/A previous response may have been lost after the table was created/),
    ).toBeVisible();
    const check = page.getByRole('link', { name: 'Check requested table', exact: true });
    await expect(check).toHaveAttribute('href', tableHref(result.table));
    await check.click();
    await expect(
      tableWorkspace(page).getByRole('heading', { name: fixture.title, exact: true }),
    ).toBeVisible();
    await oneEffect(page, fixture, result);
  } finally {
    await gate.dispose();
  }
});

test('revoking a selected source evicts its metadata and exact selection on focus', async ({
  page,
  control,
}) => {
  await signIn(page);
  const fixture = await seed(page, control);
  await openForm(page, fixture);
  await choose(page, fixture);
  const denied = fixture.metadata.items.find(
    (row) => row.input.documentVersionId === fixture.documents[0],
  )!;
  try {
    await control.setSourceAccess(fixture.matter.id, fixture.documents[0]!, false);
    await focusAgain(page);
    await expect(sourceRow(page, fixture.documents[1]!).getByRole('checkbox')).toBeVisible();
    await noDisclosure(page, [
      fixture.names[0]!,
      denied.input.documentVersionId,
      denied.input.extractionVersionId,
    ]);
    await expect(form(page).getByRole('checkbox', { checked: true })).toHaveCount(0);
    await expect(summary(page)).toContainText('0 documents × 2 questions · 0 unanswered cells');
    await expect(
      form(page).getByRole('button', { name: 'Create table', exact: true }),
    ).toBeDisabled();
    expect(
      (await get(page, 'review-table-list', `/matters/${fixture.matter.id}/review-tables`)).tables,
    ).toHaveLength(0);
  } finally {
    await control.setSourceAccess(fixture.matter.id, fixture.documents[0]!, true);
  }
});

test('ordinary reader keeps the same exact draft through current-identity focus refreshes', async ({
  page,
  control,
}) => {
  await signIn(page);
  const fixture = await seed(page, control);
  await openForm(page, fixture);
  await choose(page, fixture, [fixture.documents[0]!]);
  for (let count = 0; count < 2; count++) {
    const refreshed = page.waitForResponse(
      (response) => new URL(response.url()).pathname === inputPath(fixture.matter.id),
    );
    await focusAgain(page);
    expect((await refreshed).status()).toBe(200);
    await expect(form(page).getByRole('textbox', { name: 'Table title', exact: true })).toHaveValue(
      fixture.title,
    );
    await expect(sourceRow(page, fixture.documents[0]!).getByRole('checkbox')).toBeChecked();
    await expect(summary(page)).toContainText('1 document × 2 questions · 2 unanswered cells');
    expect((await get(page, 'firm-criteria-list', '/library/firm-criteria')).canPublish).toBe(
      false,
    );
  }
  await create(page, fixture);
});

test('delayed old-matter inputs cannot replace the new matter or its exact selection', async ({
  page,
  control,
}) => {
  await signIn(page);
  const fixture = await seed(page, control);
  const other = await createMatter(page, 'Owned second workflow destination');
  const otherId = await uploadText(
    page,
    other.id,
    `Owned other ${randomUUID().slice(0, 8)}.txt`,
    unicodeText,
  );
  const gate = await responseGate(page, inputPath(fixture.matter.id), 'GET');
  try {
    await openForm(page, fixture);
    expect((await gate.captured()).status).toBe(200);
    await form(page)
      .getByRole('combobox', { name: 'Destination matter', exact: true })
      .selectOption(other.id);
    await sourceRow(page, otherId).getByRole('checkbox').check();
    const observed = await watchDisclosure(page, fixture.names);
    await gate.release();
    await noDisclosure(page, fixture.names);
    expect(await observed()).toBe(false);
    await expect(
      form(page).getByRole('combobox', { name: 'Destination matter', exact: true }),
    ).toHaveValue(other.id);
    await expect(sourceRow(page, otherId).getByRole('checkbox')).toBeChecked();
  } finally {
    await gate.dispose();
  }
});

test('delayed workflow metadata cannot return after real sign-out', async ({ page, control }) => {
  await signIn(page);
  const fixture = await seed(page, control);
  const gate = await responseGate(page, inputPath(fixture.matter.id), 'GET');
  try {
    await openForm(page, fixture);
    expect((await gate.captured()).status).toBe(200);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Open local workspace', exact: true }),
    ).toBeVisible();
    const observed = await watchDisclosure(page, [fixture.input.title, ...fixture.names]);
    await gate.release();
    await noDisclosure(page, [fixture.input.title, ...fixture.names]);
    expect(await observed()).toBe(false);
    await expect(form(page)).toHaveCount(0);
  } finally {
    await gate.dispose();
  }
});

test('schema-valid wrong-scope metadata delivery is rejected before disclosure and can refresh safely', async ({
  page,
  control,
}) => {
  await signIn(page);
  const fixture = await seed(page, control);
  const other = await createMatter(page, 'Owned mismatched metadata destination');
  const hiddenName = `Owned wrong-scope ${randomUUID().slice(0, 8)}.txt`;
  await uploadText(page, other.id, hiddenName, unicodeText);
  const foreign = await get(
    page,
    'review-table-input-list',
    `/matters/${other.id}/review-table-inputs`,
  );
  const corrupted = parseContract('review-table-input-list', {
    ...foreign,
    matterId: fixture.matter.id,
  });
  const matcher = (url: URL) => url.pathname === inputPath(fixture.matter.id);
  const handler = async (route: Route) => {
    const upstream = await route.fetch();
    try {
      expect(upstream.status()).toBe(200);
      parseContract('review-table-input-list', await upstream.json());
      // Diagnostic delivery corruption only. The top-level scope looks right, but
      // rows from another real authorized matter must still be rejected as a whole.
      await route.fulfill({ response: upstream, json: corrupted });
    } finally {
      await upstream.dispose();
    }
  };
  await page.route(matcher, handler);
  try {
    await openForm(page, fixture, '');
    const observed = await watchDisclosure(page, [hiddenName]);
    await form(page)
      .getByRole('combobox', { name: 'Destination matter', exact: true })
      .selectOption(fixture.matter.id);
    await expect(form(page).getByRole('alert')).toContainText('could not be verified');
    await noDisclosure(page, [hiddenName, ...fixture.names]);
    expect(await observed()).toBe(false);
    await expect(
      form(page).getByRole('button', { name: 'Create table', exact: true }),
    ).toBeDisabled();
    await page.unroute(matcher, handler);
    await form(page).getByRole('button', { name: 'Try documents again', exact: true }).click();
    await expect(sourceRow(page, fixture.documents[0]!).getByRole('checkbox')).toBeVisible();
    await noDisclosure(page, [hiddenName]);
  } finally {
    await page.unroute(matcher, handler);
  }
});

test('exact duplicate-name selection obeys bounds and remains keyboard accessible at desktop tablet and phone widths', async ({
  page,
  control,
  surface,
}) => {
  await signIn(page);
  const fixture = await seed(page, control, 9);
  await openForm(page, fixture);
  await expect(
    form(page).getByRole('button', { name: 'Create table', exact: true }),
  ).toBeDisabled();
  await form(page).getByRole('textbox', { name: 'Table title', exact: true }).fill(fixture.title);
  const first = sourceRow(page, fixture.documents[0]!).getByRole('checkbox');
  await first.focus();
  await page.keyboard.press('Space');
  await expect(first).toBeChecked();
  await expect(first).toHaveAccessibleDescription(`Document version ${fixture.documents[0]}`);
  for (const id of fixture.documents.slice(1, 8))
    await sourceRow(page, id).getByRole('checkbox').check();
  await expect(sourceRow(page, fixture.documents[8]!).getByRole('checkbox')).toBeDisabled();
  const search = form(page).getByRole('searchbox', { name: 'Find documents', exact: true });
  await search.fill('Owned unavailable filename');
  await expect(form(page).getByRole('checkbox')).toHaveCount(0);
  await expect(summary(page)).toContainText('8 documents × 2 questions · 16 unanswered cells');
  await search.fill('');
  for (const id of fixture.documents.slice(0, 8))
    await expect(sourceRow(page, id).getByRole('checkbox')).toBeChecked();
  const capture =
    surface === 'built' && process.env.LEGAL_BROWSER_WORKFLOW_CAPTURE === '1' && !process.env.CI;
  const folder = resolve('.artifacts/images/published-table');
  if (capture) await mkdir(folder, { recursive: true });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoOverflow(page);
    await expect(summary(page)).toContainText('16 unanswered cells');
    if (capture) {
      const heading = form(page).getByRole('heading', { name: 'Create review table', exact: true });
      await heading.evaluate((element) => element.focus({ preventScroll: true }));
      await page.locator('.library-workspace').evaluate((element) => {
        element.scrollTop = 0;
      });
      await expect(heading).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: resolve(folder, `published-table-built-${width}-form.png`),
        fullPage: false,
      });
      const submit = form(page).getByRole('button', { name: 'Create table', exact: true });
      await submit.scrollIntoViewIfNeeded();
      await expect(summary(page)).toBeInViewport({ ratio: 1 });
      await expect(submit).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: resolve(folder, `published-table-built-${width}-summary.png`),
        fullPage: false,
      });
    }
  }
  const result = await create(page, fixture);
  expect(result.table.table.inputDocuments.map((row) => row.documentVersionId).sort()).toEqual(
    fixture.documents.slice(0, 8).sort(),
  );
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoOverflow(page);
    if (capture)
      await page.screenshot({
        path: resolve(folder, `published-table-built-${width}-saved.png`),
        fullPage: true,
      });
  }
  await page.goBack();
  await expect(
    inspection(page).getByRole('combobox', { name: 'Firm criteria version', exact: true }),
  ).toHaveValue('1');
  await page.goForward();
  await expect(
    tableWorkspace(page).getByRole('heading', { name: fixture.title, exact: true }),
  ).toBeVisible();
});
