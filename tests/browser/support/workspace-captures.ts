import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import type { BrowserSurface } from './control.js';
import { expectNoOverflow } from './ui.js';

export function workspaceCaptureEnabled(surface: BrowserSurface) {
  return (
    surface === 'built' && process.env.LEGAL_BROWSER_PLATFORM_CAPTURE === '1' && !process.env.CI
  );
}

/** Owned synthetic viewport captures; never substitute these for behavioral assertions. */
export async function captureWorkspaceWidths(page: Page, surface: BrowserSurface, screen: string) {
  if (!workspaceCaptureEnabled(surface)) return;
  const directory = resolve('.artifacts/workspace-redesign/current');
  const original = page.viewportSize();
  await mkdir(directory, { recursive: true });
  try {
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.getByRole('main').evaluate((element) => element.scrollTo(0, 0));
      await expectNoOverflow(page);
      await page.screenshot({
        path: resolve(directory, `${screen}-${width}.png`),
        fullPage: false,
      });
      const metrics = await page.evaluate(() => {
        const main = document.querySelector('main');
        const sidebar = document.querySelector('.matter-sidebar');
        const heading =
          [...document.querySelectorAll('.matter-header')].find(
            (element) => element.getClientRects().length > 0,
          ) ?? null;
        const dimensions = (element: Element | null) => {
          if (!element || element.getClientRects().length === 0) return null;
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            fontSize: style.fontSize,
            color: style.color,
            background: style.backgroundColor,
          };
        };
        return {
          viewport: { width: innerWidth, height: innerHeight },
          documentWidth: document.documentElement.scrollWidth,
          main: dimensions(main),
          sidebar: dimensions(sidebar),
          matterHeader: dimensions(heading),
          fontsLoaded: document.fonts.status === 'loaded',
          publicSansLoaded: document.fonts.check('14px "Public Sans Variable"'),
          sourceSerifLoaded: document.fonts.check('15px "Source Serif 4"'),
          reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        };
      });
      await writeFile(
        resolve(directory, `${screen}-${width}.json`),
        `${JSON.stringify(metrics, null, 2)}\n`,
      );
    }
  } finally {
    if (original) await page.setViewportSize(original);
    await page.getByRole('main').evaluate((element) => element.scrollTo(0, 0));
  }
}
