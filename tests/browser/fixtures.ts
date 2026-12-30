import { test as base, expect } from '@playwright/test';
import {
  createBrowserControl,
  readBrowserRuntime,
  type BrowserControl,
  type BrowserSurface,
} from './support/control.js';

export const test = base.extend<
  { control: BrowserControl; browserDiagnostics: void },
  { surface: BrowserSurface }
>({
  surface: ['built', { scope: 'worker', option: true }],
  baseURL: async ({ surface }, use) => {
    await use(readBrowserRuntime().origins[surface]);
  },
  control: async ({ browserName }, use) => {
    if (browserName !== 'chromium')
      throw new Error('Browser control requires the owned Chromium profile.');
    const control = await createBrowserControl();
    try {
      await use(control);
    } finally {
      await control.close();
    }
  },
  browserDiagnostics: [
    async ({ page }, use) => {
      const failures = new Set<string>();
      page.on('pageerror', () => failures.add('Unhandled browser exception'));
      page.on('crash', () => failures.add('Browser page crashed'));
      page.on('console', (message) => {
        if (
          message.type() === 'error' &&
          /LEGAL_BROWSER_CSP_VIOLATION|content security policy|securitypolicyviolation|mixed content|refused to (?:execute|load|apply|connect)/i.test(
            message.text(),
          )
        )
          failures.add('Browser security policy violation');
      });
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', () => {
          console.error('LEGAL_BROWSER_CSP_VIOLATION');
        });
      });
      await use();
      expect([...failures], 'Browser runtime and security diagnostics must be clean.').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
