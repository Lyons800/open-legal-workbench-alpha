import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { createMatter, get, post, uploadText } from './support/api.js';
import { signIn, expectNoOverflow } from './support/ui.js';
import { responseGate } from './support/response-gate.js';

const collection = '/api/library/firm-criteria';
const href = (id: string, version = 1) => `/?view=library&scope=firm&item=${id}&version=${version}`;
const inspection = (page: Page) =>
  page.getByRole('region', { name: 'Firm criteria version', exact: true });
const picker = (page: Page) =>
  inspection(page).getByRole('combobox', { name: 'Firm criteria version', exact: true });
const label = () => `Owned firm criteria ${randomUUID().slice(0, 8)}`;
async function seed(page: Page) {
  const title = label();
  const input = {
    itemId: randomUUID(),
    operationId: randomUUID(),
    title,
    instructions: `Original ${title} instructions.`,
    provenance: 'Original synthetic browser criteria.',
    permissionStatement: 'Owned original questions permitted for synthetic firm reuse.',
    authorshipAttested: true,
    criteria: [
      { id: randomUUID(), question: 'Record the owned notice wording?', answerType: 'text' },
    ],
  };
  const result = await post(page, 'firm-criteria-mutation', '/library/firm-criteria', input, 200);
  return { input, result };
}
async function open(page: Page, id: string, version = 1) {
  await page.goto(href(id, version));
  await expect(picker(page)).toHaveValue(String(version));
}
async function noRetainedText(page: Page, text: string) {
  await expect
    .poll(() =>
      page
        .locator('body')
        .evaluate(
          (root, needle) =>
            (root.textContent ?? '').includes(needle) ||
            Array.from(root.querySelectorAll('input,textarea')).some(
              (node) =>
                (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) &&
                node.value.includes(needle),
            ),
          text,
        ),
    )
    .toBe(false);
}

test('publish, adopt into two matters, revise and withdraw preserve exact copies and tables', async ({
  page,
  control,
}) => {
  await signIn(page);
  await control.setLibraryPublisher(true);
  try {
    const title = label();
    const matters = await Promise.all([
      createMatter(page, `${title} A`),
      createMatter(page, `${title} B`),
    ]);
    const documents = await Promise.all(
      matters.map((matter) =>
        uploadText(
          page,
          matter.id,
          'Owned adoption source.txt',
          'SYNTHETIC ADOPTION INPUT\nA distinct original source for the manual table.\n',
        ),
      ),
    );
    await page.goto('/?view=library&scope=firm');
    await page.getByRole('button', { name: 'Publish criteria', exact: true }).click();
    const form = page.getByRole('form', { name: 'Publish firm criteria', exact: true });
    await form.getByRole('textbox', { name: 'Criteria title', exact: true }).fill(title);
    await form
      .getByRole('textbox', { name: 'Instructions', exact: true })
      .fill('Owned first version instructions.');
    await form
      .getByRole('textbox', { name: 'Provenance', exact: true })
      .fill('Original synthetic browser publication.');
    await form
      .getByRole('textbox', { name: 'Question text', exact: true })
      .fill('Which owned synthetic option is recorded?');
    await form.getByRole('combobox', { name: 'Answer type', exact: true }).selectOption('choice');
    await form
      .getByRole('textbox', { name: 'Choices, one per line', exact: true })
      .fill('Owned option A\nOwned option B');
    await form
      .getByRole('textbox', { name: 'Permission statement', exact: true })
      .fill('Original fixture questions authorized for this test.');
    await form.getByRole('checkbox').check();
    const publicationResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === collection && response.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Publish criteria', exact: true }).click();
    const publication = parseContract(
      'firm-criteria-mutation',
      await (await publicationResponse).json(),
    );
    const original = publication.firmCriteria.versions[0]!;
    await expect(picker(page)).toHaveValue('1');
    await expect(inspection(page).getByText('Owned option B', { exact: true })).toBeVisible();
    const copies = [];
    for (const matter of matters) {
      await inspection(page)
        .getByRole('combobox', { name: 'Destination matter', exact: true })
        .selectOption(matter.id);
      const saved = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === `/api/matters/${matter.id}/criteria-adoptions` &&
          response.request().method() === 'POST',
      );
      await inspection(page).getByRole('button', { name: 'Adopt version 1', exact: true }).click();
      copies.push(parseContract('firm-criteria-adoption-mutation', await (await saved).json()));
      await expect(
        page.getByRole('link', { name: 'Inspect matter copy', exact: true }),
      ).toBeVisible();
    }
    const tables = [];
    for (const [index, matter] of matters.entries())
      tables.push(
        (
          await post(
            page,
            'review-table-mutation',
            `/matters/${matter.id}/review-tables`,
            {
              tableId: randomUUID(),
              operationId: randomUUID(),
              title: `${title} table ${index}`,
              criteriaSetId: copies[index]!.criteria.set.id,
              criteriaVersion: 1,
              documentIds: [documents[index]!],
            },
            200,
          )
        ).table,
      );
    await inspection(page)
      .getByRole('button', { name: 'Publish new version', exact: true })
      .click();
    const revise = page.getByRole('form', { name: 'Publish new criteria version', exact: true });
    await revise
      .getByRole('textbox', { name: 'Instructions', exact: true })
      .fill('Owned second version instructions.');
    await revise.getByRole('checkbox').check();
    await revise.getByRole('button', { name: 'Publish new version', exact: true }).click();
    await expect(picker(page)).toHaveValue('2');
    await picker(page).selectOption('1');
    await expect(
      inspection(page).getByText('Owned first version instructions.', { exact: true }),
    ).toBeVisible();
    await inspection(page).getByRole('button', { name: 'Withdraw version 1', exact: true }).click();
    await inspection(page)
      .getByRole('textbox', { name: 'Withdrawal reason', exact: true })
      .fill('Owned retirement observation.');
    await inspection(page).getByRole('button', { name: 'Confirm withdrawal', exact: true }).click();
    await expect(
      inspection(page).getByText('Firm criteria · Withdrawn', { exact: true }),
    ).toBeVisible();
    await expect(
      inspection(page).getByRole('button', { name: 'Adopt version 1', exact: true }),
    ).toHaveCount(0);
    for (const [index, matter] of matters.entries()) {
      const local = await get(
        page,
        'review-criteria-response',
        `/matters/${matter.id}/criteria-sets/${copies[index]!.criteria.set.id}`,
      );
      expect(local.criteria).toEqual(copies[index]!.criteria);
      const table = (
        await get(
          page,
          'review-table-response',
          `/matters/${matter.id}/review-tables/${tables[index]!.table.id}`,
        )
      ).table;
      expect(table).toEqual(tables[index]);
      expect(table.criteriaVersion.sha256).toBe(copies[index]!.origin.criteriaSha256);
      expect(table.criteriaVersion.sha256).not.toBe(original.sha256);
    }
    const copy = copies[0]!;
    await page.goto(`/?view=library&criteria=${copy.criteria.set.id}&version=1`);
    const origin = page.getByRole('region', { name: 'Library adoption origin', exact: true });
    await expect(
      origin.getByRole('link', { name: 'Inspect published origin', exact: true }),
    ).toHaveAttribute('href', href(original.itemId));
    await origin.getByRole('link', { name: 'Inspect published origin', exact: true }).click();
    await expect(picker(page)).toHaveValue('1');
    await page.reload();
    await expect(picker(page)).toHaveValue('1');
    await expect(
      inspection(page).getByText('Firm criteria · Withdrawn', { exact: true }),
    ).toBeVisible();
  } finally {
    await control.setLibraryPublisher(false);
  }
});

test('ordinary firm readers adopt without publication authority and withdrawn exact history remains inspectable', async ({
  page,
  control,
}) => {
  await signIn(page);
  await control.setLibraryPublisher(true);
  try {
    const { input, result } = await seed(page);
    const matter = await createMatter(page, `${input.title} destination`);
    await control.setLibraryPublisher(false);
    await open(page, input.itemId);
    await expect(page.getByRole('button', { name: 'Publish criteria', exact: true })).toHaveCount(
      0,
    );
    await expect(
      inspection(page).getByRole('region', { name: 'Manage publication', exact: true }),
    ).toHaveCount(0);
    await inspection(page)
      .getByRole('combobox', { name: 'Destination matter', exact: true })
      .selectOption(matter.id);
    await inspection(page).getByRole('button', { name: 'Adopt version 1', exact: true }).click();
    await expect(
      page.getByRole('link', { name: 'Inspect matter copy', exact: true }),
    ).toBeVisible();
    await control.setLibraryPublisher(true);
    await post(
      page,
      'firm-criteria-mutation',
      `/library/firm-criteria/${input.itemId}/withdraw`,
      {
        operationId: randomUUID(),
        expectedRevision: 1,
        version: 1,
        sha256: result.receipt.sha256,
        note: 'Owned withdrawal.',
      },
      200,
    );
    await control.setLibraryPublisher(false);
    await page.goto('/?view=library&scope=firm');
    await page
      .getByRole('searchbox', { name: 'Find firm criteria', exact: true })
      .fill(input.title);
    await expect(page.getByRole('link', { name: input.title, exact: true })).toHaveCount(0);
    await open(page, input.itemId);
    await expect(
      inspection(page).getByText('Firm criteria · Withdrawn', { exact: true }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Matter criteria', exact: true }).click();
    await expect(page).toHaveURL(/\?view=library$/);
  } finally {
    await control.setLibraryPublisher(false);
  }
});

test('lost adoption delivery retries the exact request and confirms a single saved matter copy', async ({
  page,
  control,
}) => {
  await signIn(page);
  await control.setLibraryPublisher(true);
  let gate: Awaited<ReturnType<typeof responseGate>> | undefined;
  try {
    const { input } = await seed(page);
    const matter = await createMatter(page, `${input.title} retry`);
    await open(page, input.itemId);
    const path = `/api/matters/${matter.id}/criteria-adoptions`;
    const requests: unknown[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === path && request.method() === 'POST')
        requests.push(request.postDataJSON());
    });
    gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
    await inspection(page)
      .getByRole('combobox', { name: 'Destination matter', exact: true })
      .selectOption(matter.id);
    await inspection(page).getByRole('button', { name: 'Adopt version 1', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(200);
    await gate.abortDelivery();
    await gate.dispose();
    gate = undefined;
    await expect(page.getByText(/The save outcome is unconfirmed/)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(picker(page)).toHaveValue('1');
    await expect(page.getByText(/The save outcome is unconfirmed/)).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Publish criteria', exact: true }),
    ).toBeDisabled();
    await page.getByRole('button', { name: 'Retry saved request', exact: true }).click();
    await expect(
      page.getByRole('link', { name: 'Inspect matter copy', exact: true }),
    ).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    const copies = await get(page, 'review-criteria-list', `/matters/${matter.id}/criteria-sets`);
    expect(copies.sets).toHaveLength(1);
    const accepted = parseContract('firm-criteria-adoption-mutation', captured.body);
    expect(copies.sets[0]!.id).toBe(accepted.origin.criteriaSetId);
  } finally {
    await gate?.dispose();
    await control.setLibraryPublisher(false);
  }
});

for (const mode of ['malformed-success', 'focus-during-save'] as const)
  test(`${mode} keeps the exact adoption intent until an authorized replay confirms one copy`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    await control.setLibraryPublisher(true);
    let gate: Awaited<ReturnType<typeof responseGate>> | undefined;
    try {
      const { input } = await seed(page);
      const matter = await createMatter(page, `${input.title} ${mode}`);
      await open(page, input.itemId);
      const path = `/api/matters/${matter.id}/criteria-adoptions`;
      const requests: unknown[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === path && request.method() === 'POST')
          requests.push(request.postDataJSON());
      });
      if (mode === 'focus-during-save')
        gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
      else {
        let first = true;
        await page.route(
          (url) => url.pathname === path,
          async (route) => {
            if (route.request().method() !== 'POST' || !first) {
              await route.fallback();
              return;
            }
            first = false;
            const upstream = await route.fetch({
              headers: {
                ...(await route.request().allHeaders()),
                Origin: new URL(page.url()).origin,
                'Sec-Fetch-Site': 'same-origin',
              },
            });
            try {
              expect(upstream.status()).toBe(200);
              parseContract('firm-criteria-adoption-mutation', await upstream.json());
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: '{"unverifiedResponse":true}',
              });
            } finally {
              await upstream.dispose();
            }
          },
        );
      }
      await inspection(page)
        .getByRole('combobox', { name: 'Destination matter', exact: true })
        .selectOption(matter.id);
      await inspection(page).getByRole('button', { name: 'Adopt version 1', exact: true }).click();
      if (gate) {
        expect((await gate.captured()).status).toBe(200);
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect(picker(page)).toHaveValue('1');
        await gate.release();
        await gate.dispose();
        gate = undefined;
      }
      await expect(page.getByText(/The save outcome is unconfirmed/)).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Retry saved request', exact: true }),
      ).toBeEnabled();
      await expect(
        page.getByRole('button', { name: 'Publish criteria', exact: true }),
      ).toBeDisabled();
      await page.getByRole('button', { name: 'Retry saved request', exact: true }).click();
      await expect(
        page.getByRole('link', { name: 'Inspect matter copy', exact: true }),
      ).toBeVisible();
      expect(requests).toHaveLength(2);
      expect(requests[1]).toEqual(requests[0]);
      expect(
        (await get(page, 'review-criteria-list', `/matters/${matter.id}/criteria-sets`)).sets,
      ).toHaveLength(1);
    } finally {
      await gate?.dispose();
      await control.setLibraryPublisher(false);
    }
  });

test('publisher revocation evicts open authoring fields while preserving ordinary firm reading', async ({
  page,
  control,
}) => {
  await signIn(page);
  await control.setLibraryPublisher(true);
  try {
    const { input } = await seed(page);
    await open(page, input.itemId);
    await inspection(page)
      .getByRole('button', { name: 'Publish new version', exact: true })
      .click();
    const privateDraft = `Unsaved publisher draft ${randomUUID()}`;
    await page
      .getByRole('form', { name: 'Publish new criteria version', exact: true })
      .getByRole('textbox', { name: 'Instructions', exact: true })
      .fill(privateDraft);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(
      page
        .getByRole('form', { name: 'Publish new criteria version', exact: true })
        .getByRole('textbox', { name: 'Instructions', exact: true }),
    ).toHaveValue(privateDraft);
    await control.setLibraryPublisher(false);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(picker(page)).toHaveValue('1');
    await noRetainedText(page, privateDraft);
    await expect(
      page.getByRole('form', { name: 'Publish new criteria version', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Publish criteria', exact: true })).toHaveCount(
      0,
    );
    await control.setLibraryPublisher(true);
    await page.getByRole('button', { name: 'Refresh Library', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish criteria', exact: true })).toBeVisible();
    await noRetainedText(page, privateDraft);
  } finally {
    await control.setLibraryPublisher(false);
  }
});

test('a concurrent publication rejects a stale editor without silently publishing another version', async ({
  page,
  control,
}) => {
  await signIn(page);
  await control.setLibraryPublisher(true);
  try {
    const { input } = await seed(page);
    await open(page, input.itemId);
    await inspection(page)
      .getByRole('button', { name: 'Publish new version', exact: true })
      .click();
    const form = page.getByRole('form', { name: 'Publish new criteria version', exact: true });
    await form
      .getByRole('textbox', { name: 'Instructions', exact: true })
      .fill('Stale local draft must not be published.');
    await form.getByRole('checkbox').check();
    const { itemId, ...authored } = input;
    await post(
      page,
      'firm-criteria-mutation',
      `/library/firm-criteria/${itemId}/versions`,
      {
        ...authored,
        operationId: randomUUID(),
        expectedRevision: 1,
        instructions: 'Concurrent published version.',
      },
      200,
    );
    await form.getByRole('button', { name: 'Publish new version', exact: true }).click();
    await expect(page.getByText(/The publication changed/)).toBeVisible();
    await expect(picker(page)).toHaveValue('1');
    await expect(
      page.getByRole('form', { name: 'Publish new criteria version', exact: true }),
    ).toHaveCount(0);
    const latest = (
      await get(page, 'firm-criteria-response', `/library/firm-criteria/${input.itemId}`)
    ).firmCriteria;
    expect(latest.versions).toHaveLength(2);
    expect(latest.versions[1]!.instructions).toBe('Concurrent published version.');
  } finally {
    await control.setLibraryPublisher(false);
  }
});

test('delayed firm reads cannot replace another selection or return after session revocation', async ({
  page,
  control,
}) => {
  await signIn(page);
  await control.setLibraryPublisher(true);
  let gate: Awaited<ReturnType<typeof responseGate>> | undefined;
  try {
    const first = await seed(page),
      second = await seed(page);
    gate = await responseGate(page, `${collection}/${first.input.itemId}`, 'GET');
    await page.goto(href(first.input.itemId));
    expect((await gate.captured()).status).toBe(200);
    await open(page, second.input.itemId);
    await gate.release();
    await gate.dispose();
    gate = undefined;
    await noRetainedText(page, first.input.instructions);
    gate = await responseGate(page, `${collection}/${second.input.itemId}`, 'GET');
    await page.reload();
    expect((await gate.captured()).status).toBe(200);
    await control.revokeSessions();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(
      page.getByRole('button', { name: 'Open local workspace', exact: true }),
    ).toBeVisible();
    await gate.release();
    await gate.dispose();
    gate = undefined;
    await noRetainedText(page, second.input.instructions);
    await expect(
      page.getByRole('region', { name: 'Firm criteria version', exact: true }),
    ).toHaveCount(0);
  } finally {
    await gate?.dispose();
    await control.setLibraryPublisher(false);
  }
});

test('adoption rechecks destination membership and never creates an unauthorized matter copy', async ({
  page,
  control,
}) => {
  await signIn(page);
  await control.setLibraryPublisher(true);
  const matter = await createMatter(page, `${label()} revoked destination`);
  try {
    const { input } = await seed(page);
    await open(page, input.itemId);
    await inspection(page)
      .getByRole('combobox', { name: 'Destination matter', exact: true })
      .selectOption(matter.id);
    await control.setMatterMembership(matter.id, false);
    await inspection(page).getByRole('button', { name: 'Adopt version 1', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Firm criteria unavailable', exact: true }),
    ).toBeVisible();
    await noRetainedText(page, input.instructions);
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(picker(page)).toHaveValue('1');
    await expect(
      inspection(page)
        .getByRole('combobox', { name: 'Destination matter', exact: true })
        .locator(`option[value="${matter.id}"]`),
    ).toHaveCount(0);
    await control.setMatterMembership(matter.id, true);
    const copies = await get(page, 'review-criteria-list', `/matters/${matter.id}/criteria-sets`);
    expect(copies.sets).toHaveLength(0);
  } finally {
    await control.setMatterMembership(matter.id, true);
    await control.setLibraryPublisher(false);
  }
});

test('firm criteria retain exact keyboard and responsive inspector navigation', async ({
  page,
  control,
  surface,
}) => {
  await signIn(page);
  await control.setLibraryPublisher(true);
  try {
    const { input } = await seed(page);
    for (const width of [1440, 1051, 1050, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await open(page, input.itemId);
      await expect(
        inspection(page).getByRole('heading', { name: input.title, exact: true }),
      ).toBeFocused();
      await expectNoOverflow(page);
      if (process.env.LEGAL_BROWSER_LIBRARY_CAPTURE === '1' && surface === 'built') {
        const folder = resolve('.artifacts/images/firm-library');
        await mkdir(folder, { recursive: true });
        await page.screenshot({ path: resolve(folder, `criteria-${width}.png`) });
      }
      await inspection(page).getByRole('button', { name: 'Back to Library', exact: true }).click();
      const row = page.getByRole('link', { name: input.title, exact: true });
      await expect(row).toBeFocused();
      await expectNoOverflow(page);
      if (process.env.LEGAL_BROWSER_LIBRARY_CAPTURE === '1' && surface === 'built')
        await page.screenshot({
          path: resolve('.artifacts/images/firm-library', `library-${width}.png`),
        });
      await row.press('Enter');
      await expect(picker(page)).toHaveValue('1');
      await inspection(page)
        .getByRole('button', { name: 'Publish new version', exact: true })
        .click();
      const form = page.getByRole('form', { name: 'Publish new criteria version', exact: true });
      await expect(
        form.getByRole('heading', { name: 'Publish a new version', exact: true }),
      ).toBeFocused();
      await expect(
        form.getByRole('heading', { name: 'Publish a new version', exact: true }),
      ).toBeVisible();
      await expectNoOverflow(page);
      if (process.env.LEGAL_BROWSER_LIBRARY_CAPTURE === '1' && surface === 'built') {
        await page.screenshot({
          path: resolve('.artifacts/images/firm-library', `editor-${width}.png`),
        });
        await form
          .getByRole('button', { name: 'Publish new version', exact: true })
          .scrollIntoViewIfNeeded();
        await page.screenshot({
          path: resolve('.artifacts/images/firm-library', `editor-permission-${width}.png`),
        });
      }
      await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    }
  } finally {
    await control.setLibraryPublisher(false);
  }
});
