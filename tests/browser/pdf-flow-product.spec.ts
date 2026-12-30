import { ownedDocx, docxQuote, docxFilename } from './support/api.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseContract } from '@open-legal-workbench/contracts';
import type { WorkspaceContract } from '@open-legal-workbench/contracts';
import { expect, test } from '@playwright/test';

test.skip(process.env.LEGAL_BROWSER_PDF_PROOF !== '1', 'Requires a verified local PDF runtime');

test('owned multipage PDF flows through extraction, Search, exact page and saved evidence', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const origin =
    test.info().project.name === 'vite-chromium'
      ? process.env.LEGAL_BROWSER_VITE_ORIGIN
      : process.env.LEGAL_BROWSER_BUILT_ORIGIN;
  assert.ok(origin && new URL(origin).hostname === '127.0.0.1');
  const fixture = execFileSync(
    'tar',
    [
      '-xOzf',
      'experiments/pdf-page-renderer/fixtures/owned-pdf-fixtures.tar.gz',
      'fixtures/multipage_headers.pdf',
    ],
    { maxBuffer: 128 * 1024 },
  );
  const sha = createHash('sha256').update(fixture).digest('hex');
  const external: string[] = [];
  await page.route('**/*', async (route) => {
    if (new URL(route.request().url()).origin === origin) {
      await route.continue();
    } else {
      external.push(new URL(route.request().url()).hostname);
      await route.abort();
    }
  });
  await page.goto(origin);
  await page.getByRole('button', { name: 'Open local workspace', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  const request = (path: string) => page.request.get(origin + '/api' + path);
  const post = (path: string, data: object) =>
    page.request.post(origin + '/api' + path, {
      data,
      headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
    });
  const caps = await request('/document-capabilities-v2');
  assert.equal(caps.status(), 200);
  const { pdf } = parseContract('document-capabilities-v2', await caps.json());
  assert.ok(pdf.available, 'The verified native PDF runtime must be available');
  const created = await post('/matters', {
    title: 'Owned PDF full backend acceptance',
    reference: 'PDF-' + randomUUID(),
    jurisdiction: 'ireland',
  });
  assert.equal(created.status(), 201);
  const { matter } = parseContract('matter-response', await created.json());
  const base = '/matters/' + matter.id;
  const operationId = randomUUID();
  const upload = {
    schemaVersion: 2,
    profile: 'mixed-docx-txt-pdf-v1',
    operationId,
    intakeProfile: 'native-pdf-intake-v1',
    mediaType: 'application/pdf',
    filename: 'owned-multipage.pdf',
    contentBase64: fixture.toString('base64'),
    configurationSha256: pdf.configurationSha256,
  };
  const pending = await post(base + '/documents-v2', upload);
  assert.equal(pending.status(), 202);
  const first = parseContract('ingestion-response-v2', await pending.json());
  assert.equal(first.replay, false);

  const ingestion: { job?: WorkspaceContract<'ingestion-job-v2'> } = {};
  await expect
    .poll(
      async () => {
        const response = await request(base + '/ingestions-v2/' + first.job.id);
        if (response.status() === 409) return 'busy';
        assert.equal(response.status(), 200);
        const job = parseContract('ingestion-job-v2', await response.json());
        ingestion.job = job;
        assert.ok(
          !['failed', 'cancelled'].includes(job.status),
          'Owned supported PDF must complete',
        );
        return job.status;
      },
      { timeout: 60_000 },
    )
    .toBe('succeeded');
  const { job } = ingestion;
  assert.ok(job && job.original.kind === 'committed');
  const version = job.original.documentVersion;
  assert.equal(version.contentSha256, sha);
  const readPath = base + '/documents-v2/committed/' + version.id;
  const detail = await request(readPath);
  assert.equal(detail.status(), 200);
  const { document: source } = parseContract('document-response-v2', await detail.json());
  assert.equal(source.kind, 'committed');
  assert.equal(source.representation.state, 'pdf-page-text');
  assert.ok(source.representation.pageMap.pageCount > 1);
  assert.equal(source.representation.pageMap.documentContentSha256, sha);
  assert.equal(source.representation.pageMap.configurationSha256, pdf.configurationSha256);
  const original = await request(readPath + '/original');
  assert.equal(original.status(), 200);
  assert.deepEqual(
    Buffer.from(
      parseContract('original-bytes-response-v2', await original.json()).contentBase64,
      'base64',
    ),
    fixture,
  );
  const recovery = await request(base + '/upload-operations-v2/' + operationId);
  assert.equal(recovery.status(), 200);
  const { outcome } = parseContract('ingestion-operation-response-v2', await recovery.json());
  assert.equal(outcome.kind, 'staged');
  assert.equal(outcome.job.id, first.job.id);
  const repeated = await post(base + '/documents-v2', upload);
  assert.equal(repeated.status(), 202);
  const replay = parseContract('ingestion-response-v2', await repeated.json());
  assert.equal(replay.replay, true);
  assert.equal(replay.job.id, first.job.id);
  const envelope = { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1' };
  const representation = source.representation;
  const map = representation.pageMap.sha256;
  const extraction = representation.extractionVersion.id;
  const searchPath = base + '/source-search-v2';
  const probe = await request(
    readPath + '/pages/2?' + new URLSearchParams({ extraction, map }).toString(),
  );
  assert.equal(probe.status(), 200);
  const syntheticTerm = parseContract(
    'pdf-page-response-v2',
    await probe.json(),
  ).canonicalText.match(/[A-Za-z]{5,}/u)?.[0];
  assert.ok(syntheticTerm);
  const search = await post(searchPath, { ...envelope, query: syntheticTerm });
  assert.equal(search.status(), 200);
  const results = parseContract('mixed-source-search-response-v2', await search.json());
  assert.deepEqual(results.coverage, { total: 1, searchable: 1, unavailable: 0 });
  const hit = results.items.find(
    (item) => item.location.kind === 'pdf-page' && item.location.page > 1,
  );
  assert.ok(
    hit?.location.kind === 'pdf-page',
    'An actual later-page PDF passage must appear in Search',
  );
  const pageNumber = hit.location.page;
  assert.equal(hit.location.kind, 'pdf-page');
  assert.equal(hit.location.pageMapSha256, map);
  assert.equal(hit.extractionVersionId, extraction);
  assert.equal(hit.documentVersionId, version.id);
  assert.ok(hit.startByte > 0 && hit.endByte > hit.startByte);
  const pageUrl = readPath + '/pages/' + hit.location.page;
  const binding = '?' + new URLSearchParams({ extraction, map }).toString();
  const opened = await request(pageUrl + binding);
  assert.equal(opened.status(), 200);
  const mapped = parseContract('pdf-page-response-v2', await opened.json());
  assert.equal(mapped.page.page, hit.location.page);
  assert.equal(mapped.pageMapSha256, map);
  const mappedBytes = Buffer.from(mapped.canonicalText, 'utf8');
  const start = hit.startByte - mapped.page.startByte;
  const end = hit.endByte - mapped.page.startByte;
  assert.ok(start >= 0 && end <= mappedBytes.length);
  assert.equal(mappedBytes.subarray(start, end).toString('utf8'), hit.quote);
  const selection = {
    ...envelope,
    operationId: randomUUID(),
    startByte: hit.startByte,
    endByte: hit.endByte,
  };
  const evidenceUrl = pageUrl + '/evidence';
  const saved = await post(evidenceUrl + binding, selection);
  assert.equal(saved.status(), 200);
  const evidence = parseContract('pdf-page-evidence-response-v2', await saved.json());
  assert.equal(evidence.span.quote, hit.quote);
  assert.equal(evidence.span.quoteSha256, hit.quoteSha256);
  assert.equal(evidence.page, hit.location.page);
  assert.equal(evidence.pageMapSha256, map);
  const repeatedSave = await post(evidenceUrl + binding, selection);
  assert.equal(repeatedSave.status(), 200);
  assert.deepEqual(await repeatedSave.json(), evidence);
  const reopened = await request(evidenceUrl + '/' + evidence.span.id + binding);
  assert.equal(reopened.status(), 200);
  assert.deepEqual(await reopened.json(), evidence);
  const browseMatter = await post('/matters', {
    title: 'Owned PDF browser acceptance',
    reference: 'PDF-UI-' + randomUUID(),
    jurisdiction: 'ireland',
  });
  assert.equal(browseMatter.status(), 201);
  const uiMatter = parseContract('matter-response', await browseMatter.json()).matter.id;
  const matterUrl = origin + '/?view=sources&matter=' + uiMatter;
  const addedText = await post('/matters/' + uiMatter + '/documents-v2', {
    ...envelope,
    operationId: randomUUID(),
    mediaType: 'text/plain',
    intakeProfile: 'docx-txt-intake-v1',
    filename: 'browser-owned.txt',
    contentBase64: Buffer.from('Owned text source. ' + syntheticTerm).toString('base64'),
  });
  assert.equal(addedText.status(), 202);
  const textJob = parseContract('ingestion-response-v2', await addedText.json()).job.id;
  await expect
    .poll(
      async () => {
        const response = await request('/matters/' + uiMatter + '/ingestions-v2/' + textJob);
        if (response.status() === 409) return 'busy';
        assert.equal(response.status(), 200);
        return parseContract('ingestion-job-v2', await response.json()).status;
      },
      { timeout: 60_000 },
    )
    .toBe('succeeded');

  async function openPdfTools() {
    await page.goto(matterUrl);
    await expect(page.getByRole('button', { name: 'Upload files', exact: true })).toBeEnabled();
  }
  await openPdfTools();
  let writes = 0;
  let conflict = false;
  await page.route('**/matters/' + uiMatter + '/documents-v2', async (route) => {
    if (route.request().method() === 'POST') writes++;
    else if (writes && !conflict) {
      conflict = true;
      await route.fulfill({ status: 409, json: {} });
      return;
    }
    await route.fallback();
  });
  await page.getByLabel('Add source files', { exact: true }).setInputFiles({
    name: 'browser-owned.pdf',
    mimeType: 'application/pdf',
    buffer: fixture,
  });
  await expect(page.getByText(/2 of 2 files with readable text/u)).toBeVisible({ timeout: 60_000 });

  expect(conflict).toBe(true);
  expect(writes).toBe(1);
  const filter = page.getByLabel('Filter by file type');
  await filter.selectOption('TXT');
  await page.getByLabel('Sort files').selectOption('Name A–Z');
  await expect(page.locator('.combined-list li')).toHaveCount(1);
  await page.getByRole('link', { name: /browser-owned.txt/u }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(filter).toHaveValue('TXT');
  await expect(page.getByLabel('Sort files')).toHaveValue('Name A–Z');
  await filter.selectOption('All types');

  async function searchInUi(term: string) {
    await page.getByRole('searchbox', { name: 'Search all files', exact: true }).fill(term);
    await page
      .locator('.combined-form')
      .getByRole('button', { name: 'Search', exact: true })
      .click();
    const result = page.getByRole('button', {
      name: 'browser-owned.pdf · p. ' + pageNumber,
      exact: true,
    });
    await expect(result).toBeVisible();
    await result.click();
    await expect(
      page.getByRole('heading', { name: new RegExp('^PDF page ' + pageNumber + '(?:$| ·)') }),
    ).toBeFocused();
  }
  await searchInUi(syntheticTerm);
  const reader = page.getByLabel('Extracted page text', { exact: true });
  const nativeHighlight = () =>
    page.evaluate(() =>
      [...(CSS.highlights.get('source-evidence') ?? [])].flatMap((range) =>
        range instanceof Range ? [range.cloneContents().textContent ?? ''] : [],
      ),
    );
  await expect.poll(nativeHighlight).toEqual([hit.quote]);
  const selectionText = await reader.evaluate((pre) => {
    const text = pre.firstChild;
    const selection = window.getSelection();
    const highlight = [...(CSS.highlights.get('source-evidence') ?? [])][0];
    if (!text || !selection || !(highlight instanceof Range) || !text.textContent)
      throw new Error('The exact source highlight was absent');
    const relative = (highlight.cloneContents().textContent ?? '').search(/[A-Za-z]{5,}/u);
    if (relative < 0) throw new Error('The owned PDF did not expose a selectable word');
    const start = highlight.startOffset + relative;
    selection.setBaseAndExtent(text, start + 5, text, start);
    return selection.toString();
  });
  await page.getByRole('button', { name: 'Use selected text', exact: true }).click();
  await expect(page.getByLabel('Selected evidence', { exact: true })).toHaveText(selectionText);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(selectionText);
  await page.getByRole('button', { name: 'Save evidence', exact: true }).click();
  await expect(page.getByText('Evidence saved to this page.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to results', exact: true }).click();
  await expect(
    page.getByRole('button', {
      name: 'browser-owned.pdf · p. ' + pageNumber,
      exact: true,
    }),
  ).toBeFocused();
  await openPdfTools();
  await searchInUi(syntheticTerm);
  await page.getByRole('button', { name: selectionText, exact: true }).click();
  await expect.poll(nativeHighlight).toEqual([selectionText]);
  await expect(page.getByText('Saved passage opened.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toBeDisabled();

  // The authoritative save commits, then the browser loses its reply.
  await searchInUiAfterReset(syntheticTerm);
  await page.route(
    '**/pages/*/evidence?*',
    async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback();
        return;
      }
      const persisted = await route.fetch();
      assert.equal(persisted.status(), 200);
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Save evidence', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: /check the connection/i })).toBeVisible();
  await page.getByRole('button', { name: 'Back to results', exact: true }).click();
  await searchInUi(syntheticTerm);
  await expect(page.getByRole('button', { name: hit.quote, exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toBeDisabled();

  async function searchInUiAfterReset(term: string) {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(reader).toHaveCount(0);
    await expect(
      page.getByRole('searchbox', { name: 'Search all files', exact: true }),
    ).toHaveValue('');
    await searchInUi(term);
  }

  await page.getByRole('button', { name: 'Back to results', exact: true }).click();
  const legacyOpener = page.getByRole('button', {
    name: 'browser-owned.txt · passage',
    exact: true,
  });
  await legacyOpener.click();
  await expect(
    page.getByRole('region', { name: 'Mixed source reader', exact: true }),
  ).toContainText('Owned text source.');
  await expect.poll(nativeHighlight).toEqual(['Owned text source. ' + syntheticTerm]);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(legacyOpener).toBeFocused();
  // The development renderer can mount twice. Keep access revoked across all reads.
  const deniedPage = new RegExp('/pages/' + pageNumber + '\\?');
  await page.route(deniedPage, (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }),
  );
  await page
    .getByRole('button', { name: 'browser-owned.pdf · p. ' + pageNumber, exact: true })
    .click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'This source is no longer available.' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: 'browser-owned.pdf · p. ' + pageNumber,
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(reader).toHaveCount(0);

  await page.unroute(deniedPage);
  // The isolated controller supplies only passage IDs. Reads and writes go through the actual API.
  await page.setViewportSize({ width: 932, height: 790 });
  await page.goto(origin + '/?view=assistant&matter=' + uiMatter);
  const question = page.getByRole('textbox', { name: 'Question', exact: true });
  await page.getByRole('button', { name: '2 files', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Matter sources' })).toContainText(
    'browser-owned.pdf',
  );
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Key dates' }).click();
  await expect(question).toBeFocused();
  await expect(question).toHaveValue(/deadlines/u);
  await question.fill(syntheticTerm + ' page 2 body');
  await question.press('Enter');
  const answer = page.getByRole('region', { name: 'Answer 1', exact: true });
  const refs = answer.locator('p [data-source]');
  await expect(refs).toHaveCount(2);
  const savedHistory = parseContract(
    'local-history-v2',
    await (await request('/matters/' + uiMatter + '/local-history-v2')).json(),
  );
  const turn = savedHistory.current?.turns[0];
  assert.ok(turn);
  const [pdfHit, text] = turn.claims.map((c) => c.citation);
  assert.ok(
    pdfHit?.location.kind === 'pdf-page' &&
      pdfHit.location.page === 2 &&
      text?.location.kind === 'canonical-text',
  );
  await page.reload();
  await expect(refs).toHaveCount(2);
  await expect(question).toHaveValue('');
  await refs.nth(0).click();
  await expect(reader).toBeVisible();
  await expect(answer).toBeVisible();
  await expect.poll(nativeHighlight).toEqual([pdfHit.quote]);
  await refs.nth(1).click();
  await expect.poll(nativeHighlight).toEqual([text.quote]);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(refs.nth(1)).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await refs.nth(0).click();
  await expect(reader).toBeVisible();
  await expect(answer).toBeHidden();
  await page.getByRole('button', { name: 'Back to answer' }).click();
  await expect(refs.nth(0)).toBeFocused();
  await question.fill('And that clause?');
  await question.press('Enter');
  const followup = page.getByRole('region', { name: 'Answer 2', exact: true });
  await expect(followup.locator('p [data-source]')).toHaveCount(2);
  await page.reload();
  await expect(followup).toBeVisible();
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(answer).toHaveCount(0);
  await page
    .getByRole('combobox', { name: 'Conversation history' })
    .selectOption(savedHistory.current!.id);
  await expect(answer).toBeVisible();
  await expect(followup).toBeVisible();
  await page.setViewportSize({ width: 1060, height: 800 });
  await page.getByLabel('Add source files', { exact: true }).setInputFiles({
    name: docxFilename,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: ownedDocx(),
  });
  await expect(page.getByRole('button', { name: '3 files', exact: true })).toBeVisible({
    timeout: 30000,
  });
  await expect(answer).toContainText('More files are available');
  await question.fill('What is the notice period?');
  await question.press('Enter');
  const docxAnswer = page.getByRole('region', { name: 'Answer 3', exact: true });
  await expect(docxAnswer).toContainText(docxQuote);
  await page.reload();
  await docxAnswer.locator('p [data-source]').first().click();
  await expect.poll(nativeHighlight).toEqual([docxQuote]);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await question.fill('Is subletting prohibited?');
  await question.press('Enter');
  await expect(page.getByRole('region', { name: 'Answer 4', exact: true })).toContainText(
    'No matching passage',
  );
  await page.route('**/local-history-v2', (route) => route.fulfill({ status: 403, json: {} }), {
    times: 1,
  });
  await question.fill('Which files are available?');
  await question.press('Enter');
  await expect(
    page.getByRole('alert').filter({ hasText: 'This source is no longer available.' }),
  ).toBeVisible();
  await expect(answer).toHaveCount(0);
  await expect(page.getByText('Reading the matter files…')).toHaveCount(0);

  assert.deepEqual(external, []);

  await test.info().attach('Verified PDF flow', {
    contentType: 'application/json',
    body: JSON.stringify({
      pdfOriginalSha256: sha,
      pages: source.representation.pageMap.pageCount,
      foundLaterPage: true,
      browserUploadSearchPageAndSelection: true,
      mixedLegacyReader: true,
      externalRequests: 0,
    }),
  });
});
