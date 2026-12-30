import { test, expect } from './fixtures.js';
import { currentReview, get, seedReview, unicodeQuote } from './support/api.js';
import { assessmentPath, openAssessments } from './support/assessments.js';
import {
  draftFinding,
  expectReviewEvicted,
  finding,
  openReview,
  reviews,
  signIn,
} from './support/ui.js';

test('manual review stays usable when no processor is configured', async ({ page }) => {
  await signIn(page);
  const seed = await seedReview(page, 'manual without configured model');
  await openAssessments(page, seed);
  const workspace = (
    await get(page, 'assessment-workspace-response', `${assessmentPath(seed)}/assessment-workspace`)
  ).workspace;
  expect(workspace.executionEnabled).toBe(false);
  expect(workspace.profiles).toEqual([]);
  await expect(
    reviews(page).getByRole('button', { name: 'Start assessment', exact: true }),
  ).toBeDisabled();
  expect((await get(page, 'assessment-run-list', `${assessmentPath(seed)}/runs`)).runs).toEqual([]);
  await reviews(page).getByRole('button', { name: 'Findings', exact: true }).click();
  const title = 'Owned manual work needs no model account';
  await draftFinding(page, unicodeQuote, title);
  await reviews(page).getByRole('button', { name: 'Save finding', exact: true }).click();
  await expect(finding(page, title)).toBeVisible();
  expect(
    (await currentReview(page, seed)).findings.filter((row) => row.title === title),
  ).toHaveLength(1);
});

test('returning from AI assessments reauthorizes manual findings before revealing a revoked cached source', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'inner review navigation revocation');
  await openReview(page, seed);
  const title = 'Owned inner-tab confidential annotation';
  await draftFinding(page, unicodeQuote, title);
  await reviews(page).getByRole('button', { name: 'AI assessments', exact: true }).click();
  await expect(page.getByRole('region', { name: 'AI assessments', exact: true })).toBeVisible();
  await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
  await page.locator('.reviews-area').evaluate(
    (root, needles) => {
      const state = { disclosed: false };
      const inspect = () => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
          if (
            node.parentElement?.getClientRects().length &&
            needles.some((needle) => (node?.textContent ?? '').includes(needle))
          )
            state.disclosed = true;
        }
        for (const input of root.querySelectorAll('input,textarea'))
          if (
            (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) &&
            input.getClientRects().length &&
            needles.some((needle) => input.value.includes(needle))
          )
            state.disclosed = true;
      };
      const observer = new MutationObserver(inspect);
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
      inspect();
      Object.assign(window, { assessmentInnerTabWatch: { observer, state } });
    },
    [title, unicodeQuote],
  );
  await reviews(page).getByRole('button', { name: 'Findings', exact: true }).click();
  await expectReviewEvicted(page, [title, unicodeQuote]);
  const disclosed = await page.evaluate(() => {
    const watch = (
      window as Window & {
        assessmentInnerTabWatch?: { observer: MutationObserver; state: { disclosed: boolean } };
      }
    ).assessmentInnerTabWatch;
    if (!watch) throw new Error('The owned inner-tab observer is unavailable.');
    watch.observer.disconnect();
    return watch.state.disclosed;
  });
  expect(
    disclosed,
    'Returning to Findings must not flash previously cached denied passages or drafts.',
  ).toBe(false);
});
