import type { Page, Locator } from '@playwright/test';
import { expect } from '@playwright/test';
import { createMatter, post, uploadText } from './api.js';
import { signIn } from './ui.js';

export const inspectionQuote = 'Owned notice Café e\u0301 👩🏽‍⚖️ exact passage.';
export const readingMarker = '🧾 e\u0301 OWNED_READING_POSITION';
export const inspectionText =
  '\uFEFFOWNED INSPECTION CONTINUITY\n' +
  'Owned preceding context with Ελληνικά and e\u0301 👩🏽‍⚖️ reading words. '.repeat(20) +
  '\n' +
  'Owned preface reading context.\n'.repeat(120) +
  inspectionQuote +
  '\n' +
  'Owned continued reading context.\n'.repeat(70) +
  readingMarker +
  '\n' +
  'Owned following context e\u0301 Ελληνικά.\n'.repeat(150);

export async function prepareInspection(
  page: Page,
  options: { history?: boolean; dense?: boolean } = {},
) {
  await signIn(page);
  const matter = await createMatter(page, 'source inspection continuity');
  const text = options.dense
    ? 'OWNED DENSE NOTICE\n' + 'Owned notice e\u0301 🧾 repeated context.\n'.repeat(3500)
    : inspectionText;
  const filename = 'Owned inspection source.txt';
  const id = await uploadText(page, matter.id, filename, text);
  const other = options.history
    ? await uploadText(
        page,
        matter.id,
        'Owned history starting source.txt',
        'OWNED OTHER STARTING SOURCE\n',
      )
    : id;
  await expect
    .poll(
      async () =>
        (
          await post(
            page,
            'source-search-response',
            `/matters/${matter.id}/source-search`,
            { query: 'notice' },
            200,
          )
        ).coverage.ready,
    )
    .toBe(options.history ? 2 : 1);
  const planned = await post(
    page,
    'source-search-response',
    `/matters/${matter.id}/source-search`,
    { query: 'notice' },
    200,
  );
  const hit = planned.items.find((item) => item.documentVersionId === id);
  if (!hit) throw new Error('The owned search must return its exact source.');
  await page.goto(`/?matter=${matter.id}&view=sources&document=${other}`);
  await page.getByRole('button', { name: 'Search file content', exact: true }).click();
  const query = page.getByRole('textbox', { name: 'Search file content', exact: true });
  await query.fill('notice');
  await query.press('Enter');
  const result = page
    .locator('.source-search-hit')
    .filter({ hasText: `Bytes ${hit.startByte}–${hit.endByte}` })
    .getByRole('button', { name: `Open passage in ${filename}`, exact: true });
  await expect(result).toBeVisible();
  const source = page.getByLabel(`Extracted text of ${filename}`, { exact: true });
  const paper = page.locator('.paper-scroll');
  return { matter, id, other, text, filename, hit, query, result, source, paper };
}
export async function openInspection(
  page: Page,
  options: { history?: boolean; dense?: boolean } = {},
) {
  const seeded = await prepareInspection(page, options);
  await seeded.result.click();
  await expect(seeded.source).toHaveJSProperty('textContent', seeded.text);
  await expect(seeded.source).toBeFocused();
  await page.evaluate(() => document.fonts.ready);
  return seeded;
}
export async function wheelReading(page: Page, paper: Locator, delta = 600) {
  const before = await paper.evaluate((element) => element.scrollTop);
  const box = await paper.boundingBox();
  if (!box) throw new Error('The owned reader must be visible before scrolling.');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, delta);
  await expect.poll(() => paper.evaluate((element) => element.scrollTop)).not.toBe(before);
  return paper.evaluate((element) => element.scrollTop);
}
/** Independent observed glyph rectangle; no native Selection installation. */
export async function characterRect(source: Locator, offset: number) {
  return source.evaluate((element, wanted) => {
    const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let remaining = wanted;
    while (walk.nextNode()) {
      const node = walk.currentNode;
      if (remaining <= (node.textContent?.length ?? 0)) {
        const range = document.createRange();
        range.setStart(node, remaining);
        const width = node.textContent!.codePointAt(remaining)! > 0xffff ? 2 : 1;
        range.setEnd(node, Math.min(node.textContent!.length, remaining + width));
        const rect = range.getBoundingClientRect();
        const viewport = element.closest('.paper-scroll')!.getBoundingClientRect();
        return {
          x: rect.x,
          y: rect.y,
          top: rect.top,
          height: rect.height,
          delta: rect.top - viewport.top,
        };
      }
      remaining -= node.textContent?.length ?? 0;
    }
    throw new Error('The exact owned character must exist.');
  }, offset);
}
export async function wheelCharacterToTop(
  page: Page,
  source: Locator,
  paper: Locator,
  offset: number,
  delta = 2,
) {
  const at = await characterRect(source, offset);
  await wheelReading(page, paper, at.delta - delta);
  await expect
    .poll(async () => Math.abs((await characterRect(source, offset)).delta - delta))
    .toBeLessThanOrEqual(1);
}
export async function emptySourceRegistry(page: Page) {
  expect(
    await page.evaluate(() => !('highlights' in CSS) || !CSS.highlights.has('source-evidence')),
  ).toBe(true);
}
