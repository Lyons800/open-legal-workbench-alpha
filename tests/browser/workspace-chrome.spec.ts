import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { createMatter, uploadText } from './support/api.js';
import type { BrowserSurface } from './support/control.js';
import { assistant, assistantHref, expectAssistantEvicted } from './support/matter-assistant.js';
import { expectNoOverflow, signIn } from './support/ui.js';
import { workspaceCaptureEnabled } from './support/workspace-captures.js';

async function capture(page: Page, surface: BrowserSurface, state: string) {
  if (!workspaceCaptureEnabled(surface)) return;
  const directory = resolve('.artifacts/ace-workspace-system/verified');
  await mkdir(directory, { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: resolve(directory, `${state}-${page.viewportSize()!.width}.png`) });
}

test('quiet navigation retains exact matter details, searchable destinations and responsive modal focus', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const matters = [];
  for (let index = 0; index < 8; index++)
    matters.push(await createMatter(page, `workspace navigation ${index}`));
  const current = matters.at(-1)!;
  await page.goto(assistantHref(current.id));
  const recent = page.getByRole('navigation', { name: 'Matters', exact: true });
  await expect(recent.getByRole('link')).toHaveCount(6);
  await expect(recent.getByRole('link').filter({ hasText: current.reference })).toHaveCount(1);
  await expect(recent.getByRole('link').filter({ hasText: matters[0]!.reference })).toHaveCount(0);
  await expect(recent.getByRole('link').filter({ hasText: matters[1]!.reference })).toHaveCount(0);
  const details = page.getByRole('button', { name: 'Matter details', exact: true });
  await details.click();
  const inspector = page.getByRole('dialog', { name: 'Matter details', exact: true });
  await expect(inspector).toContainText(current.reference);
  await page.keyboard.press('Escape');
  await expect(details).toBeFocused();
  await expect(inspector).toHaveCount(0);

  await page.keyboard.press('Control+k');
  const search = page.getByRole('textbox', { name: 'Find a matter', exact: true });
  await expect(search).toBeFocused();
  await search.fill(matters[0]!.reference);
  await page
    .getByRole('dialog', { name: 'Find a matter', exact: true })
    .getByRole('link')
    .filter({ hasText: matters[0]!.title })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: matters[0]!.title, exact: true }),
  ).toBeVisible();
  await expect(search).toHaveCount(0);

  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoOverflow(page);
    await capture(page, surface, 'workspace');
    if (width <= 1100)
      await page.getByRole('button', { name: 'Open matters', exact: true }).click();
    await capture(page, surface, 'navigation');
    await page.getByRole('button', { name: 'Create matter', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Create a matter', exact: true });
    await expect(dialog.getByRole('textbox', { name: 'Matter name', exact: true })).toBeFocused();
    await expectNoOverflow(page);
    await capture(page, surface, 'create-matter');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByRole('button', {
        name: width <= 1100 ? 'Open matters' : 'Create matter',
        exact: true,
      }),
    ).toBeFocused();
  }
});

test('owned popovers and menus obey built CSP and evict revoked source labels during revalidation', async ({
  page,
  control,
  surface,
}) => {
  await page.addInitScript(() => {
    const directives: string[] = [];
    Object.assign(window, { workspaceCspViolations: directives });
    document.addEventListener('securitypolicyviolation', (event) =>
      directives.push(event.effectiveDirective),
    );
  });
  await signIn(page);
  const matter = await createMatter(page, 'workspace popup authority');
  const filename = 'Owned private popup context.txt';
  const documentId = await uploadText(
    page,
    matter.id,
    filename,
    'SYNTHETIC POPUP SOURCE\nRetain source restrictions.',
  );
  await page.goto(assistantHref(matter.id));
  const history = assistant(page).getByRole('button', { name: 'History', exact: true });
  await expect(history).toHaveAttribute('aria-expanded', 'false');
  await expect(
    assistant(page).getByRole('complementary', { name: 'Assistant work', exact: true }),
  ).toHaveCount(0);
  const more = assistant(page).getByRole('button', { name: 'More actions', exact: true });
  await more.focus();
  await more.press('Enter');
  await expect(
    assistant(page).getByRole('menuitem', { name: 'New note', exact: true }),
  ).toBeVisible();
  await capture(page, surface, 'assistant-menu');
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await history.click();
  await expect(history).toHaveAttribute('aria-expanded', 'true');
  await assistant(page).getByRole('button', { name: 'Close history', exact: true }).click();
  await expect(history).toBeFocused();
  const chooser = assistant(page).getByRole('button', { name: 'Choose documents', exact: true });
  await chooser.click();
  const popup = assistant(page).getByRole('dialog', { name: 'Choose documents', exact: true });
  await expect(popup.getByText(filename, { exact: true })).toBeVisible();
  await capture(page, surface, 'assistant-documents');
  await page.keyboard.press('Escape');
  await expect(chooser).toBeFocused();
  await chooser.click();
  await control.setSourceAccess(matter.id, documentId, false);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expectAssistantEvicted(page, [filename]);
  await expect(popup).toHaveCount(0);
  await expectNoOverflow(page);
  expect(
    await page.evaluate(
      () => (window as unknown as { workspaceCspViolations: string[] }).workspaceCspViolations,
    ),
  ).toEqual([]);
});
