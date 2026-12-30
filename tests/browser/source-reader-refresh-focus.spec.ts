import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test, expect } from './fixtures.js';
import { createMatter, post, uploadText } from './support/api.js';
import { responseGate } from './support/response-gate.js';
import { signIn } from './support/ui.js';

interface FocusCall {
  phase: string;
  label: string;
  visible: boolean;
}
type ProbeWindow = Window & { ownedFocusProbe: { phase: string; calls: FocusCall[] } };
const quote = 'Owned notice Café e\u0301 👩🏽‍⚖️ exact passage.';
const fixture =
  'ORIGINAL OWNED SEARCH REFRESH FOCUS FIXTURE\n' +
  'Owned preface reading context.\n'.repeat(120) +
  quote +
  '\n' +
  'Owned continued reading context.\n'.repeat(180);

test('search-opened canonical source respects a later keyboard focus choice through held session refresh', async ({
  page,
  browser,
}, info) => {
  await page.addInitScript(() => {
    const state = window as unknown as ProbeWindow;
    state.ownedFocusProbe = { phase: 'initial', calls: [] };
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'focus')!
      .value as HTMLElement['focus'];
    HTMLElement.prototype.focus = function (...args: Parameters<typeof original>) {
      if (this.matches('.source-text'))
        state.ownedFocusProbe.calls.push({
          phase: state.ownedFocusProbe.phase,
          label: this.getAttribute('aria-label') ?? '',
          visible: this.getClientRects().length > 0,
        });
      return original.apply(this, args);
    };
  });
  await signIn(page);
  const matter = await createMatter(page, 'search-opened refresh focus characterization');
  const filename = 'Owned search focus source.txt';
  const id = await uploadText(page, matter.id, filename, fixture);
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
  const planned = await post(
    page,
    'source-search-response',
    `/matters/${matter.id}/source-search`,
    { query: 'notice' },
    200,
  );
  const intended = planned.items[0];
  if (!intended) throw new Error('The owned search must return an exact intended passage.');
  await page.goto(`/?matter=${matter.id}&view=sources&document=${id}`);
  await page.getByRole('button', { name: 'Search file content', exact: true }).click();
  const query = page.getByRole('textbox', { name: 'Search file content', exact: true });
  await query.fill('notice');
  await query.press('Enter');
  const result = page
    .locator('.source-search-hit')
    .filter({ hasText: `Bytes ${intended.startByte}–${intended.endByte}` })
    .getByRole('button', { name: `Open passage in ${filename}`, exact: true });
  await result.click();
  const source = page.getByLabel(`Extracted text of ${filename}`, { exact: true });
  await expect(source).toHaveText(fixture);
  await expect(source).toBeFocused();
  const initialCalls = await page.evaluate(
    () => (window as unknown as ProbeWindow).ownedFocusProbe.calls,
  );
  expect(initialCalls.length).toBeGreaterThan(0);
  await page.evaluate(() => document.fonts.ready);
  const paper = page.locator('.paper-scroll');
  const initialScroll = await paper.evaluate((element) => element.scrollTop);
  const paperBox = await paper.boundingBox();
  if (!paperBox) throw new Error('The owned canonical reader must be visible.');
  await page.mouse.move(paperBox.x + paperBox.width / 2, paperBox.y + paperBox.height / 2);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => paper.evaluate((element) => element.scrollTop)).not.toBe(initialScroll);
  const readingScroll = await paper.evaluate((element) => element.scrollTop);
  const initialPassage = await page.locator('.passage-draft blockquote').textContent();
  const gate = await responseGate(page, '/api/session', 'GET');
  const observation: Record<string, unknown> = {
    initialCalls,
    initialScroll,
    readingScroll,
    initialQuery: await query.inputValue(),
    intended: {
      documentVersionId: intended.documentVersionId,
      extractionVersionId: intended.extractionVersionId,
      startByte: intended.startByte,
      endByte: intended.endByte,
      quoteSha256: intended.quoteSha256,
    },
    initialPassage: {
      length: initialPassage?.length,
      sha256: createHash('sha256')
        .update(initialPassage ?? '')
        .digest('hex'),
      byteLabel: await page.locator('.passage-meta').textContent(),
    },
  };
  try {
    await page.evaluate(() => {
      (window as unknown as ProbeWindow).ownedFocusProbe.phase = 'pending-recheck';
      window.dispatchEvent(new Event('focus'));
    });
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toBeHidden();
    observation.duringCheck = {
      sourceDomCount: await source.count(),
      calls: await page.evaluate(() => (window as unknown as ProbeWindow).ownedFocusProbe.calls),
    };
    const target = page.getByRole('button', { name: 'Sign out', exact: true });
    // Establish the shell's tab position, then reach the actual later focus choice by native keys.
    await target.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(target).toBeFocused();
    await page.evaluate(() => {
      (window as unknown as ProbeWindow).ownedFocusProbe.phase = 'later-intent';
    });
    const freshSearch = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/matters/${matter.id}/source-search` &&
        response.request().method() === 'POST' &&
        response.status() === 200,
    );
    await gate.release();
    await freshSearch;
    await expect(result).toBeVisible();
    await expect(source).toBeVisible();
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    observation.afterReveal = {
      sourceDomCount: await source.count(),
      targetFocused: await target.evaluate((element) => document.activeElement === element),
      calls: await page.evaluate(() => (window as unknown as ProbeWindow).ownedFocusProbe.calls),
      selection: await page.evaluate(() => window.getSelection()?.toString() ?? ''),
      query: await query.inputValue(),
      resultCount: await result.count(),
      selectedPassageCount: await page.locator('.passage-draft blockquote').count(),
      readerVisible: await source.isVisible(),
      readingScrollAvailable: (await paper.count()) > 0,
    };
    expect.soft((observation.afterReveal as { targetFocused: boolean }).targetFocused).toBe(true);
    // The resumed disclosure must come from fresh authorized bytes, without moving the later focus choice.
    expect
      .soft(
        (observation.afterReveal as { readerVisible: boolean }).readerVisible,
        'Successful same-owner refresh resumes the exact canonical reader.',
      )
      .toBe(true);
    expect
      .soft(
        await page.evaluate(() =>
          (window as unknown as ProbeWindow).ownedFocusProbe.calls.filter(
            (call) => call.phase === 'later-intent',
          ),
        ),
      )
      .toEqual([]);
    expect(await paper.evaluate((element) => element.scrollTop)).toBe(readingScroll);
    expect((await page.locator('.passage-draft blockquote').textContent())?.length).toBe(
      initialPassage?.length,
    );
    // A new deliberate result-open still owns a fresh source-focus request.
    await page.evaluate(() => {
      (window as unknown as ProbeWindow).ownedFocusProbe.phase = 'deliberate-reopen';
    });
    await result.click();
    await expect(source).toHaveText(fixture);
    await expect(source).toBeFocused();
    observation.reopened = {
      sourceDomCount: await source.count(),
      calls: await page.evaluate(() => (window as unknown as ProbeWindow).ownedFocusProbe.calls),
      scrollTop: await paper.evaluate((element) => element.scrollTop),
      previousReadingScroll: readingScroll,
      query: await query.inputValue(),
      passageLength: (await page.locator('.passage-draft blockquote').textContent())?.length,
    };
  } finally {
    await gate.dispose();
    const files = [
      'apps/web/src/App.tsx',
      'apps/web/src/source-search/use-source-search.ts',
      'apps/web/src/selection.ts',
    ];
    const report = {
      kind: 'owned-search-opened-reader-refresh-focus-characterization',
      sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      productionDiff: execFileSync('git', ['diff', '--name-only', '--', 'apps/web/src'], {
        encoding: 'utf8',
      }).trim(),
      browserVersion: browser.version(),
      fixture: {
        provenance:
          'Original synthetic text authored for this test; no client material or providers.',
        bytes: Buffer.byteLength(fixture),
        sha256: createHash('sha256').update(fixture).digest('hex'),
      },
      productSources: await Promise.all(
        files.map(async (path) => ({
          path,
          sha256: createHash('sha256')
            .update(await readFile(path))
            .digest('hex'),
        })),
      ),
      observation,
    };
    const directory = resolve('.artifacts/source-reader-refresh-focus');
    await mkdir(directory, { recursive: true });
    await writeFile(
      resolve(directory, `${info.project.name}-${report.sourceCommit.slice(0, 8)}.json`),
      JSON.stringify(report, null, 2) + '\n',
    );
    await page.screenshot({
      path: resolve(directory, `${info.project.name}-${report.sourceCommit.slice(0, 8)}.png`),
    });
    await info.attach('owned-refresh-focus', {
      body: JSON.stringify(report),
      contentType: 'application/json',
    });
  }
});
