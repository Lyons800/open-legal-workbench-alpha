import { sourceHighlightText } from './support/source-highlight.js';
import { parseContract } from '@open-legal-workbench/contracts';
import type { SourceSearchResponse } from '@open-legal-workbench/contracts';
import type { Page, Request } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test, expect } from './fixtures.js';
import { createMatter, get, post, uploadText } from './support/api.js';
import { responseGate } from './support/response-gate.js';
import { sourceCaretPoint, nativeSourceSelection } from './support/native-source-selection.js';
import type { BrowserSurface } from './support/control.js';
import { expectNoOverflow, openEvidence, section, signIn } from './support/ui.js';

const searchPath = (matter: string) => `/matters/${matter}/source-search`;
const field = (page: Page) =>
  page.getByRole('textbox', { name: 'Search file content', exact: true });
const results = (page: Page) => page.getByRole('list', { name: 'Search results', exact: true });
const reader = (page: Page) => page.getByRole('region', { name: 'Source reader', exact: true });
const repeat = 'notice Café e\u0301 € 😀 <script>literal</script> clause.\n';

async function capture(page: Page, surface: BrowserSurface, state: string, evidence = false) {
  if (
    surface !== 'built' ||
    process.env.LEGAL_BROWSER_SOURCE_SEARCH_CAPTURE !== '1' ||
    process.env.CI
  )
    return;
  const original = page.viewportSize();
  const directory = resolve('.artifacts/source-search-design');
  await mkdir(directory, { recursive: true });
  try {
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      if (evidence && width <= 1280) await page.getByRole('tab', { name: /^Evidence \(/u }).click();
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo(0, 0);
      });
      await expectNoOverflow(page);
      await page.screenshot({ path: resolve(directory, `${state}-${width}.png`), fullPage: true });
    }
  } finally {
    if (original) await page.setViewportSize(original);
  }
}

async function ready(page: Page, matter: string, query: string, count: number) {
  let result: SourceSearchResponse | undefined;
  await expect
    .poll(
      async () => {
        result = await post(page, 'source-search-response', searchPath(matter), { query }, 200);
        return result.coverage.ready;
      },
      { timeout: 20_000 },
    )
    .toBe(count);
  if (!result) throw new Error('Owned search page is unavailable.');
  return result;
}
async function openSearch(page: Page, matter: string, documentId: string) {
  await page.goto(`/?matter=${matter}&view=sources&document=${documentId}`);
  await expect(page.locator('.source-text')).toBeVisible();
  if ((page.viewportSize()?.width ?? 1440) <= 700)
    await page.getByRole('button', { name: 'Source files', exact: true }).click();
  await page.getByRole('button', { name: 'Search file content', exact: true }).click();
  await expect(field(page)).toBeVisible();
}
async function search(page: Page, matter: string, query: string) {
  await field(page).fill(query);
  const response = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${searchPath(matter)}` &&
      response.request().method() === 'POST',
  );
  await field(page).press('Enter');
  const value = parseContract('source-search-response', await (await response).json());
  await expect(results(page)).toBeAttached();
  return value;
}
async function pair(page: Page, label: string) {
  const matter = await createMatter(page, label);
  const [alpha, omega] = await Promise.all([
    uploadText(
      page,
      matter.id,
      'Owned alpha.txt',
      'SYNTHETIC PRIVATE ALPHA\nalpha notice source\n',
    ),
    uploadText(page, matter.id, 'Owned omega.txt', 'SYNTHETIC PUBLIC OMEGA\nomega notice source\n'),
  ]);
  await ready(page, matter.id, 'notice', 2);
  await openSearch(page, matter.id, alpha);
  return { matter, alpha, omega };
}

test('matter content search spans more than four sources and saves the intended repeated Unicode passage as ordinary evidence', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'source search exact evidence');
  const text = `\uFEFF${repeat.repeat(360)}`;
  const ids = await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      uploadText(
        page,
        matter.id,
        index < 2 ? 'Owned duplicate.txt' : `Owned source ${index}.txt`,
        index === 0 ? text : `SYNTHETIC SOURCE ${index}\nnotice clause ${index}\n`,
      ),
    ),
  );
  const expected = await ready(page, matter.id, 'notice', 6);
  const hit = expected.items.find(
    (item) => item.documentVersionId === ids[0] && item.startByte > 0,
  );
  if (!hit) throw new Error('Owned repeated passage was not returned.');
  expect(Buffer.from(text).indexOf(Buffer.from(hit.quote))).toBeLessThan(hit.startByte);
  await openSearch(page, matter.id, ids[1]!);
  const pageResult = await search(page, matter.id, 'notice');
  expect(pageResult.coverage.ready).toBe(6);
  expect(new URL(page.url()).searchParams.toString()).not.toContain('notice');
  await capture(page, surface, 'results');
  const index = pageResult.items.findIndex(
    (item) => item.documentVersionId === hit.documentVersionId && item.startByte === hit.startByte,
  );
  await results(page)
    .locator('.source-search-hit')
    .filter({ hasText: `Bytes ${hit.startByte}–${hit.endByte}` })
    .getByRole('button', { name: 'Open passage in Owned duplicate.txt', exact: true })
    .click();
  expect(index).toBeGreaterThanOrEqual(0);
  await expect.poll(() => sourceHighlightText(reader(page))).toBe(hit.quote);
  await expect
    .poll(() => new URL(page.url()).searchParams.get('document'))
    .toBe(hit.documentVersionId);
  await expect(reader(page).locator('.source-text script')).toHaveCount(0);
  await capture(page, surface, 'exact-passage');
  await capture(page, surface, 'evidence-inspector', true);
  const saving = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/matters/${matter.id}/documents/${ids[0]}/evidence` &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Save evidence', exact: true }).click();
  const { evidence } = parseContract('evidence-response', await (await saving).json());
  expect(evidence).toMatchObject({
    documentVersionId: hit.documentVersionId,
    extractionVersionId: hit.extractionVersionId,
    documentContentSha256: hit.documentContentSha256,
    extractionTextSha256: hit.extractionTextSha256,
    startByte: hit.startByte,
    endByte: hit.endByte,
    quote: hit.quote,
    quoteSha256: hit.quoteSha256,
  });
  expect(Buffer.from(text).subarray(evidence.startByte, evidence.endByte).toString()).toBe(
    hit.quote,
  );
  await page.reload();
  expect(new URL(page.url()).searchParams.has('query')).toBe(false);
  await openEvidence(page);
  await page.getByRole('button', { name: 'Show in source', exact: true }).click();
  await expect.poll(() => sourceHighlightText(reader(page))).toBe(hit.quote);
  expect(
    (
      await get(page, 'evidence-list', `/matters/${matter.id}/documents/${ids[0]}/evidence`)
    ).spans.map((span) => span.id),
  ).toEqual([evidence.id]);
});

const previewQuote = 'Café e\u0301 👩🏽‍⚖️';
const previewText = `Owned ${previewQuote} notice exact preview.\nOriginal synthetic selection fixture.\n`;

for (const direction of ['forward', 'backward'] as const) {
  test(`search preview supports native ${direction} Unicode drag and Copy without opening a source`, async ({
    page,
  }) => {
    await signIn(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const matter = await createMatter(page, 'native search preview selection');
    const [target, other] = await Promise.all([
      uploadText(page, matter.id, 'Owned selectable preview.txt', previewText),
      uploadText(page, matter.id, 'Owned starting source.txt', 'OWNED OTHER STARTING SOURCE\n'),
    ]);
    await ready(page, matter.id, 'notice', 2);
    await openSearch(page, matter.id, other);
    const found = await search(page, matter.id, 'notice');
    expect(found.items).toHaveLength(1);
    const hit = found.items[0]!;
    expect(hit.documentVersionId).toBe(target);
    expect(hit.quote).toContain(previewQuote);
    const hitView = results(page)
      .locator('.source-search-hit')
      .filter({ hasText: `Bytes ${hit.startByte}–${hit.endByte}` });
    const quote = hitView.locator('blockquote');
    await expect(quote).toHaveText(hit.quote);
    await quote.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    const initialURL = page.url();
    const sourceReads: string[] = [];
    const writes: string[] = [];
    const track = (request: Request) => {
      const path = new URL(request.url()).pathname;
      if (
        request.method() === 'GET' &&
        path.startsWith(`/api/matters/${matter.id}/documents/`) &&
        path.split('/').length === 6
      )
        sourceReads.push(path);
      if (request.method() === 'POST' && path.startsWith(`/api/matters/${matter.id}/`))
        writes.push(path);
    };
    page.on('request', track);
    try {
      await page.evaluate(() => navigator.clipboard.writeText('OWNED PREVIEW COPY SENTINEL'));
      const start = hit.quote.indexOf(previewQuote);
      const end = start + previewQuote.length;
      const from = await sourceCaretPoint(quote, direction === 'forward' ? start : end);
      const to = await sourceCaretPoint(quote, direction === 'forward' ? end : start);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 12 });
      const expected = {
        quote: previewQuote,
        collapsed: false,
        anchor: direction === 'forward' ? start : end,
        focus: direction === 'forward' ? end : start,
        direction,
      };
      expect(await nativeSourceSelection(quote)).toMatchObject(expected);
      await page.mouse.up();
      expect(await nativeSourceSelection(quote)).toMatchObject(expected);
      await page.keyboard.press('ControlOrMeta+c');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(previewQuote);
      expect(await nativeSourceSelection(quote)).toMatchObject(expected);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      expect(page.url()).toBe(initialURL);
      await expect(quote).toHaveCSS('cursor', 'text');
      await expect(quote).toHaveCSS('user-select', 'text');
      expect(sourceReads).toEqual([]);
      expect(writes).toEqual([]);
      await expect(reader(page).locator('.source-text')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toHaveCount(0);

      const open = hitView.getByRole('button', {
        name: 'Open passage in Owned selectable preview.txt',
        exact: true,
      });
      const response = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === `/api/matters/${matter.id}/documents/${target}` &&
          response.request().method() === 'GET',
      );
      if (direction === 'forward') await open.click();
      else {
        await open.focus();
        await open.press('Enter');
      }
      const { document: detail } = parseContract(
        'document-response',
        await (await response).json(),
      );
      expect(detail.documentVersion.id).toBe(hit.documentVersionId);
      expect(detail.documentVersion.contentSha256).toBe(hit.documentContentSha256);
      expect(detail.extractionVersion.id).toBe(hit.extractionVersionId);
      expect(detail.extractionVersion.textSha256).toBe(hit.extractionTextSha256);
      await expect.poll(() => sourceHighlightText(reader(page))).toBe(hit.quote);
      await expect(
        reader(page).getByLabel('Extracted text of Owned selectable preview.txt', { exact: true }),
      ).toHaveJSProperty('textContent', previewText);
      expect(new URL(page.url()).searchParams.get('document')).toBe(target);
      expect(sourceReads).toEqual([`/api/matters/${matter.id}/documents/${target}`]);
      expect(writes).toEqual([]);
    } finally {
      page.off('request', track);
    }
  });
}

test('expanding a clipped search preview exposes its exact Unicode tail for native Copy', async ({
  page,
}) => {
  await signIn(page);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const matter = await createMatter(page, 'clipped search preview selection');
  const text =
    'Owned notice preview\n' +
    'Short owned line\n'.repeat(12) +
    `Tail ${previewQuote} exact ending.\n`;
  const [target, other] = await Promise.all([
    uploadText(page, matter.id, 'Owned long preview.txt', text),
    uploadText(page, matter.id, 'Owned starting source.txt', 'OWNED OTHER STARTING SOURCE\n'),
  ]);
  await ready(page, matter.id, 'notice', 2);
  await openSearch(page, matter.id, other);
  const found = await search(page, matter.id, 'notice');
  expect(found.items).toHaveLength(1);
  const hit = found.items[0]!;
  expect(hit.documentVersionId).toBe(target);
  expect(hit.quote).toBe(text);
  const hitView = results(page)
    .locator('.source-search-hit')
    .filter({ hasText: `Bytes ${hit.startByte}–${hit.endByte}` });
  const quote = hitView.locator('blockquote');
  const show = hitView.getByRole('button', { name: 'Show full preview', exact: true });
  const collapse = hitView.getByRole('button', { name: 'Collapse preview', exact: true });
  await expect(quote).toHaveJSProperty('textContent', text);
  await page.evaluate(() => document.fonts.ready);
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  const quoteId = await quote.evaluate((element) => element.id);
  expect(quoteId).not.toBe('');
  await expect(show).toHaveAttribute('aria-controls', quoteId);
  const collapsedHeight = await quote.evaluate((element) => element.clientHeight);
  expect(await quote.evaluate((element) => element.scrollHeight)).toBeGreaterThan(collapsedHeight);

  const textNode = await quote.evaluateHandle((element) => element.firstChild);
  const initialURL = page.url();
  const effects: string[] = [];
  const track = (request: Request) => {
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (
      path.startsWith(`/api/matters/${matter.id}/`) &&
      (method === 'POST' || (method === 'GET' && path.includes('/documents/')))
    )
      effects.push(`${method} ${path}`);
  };
  page.on('request', track);
  try {
    await show.click();
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await expect(collapse).toHaveAttribute('aria-controls', quoteId);
    await expect(quote).toHaveJSProperty('textContent', text);
    expect(
      await quote.evaluate((element, original) => element.firstChild === original, textNode),
    ).toBe(true);
    expect(await quote.evaluate((element) => element.clientHeight)).toBeGreaterThan(
      collapsedHeight,
    );
    await quote.scrollIntoViewIfNeeded();
    await page.evaluate(() => navigator.clipboard.writeText('OWNED PREVIEW COPY SENTINEL'));
    const start = text.indexOf(previewQuote);
    const end = start + previewQuote.length;
    const from = await sourceCaretPoint(quote, start);
    const to = await sourceCaretPoint(quote, end);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
    expect(await nativeSourceSelection(quote)).toMatchObject({
      quote: previewQuote,
      collapsed: false,
      anchor: start,
      focus: end,
      direction: 'forward',
    });
    await page.keyboard.press('ControlOrMeta+c');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(previewQuote);

    await collapse.click();
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    await expect(quote).toHaveJSProperty('textContent', text);
    expect(
      await quote.evaluate((element, original) => element.firstChild === original, textNode),
    ).toBe(true);
    expect(await quote.evaluate((element) => element.clientHeight)).toBe(collapsedHeight);
    await expect(page).toHaveURL(initialURL);
    await expect(reader(page).locator('.source-text')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toHaveCount(0);
    expect(effects).toEqual([]);
  } finally {
    page.off('request', track);
    await textNode.dispose();
  }
});

test('the separate search Open action supports native Space activation for the exact hit', async ({
  page,
}) => {
  await signIn(page);
  const { matter, omega } = await pair(page, 'search native Space open');
  const found = await search(page, matter.id, 'omega');
  const hit = found.items[0]!;
  expect(hit.documentVersionId).toBe(omega);
  const open = results(page)
    .locator('.source-search-hit')
    .filter({ hasText: `Bytes ${hit.startByte}–${hit.endByte}` })
    .getByRole('button', { name: 'Open passage in Owned omega.txt', exact: true });
  await open.focus();
  const response = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/matters/${matter.id}/documents/${omega}` &&
      response.request().method() === 'GET',
  );
  await open.press('Space');
  const { document: detail } = parseContract('document-response', await (await response).json());
  expect(detail.documentVersion.id).toBe(hit.documentVersionId);
  expect(detail.documentVersion.contentSha256).toBe(hit.documentContentSha256);
  expect(detail.extractionVersion.id).toBe(hit.extractionVersionId);
  expect(detail.extractionVersion.textSha256).toBe(hit.extractionTextSha256);
  await expect.poll(() => sourceHighlightText(reader(page))).toBe(hit.quote);
  expect(new URL(page.url()).searchParams.get('document')).toBe(omega);
});

test('query validation, bounded words and no matches have distinct recovery states and private URLs', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const { matter } = await pair(page, 'search validation');
  await field(page).fill('"?!');
  await field(page).press('Enter');
  await expect(page.getByRole('alert')).toContainText('Enter at least one word or number.');
  await field(page).fill('a'.repeat(201));
  await field(page).press('Enter');
  await expect(page.getByRole('alert')).toContainText('at most 200 characters');
  await field(page).fill(Array.from({ length: 17 }, (_, index) => `term${index}`).join(' '));
  const invalid = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${searchPath(matter.id)}` &&
      response.status() === 400,
  );
  await field(page).press('Enter');
  await invalid;
  await expect(page.getByRole('alert')).toContainText('up to 16 words');
  await search(page, matter.id, 'unmatchedownedterm');
  await expect(page.getByRole('status')).toContainText(
    'No matching passages in the searched sources.',
  );
  await expect(results(page).getByRole('listitem')).toHaveCount(0);
  await capture(page, surface, 'no-matches');
  expect(new URL(page.url()).search).not.toContain('unmatchedownedterm');
});

test('obsolete same-matter query replies cannot replace a newer submitted query', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const { matter } = await pair(page, 'search query race');
  const gate = await responseGate(page, `/api${searchPath(matter.id)}`, 'POST', {
    sameOriginPost: true,
  });
  try {
    await field(page).fill('alpha');
    await field(page).press('Enter');
    expect((await gate.captured()).status).toBe(200);
    await capture(page, surface, 'searching');
    await search(page, matter.id, 'omega');
    await gate.release();
    await expect(
      results(page).getByRole('button', { name: 'Open passage in Owned omega.txt', exact: true }),
    ).toHaveCount(1);
    await expect(results(page)).not.toContainText('Owned alpha.txt');
    await expect(field(page)).toHaveValue('omega');
  } finally {
    await gate.dispose();
  }
});

test('obsolete selected-hit replies cannot replace a later exact source selection', async ({
  page,
}) => {
  await signIn(page);
  const { matter, alpha } = await pair(page, 'search selection race');
  await search(page, matter.id, 'notice');
  const gate = await responseGate(page, `/api/matters/${matter.id}/documents/${alpha}`, 'GET');
  try {
    await results(page)
      .getByRole('button', { name: 'Open passage in Owned alpha.txt', exact: true })
      .click();
    expect((await gate.captured()).status).toBe(200);
    await results(page)
      .getByRole('button', { name: 'Open passage in Owned omega.txt', exact: true })
      .click();
    await expect(
      reader(page).getByLabel('Extracted text of Owned omega.txt', { exact: true }),
    ).toBeVisible();
    await gate.release();
    await expect(
      reader(page).getByLabel('Extracted text of Owned alpha.txt', { exact: true }),
    ).toHaveCount(0);
    await expect.poll(() => sourceHighlightText(reader(page))).toContain('PUBLIC OMEGA');
  } finally {
    await gate.dispose();
  }
});

test('obsolete later-page replies cannot replace a new same-matter query', async ({ page }) => {
  await signIn(page);
  const matter = await createMatter(page, 'search page race');
  const id = await uploadText(
    page,
    matter.id,
    'Owned many passages.txt',
    `${'paging clause. '.repeat(8000)}\nomega distinct passage\n`,
  );
  await ready(page, matter.id, 'paging', 1);
  await openSearch(page, matter.id, id);
  const first = await search(page, matter.id, 'paging');
  expect(first.items).toHaveLength(20);
  expect(first.next).not.toBeNull();
  const gate = await responseGate(page, `/api${searchPath(matter.id)}`, 'POST', {
    sameOriginPost: true,
  });
  try {
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    const old = parseContract('source-search-response', (await gate.captured()).body);
    expect(old.items[0]!.startByte).toBeGreaterThan(first.items.at(-1)!.startByte);
    await search(page, matter.id, 'omega');
    await gate.release();
    await expect(results(page).getByRole('listitem')).toHaveCount(1);
    await expect(results(page)).toContainText('omega distinct passage');
    await expect(field(page)).toHaveValue('omega');
  } finally {
    await gate.dispose();
  }
});

test('hidden Files and focus rechecks evict revoked result metadata and exact source bodies', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { matter, alpha } = await pair(page, 'search hidden revocation');
  await search(page, matter.id, 'notice');
  await results(page)
    .getByRole('button', { name: 'Open passage in Owned alpha.txt', exact: true })
    .click();
  await expect.poll(() => sourceHighlightText(reader(page))).toContain('PRIVATE ALPHA');
  await section(page, 'Overview');
  await control.setSourceAccess(matter.id, alpha, false);
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect
      .poll(() => page.locator('.content-search').textContent())
      .not.toContain('PRIVATE ALPHA');
    await section(page, 'Files');
    await expect(results(page)).toBeVisible();
    await expect(results(page)).not.toContainText('Owned alpha.txt');
    await expect(
      reader(page).getByLabel('Extracted text of Owned alpha.txt', { exact: true }),
    ).toHaveCount(0);
    await results(page)
      .getByRole('button', { name: 'Open passage in Owned omega.txt', exact: true })
      .click();
    await expect.poll(() => sourceHighlightText(reader(page))).toContain('PUBLIC OMEGA');
  } finally {
    await control.setSourceAccess(matter.id, alpha, true);
  }
});

test('a revoked exact hit clears stale filenames and offers unavailable-version recovery', async ({
  page,
  surface,
  control,
}) => {
  await signIn(page);
  const { matter, alpha } = await pair(page, 'search revoked inspection');
  await search(page, matter.id, 'alpha');
  await control.setSourceAccess(matter.id, alpha, false);
  try {
    await results(page)
      .getByRole('button', { name: 'Open passage in Owned alpha.txt', exact: true })
      .click();
    await expect(reader(page).getByRole('alert')).toContainText(
      'exact source version is unavailable',
    );
    await expect(results(page)).toHaveCount(0);
    await expect(page.locator('.content-search')).not.toContainText('Owned alpha.txt');
    await capture(page, surface, 'unavailable-version');
    await search(page, matter.id, 'alpha');
    await expect(page.getByRole('status')).toContainText('No matching passages');
    await page.getByRole('button', { name: 'Files', exact: true }).click();
    await expect(
      reader(page).getByLabel('Extracted text of Owned alpha.txt', { exact: true }),
    ).toHaveCount(0);
  } finally {
    await control.setSourceAccess(matter.id, alpha, true);
  }
});

test('phone Back to results restores result scroll and focus with native Enter and touch targets', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'search phone back');
  const id = await uploadText(page, matter.id, 'Owned phone passages.txt', repeat.repeat(600));
  await ready(page, matter.id, 'notice', 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await openSearch(page, matter.id, id);
  await search(page, matter.id, 'notice');
  const card = results(page).locator('.source-search-hit').last();
  const disclosure = card.getByRole('button', { name: 'Show full preview', exact: true });
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  const button = card.getByRole('button', {
    name: 'Open passage in Owned phone passages.txt',
    exact: true,
  });
  await button.scrollIntoViewIfNeeded();
  await button.focus();
  const top = (await button.boundingBox())!.y;
  const scroll = await page.locator('.source-list-pane').evaluate((element) => element.scrollTop);
  await page.keyboard.press('Enter');
  await expect(reader(page).locator('.source-text')).toBeVisible();
  await expect.poll(() => sourceHighlightText(reader(page))).not.toBe('');
  await expectNoOverflow(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  const retained = page
    .locator('.source-search-hit')
    .last()
    .locator('.source-search-preview-toggle');
  await expect(retained).toHaveCount(1);
  await expect(retained).toBeHidden();
  const back = page.getByRole('button', { name: 'Back to results', exact: true });
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await back.click();
  await expect(button).toBeFocused();
  await expect
    .poll(() => page.locator('.source-list-pane').evaluate((element) => element.scrollTop))
    .toBe(scroll);
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  expect(Math.abs((await button.boundingBox())!.y - top)).toBeLessThanOrEqual(1);
  expect((await field(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectNoOverflow(page);
  await capture(page, surface, 'back-to-results');
});

test('partial index coverage remains explicit and transport failure retries the same private query', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'search partial coverage and recovery');
  const [documentId] = await Promise.all([
    uploadText(page, matter.id, 'Owned indexed.txt', 'notice indexed source\n'),
    uploadText(page, matter.id, 'Owned unsupported index.txt', 'x'.repeat(1100)),
  ]);
  await expect
    .poll(
      async () =>
        (
          await post(
            page,
            'source-search-response',
            searchPath(matter.id),
            { query: 'notice' },
            200,
          )
        ).coverage.failed,
      { timeout: 20_000 },
    )
    .toBe(1);
  await openSearch(page, matter.id, documentId);
  const response = await search(page, matter.id, 'notice');
  expect(response.coverage).toMatchObject({ total: 2, ready: 1, failed: 1 });
  await expect(page.getByRole('status')).toContainText('Partial coverage.');
  await capture(page, surface, 'partial-coverage');
  const gate = await responseGate(page, `/api${searchPath(matter.id)}`, 'POST', {
    sameOriginPost: true,
  });
  try {
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await gate.abortDelivery();
    await expect(page.getByRole('button', { name: 'Try search again', exact: true })).toBeVisible();
    await capture(page, surface, 'transport-failure');
  } finally {
    await gate.dispose();
  }
  await page.getByRole('button', { name: 'Try search again', exact: true }).click();
  await expect(results(page).getByRole('listitem')).toHaveCount(1);
  await expect(field(page)).toHaveValue('notice');
});

test('a lost ordinary evidence acknowledgement requires authorized read confirmation and sends no duplicate save', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const { matter, omega } = await pair(page, 'search uncertain evidence');
  const pageResult = await search(page, matter.id, 'omega');
  const hit = pageResult.items[0]!;
  await results(page)
    .getByRole('button', { name: 'Open passage in Owned omega.txt', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toBeEnabled();
  const path = `/api/matters/${matter.id}/documents/${omega}/evidence`;
  const write = await responseGate(page, path, 'POST', { sameOriginPost: true });
  let reads: Awaited<ReturnType<typeof responseGate>> | undefined;
  let posts = 0;
  let evidenceReads = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname !== path) return;
    if (request.method() === 'POST') ++posts;
    if (request.method() === 'GET') ++evidenceReads;
  });
  try {
    await page.getByRole('button', { name: 'Save evidence', exact: true }).click();
    const saved = parseContract('evidence-response', (await write.captured()).body).evidence;
    expect(saved.startByte).toBe(hit.startByte);
    reads = await responseGate(page, path, 'GET');
    await write.abortDelivery();
    expect((await reads.captured()).status).toBe(200);
    await reads.abortDelivery();
    await expect(
      page.getByRole('button', { name: 'Check saved evidence', exact: true }),
    ).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toBeDisabled();
    await expect(page.locator('.evidence-heading .count')).toHaveText('?');
    await expect(page.locator('.evidence-heading .count')).toHaveAttribute(
      'aria-label',
      'Evidence count unconfirmed',
    );
    const readsBeforeResize = evidenceReads;
    await page.setViewportSize({ width: 1280, height: 800 });
    const unconfirmedTab = page.getByRole('tab', { name: 'Evidence (unconfirmed)', exact: true });
    await expect(unconfirmedTab).toBeVisible();
    await unconfirmedTab.click();
    await expect(unconfirmedTab).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.getByRole('button', { name: 'Check saved evidence', exact: true }),
    ).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toBeDisabled();
    await expect(page.locator('.evidence-empty')).toContainText('No saved evidence confirmed.');
    await expect(page.locator('.evidence-empty')).toContainText('Use Check saved evidence above');
    await expect(page.locator('.evidence-empty')).not.toContainText('No evidence saved yet.');
    await capture(page, surface, 'unconfirmed-evidence', true);
    expect(posts).toBe(1);
    expect(evidenceReads).toBe(readsBeforeResize);
    await reads.dispose();
    reads = undefined;
    await page.getByRole('button', { name: 'Check saved evidence', exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Saved evidence confirmed' }),
    ).toBeVisible();
    await expect(page.locator('.evidence-heading .count')).toHaveText('1');
    const confirmedTab = page.getByRole('tab', { name: 'Evidence (1)', exact: true });
    await expect(confirmedTab).toHaveCount(1);
    await expect(confirmedTab).toBeVisible();
    await expect(confirmedTab).toHaveAttribute('aria-selected', 'true');
    const spans = (
      await get(page, 'evidence-list', `/matters/${matter.id}/documents/${omega}/evidence`)
    ).spans;
    expect(spans.map((span) => span.id)).toEqual([saved.id]);
    expect(posts).toBe(1);
  } finally {
    await reads?.dispose();
    await write.dispose();
  }
});

test('late search replies cannot cross a matter switch or sign-out', async ({ page }) => {
  await signIn(page);
  const { matter, alpha } = await pair(page, 'search subject race');
  const other = await createMatter(page, 'search other subject');
  const otherDocument = await uploadText(
    page,
    other.id,
    'Owned other matter.txt',
    'SYNTHETIC OTHER MATTER\nomega notice source\n',
  );
  await ready(page, other.id, 'notice', 1);
  await openSearch(page, matter.id, alpha);
  const old = await responseGate(page, `/api${searchPath(matter.id)}`, 'POST', {
    sameOriginPost: true,
  });
  try {
    await field(page).fill('alpha');
    await field(page).press('Enter');
    expect((await old.captured()).status).toBe(200);
    await page
      .getByRole('navigation', { name: 'Matters', exact: true })
      .getByRole('link')
      .filter({ hasText: other.title })
      .click();
    await section(page, 'Files');
    await page.getByRole('button', { name: 'Search file content', exact: true }).click();
    await expect(field(page)).toHaveValue('');
    await old.release();
    await expect(page.locator('.source-workspace')).not.toContainText('Owned alpha.txt');
    await expect(results(page)).toHaveCount(0);
  } finally {
    await old.dispose();
  }
  const signingOut = await responseGate(page, `/api${searchPath(other.id)}`, 'POST', {
    sameOriginPost: true,
  });
  try {
    await field(page).fill('omega');
    await field(page).press('Enter');
    const pending = parseContract('source-search-response', (await signingOut.captured()).body);
    expect(pending.items[0]!.documentVersionId).toBe(otherDocument);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Open local workspace', exact: true }),
    ).toBeVisible();
    await signingOut.release();
    await expect(page.locator('body')).not.toContainText('Owned other matter.txt');
    await expect(field(page)).toHaveCount(0);
  } finally {
    await signingOut.dispose();
  }
});
test('wide Search keeps a scrolled exact opener and its disclosure across split and reader views', async ({
  page,
  surface,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page);
  const matter = await createMatter(page, 'wide Search passage inspection');
  const filename = 'Owned wide Search passages.txt';
  const text = repeat.repeat(2200);
  const id = await uploadText(page, matter.id, filename, text);
  await ready(page, matter.id, 'notice', 1);
  await openSearch(page, matter.id, id);
  const found = await search(page, matter.id, 'notice');
  expect(found.items).toHaveLength(20);
  const pane = page.locator('.source-list-pane');
  const cards = results(page).locator('.source-search-hit');
  const first = cards.first();
  const opener = cards
    .filter({ hasText: `Bytes ${found.items[10]!.startByte}–${found.items[10]!.endByte}` })
    .getByRole('button', { name: `Open passage in ${filename}`, exact: true });
  const source = reader(page).locator('.source-text');
  const back = reader(page).getByRole('button', { name: 'Back to results', exact: true });
  const paneWidth = () => pane.evaluate((element) => element.clientWidth);
  const openerOffset = () =>
    opener.evaluate((element) => {
      const list = element.closest('.source-list-pane')!;
      return element.getBoundingClientRect().top - list.getBoundingClientRect().top;
    });
  const openerVisible = () =>
    opener.evaluate((element) => {
      const pane = element.closest('.source-list-pane')!.getBoundingClientRect();
      const button = element.getBoundingClientRect();
      return button.top >= pane.top - 1 && button.bottom <= pane.bottom + 1;
    });

  await expect(reader(page)).toBeHidden();
  expect(await paneWidth()).toBeGreaterThan(1000);
  await capture(page, surface, 'wide-search-results');
  await first.getByRole('button', { name: 'Show full preview' }).click();
  await expect(first.getByRole('button', { name: 'Collapse preview' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const firstQuote = await first.locator('blockquote').elementHandle();
  const openerNode = await opener.elementHandle();
  await opener.scrollIntoViewIfNeeded();
  await opener.focus();
  const before = await openerOffset();
  expect(await pane.evaluate((element) => element.scrollTop)).toBeGreaterThan(500);
  await page.keyboard.press('Enter');
  await expect(source).toBeFocused();
  await expect.poll(() => sourceHighlightText(reader(page))).toBe(found.items[10]!.quote);
  expect(await paneWidth()).toBeLessThanOrEqual(390);
  await expect.poll(openerVisible).toBe(true);
  expect(await opener.evaluate((element, saved) => element === saved, openerNode)).toBe(true);

  // The narrow reader owns focus through the resize and the root stays put in a short window.
  await page.setViewportSize({ width: 1024, height: 430 });
  await expect(results(page)).toBeHidden();
  await expect(source).toBeFocused();
  await expect(back).toBeVisible();
  const paper = await page.locator('.paper-scroll').boundingBox();
  expect(paper?.height).toBeGreaterThan(110);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await back.click();
  await expect(opener).toBeFocused();
  expect(await paneWidth()).toBeGreaterThan(900);
  const maxOffset = await opener.evaluate(
    (element) =>
      element.closest('.source-list-pane')!.clientHeight - element.getBoundingClientRect().height,
  );
  expect(Math.abs((await openerOffset()) - Math.min(before, maxOffset))).toBeLessThanOrEqual(2);
  await expect.poll(openerVisible).toBe(true);
  expect(
    await first.locator('blockquote').evaluate((element, saved) => element === saved, firstQuote),
  ).toBe(true);
  await expect(first.getByRole('button', { name: 'Collapse preview' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );

  // A later deliberate move to the results keeps that pane through split collapse.
  await page.setViewportSize({ width: 1440, height: 900 });
  await opener.scrollIntoViewIfNeeded();
  const wideOffset = await openerOffset();
  await opener.click();
  await expect(source).toBeFocused();
  const readerNode = await source.elementHandle();
  await opener.focus();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(opener).toBeFocused();
  await expect(reader(page)).toBeHidden();
  await expect.poll(openerVisible).toBe(true);
  await page.getByRole('button', { name: 'Show source reader', exact: true }).click();
  await expect(back).toBeFocused();
  await expect(source).toBeVisible();
  expect(await source.evaluate((element, saved) => element === saved, readerNode)).toBe(true);
  await expectNoOverflow(page);
  await capture(page, surface, 'wide-search-open');
  await back.click();
  await expect(opener).toBeFocused();
  await expect.poll(openerVisible).toBe(true);
  expect(Math.abs((await openerOffset()) - wideOffset)).toBeLessThanOrEqual(2);

  // The same Enter that opened a pending inspection still owns the resize.
  await page.setViewportSize({ width: 1440, height: 900 });
  await opener.scrollIntoViewIfNeeded();
  await opener.focus();
  const gate = await responseGate(page, `/api/matters/${matter.id}/documents/${id}`, 'GET');
  try {
    await page.keyboard.press('Enter');
    expect((await gate.captured()).status).toBe(200);
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(results(page)).toBeHidden();
    await expect(reader(page).getByText('Opening exact passage…')).toBeVisible();
    await gate.release();
    await expect(source).toBeFocused();
    await expect.poll(() => sourceHighlightText(reader(page))).toBe(found.items[10]!.quote);
  } finally {
    await gate.dispose();
  }
});
