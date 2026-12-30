import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';

/** Geometry only. Actual selection is made by trusted mouse/keyboard input, never addRange. */
export async function sourceCaretPoint(source: Locator, offset: number) {
  return source.evaluate((element, wanted) => {
    const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let remaining = wanted;
    while (walk.nextNode()) {
      const node = walk.currentNode;
      if (remaining <= node.textContent!.length) {
        const caret = document.createRange();
        caret.setStart(node, remaining);
        caret.collapse(true);
        const rect = caret.getBoundingClientRect();
        if (!rect.height) throw new Error('The owned caret point has no rendered geometry.');
        return { x: rect.x + 0.2, y: rect.y + rect.height / 2 };
      }
      remaining -= node.textContent!.length;
    }
    throw new Error('The owned source offset is outside its text.');
  }, offset);
}

export async function nativeSourceSelection(source: Locator) {
  return source.evaluate((element) => {
    const selection = window.getSelection();
    const offset = (node: Node | null, at: number) => {
      if (!node || !element.contains(node)) return null;
      const prefix = document.createRange();
      prefix.selectNodeContents(element);
      prefix.setEnd(node, at);
      return prefix.toString().length;
    };
    const anchor = offset(selection?.anchorNode ?? null, selection?.anchorOffset ?? 0);
    const focus = offset(selection?.focusNode ?? null, selection?.focusOffset ?? 0);
    return {
      quote: selection?.toString() ?? '',
      collapsed: selection?.isCollapsed ?? true,
      anchor,
      focus,
      direction:
        anchor === null || focus === null
          ? 'outside'
          : anchor === focus
            ? 'none'
            : anchor < focus
              ? 'forward'
              : 'backward',
      focused: document.activeElement === element,
    };
  });
}

export async function recordNativeSelection(
  page: Page,
  info: TestInfo,
  state: string,
  observation: unknown,
  fixture: string,
) {
  const files = [
    'apps/web/src/App.tsx',
    'apps/web/src/selection.ts',
    'apps/web/src/source-reader/use-source-highlight.ts',
    'apps/web/src/styles.css',
  ];
  const body = {
    kind: 'owned-native-source-selection-characterization',
    sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    productSource: await Promise.all(
      files.map(async (path) => ({
        path,
        sha256: createHash('sha256')
          .update(await readFile(path))
          .digest('hex'),
      })),
    ),
    fixture: {
      authorship: 'Original synthetic text authored for this repository; no client material.',
      sha256: createHash('sha256').update(fixture).digest('hex'),
      bytes: Buffer.byteLength(fixture),
    },
    observation,
  };
  const directory = resolve('.artifacts/source-selection-characterization');
  await mkdir(directory, { recursive: true });
  const name = `${info.project.name}-${state}`;
  await writeFile(resolve(directory, name + '.json'), JSON.stringify(body, null, 2) + '\n');
  await page.screenshot({ path: resolve(directory, name + '.png') });
  await info.attach(state, { body: JSON.stringify(body), contentType: 'application/json' });
}
