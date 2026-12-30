import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { createMatter, get, post, uploadText } from './support/api.js';
import { locateQuote, openEvidence, section, signIn } from './support/ui.js';
import {
  sourceCaretPoint,
  nativeSourceSelection,
  recordNativeSelection,
} from './support/native-source-selection.js';
import { sourceHighlightText, sourceHighlightInView } from './support/source-highlight.js';

import { responseGate } from './support/response-gate.js';

async function realDrag(page: Page, source: Locator, start: number, end: number) {
  await page.evaluate(() => document.fonts.ready);
  const from = await sourceCaretPoint(source, start);
  const to = await sourceCaretPoint(source, end);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

async function registeredSourceRanges(page: Page) {
  return page.evaluate(() => {
    if (!('highlights' in CSS)) return [];
    return [...(CSS.highlights.get('source-evidence') ?? [])].map((range) => {
      if (!(range instanceof Range)) throw new Error('Owned source paint must use a live Range.');
      return range.toString();
    });
  });
}

const nativeQuote = 'Café e\u0301 👩🏽‍⚖️ notice.';
const nativeFixture =
  'OWNED SOURCE SELECTION FIXTURE\nAlpha ' + nativeQuote + ' Omega.\nSecond owned line.\n';

for (const mode of ['custom', 'fallback'] as const) {
  test(`native source selection ${mode} keeps mouse ranges, copy and Shift extension after highlighting`, async ({
    page,
  }, info) => {
    if (mode === 'fallback') {
      await page.addInitScript(() => {
        Object.defineProperty(window, 'Highlight', { configurable: true, value: undefined });
      });
    }
    await page.addInitScript(() => {
      const state = window as Window & { ownedSelectionReplays?: number };
      state.ownedSelectionReplays = 0;
      const original = Object.getOwnPropertyDescriptor(Selection.prototype, 'setBaseAndExtent')!
        .value as Selection['setBaseAndExtent'];
      Selection.prototype.setBaseAndExtent = function (...args: Parameters<typeof original>) {
        ++state.ownedSelectionReplays!;
        return original.apply(this, args);
      };
    });
    await signIn(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const matter = await createMatter(page, 'native mouse selection');
    const id = await uploadText(page, matter.id, 'Owned native selection.txt', nativeFixture);
    const source = page.getByLabel('Extracted text of Owned native selection.txt', { exact: true });
    const start = nativeFixture.indexOf(nativeQuote),
      end = start + nativeQuote.length;
    for (const direction of ['forward', 'backward'] as const) {
      await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
      await expect(source).toHaveText(nativeFixture);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => navigator.clipboard.writeText('OWNED COPY SENTINEL'));
      const from = await sourceCaretPoint(source, direction === 'forward' ? start : end);
      const to = await sourceCaretPoint(source, direction === 'forward' ? end : start);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 12 });
      const beforeUp = await nativeSourceSelection(source);
      await source.evaluate((element) => {
        const probe = element as HTMLElement & {
          ownedNativeRange?: Range;
          ownedTextNode?: Node | null;
        };
        probe.ownedNativeRange = window.getSelection()!.getRangeAt(0);
        probe.ownedTextNode = element.firstChild;
      });
      expect(beforeUp.quote).toBe(nativeQuote);
      expect(beforeUp.direction).toBe(direction);
      await page.mouse.up();
      await expect.poll(() => sourceHighlightText(source)).toBe(nativeQuote);
      const afterUp = await nativeSourceSelection(source);
      const nativeObjects = await source.evaluate((element) => {
        const probe = element as HTMLElement & {
          ownedNativeRange?: Range;
          ownedTextNode?: Node | null;
        };
        return {
          sameTextNode: probe.ownedTextNode === element.firstChild,
          sameNativeRange: probe.ownedNativeRange === window.getSelection()!.getRangeAt(0),
          replays: (window as Window & { ownedSelectionReplays?: number }).ownedSelectionReplays,
        };
      });
      if (mode === 'custom')
        expect(nativeObjects).toEqual({ sameTextNode: true, sameNativeRange: true, replays: 0 });
      else {
        await expect(source.locator('mark')).toHaveJSProperty('textContent', nativeQuote);
        expect(nativeObjects.replays).toBeGreaterThan(0);
      }
      await page.keyboard.press('ControlOrMeta+c');
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const afterCopy = await nativeSourceSelection(source);
      await page.keyboard.down('Shift');
      await page.keyboard.press(direction === 'forward' ? 'ArrowRight' : 'ArrowLeft');
      await page.keyboard.up('Shift');
      const afterArrow = await nativeSourceSelection(source);
      const arrowQuote =
        direction === 'forward'
          ? nativeFixture.slice(start, end + 1)
          : nativeFixture.slice(start - 1, end);
      const extensionPoint = await sourceCaretPoint(
        source,
        direction === 'forward' ? end + 2 : start - 2,
      );
      await page.keyboard.down('Shift');
      await page.mouse.move(extensionPoint.x, extensionPoint.y);
      await page.mouse.down();
      const extending = await nativeSourceSelection(source);
      await page.mouse.up();
      await page.keyboard.up('Shift');
      const afterExtension = await nativeSourceSelection(source);
      await recordNativeSelection(
        page,
        info,
        `mouse-${mode}-${direction}`,
        {
          expected: { quote: nativeQuote, start, end, direction },
          beforeUp,
          afterUp,
          nativeObjects,
          copied,
          afterCopy,
          afterArrow,
          extending,
          afterExtension,
        },
        nativeFixture,
      );
      expect
        .soft(afterUp, 'Highlighting must preserve the native logical selection and focus.')
        .toEqual(beforeUp);
      expect
        .soft(copied, 'Native Copy must copy the selected exact source text.')
        .toBe(nativeQuote);
      const expectedExtended =
        direction === 'forward'
          ? nativeFixture.slice(start, end + 2)
          : nativeFixture.slice(start - 2, end);
      expect
        .soft(afterArrow.quote, 'Native Shift+Arrow extension must survive its keyup highlight.')
        .toBe(arrowQuote);
      expect.soft(afterArrow.direction).toBe(direction);
      expect
        .soft(
          extending.quote,
          'Shift extension must continue from the original native focus endpoint.',
        )
        .toBe(expectedExtended);
      expect
        .soft(afterExtension.quote, 'Evidence updates must preserve the extended native selection.')
        .toBe(expectedExtended);
    }
  });
}

test('native source selection keeps a real drag range through keyup capture before pointer release', async ({
  page,
}, info) => {
  await signIn(page);
  const matter = await createMatter(page, 'native keyup selection');
  const id = await uploadText(page, matter.id, 'Owned keyup selection.txt', nativeFixture);
  await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
  const source = page.getByLabel('Extracted text of Owned keyup selection.txt', { exact: true });
  await expect(source).toHaveText(nativeFixture);
  await page.evaluate(() => document.fonts.ready);
  const start = nativeFixture.indexOf(nativeQuote);
  const from = await sourceCaretPoint(source, start);
  const to = await sourceCaretPoint(source, start + nativeQuote.length);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  const beforeKeyUp = await nativeSourceSelection(source);
  expect(beforeKeyUp.quote).toBe(nativeQuote);
  await page.keyboard.down('Shift');
  await page.keyboard.up('Shift');
  await expect.poll(() => sourceHighlightText(source)).toBe(nativeQuote);
  const afterKeyUp = await nativeSourceSelection(source);
  await page.mouse.up();
  await recordNativeSelection(page, info, 'drag-keyup', { beforeKeyUp, afterKeyUp }, nativeFixture);
  expect(afterKeyUp, 'Keyup capture must preserve a native user range.').toEqual(beforeKeyUp);
});

test('native source selection control validates copy and supported browser extension gestures', async ({
  page,
}, info) => {
  await signIn(page);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const matter = await createMatter(page, 'native selection control');
  const id = await uploadText(page, matter.id, 'Owned selection control.txt', nativeFixture);
  await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
  const appSource = page.getByLabel('Extracted text of Owned selection control.txt', {
    exact: true,
  });
  await expect(appSource).toHaveText(nativeFixture);
  // An owned, handler-free browser control distinguishes UA behavior from React mutation.
  // It receives no production state or network capability.
  await appSource.evaluate((element, text) => {
    const control = document.createElement('pre');
    control.className = 'source-text';
    control.tabIndex = 0;
    control.setAttribute('aria-label', 'Owned handler-free native control');
    control.textContent = text;
    element.after(control);
  }, nativeFixture);
  const control = page.getByLabel('Owned handler-free native control', { exact: true });
  await control.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const start = nativeFixture.indexOf(nativeQuote);
  const end = start + nativeQuote.length;
  const from = await sourceCaretPoint(control, start);
  const to = await sourceCaretPoint(control, end);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  const beforeUp = await nativeSourceSelection(control);
  expect(beforeUp.quote).toBe(nativeQuote);
  await page.mouse.up();
  const afterUp = await nativeSourceSelection(control);
  expect(afterUp).toEqual(beforeUp);
  await page.evaluate(() => navigator.clipboard.writeText('OWNED COPY SENTINEL'));
  await page.keyboard.press('ControlOrMeta+c');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(nativeQuote);
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  const afterShiftArrow = await nativeSourceSelection(control);
  const extensionPoint = await sourceCaretPoint(control, end + 1);
  await page.keyboard.down('Shift');
  await page.mouse.click(extensionPoint.x, extensionPoint.y);
  await page.keyboard.up('Shift');
  const afterShiftClick = await nativeSourceSelection(control);
  await recordNativeSelection(
    page,
    info,
    'handler-free-control',
    { beforeUp, afterUp, copied, afterShiftArrow, afterShiftClick },
    nativeFixture,
  );
  expect(afterShiftClick.quote).toBe(nativeFixture.slice(start, end + 1));
});

test('native source selection custom highlight comparison keeps stable text, copy and Shift extension', async ({
  page,
}, info) => {
  await signIn(page);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const matter = await createMatter(page, 'custom highlight comparison');
  const id = await uploadText(page, matter.id, 'Owned custom highlight.txt', nativeFixture);
  await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
  const appSource = page.getByLabel('Extracted text of Owned custom highlight.txt', {
    exact: true,
  });
  await expect(appSource).toHaveText(nativeFixture);
  await page.route('**/owned-native-highlight.css', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/css',
      body: '.source-text::highlight(owned-native-probe) { background-color: rgb(255, 220, 80); color: rgb(30, 30, 30); }',
    }),
  );
  await appSource.evaluate((element, text) => {
    if (
      !('highlights' in CSS) ||
      typeof Highlight !== 'function' ||
      !CSS.supports('selector(::highlight(owned-native-probe))')
    ) {
      throw new Error('Owned comparison requires supported CSS Custom Highlights.');
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/owned-native-highlight.css';
    document.head.append(link);
    const control = document.createElement('pre');
    control.className = 'source-text';
    control.tabIndex = 0;
    control.setAttribute('aria-label', 'Owned stable-text highlight control');
    control.textContent = text;
    element.after(control);
    const initialNode = control.firstChild;
    const capture = () => {
      const selection = window.getSelection();
      if (
        !selection ||
        selection.isCollapsed ||
        !selection.anchorNode ||
        !selection.focusNode ||
        !control.contains(selection.anchorNode) ||
        !control.contains(selection.focusNode)
      )
        return;
      CSS.highlights.set('owned-native-probe', new Highlight(selection.getRangeAt(0).cloneRange()));
      control.dataset.stableTextNode = String(initialNode === control.firstChild);
    };
    control.addEventListener('pointerup', capture);
    control.addEventListener('keyup', capture);
  }, nativeFixture);
  const control = page.getByLabel('Owned stable-text highlight control', { exact: true });
  await control.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const start = nativeFixture.indexOf(nativeQuote);
  const end = start + nativeQuote.length;
  for (const direction of ['forward', 'backward'] as const) {
    await page.evaluate(() => CSS.highlights.delete('owned-native-probe'));
    // Start a new gesture outside the previous selection, avoiding native text drag-and-drop.
    const resetPoint = await sourceCaretPoint(control, 0);
    await page.mouse.click(resetPoint.x, resetPoint.y);
    const from = await sourceCaretPoint(control, direction === 'forward' ? start : end);
    const to = await sourceCaretPoint(control, direction === 'forward' ? end : start);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    const beforeUp = await nativeSourceSelection(control);
    expect(beforeUp.quote).toBe(nativeQuote);
    expect(beforeUp.direction).toBe(direction);
    await page.mouse.up();
    await expect(control).toHaveAttribute('data-stable-text-node', 'true');
    const highlighted = await page.evaluate(() => {
      const highlight = CSS.highlights.get('owned-native-probe');
      return [...highlight!].map((range) => {
        if (!(range instanceof Range)) throw new Error('Owned control must use a live Range.');
        return range.toString();
      });
    });
    expect(highlighted).toEqual([nativeQuote]);
    const afterUp = await nativeSourceSelection(control);
    expect(afterUp).toEqual(beforeUp);
    await page.evaluate(() => navigator.clipboard.writeText('OWNED COPY SENTINEL'));
    await page.keyboard.press('ControlOrMeta+c');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(nativeQuote);
    await page.keyboard.down('Shift');
    await page.keyboard.press(direction === 'forward' ? 'ArrowRight' : 'ArrowLeft');
    await page.keyboard.up('Shift');
    const afterShiftArrow = await nativeSourceSelection(control);
    const extended =
      direction === 'forward'
        ? nativeFixture.slice(start, end + 1)
        : nativeFixture.slice(start - 1, end);
    expect(afterShiftArrow.quote).toBe(extended);
    expect(afterShiftArrow.direction).toBe(direction);
    await recordNativeSelection(
      page,
      info,
      `custom-highlight-${direction}`,
      { beforeUp, afterUp, copied, highlighted, afterShiftArrow },
      nativeFixture,
    );
  }
  await page.evaluate(() => CSS.highlights.delete('owned-native-probe'));
  expect(await page.evaluate(() => CSS.highlights.has('owned-native-probe'))).toBe(false);
});

for (const mode of ['custom', 'fallback'] as const) {
  test(`native source selection ${mode} saves exact UTF8 evidence and jumps long saved/search passages`, async ({
    page,
  }) => {
    if (mode === 'fallback')
      await page.addInitScript(() => {
        Object.defineProperty(window, 'Highlight', { configurable: true, value: undefined });
      });
    await signIn(page);
    const matter = await createMatter(page, 'long source passage navigation');
    const prefix = 'Owned preface only.\n'.repeat(160);
    const longText = prefix + nativeQuote + '\nOwned closing only.\n';
    const filename = 'Owned long canonical source.txt';
    const id = await uploadText(page, matter.id, filename, longText);
    await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
    const source = page.getByLabel(`Extracted text of ${filename}`, { exact: true });
    await expect(source).toHaveText(longText);
    await page.evaluate(() => document.fonts.ready);
    await openEvidence(page);
    await locateQuote(page, nativeQuote);
    await page.getByRole('button', { name: 'Save evidence', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Passage saved to this matter.');
    const { spans } = await get(
      page,
      'evidence-list',
      `/matters/${matter.id}/documents/${id}/evidence`,
    );
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({
      quote: nativeQuote,
      startByte: Buffer.byteLength(prefix),
      endByte: Buffer.byteLength(prefix + nativeQuote),
    });
    await source.evaluate((element) => {
      element.closest('.paper-scroll')!.scrollTop = 0;
    });
    expect(await sourceHighlightInView(source)).toBe(false);
    const show = page.getByRole('button', { name: /^(Show in source|Show source passage)$/u });
    await show.click();
    await expect.poll(() => sourceHighlightText(source)).toBe(nativeQuote);
    await expect.poll(() => sourceHighlightInView(source)).toBe(true);
    await expect(source).not.toBeFocused();
    await expect(source).toHaveText(longText);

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
      .toBe(1);
    await page.getByRole('button', { name: 'Search file content', exact: true }).click();
    const search = page.getByRole('textbox', { name: 'Search file content', exact: true });
    await search.fill('notice');
    await search.press('Enter');
    await page.getByRole('button', { name: `Open passage in ${filename}`, exact: true }).click();
    await expect(source).toBeVisible();
    await expect.poll(() => sourceHighlightText(source)).toContain(nativeQuote);
    await expect.poll(() => sourceHighlightInView(source)).toBe(true);
    await expect(source).toBeFocused();
    await expect(source).toHaveText(longText);
  });
}

test('native source selection clears registry during held session concealment and preserves a later focus choice', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'highlight session concealment');
  const id = await uploadText(page, matter.id, 'Owned session range.txt', nativeFixture);
  await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
  const source = page.getByLabel('Extracted text of Owned session range.txt', { exact: true });
  await expect(source).toHaveText(nativeFixture);
  await realDrag(
    page,
    source,
    nativeFixture.indexOf(nativeQuote),
    nativeFixture.indexOf(nativeQuote) + nativeQuote.length,
  );
  await expect.poll(() => sourceHighlightText(source)).toBe(nativeQuote);
  const gate = await responseGate(page, '/api/session', 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toBeHidden();
    expect(await registeredSourceRanges(page)).toEqual([]);
    expect((await nativeSourceSelection(source)).quote).toBe('');
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
    await signOut.focus();
    await gate.release();
    await expect(source).toBeVisible();
    await expect(signOut).toBeFocused();
    const selection = await nativeSourceSelection(source);
    expect(selection.quote).not.toBe(nativeQuote);
    expect(selection.focused).toBe(false);
  } finally {
    await gate.dispose();
  }
  // A layout-hidden mobile evidence tab also relinquishes the registered DOM range.
  await page.setViewportSize({ width: 390, height: 1000 });
  await page.getByRole('tab', { name: /^Evidence \(/u }).click();
  await expect(source).toBeHidden();
  expect(await registeredSourceRanges(page)).toEqual([]);
  // The desktop breakpoint makes text visible even when the mobile Evidence tab stays selected.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(source).toBeVisible();
  await expect.poll(() => sourceHighlightText(source)).toBe(nativeQuote);
  expect((await nativeSourceSelection(source)).quote).toBe('');
  await page.setViewportSize({ width: 390, height: 1000 });
  await expect(source).toBeHidden();
  await expect.poll(() => registeredSourceRanges(page)).toEqual([]);
  await page.getByRole('tab', { name: 'Text', exact: true }).click();
  await expect(source).toBeVisible();
  await expect.poll(() => sourceHighlightText(source)).toBe(nativeQuote);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Open local workspace', exact: true }),
  ).toBeVisible();
  expect(await registeredSourceRanges(page)).toEqual([]);
});

test('native source selection clears old registry on source change and current access revocation', async ({
  page,
  control,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'highlight source change');
  const oldId = await uploadText(page, matter.id, 'Owned first range.txt', nativeFixture);
  const nextText = 'OWNED REPLACEMENT\nIndependent replacement passage.\n';
  const nextQuote = 'Independent replacement passage.';
  await uploadText(page, matter.id, 'Owned replacement range.txt', nextText);
  await page.goto(`/?matter=${matter.id}&view=sources&document=${oldId}`);
  const source = page.getByLabel('Extracted text of Owned first range.txt', { exact: true });
  await expect(source).toHaveText(nativeFixture);
  await realDrag(
    page,
    source,
    nativeFixture.indexOf(nativeQuote),
    nativeFixture.indexOf(nativeQuote) + nativeQuote.length,
  );
  await expect.poll(() => sourceHighlightText(source)).toBe(nativeQuote);
  const nextButton = page.getByRole('button').filter({ hasText: 'Owned replacement range.txt' });
  await nextButton.click();
  const next = page.getByLabel('Extracted text of Owned replacement range.txt', { exact: true });
  await expect(next).toHaveText(nextText);
  expect(await registeredSourceRanges(page)).toEqual([]);
  await expect(next).not.toBeFocused();
  await realDrag(
    page,
    next,
    nextText.indexOf(nextQuote),
    nextText.indexOf(nextQuote) + nextQuote.length,
  );
  await expect.poll(() => sourceHighlightText(next)).toBe(nextQuote);
  const current = new URL(page.url()).searchParams.get('document');
  expect(current).not.toBeNull();
  await control.setSourceAccess(matter.id, current!, false);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(next).toHaveCount(0);
  expect(await registeredSourceRanges(page)).toEqual([]);
  expect(await page.locator('body').textContent()).not.toContain(nextQuote);
});

test('native source selection cannot retain registered source ranges across an actual principal change', async ({
  page,
  control,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'highlight principal change');
  const id = await uploadText(page, matter.id, 'Owned principal range.txt', nativeFixture);
  await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
  const source = page.getByLabel('Extracted text of Owned principal range.txt', { exact: true });
  await expect(source).toHaveText(nativeFixture);
  await realDrag(
    page,
    source,
    nativeFixture.indexOf(nativeQuote),
    nativeFixture.indexOf(nativeQuote) + nativeQuote.length,
  );
  await expect.poll(() => sourceHighlightText(source)).toBe(nativeQuote);
  const peer = await control.createPeerSession(matter.id);
  const cookie = (await page.context().cookies()).find(
    (item) => item.name === 'legal_local_session',
  );
  if (!cookie) throw new Error('Owned local session cookie is unavailable.');
  await page.context().addCookies([{ ...cookie, value: peer.token }]);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.principal-name')).toContainText('Synthetic browser peer solicitor');
  await section(page, 'Files');
  // This peer has an explicit synthetic source grant. It gets fresh authorized text, not old UI selection.
  await expect(source).toHaveText(nativeFixture);
  expect(await registeredSourceRanges(page)).toEqual([]);
  expect(await sourceHighlightText(source)).toBe('');
  expect((await nativeSourceSelection(source)).quote).toBe('');
});

test('native source selection clears a cross-boundary protected range on conceal and preserves unrelated editor selection', async ({
  page,
  control,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'intersecting native source selection');
  const id = await uploadText(page, matter.id, 'Owned intersecting range.txt', nativeFixture);
  await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
  const source = page.getByLabel('Extracted text of Owned intersecting range.txt', { exact: true });
  await expect(source).toHaveText(nativeFixture);
  await realDrag(
    page,
    source,
    nativeFixture.indexOf(nativeQuote),
    nativeFixture.indexOf(nativeQuote) + nativeQuote.length,
  );
  await expect.poll(() => sourceHighlightText(source)).toBe(nativeQuote);
  const reset = await sourceCaretPoint(source, 0);
  await page.mouse.click(reset.x, reset.y);
  const from = await sourceCaretPoint(source, nativeFixture.indexOf(nativeQuote));
  const footer = page.locator('.source-paper .paper-footer > span').first();
  const to = await sourceCaretPoint(footer, 3);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  const crossing = await source.evaluate((element) => {
    const selection = window.getSelection()!;
    return {
      quote: selection.toString(),
      anchorInside: element.contains(selection.anchorNode),
      focusInside: element.contains(selection.focusNode),
      intersects: selection.getRangeAt(0).intersectsNode(element),
    };
  });
  expect(crossing).toMatchObject({ anchorInside: true, focusInside: false, intersects: true });
  expect(crossing.quote).toContain(nativeQuote);
  const gate = await responseGate(page, '/api/session', 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toBeHidden();
    expect(await registeredSourceRanges(page)).toEqual([]);
    expect(await page.evaluate(() => window.getSelection()!.toString())).toBe('');
    await gate.release();
    await expect(source).toBeVisible();
  } finally {
    await gate.dispose();
  }
  // The unrelated synthetic editor lives in the unhidden shell, outside source authority.
  await page.locator('.sidebar-foot').evaluate((element) => {
    const editor = document.createElement('textarea');
    editor.setAttribute('aria-label', 'Owned unrelated shell editor');
    element.append(editor);
  });
  const editor = page.getByLabel('Owned unrelated shell editor', { exact: true });
  await editor.fill('Unrelated owned draft');
  await editor.press('ControlOrMeta+a');
  const editorRange = await editor.evaluate((element) => {
    const field = element as HTMLTextAreaElement;
    return {
      start: field.selectionStart,
      end: field.selectionEnd,
      direction: field.selectionDirection,
    };
  });
  const unrelated = await responseGate(page, '/api/session', 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await unrelated.captured()).status).toBe(200);
    await expect(source).toBeHidden();
    await expect(editor).toBeFocused();
    expect(
      await editor.evaluate((element) => {
        const field = element as HTMLTextAreaElement;
        return {
          start: field.selectionStart,
          end: field.selectionEnd,
          direction: field.selectionDirection,
        };
      }),
    ).toEqual(editorRange);
    await unrelated.release();
    await expect(source).toBeVisible();
    await expect(editor).toBeFocused();
  } finally {
    await unrelated.dispose();
  }
  // A current-source revocation must clear the native range as well as the CSS registry.
  await realDrag(
    page,
    source,
    nativeFixture.indexOf(nativeQuote),
    nativeFixture.indexOf(nativeQuote) + nativeQuote.length,
  );
  await control.setSourceAccess(matter.id, id, false);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(source).toHaveCount(0);
  expect(await registeredSourceRanges(page)).toEqual([]);
  expect(await page.evaluate(() => window.getSelection()!.toString())).toBe('');
});
