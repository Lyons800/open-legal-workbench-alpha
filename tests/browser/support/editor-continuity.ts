import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { responseGate } from './response-gate.js';
import { conversationPath } from './matter-conversations.js';

export async function editorView(editor: Locator) {
  return editor.evaluate((element) => {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement))
      throw new Error('The owned editor must be a native text control.');
    return {
      value: element.value,
      start: element.selectionStart,
      end: element.selectionEnd,
      direction: element.selectionDirection,
      top: element.scrollTop,
      left: element.scrollLeft,
      formTop: element.closest('form')?.scrollTop ?? 0,
    };
  });
}
export async function placeEditorRange(
  editor: Locator,
  start: number,
  end: number,
  direction: 'forward' | 'backward' | 'none',
  top = 0,
  formTop = 0,
) {
  await editor.focus();
  await editor.evaluate(
    (element, view) => {
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement))
        throw new Error('The owned editor must be a native text control.');
      element.setSelectionRange(view.start, view.end, view.direction);
      element.scrollTop = view.top;
      const form = element.closest('form');
      if (form) form.scrollTop = view.formTop;
    },
    { start, end, direction, top, formTop },
  );
  return editorView(editor);
}

/** Hold the actual current-authorization response; never invent successful application data. */
export async function recheckEditor(
  page: Page,
  matter: string,
  editor: Locator,
  options: { repeat?: boolean; duringCheck?: () => Promise<void> } = {},
) {
  const gate = await responseGate(page, `/api${conversationPath(matter)}`, 'GET', { all: true });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(editor).toHaveCount(0);
    if (options.repeat) {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect.poll(() => gate.responses().length).toBeGreaterThan(1);
      await expect(editor).toHaveCount(0);
    }
    await options.duringCheck?.();
    await gate.release();
    await expect(editor).toBeVisible();
  } finally {
    await gate.dispose();
  }
}
