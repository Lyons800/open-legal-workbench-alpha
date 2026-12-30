import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../fixtures.js';
import { createMatter, post, uploadText } from './api.js';
import { signIn } from './ui.js';
import { openInspection, prepareInspection, wheelReading } from './source-inspection.js';
import { sourceCaretPoint, nativeSourceSelection } from './native-source-selection.js';
import { sourceHighlightText } from './source-highlight.js';

async function uncovered(locator: Locator) {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = element.ownerDocument.elementFromPoint(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
    );
    return rect.width > 0 && rect.height > 0 && hit !== null && element.contains(hit);
  });
}

function views(page: Page) {
  const tabs = page.getByRole('tablist', { name: 'Source views', exact: true });
  return {
    tabs,
    text: tabs.getByRole('tab', { name: 'Text', exact: true }),
    evidence: tabs.getByRole('tab', { name: /^Evidence/u }),
    textPanel: page.getByRole('tabpanel', { name: 'Text', exact: true }),
    evidencePanel: page.getByRole('tabpanel', { name: /^Evidence/u }),
  };
}

/** Same behavioral cases run in the built, Vite and forwarded controller-owned lanes. */
export function sourceReaderInteractionCases() {
  test('source workflow keeps native preview selection separate from exact source opening and keyboard inspection', async ({
    page,
  }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const seed = await prepareInspection(page, { history: true });
    const card = page
      .locator('.source-search-hit')
      .filter({ hasText: `Bytes ${seed.hit.startByte}–${seed.hit.endByte}` });
    const quote = card.locator('blockquote');
    await expect(quote).toHaveJSProperty('textContent', seed.hit.quote);
    await quote.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    const start = seed.hit.quote.indexOf('Owned');
    expect(start).toBeGreaterThanOrEqual(0);
    const from = await sourceCaretPoint(quote, start);
    const to = await sourceCaretPoint(quote, start + 'Owned'.length);
    const detailGets: string[] = [];
    const mutations: string[] = [];
    page.on('request', (request) => {
      if (
        new URL(request.url()).pathname === `/api/matters/${seed.matter.id}/documents/${seed.id}` &&
        request.method() === 'GET'
      )
        detailGets.push(request.url());
      if (request.method() === 'POST') mutations.push(request.url());
    });
    const location = page.url();
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    expect((await nativeSourceSelection(quote)).quote).toBe('Owned');
    await page.mouse.up();
    expect((await nativeSourceSelection(quote)).quote).toBe('Owned');
    await page.keyboard.press('ControlOrMeta+c');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Owned');
    expect(page.url()).toBe(location);
    expect(detailGets).toEqual([]);
    expect(mutations).toEqual([]);
    await expect(seed.source).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toHaveCount(0);
    await seed.result.click();
    await expect(seed.source).toHaveJSProperty('textContent', seed.text);
    await expect(seed.source).toBeFocused();
    expect(detailGets.length).toBeGreaterThan(0);
    expect(mutations).toEqual([]);
    await page.setViewportSize({ width: 1280, height: 800 });
    const control = views(page);
    await control.text.focus();
    await page.keyboard.press('ArrowRight');
    await expect(control.evidence).toBeFocused();
    await expect(control.evidencePanel).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(control.text).toBeFocused();
    await expect(seed.source).toHaveJSProperty('textContent', seed.text);
    expect(mutations).toEqual([]);
  });

  for (const width of [1280, 1024, 390]) {
    test(`source tabs preserve exact text, native tab entry and expanded details at ${width}px`, async ({
      page,
    }) => {
      const seed = await openInspection(page);
      const originalNode = await seed.source.evaluateHandle((element) => element.firstChild);
      try {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
        const control = views(page);
        await expect(control.tabs).toBeVisible();
        await expect(control.text).toHaveAttribute('tabindex', '0');
        await expect(control.evidence).toHaveAttribute('tabindex', '-1');
        expect(await control.text.getAttribute('aria-controls')).toBe(
          await control.textPanel.getAttribute('id'),
        );
        const evidenceId = await control.evidence.getAttribute('aria-controls');
        expect(evidenceId).toBeTruthy();
        await page.getByRole('button', { name: 'Source details', exact: true }).click();
        const details = page.getByRole('region', { name: 'Source details', exact: true });
        await expect(details).toBeVisible();
        await control.text.focus();
        await page.keyboard.press('ArrowRight');
        await expect(control.evidence).toBeFocused();
        await expect(control.evidence).toHaveAttribute('aria-selected', 'true');
        await expect(control.evidence).toHaveAttribute('tabindex', '0');
        await expect(control.text).toHaveAttribute('tabindex', '-1');
        await expect(control.evidencePanel).toBeVisible();
        expect(await control.evidencePanel.getAttribute('id')).toBe(evidenceId);
        await expect(seed.source).toBeHidden();
        await expect(details).toBeVisible();
        expect(await uncovered(control.evidence)).toBe(true);
        const geometry = await control.evidencePanel.evaluate((element) => {
          const tabs = element.ownerDocument.querySelector('.mobile-reader-tabs')!;
          return {
            top: element.getBoundingClientRect().top,
            tabsBottom: tabs.getBoundingClientRect().bottom,
          };
        });
        expect(geometry.top).toBeGreaterThanOrEqual(geometry.tabsBottom - 1);
        await page.keyboard.press('Tab');
        expect(
          await control.evidencePanel.evaluate((element) =>
            element.contains(element.ownerDocument.activeElement),
          ),
        ).toBe(true);
        await control.evidence.focus();
        await page.keyboard.press('Home');
        await expect(control.text).toBeFocused();
        await expect(control.textPanel).toBeVisible();
        await page.keyboard.press('ArrowLeft');
        await expect(control.evidence).toBeFocused();
        await page.keyboard.press('Home');
        await page.keyboard.press('Control+ArrowRight');
        await expect(control.text).toBeFocused();
        await expect(control.text).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press('End');
        await expect(control.evidence).toBeFocused();
        await page.keyboard.press('ArrowRight');
        await expect(control.text).toBeFocused();
        await page.keyboard.press('Tab');
        expect(
          await control.textPanel.evaluate((element) =>
            element.contains(element.ownerDocument.activeElement),
          ),
        ).toBe(true);
        await expect(seed.source).toHaveJSProperty('textContent', seed.text);
        expect(
          await seed.source.evaluate((element, node) => element.firstChild === node, originalNode),
        ).toBe(true);
      } finally {
        await originalNode.dispose();
      }
    });
  }

  test('persistent source identity remains available after real scroll and at narrow widths', async ({
    page,
  }) => {
    await signIn(page);
    const matter = await createMatter(page, 'persistent source identity');
    const filename = 'Owned source — ' + 'Café e\u0301 long identity '.repeat(7) + '.txt';
    const text = Array.from(
      { length: 220 },
      (_, i) => `Owned line ${i}: exact Café e\u0301 source prose.`,
    ).join('\n');
    const id = await uploadText(page, matter.id, filename, text);
    await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
    const source = page.getByLabel(`Extracted text of ${filename}`, { exact: true });
    await expect(source).toHaveJSProperty('textContent', text);
    const paper = page.locator('.paper-scroll');
    await wheelReading(page, paper, 900);
    const toolbar = page.locator('.reader-toolbar');
    for (const width of [1440, 1280, 390, 320]) {
      await page.setViewportSize({ width, height: width < 700 ? 844 : 800 });
      await expect(toolbar).toContainText(filename);
      const identity = toolbar.getByText(filename, { exact: true });
      await expect(identity).toBeVisible();
      expect(await uncovered(identity)).toBe(true);
      const position = await identity.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: innerWidth,
          height: innerHeight,
        };
      });
      expect(position.top).toBeGreaterThanOrEqual(0);
      expect(position.left).toBeGreaterThanOrEqual(0);
      expect(position.bottom).toBeLessThanOrEqual(position.height);
      expect(position.right).toBeLessThanOrEqual(position.width);
      await expect(source).toHaveJSProperty('textContent', text);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
    await page.getByRole('button', { name: 'Source details', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Source details', exact: true })).toContainText(
      filename,
    );
  });

  test('reader breakpoint changes preserve a wide evidence draft selection and undo on the same field', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1281, height: 800 });
    await signIn(page);
    const matter = await createMatter(page, 'wide evidence draft breakpoint');
    const filename = 'Owned draft source.txt';
    const text = 'Owned draft source. Café e\u0301.';
    const id = await uploadText(page, matter.id, filename, text);
    await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
    const source = page.getByLabel(`Extracted text of ${filename}`, { exact: true });
    await expect(source).toHaveJSProperty('textContent', text);
    const toggle = page.locator('.reader-evidence-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    const pane = page.locator('.evidence-pane');
    await pane.locator('summary').filter({ hasText: 'Locate a quotation' }).click();
    const field = pane.getByRole('textbox', { name: 'Exact text from the source', exact: true });
    const draft = 'Owned locate draft Café e\u0301';
    await field.fill(draft);
    await field.press('Home');
    await field.press('ArrowRight');
    await page.keyboard.type('X');
    await page.keyboard.press('Shift+ArrowLeft');
    const selection = () =>
      field.evaluate((element: HTMLTextAreaElement) => ({
        start: element.selectionStart,
        end: element.selectionEnd,
        direction: element.selectionDirection,
      }));
    const expected = { start: 1, end: 2, direction: 'backward' };
    expect(await selection()).toEqual(expected);
    await expect(field).toHaveValue('OXwned locate draft Café e\u0301');
    const original = await field.elementHandle();
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(views(page).evidence).toHaveAttribute('aria-selected', 'true');
      await expect(field).toBeFocused();
      expect(await selection()).toEqual(expected);
      await expect(source).toBeHidden();
      await page.setViewportSize({ width: 1281, height: 800 });
      await expect(field).toBeFocused();
      expect(await field.evaluate((element, prior) => element === prior, original)).toBe(true);
      expect(await selection()).toEqual(expected);
      await page.keyboard.press('ControlOrMeta+z');
      await expect(field).toHaveValue(draft);
      await expect(page.locator('.reader-layout [role=tabpanel]')).toHaveCount(0);
      await expect(source).toHaveJSProperty('textContent', text);
    } finally {
      await original.dispose();
    }
  });

  test('a native Chromium composition continues in a focused evidence draft across narrowing', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1281, height: 800 });
    await signIn(page);
    const matter = await createMatter(page, 'evidence composition breakpoint');
    const filename = 'Owned composition source.txt';
    const id = await uploadText(page, matter.id, filename, 'Owned source for a composition draft.');
    await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
    await page.locator('.reader-evidence-toggle').click();
    const pane = page.locator('.evidence-pane');
    await pane.locator('summary').filter({ hasText: 'Locate a quotation' }).click();
    const field = pane.getByRole('textbox', { name: 'Exact text from the source', exact: true });
    await field.fill('Owned ');
    await field.press('End');
    const events = await field.evaluateHandle((element) => {
      const seen: string[] = [];
      for (const type of ['compositionstart', 'compositionend'])
        element.addEventListener(type, (event) => seen.push(`${event.type}:${event.isTrusted}`));
      return seen;
    });
    const devtools = await page.context().newCDPSession(page);
    try {
      await devtools.send('Input.imeSetComposition', {
        text: 'あ',
        selectionStart: 1,
        selectionEnd: 1,
      });
      await expect(field).toHaveValue('Owned あ');
      expect(await events.jsonValue()).toEqual(['compositionstart:true']);
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(views(page).evidence).toHaveAttribute('aria-selected', 'true');
      await expect(field).toBeFocused();
      expect(await events.jsonValue()).toEqual(['compositionstart:true']);
      await devtools.send('Input.imeSetComposition', {
        text: 'あい',
        selectionStart: 2,
        selectionEnd: 2,
      });
      await expect(field).toHaveValue('Owned あい');
      await devtools.send('Input.insertText', { text: '愛' });
      await expect(field).toHaveValue('Owned 愛');
      // DevTools commit may emit an untrusted end event even when it finalizes Chromium's
      // active native composition. The start must be trusted, and it must not end at resize.
      expect(await events.jsonValue()).toEqual([
        'compositionstart:true',
        expect.stringMatching(/^compositionend:/u),
      ]);
    } finally {
      await devtools.detach();
      await events.dispose();
    }
  });

  test('reader repairs only its hidden focus and keeps the wide inspector open after showing exact evidence', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1281, height: 800 });
    await signIn(page);
    const title = 'Owned source evidence breakpoint';
    const matter = await createMatter(page, title);
    const filename = 'Owned evidence source.txt';
    const quote = 'Café e\u0301 👩🏽‍⚖️ owned notice';
    const text = `Owned exact source\n${quote}\nFurther context.\n`;
    const id = await uploadText(page, matter.id, filename, text);
    const startByte = Buffer.from(text).indexOf(Buffer.from(quote));
    await post(page, 'evidence-response', `/matters/${matter.id}/documents/${id}/evidence`, {
      startByte,
      endByte: startByte + Buffer.byteLength(quote),
    });
    await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
    const source = page.getByLabel(`Extracted text of ${filename}`, { exact: true });
    const wideToggle = page.locator('.reader-evidence-toggle');
    await expect(source).toBeVisible();
    await expect(wideToggle).toHaveAttribute('aria-expanded', 'false');
    await wideToggle.focus();
    await page.setViewportSize({ width: 1280, height: 800 });
    const control = views(page);
    await expect(control.text).toBeFocused();
    await control.evidence.click();
    await expect(control.evidence).toBeFocused();
    await expect(control.evidence).toHaveAttribute('aria-selected', 'true');
    await expect(control.evidencePanel).toBeVisible();
    await page.setViewportSize({ width: 1281, height: 800 });
    const pane = page.getByRole('complementary', { name: 'Evidence inspector', exact: true });
    await expect(pane).toBeFocused();
    await expect(pane).toHaveAttribute('tabindex', '-1');
    await expect(wideToggle).toHaveAttribute('aria-expanded', 'true');
    const show = pane.getByRole('button', { name: 'Show in source', exact: true });
    await show.click();
    await expect(
      pane.getByText('Exact passage resolved against its saved source version.'),
    ).toBeVisible();
    await expect(wideToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(
      pane.getByRole('button', { name: 'Show source passage', exact: true }),
    ).toBeVisible();
    const reader = page.getByRole('region', { name: 'Source reader', exact: true });
    await expect.poll(() => sourceHighlightText(reader)).toBe(quote);
    await pane.getByRole('button', { name: 'Close evidence', exact: true }).click();
    await expect(wideToggle).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(control.text).toBeFocused();
    await page.setViewportSize({ width: 1281, height: 800 });
    await expect(source).toBeFocused();

    // The shared intent epoch must veto repair even if later outside input leaves no focusable owner.
    await wideToggle.focus();
    await expect(wideToggle).toBeFocused();
    // Main is programmatically focusable; use noninteractive sidebar chrome for a real body blur.
    await page.getByRole('heading', { name: 'Recent matters', exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(control.text).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true);
    await expect(source).toHaveJSProperty('textContent', text);
  });
}
