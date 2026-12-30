import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { createMatter, post, uploadDocx, uploadText } from './support/api.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, signIn } from './support/ui.js';

const inspection = (page: Page) =>
  page.getByRole('region', { name: 'Criteria version', exact: true });
const versionPicker = (page: Page) =>
  inspection(page).getByRole('combobox', { name: 'Criteria version', exact: true });
const criteriaHref = (setId: string, version = 1) =>
  `/?view=library&criteria=${setId}&version=${version}`;
const criteriaPath = (setId: string) => `/api/library/criteria/${setId}`;
const focusAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

/** All setup uses the authenticated real API and the controller-owned extraction worker. */
async function seedCriteria(page: Page, label: string) {
  // Built, Vite and forwarded projects intentionally share one isolated database.
  const fixtureLabel = `${label} ${randomUUID().slice(0, 8)}`;
  const matter = await createMatter(page, `Library ${fixtureLabel}`);
  const documentId = await uploadDocx(page, matter.id, `Owned Library ${fixtureLabel}.docx`);
  const dependencyId = await uploadText(
    page,
    matter.id,
    `Owned uncited Library ${fixtureLabel} context.txt`,
    'SYNTHETIC LIBRARY CONTEXT\nOriginal regression instructions; not a legal precedent.\n',
  );
  const authored = {
    title: `Owned Library ${fixtureLabel} criteria`,
    instructions: `Owned ${fixtureLabel} version one instructions. Inspect the exact source and preserve uncertainty.`,
    provenance: `Original synthetic ${fixtureLabel} browser questions, authored for regression verification.`,
    criteria: [
      {
        id: randomUUID(),
        question: `Owned ${fixtureLabel} notice wording?`,
        answerType: 'text' as const,
      },
      {
        id: randomUUID(),
        question: `Owned ${fixtureLabel} jurisdiction observation?`,
        answerType: 'choice' as const,
        choices: ['Republic of Ireland', 'England and Wales'],
      },
    ],
  };
  const { criteria } = await post(
    page,
    'review-criteria-mutation',
    `/matters/${matter.id}/criteria-sets`,
    {
      setId: randomUUID(),
      operationId: randomUUID(),
      ...authored,
      sourceDocumentIds: [documentId, dependencyId],
    },
    200,
  );
  return { matter, documentId, dependencyId, criteria, authored };
}
type Seed = Awaited<ReturnType<typeof seedCriteria>>;

async function reviseCriteria(page: Page, seed: Seed) {
  const instructions = `Owned ${seed.authored.title} version two instructions, distinct from the frozen first version.`;
  const { criteria } = await post(
    page,
    'review-criteria-mutation',
    `/matters/${seed.matter.id}/criteria-sets/${seed.criteria.set.id}/versions`,
    { ...seed.authored, instructions, operationId: randomUUID(), expectedVersion: 1 },
    200,
  );
  return { criteria, instructions };
}

async function openLibrary(page: Page) {
  await page.goto('/?view=library');
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
}
async function openCriteria(page: Page, seed: Seed, version = 1) {
  await page.goto(criteriaHref(seed.criteria.set.id, version));
  await expect(
    inspection(page).getByRole('heading', { name: seed.authored.title, exact: true }),
  ).toBeVisible();
  await expect(versionPicker(page)).toHaveValue(String(version));
}

/** Hidden DOM and retained form values are disclosure paths too. */
async function noDisclosure(page: Page, needles: string[]) {
  await expect
    .poll(() =>
      page.locator('body').evaluate((root, protectedText) => {
        const values = Array.from(root.querySelectorAll('input,textarea')).map((element) =>
          element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
            ? element.value
            : '',
        );
        return protectedText.every(
          (needle) =>
            !(root.textContent ?? '').includes(needle) &&
            values.every((value) => !value.includes(needle)),
        );
      }, needles),
    )
    .toBe(true);
}

test('Library discovery preserves exact historical versions through revision, reload and browser history', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedCriteria(page, 'historical inspection');
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByRole('link', { name: seed.authored.title, exact: true }).click();
  await expect(versionPicker(page)).toHaveValue('1');
  await expect(
    inspection(page).getByText(seed.authored.instructions, { exact: true }),
  ).toBeVisible();
  await expect(inspection(page).getByText(seed.authored.provenance, { exact: true })).toBeVisible();
  await inspection(page)
    .getByText('Version identity and contributing sources', { exact: true })
    .click();
  await expect(
    inspection(page).getByText(seed.criteria.versions[0]!.sha256, { exact: true }),
  ).toBeVisible();
  await expect(
    inspection(page).getByText(seed.authored.criteria[0]!.question, { exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get('criteria')).toBe(seed.criteria.set.id);
  expect(new URL(page.url()).searchParams.get('version')).toBe('1');
  const later = await reviseCriteria(page, seed);
  await page.reload();
  await expect(versionPicker(page)).toHaveValue('1');
  await expect(
    inspection(page).getByText(seed.authored.instructions, { exact: true }),
  ).toBeVisible();
  await noDisclosure(page, [later.instructions]);
  await versionPicker(page).selectOption('2');
  await expect(inspection(page).getByText(later.instructions, { exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('version')).toBe('2');
  await page.goBack();
  await expect(versionPicker(page)).toHaveValue('1');
  await expect(
    inspection(page).getByText(seed.authored.instructions, { exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(versionPicker(page)).toHaveValue('2');
  await expect(inspection(page).getByText(later.instructions, { exact: true })).toBeVisible();
  await inspection(page).getByRole('link', { name: 'Open source matter', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Matter reviews', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('matter')).toBe(seed.matter.id);
  expect(new URL(page.url()).searchParams.get('view')).toBe('reviews');
});

test('Library search and matter filtering narrow actual authorized criteria and show an empty result', async ({
  page,
}) => {
  await signIn(page);
  const first = await seedCriteria(page, 'notice discovery');
  const second = await seedCriteria(page, 'jurisdiction discovery');
  await openLibrary(page);
  const firstLink = page.getByRole('link', { name: first.authored.title, exact: true });
  const secondLink = page.getByRole('link', { name: second.authored.title, exact: true });
  await expect(firstLink).toBeVisible();
  await expect(secondLink).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Find criteria', exact: true });
  await search.fill('notice discovery');
  await expect(firstLink).toBeVisible();
  await expect(secondLink).toHaveCount(0);
  await search.fill('');
  await page
    .getByRole('combobox', { name: 'Filter by matter', exact: true })
    .selectOption(second.matter.id);
  await expect(secondLink).toBeVisible();
  await expect(firstLink).toHaveCount(0);
  await search.fill(`No owned criteria matches ${randomUUID()}`);
  await expect(secondLink).toHaveCount(0);
  await expect(page.getByText(/No criteria match/u)).toBeVisible();
  await search.fill('jurisdiction discovery');
  await expect(secondLink).toBeVisible();
});

test('a synthetic empty-list response renders useful Library guidance without implying authorization proof', async ({
  page,
}) => {
  await signIn(page);
  const matcher = (url: URL) => url.pathname === '/api/library/criteria';
  // Presentation-only diagnostic: authorization and actual empty-principal reads are integration tests.
  await page.route(matcher, async (route) => {
    const upstream = await route.fetch();
    try {
      expect(upstream.status()).toBe(200);
      const actual = parseContract('library-criteria-list', await upstream.json());
      const empty = parseContract('library-criteria-list', {
        ...actual,
        items: [],
        hasMore: false,
      });
      await route.fulfill({ response: upstream, json: empty });
    } finally {
      await upstream.dispose();
    }
  });
  try {
    await openLibrary(page);
    await expect(
      page.getByRole('heading', { name: 'Your criteria, easy to find', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open matters', exact: true })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Criteria list', exact: true }).getByRole('status'),
    ).toHaveText('0 criteria sets shown');
    await expect(inspection(page)).toHaveCount(0);
  } finally {
    await page.unroute(matcher);
  }
});

test('revoking an uncited criteria dependency evicts Library detail and list content on focus', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedCriteria(page, 'uncited revocation');
  await openCriteria(page, seed);
  await control.setSourceAccess(seed.matter.id, seed.dependencyId, false);
  await focusAgain(page);
  await expect(inspection(page)).toHaveCount(0);
  await noDisclosure(page, [
    seed.authored.title,
    seed.authored.instructions,
    seed.authored.provenance,
  ]);
  const denied = await page.request.get(criteriaPath(seed.criteria.set.id));
  expect(denied.status()).toBe(404);
  await denied.dispose();
  await openLibrary(page);
  await expect(page.getByRole('link', { name: seed.authored.title, exact: true })).toHaveCount(0);
});

test('a delayed Library detail cannot replace a newer selected criteria set', async ({ page }) => {
  await signIn(page);
  const first = await seedCriteria(page, 'late first selection');
  const second = await seedCriteria(page, 'current second selection');
  await openLibrary(page);
  const gate = await responseGate(page, criteriaPath(first.criteria.set.id), 'GET');
  try {
    await page.getByRole('link', { name: first.authored.title, exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await page.getByRole('link', { name: 'Library', exact: true }).click();
    await page.getByRole('link', { name: second.authored.title, exact: true }).click();
    await expect(
      inspection(page).getByRole('heading', { name: second.authored.title, exact: true }),
    ).toBeVisible();
    await gate.release();
    await expect(
      inspection(page).getByText(second.authored.instructions, { exact: true }),
    ).toBeVisible();
    await noDisclosure(page, [first.authored.instructions, first.authored.provenance]);
    expect(new URL(page.url()).searchParams.get('criteria')).toBe(second.criteria.set.id);
  } finally {
    await gate.dispose();
  }
});

for (const destination of ['My work', 'Sign out'] as const)
  test(`a delayed Library detail cannot restore private content after ${destination}`, async ({
    page,
  }) => {
    await signIn(page);
    const seed = await seedCriteria(page, `late ${destination}`);
    await openLibrary(page);
    const gate = await responseGate(page, criteriaPath(seed.criteria.set.id), 'GET');
    try {
      await page.getByRole('link', { name: seed.authored.title, exact: true }).click();
      expect((await gate.captured()).status).toBe(200);
      if (destination === 'My work') {
        await page.getByRole('link', { name: 'My work', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
      } else {
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await expect(
          page.getByRole('button', { name: 'Open local workspace', exact: true }),
        ).toBeVisible();
      }
      await gate.release();
      await noDisclosure(page, [
        seed.authored.title,
        seed.authored.instructions,
        seed.authored.provenance,
      ]);
      await expect(inspection(page)).toHaveCount(0);
    } finally {
      await gate.dispose();
    }
  });

test('a delayed Library list cannot repopulate the workspace after navigation', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedCriteria(page, 'late discovery list');
  const gate = await responseGate(page, '/api/library/criteria', 'GET');
  try {
    await page.getByRole('link', { name: 'Library', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await page.getByRole('link', { name: 'My work', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
    await gate.release();
    await noDisclosure(page, [seed.authored.title, seed.authored.instructions]);
    await expect(page.getByRole('heading', { name: 'Library', exact: true })).toHaveCount(0);
  } finally {
    await gate.dispose();
  }
});

test('an unavailable explicit Library version never falls back to a current or unrelated version', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedCriteria(page, 'missing exact version');
  await page.goto(criteriaHref(seed.criteria.set.id, 30));
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(inspection(page)).toHaveCount(0);
  await noDisclosure(page, [seed.authored.instructions, seed.authored.provenance]);
  expect(new URL(page.url()).searchParams.get('version')).toBe('30');
});

test('Library and exact-version inspection support keyboard use at desktop, tablet and phone widths', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const seed = await seedCriteria(page, 'responsive knowledge');
  await reviseCriteria(page, seed);
  const capture =
    surface === 'built' && process.env.LEGAL_BROWSER_LIBRARY_CAPTURE === '1' && !process.env.CI;
  const directory = resolve('.artifacts/images/library');
  if (capture) await mkdir(directory, { recursive: true });
  for (const width of [1440, 1051, 1050, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await openLibrary(page);
    await page
      .getByRole('searchbox', { name: 'Find criteria', exact: true })
      .fill('responsive knowledge');
    const link = page.getByRole('link', { name: seed.authored.title, exact: true });
    await expect(link).toBeVisible();
    await expectNoOverflow(page);
    if (capture)
      await page.screenshot({ path: resolve(directory, `library-${width}.png`), fullPage: true });
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(inspection(page)).toBeVisible();
    await versionPicker(page).focus();
    await expect(versionPicker(page)).toBeFocused();
    await versionPicker(page).selectOption('1');
    await expect(
      inspection(page).getByText(seed.authored.instructions, { exact: true }),
    ).toBeVisible();
    await expectNoOverflow(page);
    if (capture)
      await page.screenshot({ path: resolve(directory, `criteria-${width}.png`), fullPage: true });
    const back = inspection(page).getByRole('button', { name: 'Back to Library', exact: true });
    if (width === 390) {
      const bounds = await back.boundingBox();
      expect(bounds?.height).toBeGreaterThanOrEqual(44);
    }
    await back.focus();
    await page.keyboard.press('Enter');
    await expect(inspection(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
    await expect(link).toBeFocused();
  }
});
