import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseContract } from '@open-legal-workbench/contracts';
import { expect, test } from '@playwright/test';

function ownedStandardFontPdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
    ...[7, 8, 9].map(
      (stream) =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 6 0 R >> >> /Contents ${stream} 0 R >>`,
    ),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ...[1, 2, 3].map((page) => {
      const stream = `BT /F1 18 Tf 1 0 0 1 72 700 Tm (DOCUMENT PAGE ${page} EVIDENCE) Tj ET\n`;
      return `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`;
    }),
  ];
  let content = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(content);
    content += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const crossReference = Buffer.byteLength(content);
  content += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) content += `${String(offset).padStart(10, '0')} 00000 n \n`;
  content += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${crossReference}\n%%EOF\n`;
  return Buffer.from(content);
}

test.skip(
  !process.env.LEGAL_BROWSER_ORIGINAL_PDF_ORIGIN,
  'Requires the verified isolated renderer stage',
);

test('renderer notices lead to the three verified Liberation source files only', async ({
  request,
}) => {
  const renderer = process.env.LEGAL_BROWSER_ORIGINAL_PDF_ORIGIN;
  assert.ok(renderer);
  const lock = JSON.parse(
    await readFile(
      new URL('../../experiments/pdf-page-renderer/font-source-lock.json', import.meta.url),
      'utf8',
    ),
  ) as {
    files: { path: string; bytes: number; sha256: string }[];
  };
  assert.equal(lock.files.length, 3);
  const font = await request.get(renderer + '/pdfjs/standard_fonts/LiberationSans-Regular.ttf');
  assert.equal(font.status(), 200);
  assert.equal(font.headers().link, '</THIRD_PARTY_NOTICES.txt>; rel="license"');
  const response = await request.get(renderer + '/THIRD_PARTY_NOTICES.txt');
  assert.equal(response.status(), 200);
  const text = await response.text();
  assert.ok(text.includes('pdfjs/standard_fonts/LICENSE_LIBERATION'));
  const base = renderer + '/sources/liberation/';
  assert.deepEqual(
    text.split('\n').filter((line) => line.startsWith(base)),
    lock.files.map((item) => base + item.path),
  );
  for (const item of lock.files) {
    const download = await request.get(base + item.path);
    assert.equal(download.status(), 200);
    assert.equal(
      download.headers()['content-disposition'],
      'attachment; filename="' + item.path + '"',
    );
    assert.equal(download.headers()['content-type'], 'application/octet-stream');
    const data = await download.body();
    assert.equal(data.length, item.bytes);
    assert.equal(createHash('sha256').update(data).digest('hex'), item.sha256);
  }
  for (const path of [
    '/sources/liberation/',
    '/sources/liberation/other.tar.gz',
    '/stage-manifest.json',
    '/fixtures/manifest.json',
    '/sources/liberation/' + lock.files[0]!.path + '?query=1',
  ]) {
    assert.equal((await request.get(renderer + path)).status(), 404);
  }
  const exact = base + lock.files[0]!.path;
  assert.equal((await request.get(exact, { headers: { Cookie: 'owned-probe=1' } })).status(), 403);
  assert.equal(
    (await request.get(exact, { headers: { Authorization: 'Bearer synthetic-probe' } })).status(),
    403,
  );
  assert.equal((await request.post(exact)).status(), 403);
});

test('Search opens the physical PDF page and native visual drag saves exact evidence', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const appOrigin = process.env.LEGAL_BROWSER_BUILT_ORIGIN;
  const renderer = process.env.LEGAL_BROWSER_ORIGINAL_PDF_ORIGIN;
  assert.ok(appOrigin && renderer && new URL(appOrigin).hostname !== new URL(renderer).hostname);
  const blocked: string[] = [];
  await page.route('**/*', async (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin === renderer) {
      assert.equal((await route.request().allHeaders()).cookie, undefined);
    } else if (origin !== appOrigin) {
      blocked.push(origin);
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.goto(appOrigin);
  await page.getByRole('button', { name: 'Open local workspace', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  const request = (path: string) => page.request.get(appOrigin + '/api' + path);
  const post = (path: string, data: object) =>
    page.request.post(appOrigin + '/api' + path, {
      data,
      headers: { Origin: appOrigin, 'Sec-Fetch-Site': 'same-origin' },
    });
  const capabilities = parseContract(
    'document-capabilities-v2',
    await (await request('/document-capabilities-v2')).json(),
  );
  assert.ok(capabilities.pdf.available);
  const originResult = parseContract(
    'pdf-viewer-capability-v2',
    await (await request('/pdf-viewer-capability-v2')).json(),
  );
  assert.equal(originResult.origin, renderer);
  const created = await post('/matters', {
    title: 'Owned original PDF browser proof',
    reference: 'VISUAL-' + randomUUID(),
    jurisdiction: 'ireland',
  });
  assert.equal(created.status(), 201);
  const { matter } = parseContract('matter-response', await created.json());
  const base = '/matters/' + matter.id;
  const fixture = ownedStandardFontPdf();
  const envelope = { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1' } as const;
  const upload = {
    ...envelope,
    operationId: randomUUID(),
    filename: 'visual-owned.pdf',
    mediaType: 'application/pdf',
    intakeProfile: 'native-pdf-intake-v1',
    configurationSha256: capabilities.pdf.configurationSha256,
    contentBase64: fixture.toString('base64'),
  };
  let accepted = await post(base + '/documents-v2', upload);
  for (let retry = 0; retry < 3 && accepted.status() === 409; retry += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    accepted = await post(base + '/documents-v2', upload);
  }
  assert.equal(accepted.status(), 202);
  const { job } = parseContract('ingestion-response-v2', await accepted.json());
  await expect
    .poll(
      async () => {
        const response = await request(base + '/ingestions-v2/' + job.id);
        return response.ok()
          ? parseContract('ingestion-job-v2', await response.json()).status
          : 'busy';
      },
      { timeout: 60_000 },
    )
    .toBe('succeeded');
  const committed = parseContract(
    'ingestion-job-v2',
    await (await request(base + '/ingestions-v2/' + job.id)).json(),
  );
  assert.equal(committed.original.kind, 'committed');
  const source = base + '/documents-v2/committed/' + committed.original.documentVersion.id;
  const detail = parseContract(
    'document-response-v2',
    await (await request(source)).json(),
  ).document;
  assert.ok(detail.kind === 'committed' && detail.representation.state === 'pdf-page-text');
  const queryParameters = new URLSearchParams({
    extraction: detail.representation.extractionVersion.id,
    map: detail.representation.pageMap.sha256,
  });
  const pageUrl = source + '/pages/2?' + queryParameters.toString();
  const exact = parseContract('pdf-page-response-v2', await (await request(pageUrl)).json());
  const word = exact.canonicalText.match(/[A-Za-z]{6,}/u)?.[0];
  assert.ok(word);

  await page.goto(appOrigin + '/?view=sources&matter=' + matter.id);
  await page.getByRole('searchbox', { name: 'Search all files', exact: true }).fill(word);
  await page.locator('.combined-form').getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: 'visual-owned.pdf · p. 2', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Original page', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const iframe = page.locator('.pdf-original-view iframe');
  await expect(iframe).toBeVisible({ timeout: 20_000 });
  await expect(iframe).toHaveAttribute('src', renderer + '/realm.html');
  const frame = page.frameLocator('.pdf-original-view iframe');
  await expect(frame.getByLabel('Original physical page 2', { exact: true })).toBeVisible();
  const useSelection = frame.getByRole('button', { name: 'Use selected text', exact: true });
  await expect(useSelection).toBeVisible();
  const text = frame.locator('.textLayer span').filter({ hasText: word }).first();
  await text.scrollIntoViewIfNeeded();
  const geometry = await text.evaluate((span, selectedWord) => {
    const node = span.firstChild;
    if (!(node instanceof Text)) throw new Error('Expected an admitted text node');
    const index = node.data.indexOf(selectedWord);
    if (index < 0) throw new Error('Expected the owned fixture word');
    const position = (offset: number) => {
      const caret = document.createRange();
      caret.setStart(node, offset);
      caret.collapse(true);
      const box = caret.getBoundingClientRect();
      return { x: box.left, y: box.top + box.height / 2 };
    };
    return [position(index), position(index + selectedWord.length)] as const;
  }, word);
  const frameBox = await iframe.boundingBox();
  assert.ok(frameBox);
  await page.mouse.move(frameBox.x + geometry[1].x, frameBox.y + geometry[1].y);
  await page.mouse.down();
  await page.mouse.move(frameBox.x + geometry[0].x, frameBox.y + geometry[0].y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => text.evaluate(() => window.getSelection()?.toString())).toBe(word);
  await useSelection.click();
  await expect(page.getByLabel('Selected evidence', { exact: true })).toHaveText(word);
  await useSelection.focus();
  await useSelection.press('Tab');
  await expect(page.getByRole('button', { name: 'Save evidence', exact: true })).toBeFocused();
  // Return to the native frame before checking the separate pointer save handoff.
  await useSelection.focus();

  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().includes('/pages/2/evidence?'),
  );
  await page.getByRole('button', { name: 'Save evidence', exact: true }).click();
  const response = await responsePromise;
  assert.equal(response.status(), 200);
  const evidence = parseContract('pdf-page-evidence-response-v2', await response.json());
  assert.equal(evidence.page, 2);
  assert.equal(evidence.span.quote, word);
  assert.equal(evidence.pageMapSha256, exact.pageMapSha256);
  assert.equal(
    Buffer.from(exact.canonicalText)
      .subarray(
        evidence.span.startByte - exact.page.startByte,
        evidence.span.endByte - exact.page.startByte,
      )
      .toString(),
    word,
  );
  const reopened = await request(
    source + '/pages/2/evidence/' + evidence.span.id + '?' + queryParameters.toString(),
  );
  assert.equal(reopened.status(), 200);
  assert.deepEqual(parseContract('pdf-page-evidence-response-v2', await reopened.json()), evidence);
  await useSelection.focus();
  await useSelection.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Extracted text', exact: true })).toBeFocused();
  await expect(page.getByLabel('Selected evidence', { exact: true })).toHaveText(word);
  const blockedAsset = await page.request.get(renderer + '/api/matters');
  assert.equal(blockedAsset.status(), 404);
  const rejectedCookie = await page.request.get(renderer + '/realm.html', {
    headers: { Cookie: 'owned-probe=1' },
  });
  assert.equal(rejectedCookie.status(), 403);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(iframe).toHaveCount(0);
  assert.deepEqual(blocked, []);
});
