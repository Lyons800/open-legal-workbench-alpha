import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import type { BrowserSurface } from './support/control.js';
import {
  createMatter,
  get,
  unicodeQuote,
  unicodeText,
  uploadDocx,
  uploadText,
} from './support/api.js';
import { expectNoOverflow, locateQuote, openEvidence, signIn } from './support/ui.js';
import { workspaceCaptureEnabled } from './support/workspace-captures.js';

async function capture(page: Page, surface: BrowserSurface, state: string) {
  if (!workspaceCaptureEnabled(surface)) return;
  const directory = resolve('.artifacts/ace-document-workspace/after');
  await mkdir(directory, { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: resolve(directory, `${state}-${page.viewportSize()!.width}.png`) });
}

test('extraction notes are compact, reopenable and keyboard dismissible without hiding tracked-change limitations', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'extraction notes workspace');
  const documentId = await uploadDocx(
    page,
    matter.id,
    'Negotiation draft.docx',
    '36-comments-revisions.docx',
  );
  const { document } = await get(
    page,
    'document-response',
    `/matters/${matter.id}/documents/${documentId}`,
  );
  expect(document.warnings).toContain(
    'TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED',
  );

  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/?matter=${matter.id}&view=sources&document=${documentId}`);
    const source = page.getByLabel('Extracted text of Negotiation draft.docx', { exact: true });
    await expect(source).toHaveText(document.extractionVersion.normalizedText);
    const notes = page.getByRole('region', { name: 'Extraction notes', exact: true });
    const toggle = notes.getByRole('button', { name: /^Extraction notes/u });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(notes.getByRole('list')).toBeHidden();
    await expect(notes).toContainText('Tracked changes: insertions included, deletions omitted');
    await expectNoOverflow(page);
    await capture(page, surface, 'focused-document');
    await toggle.focus();
    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(notes.getByRole('list')).toContainText(
      'Insertions are included and deletions are omitted',
    );
    await capture(page, surface, 'extraction-notes');
    await notes.getByRole('button', { name: 'Close extraction notes', exact: true }).click();
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(notes.getByRole('list')).toBeHidden();
    await expect(source).toHaveText(document.extractionVersion.normalizedText);
    await toggle.press('Space');
    await expect(notes.getByRole('list')).toBeVisible();
    await toggle.press('Space');
    await expectNoOverflow(page);
  }

  await page.setViewportSize({ width: 844, height: 430 });
  await page.getByRole('button', { name: 'Source details', exact: true }).click();
  const notes = page.getByRole('region', { name: 'Extraction notes', exact: true });
  await notes.getByRole('button', { name: /^Extraction notes/u }).click();
  await expect(notes.getByRole('list')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Source details', exact: true })).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Source views', exact: true });
  const evidence = tabs.getByRole('tab', { name: /^Evidence/u });
  await evidence.click();
  await expect(evidence).toBeFocused();
  const scroll = page.getByRole('tabpanel', { name: /^Evidence/u }).locator('.evidence-scroll');
  await expect(scroll).toBeVisible();
  const geometry = await scroll.evaluate((element) => ({
    top: element.getBoundingClientRect().top,
    bottom: element.getBoundingClientRect().bottom,
    usableHeight: element.clientHeight,
    fullHeight: element.scrollHeight,
    viewport: innerHeight,
  }));
  expect(geometry.top).toBeGreaterThanOrEqual(0);
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.viewport);
  expect(geometry.usableHeight).toBeGreaterThanOrEqual(80);
  expect(geometry.fullHeight).toBeGreaterThan(geometry.usableHeight);
  await expectNoOverflow(page);
});

test('the optional evidence inspector retains a draft and opens when a reader selects exact Unicode text', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'focused evidence workspace');
  const documentId = await uploadText(page, matter.id, 'Client instructions.txt', unicodeText);
  await page.goto(`/?matter=${matter.id}&view=sources&document=${documentId}`);
  const source = page.getByLabel('Extracted text of Client instructions.txt', { exact: true });
  await expect(source).toBeVisible();
  const inspector = page.getByRole('complementary', { name: 'Evidence inspector', exact: true });
  const toggle = page.locator('.reader-evidence-toggle');
  await expect(inspector).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await openEvidence(page);
  await locateQuote(page, unicodeQuote);
  const draft = page.getByRole('textbox', { name: 'Exact text from the source', exact: true });
  await expect(draft).toHaveValue(unicodeQuote);
  await page.getByRole('button', { name: 'Close evidence', exact: true }).click();
  await expect(toggle).toBeFocused();
  await expect(inspector).toBeHidden();
  await toggle.press('Enter');
  await expect(draft).toHaveValue(unicodeQuote);
  await expect(page.getByRole('heading', { name: 'Selected passage', exact: true })).toBeVisible();
  await capture(page, surface, 'evidence-draft');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByRole('button', { name: 'Close evidence', exact: true }).click();
  await source.evaluate((element, quote) => {
    const text = element.firstChild!;
    const start = text.textContent!.indexOf(quote);
    if (start < 0) throw new Error('Owned Unicode passage is missing');
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, start + quote.length);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    element.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true }));
  }, unicodeQuote);
  await expect(inspector).toBeVisible();
  await expect(inspector.getByRole('blockquote')).toHaveText(unicodeQuote);
  const { spans } = await get(
    page,
    'evidence-list',
    `/matters/${matter.id}/documents/${documentId}/evidence`,
  );
  expect(spans).toHaveLength(0);
  await expectNoOverflow(page);
});
