import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { SeededReview } from './api.js';
import { get } from './api.js';
import { BROWSER_PRINCIPAL_ID, readBrowserRuntime } from './control.js';

export const reviews = (page: Page) =>
  page.getByRole('region', { name: 'Matter reviews', exact: true });
export const createReviewForm = (page: Page) =>
  reviews(page)
    .locator('form')
    .filter({ has: page.getByRole('textbox', { name: 'Review name', exact: true }) });
export const finding = (page: Page, title = 'Notice wording') =>
  reviews(page).getByRole('region', { name: title, exact: true });
export const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Exact filename content identifies a ready source, independently of ingestion controls. */
export const sourceButton = (page: Page, filename: string): Locator =>
  page
    .getByRole('region', { name: 'Matter sources', exact: true })
    .locator('.source-list')
    .getByRole('button')
    .filter({ has: page.getByText(filename, { exact: true }) });

export async function signIn(page: Page): Promise<void> {
  const response = await page.goto('/');
  if (new URL(page.url()).origin !== readBrowserRuntime().origins.vite) {
    expect(response?.headers()['content-security-policy']).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
  }
  await page.getByRole('button', { name: 'Open local workspace', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  const session = await get(page, 'session', '/session');
  expect(session.mode).toBe('local-development');
  expect(session.principal.id).toBe(BROWSER_PRINCIPAL_ID);
  expect(session.principal.firmId).toBe('00000000-0000-4000-8000-000000000001');
}

export async function section(
  page: Page,
  name: 'Sources' | 'Files' | 'Overview' | 'Reviews',
): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Matter sections' })
    .getByRole('link', { name: name === 'Sources' ? 'Files' : name, exact: true })
    .click();
}

export async function openReview(page: Page, seed: SeededReview): Promise<void> {
  await page.goto(`/?matter=${seed.matter.id}&view=reviews`);
  await reviews(page)
    .getByRole('button', { name: new RegExp(escapeRegex(seed.detail.review.title), 'u') })
    .click();
  await expect(
    reviews(page).getByRole('heading', { name: seed.detail.review.title, exact: true }),
  ).toBeVisible();
  await expect(finding(page)).toBeVisible();
}

export async function draftFinding(page: Page, quote: string, title: string): Promise<void> {
  await reviews(page).getByRole('button', { name: 'Add finding', exact: true }).click();
  await reviews(page).getByRole('textbox', { name: 'Finding title', exact: true }).fill(title);
  await reviews(page)
    .getByRole('textbox', { name: 'Your finding', exact: true })
    .fill(`Owned draft: ${title}.`);
  await reviews(page)
    .getByRole('checkbox', { name: new RegExp(escapeRegex(quote), 'u') })
    .check();
}

export async function locateQuote(page: Page, quote: string): Promise<void> {
  await openEvidence(page);
  const disclosure = page.getByText('Locate a quotation', { exact: true });
  const textbox = page.getByRole('textbox', { name: 'Exact text from the source', exact: true });
  if (!(await textbox.isVisible())) await disclosure.click();
  await textbox.fill(quote);
  await page.getByRole('button', { name: 'Locate passage', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Selected passage', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toBeEnabled();
}

export async function openEvidence(page: Page): Promise<void> {
  const toggle = page.locator('.reader-evidence-toggle');
  // Every ready reader mounts this control, including when responsive CSS hides it.
  // Loading must not be mistaken for the narrow layout's Evidence tab.
  await expect(toggle).toBeAttached();
  const inspector = page
    .getByRole('complementary', { name: 'Evidence inspector', exact: true })
    .or(page.getByRole('tabpanel', { name: /^Evidence \(/u }));
  if (await inspector.isVisible()) return;
  if (await toggle.isVisible()) await toggle.click();
  else await page.getByRole('tab', { name: /^Evidence \(/u }).click();
  await expect(inspector).toBeVisible();
}

export async function showSource(page: Page, filename: string): Promise<Locator> {
  await section(page, 'Sources');
  await sourceButton(page, filename).click();
  const text = page.getByLabel(`Extracted text of ${filename}`, { exact: true });
  await expect(text).toBeVisible();
  return text;
}

export async function expectNoOverflow(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), {
      message: 'The real workspace must fit its viewport.',
    })
    .toBe(true);
}

/** Inspect hidden DOM too: a visually hidden old draft is still cached disclosure. */
export async function expectReviewEvicted(page: Page, needles: string[]): Promise<void> {
  await expect(
    reviews(page).getByRole('alert').filter({ hasText: 'This review is no longer available.' }),
  ).toBeVisible();
  await expect
    .poll(
      () =>
        page.locator('.reviews-area').evaluate((root, protectedText) => {
          const text = root.textContent ?? '';
          const values = Array.from(root.querySelectorAll('input,textarea')).map((element) =>
            element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
              ? element.value
              : '',
          );
          return protectedText.every(
            (needle) => !text.includes(needle) && values.every((value) => !value.includes(needle)),
          );
        }, needles),
      { message: 'Denied review content and draft values must leave all review DOM.' },
    )
    .toBe(true);
}

/** Record transient regressions, including content under hidden wrappers. */
export async function observeForbiddenReviewContent(page: Page, needles: string[]) {
  await page.locator('.reviews-area').evaluate((root, protectedText) => {
    const state = { forbidden: false };
    const inspect = () => {
      const text = root.textContent ?? '';
      const values = Array.from(root.querySelectorAll('input,textarea')).map((element) =>
        element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
          ? element.value
          : '',
      );
      state.forbidden ||= protectedText.some(
        (needle) => text.includes(needle) || values.some((value) => value.includes(needle)),
      );
    };
    const observer = new MutationObserver((records) => {
      inspect();
      for (const record of records)
        for (const node of record.addedNodes) {
          const addedText = node.textContent ?? '';
          state.forbidden ||= protectedText.some((needle) => addedText.includes(needle));
        }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    Object.assign(window, { browserRegressionWatch: { observer, state } });
  }, needles);
  return async () =>
    page.evaluate(() => {
      const watch = (
        window as Window & {
          browserRegressionWatch?: { observer: MutationObserver; state: { forbidden: boolean } };
        }
      ).browserRegressionWatch;
      if (!watch) throw new Error('Transient disclosure observer is missing.');
      watch.observer.disconnect();
      return watch.state.forbidden;
    });
}
