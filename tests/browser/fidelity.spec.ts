import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { FIDELITY_EXPORT_MAX_BYTES, parseContract } from '@open-legal-workbench/contracts';
import type { FidelityReview } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import {
  contractResponse,
  createMatter,
  docxQuote,
  ownedDocx,
  ownedUnsupportedPreviewDocx,
  post,
  uploadDocx,
  waitForDocument,
} from './support/api.js';
import {
  completeScopedReview,
  fidelity,
  fidelityPath,
  fidelityWorkspace,
  openFidelity,
  seedFidelity,
} from './support/fidelity.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, section, showSource, signIn } from './support/ui.js';

test('a real DOCX comparison saves an exact-version scoped review and reloads immutable history', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const source = await seedFidelity(page, 'browser fidelity comparison');
  await openFidelity(page, source);
  await expect(
    page
      .frameLocator('iframe[title="Original DOCX preview"]')
      .getByText(docxQuote, { exact: true }),
  ).toBeVisible();
  const zoom = fidelity(page).getByRole('combobox', { name: 'Preview zoom', exact: true });
  await expect(zoom).toHaveValue('fit');
  await zoom.selectOption('1');
  await expect(zoom).toHaveValue('1');
  await zoom.selectOption('fit');
  const expectFit = async () => {
    await expect
      .poll(
        () =>
          page
            .frameLocator('iframe[title="Original DOCX preview"]')
            .locator('section.docx')
            .first()
            .evaluate((element) => {
              const bounds = element.getBoundingClientRect();
              return bounds.width > 0 && bounds.left >= -1 && bounds.right <= window.innerWidth + 1;
            }),
        { message: 'Fit width must keep the original page inside the actual preview viewport.' },
      )
      .toBe(true);
  };
  if (
    surface === 'built' &&
    process.env.LEGAL_BROWSER_FIDELITY_CAPTURE === '1' &&
    !process.env.CI
  ) {
    const directory = resolve(import.meta.dirname, '../../.artifacts/web-fidelity');
    await mkdir(directory, { recursive: true });
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expectFit();
      await fidelity(page)
        .getByRole('heading', { name: 'Extraction fidelity review', exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(directory, `${width}-comparison.png`) });
      await fidelity(page)
        .getByRole('textbox', { name: 'Comparison scope', exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(directory, `${width}-form.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  const original = await fidelityWorkspace(page, source);
  expect(original.binding.documentContentSha256).toBe(
    createHash('sha256').update(ownedDocx()).digest('hex'),
  );
  expect(original.records).toEqual([]);
  await completeScopedReview(page);
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${fidelityPath(source)}/fidelity-reviews` &&
      response.request().method() === 'POST',
  );
  await fidelity(page).getByRole('button', { name: 'Save fidelity review', exact: true }).click();
  const { record } = await contractResponse('fidelity-review-response', await saved, 201);
  expect(record.binding).toEqual(original.binding);
  expect(record.status).toBe('scope-reviewed-no-discrepancy');
  expect(record.humanReview).toBe('scope-specific-self-attestation');
  expect(record.legalAcceptance).toBe('not-assessed');
  expect(record.review.checks).toHaveLength(11);
  await expect(
    fidelity(page).getByRole('heading', { name: 'Saved fidelity reviews', exact: true }),
  ).toBeVisible();
  const exportRegion = fidelity(page).getByRole('region', {
    name: 'Private evaluation export',
    exact: true,
  });
  await expect(exportRegion).toContainText('Exporting does not admit a case');
  const exportedResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${fidelityPath(source)}/fidelity-export` &&
      response.request().method() === 'GET',
  );
  const downloadEvent = page.waitForEvent('download');
  await exportRegion.getByRole('button', { name: 'Export review history', exact: true }).click();
  const exported = await contractResponse('fidelity-export', await exportedResponse, 200);
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe(`web-fidelity-${source.documentId}.json`);
  expect(await download.failure()).toBeNull();
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of stream) {
    if (!Buffer.isBuffer(chunk)) throw new Error('Expected a binary private export stream.');
    length += chunk.byteLength;
    expect(length).toBeLessThanOrEqual(FIDELITY_EXPORT_MAX_BYTES);
    chunks.push(chunk);
  }
  const downloaded = parseContract(
    'fidelity-export',
    JSON.parse(Buffer.concat(chunks).toString('utf8')),
  );
  expect(downloaded).toEqual(exported);
  expect(downloaded.binding).toEqual(original.binding);
  expect(downloaded.records).toEqual([record]);
  expect(downloaded.semantics.admission).toBe('not-assessed');
  expect(downloaded.document.extractionVersion.normalizedText).toBe(
    original.document.extractionVersion.normalizedText,
  );
  if (
    surface === 'built' &&
    process.env.LEGAL_BROWSER_FIDELITY_CAPTURE === '1' &&
    !process.env.CI
  ) {
    const directory = resolve(import.meta.dirname, '../../.artifacts/web-fidelity');
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await exportRegion.scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(directory, `${width}-export.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await page.reload();
  await page.getByRole('button', { name: 'Compare original', exact: true }).click();
  await expect(fidelity(page)).toBeVisible();
  expect((await fidelityWorkspace(page, source)).records).toEqual([record]);
  await fidelity(page)
    .getByRole('region', { name: 'Saved fidelity reviews', exact: true })
    .locator('summary')
    .filter({ hasText: 'Scope reviewed, no discrepancy recorded' })
    .click();
  await expect(fidelity(page).getByText(record.scope.contentScope, { exact: true })).toBeVisible();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectFit();
    await expect(
      fidelity(page).getByRole('button', { name: 'Save fidelity review', exact: true }),
    ).toBeVisible();
    await expectNoOverflow(page);
  }
});

test('a late private export cannot download after exact source access is revoked', async ({
  page,
  control,
}) => {
  await signIn(page);
  const source = await seedFidelity(page, 'fidelity export source revocation');
  await openFidelity(page, source);
  const gate = await responseGate(page, `/api${fidelityPath(source)}/fidelity-export`, 'GET');
  try {
    await fidelity(page)
      .getByRole('button', { name: 'Export review history', exact: true })
      .click();
    expect((await gate.captured()).status).toBe(200);
    await control.setSourceAccess(source.matterId, source.documentId, false);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(fidelity(page)).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Export review history', exact: true, includeHidden: true }),
    ).toHaveCount(0);
    const unexpectedDownload = page.waitForEvent('download', { timeout: 750 }).then(
      () => true,
      () => false,
    );
    await gate.release();
    expect(
      await unexpectedDownload,
      'An obsolete authorized response must not create a private file after denial.',
    ).toBe(false);
    const denied = await page.request.get(`/api${fidelityPath(source)}/fidelity-export`);
    expect(denied.status()).toBe(404);
  } finally {
    await gate.dispose();
    await control.setSourceAccess(source.matterId, source.documentId, true);
  }
});

test('a partial discrepancy keeps an exact decomposed Unicode extraction anchor', async ({
  page,
}) => {
  await signIn(page);
  const source = await seedFidelity(
    page,
    'Unicode fidelity observation',
    '05-unicode-decomposed.docx',
  );
  await openFidelity(page, source);
  const workspace = fidelity(page);
  const current = await fidelityWorkspace(page, source);
  const quote = 'Cafe\u0301; composed é differs from e\u0301.';
  expect(current.document.extractionVersion.normalizedText).toContain(quote);
  let submitted = 0;
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname === `/api${fidelityPath(source)}/fidelity-reviews` &&
      request.method() === 'POST'
    )
      submitted++;
  });
  await workspace.getByRole('textbox', { name: 'Comparison scope', exact: true }).fill('   ');
  await workspace.getByRole('button', { name: 'Save fidelity review', exact: true }).click();
  await expect(workspace.getByRole('alert')).toBeVisible();
  expect(submitted, 'Whitespace validation must fail before sending or freezing a review.').toBe(0);
  await expect(
    workspace.getByRole('textbox', { name: 'Comparison scope', exact: true }),
  ).toBeEditable();
  await expect(
    workspace.getByRole('button', { name: 'Retry saving review', exact: true }),
  ).toHaveCount(0);
  await workspace
    .getByRole('textbox', { name: 'Comparison scope', exact: true })
    .fill('Owned sampled Unicode comparison; all other features remain unassessed.');
  await workspace.getByRole('combobox', { name: 'Coverage', exact: true }).selectOption('sample');
  await workspace
    .getByRole('combobox', { name: 'Body and Unicode result', exact: true })
    .selectOption('discrepancy');
  await workspace
    .getByRole('textbox', { name: 'Body and Unicode reason', exact: true })
    .fill('Owned synthetic discrepancy observation, not a claim about renderer accuracy.');
  await workspace.getByRole('button', { name: 'Add discrepancy', exact: true }).click();
  const finding = workspace.getByRole('group', { name: 'Discrepancy 1', exact: true });
  await finding
    .getByRole('combobox', { name: 'Dimension', exact: true })
    .selectOption('body-and-unicode');
  await finding.getByRole('combobox', { name: 'Severity', exact: true }).selectOption('unknown');
  await finding
    .getByRole('textbox', { name: 'Original locator', exact: true })
    .fill('Synthetic body paragraph 4; descriptive locator only.');
  await finding
    .getByRole('textbox', { name: 'Description', exact: true })
    .fill('Owned synthetic finding retaining the exact decomposed extraction sequence.');
  await finding
    .getByRole('textbox', { name: 'Exact extracted passage (optional)', exact: true })
    .fill(quote);
  await finding.getByRole('button', { name: 'Locate exact passage', exact: true }).click();
  await workspace
    .getByRole('checkbox', { name: 'I understand the browser preview limitations', exact: true })
    .check();
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${fidelityPath(source)}/fidelity-reviews` &&
      response.request().method() === 'POST',
  );
  await workspace.getByRole('button', { name: 'Save fidelity review', exact: true }).click();
  const { record } = await contractResponse('fidelity-review-response', await saved, 201);
  expect(record.status).toBe('discrepancies-recorded');
  expect(record.review.completion).toBe('partial');
  expect(record.review.checks.filter((check) => check.status === 'not-assessed')).toHaveLength(10);
  const anchor = record.review.findings[0]?.extractionEvidence;
  expect(anchor).not.toBeNull();
  if (!anchor) throw new Error('The owned exact extraction anchor is unavailable.');
  const bytes = Buffer.from(current.document.extractionVersion.normalizedText);
  expect(anchor.startByte).toBe(bytes.indexOf(Buffer.from(quote)));
  expect(anchor.endByte).toBe(anchor.startByte + Buffer.byteLength(quote));
  expect(bytes.subarray(anchor.startByte, anchor.endByte).toString()).toBe(quote);
  expect((await fidelityWorkspace(page, source)).records).toEqual([record]);
});

test('source revalidation removes the preview and draft before a revoked source is shown again', async ({
  page,
  control,
}) => {
  await signIn(page);
  const source = await seedFidelity(page, 'fidelity source revocation');
  await openFidelity(page, source);
  await fidelity(page)
    .getByRole('textbox', { name: 'Comparison scope', exact: true })
    .fill('Owned private fidelity draft before revocation.');
  await section(page, 'Reviews');
  const gate = await responseGate(page, `/api${fidelityPath(source)}`, 'GET', { all: true });
  try {
    await section(page, 'Sources');
    expect((await gate.captured()).status).toBe(200);
    await expect(page.locator('iframe[title="Original DOCX preview"]')).toHaveCount(0);
    await expect(fidelity(page)).toHaveCount(0);
    await gate.release();
    await expect(fidelity(page)).toBeVisible();
    await expect(
      fidelity(page).getByRole('textbox', { name: 'Comparison scope', exact: true }),
    ).toHaveValue('Owned private fidelity draft before revocation.');
  } finally {
    await gate.dispose();
  }
  try {
    await control.setSourceAccess(source.matterId, source.documentId, false);
    await section(page, 'Reviews');
    await section(page, 'Sources');
    await expect(fidelity(page)).toHaveCount(0);
    await expect(page.locator('iframe[title="Original DOCX preview"]')).toHaveCount(0);
    await expect(
      page.getByLabel(`Extracted text of ${source.filename}`, { exact: true }),
    ).toHaveCount(0);
    await expect
      .poll(() =>
        page.locator('.source-workspace').evaluate((root) => {
          const text = root.textContent ?? '';
          const values = [...root.querySelectorAll('input,textarea')].map((element) =>
            element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
              ? element.value
              : '',
          );
          return (
            !text.includes('Owned private fidelity draft') &&
            values.every((value) => !value.includes('Owned private fidelity draft'))
          );
        }),
      )
      .toBe(true);
  } finally {
    await control.setSourceAccess(source.matterId, source.documentId, true);
  }
});

test('an older committed fidelity response cannot restore content after source denial', async ({
  page,
  control,
}) => {
  await signIn(page);
  const source = await seedFidelity(page, 'fidelity late save denial');
  await openFidelity(page, source);
  await completeScopedReview(page);
  const gate = await responseGate(page, `/api${fidelityPath(source)}/fidelity-reviews`, 'POST');
  try {
    await fidelity(page).getByRole('button', { name: 'Save fidelity review', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(201);
    const committed = parseContract('fidelity-review-response', captured.body).record;
    expect((await fidelityWorkspace(page, source)).records).toEqual([committed]);
    await control.setSourceAccess(source.matterId, source.documentId, false);
    await section(page, 'Reviews');
    await section(page, 'Sources');
    await expect(fidelity(page)).toHaveCount(0);
    await gate.release();
    const denied = await page.request.get(`/api${fidelityPath(source)}/fidelity`);
    expect(denied.status()).toBe(404);
    await denied.dispose();
    await expect(fidelity(page)).toHaveCount(0);
    await expect(page.locator('iframe[title="Original DOCX preview"]')).toHaveCount(0);
    await expect(page.getByText(committed.scope.contentScope, { exact: true })).toHaveCount(0);
  } finally {
    await control.setSourceAccess(source.matterId, source.documentId, true);
    await gate.dispose();
  }
});

test('DOCX external relationships stay inert inside the self-hosted original preview', async ({
  page,
}) => {
  await signIn(page);
  const source = await seedFidelity(
    page,
    'inert DOCX external relationship',
    '25-external-hyperlink.docx',
  );
  const origin = new URL(page.url()).origin;
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin)
      requests.push(url.origin);
  });
  await openFidelity(page, source);
  const preview = page.frameLocator('iframe[title="Original DOCX preview"]');
  await expect(preview.getByText(docxQuote, { exact: true })).toBeVisible();
  await expect(preview.getByText('Synthetic external link', { exact: true })).toBeVisible();
  await expect(preview.locator('a[href]')).toHaveCount(0);
  expect(requests, 'The real DOCX preview must not contact external destinations.').toEqual([]);
});

test('an uncertain fidelity save retries the same immutable request and preserves one record', async ({
  page,
}) => {
  await signIn(page);
  const source = await seedFidelity(page, 'fidelity uncertain save');
  await openFidelity(page, source);
  await completeScopedReview(page);
  const gate = await responseGate(page, `/api${fidelityPath(source)}/fidelity-reviews`, 'POST');
  let committed: FidelityReview | undefined;
  try {
    await fidelity(page).getByRole('button', { name: 'Save fidelity review', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(201);
    committed = parseContract('fidelity-review-response', captured.body).record;
    expect((await fidelityWorkspace(page, source)).records).toEqual([committed]);
    await gate.abortDelivery();
  } finally {
    // The server committed the real write. Abort only delivery of its response.
    await gate.dispose();
  }
  await expect(
    fidelity(page).getByRole('button', { name: 'Retry saving review', exact: true }),
  ).toBeVisible();
  await expect(
    fidelity(page).getByRole('textbox', { name: 'Comparison scope', exact: true }),
  ).toBeDisabled();
  const recovered = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${fidelityPath(source)}/fidelity-reviews` &&
      response.request().method() === 'POST',
  );
  await fidelity(page).getByRole('button', { name: 'Retry saving review', exact: true }).click();
  const { record } = await contractResponse('fidelity-review-response', await recovered, 201);
  expect(record).toEqual(committed);
  expect((await fidelityWorkspace(page, source)).records).toEqual([committed]);
});

for (const event of ['focus', 'visibilitychange'] as const)
  test(`${event} rechecks exact comparison access and evicts a newly revoked original`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const source = await seedFidelity(page, `fidelity ${event} revalidation`);
    await openFidelity(page, source);
    await expect(
      page
        .frameLocator('iframe[title="Original DOCX preview"]')
        .getByText(docxQuote, { exact: true }),
    ).toBeVisible();
    const draft = `Owned private ${event} fidelity draft.`;
    await fidelity(page)
      .getByRole('textbox', { name: 'Comparison scope', exact: true })
      .fill(draft);
    const dispatch = () =>
      page.evaluate((name) => {
        if (name === 'focus') window.dispatchEvent(new Event(name));
        else document.dispatchEvent(new Event(name));
      }, event);
    const gate = await responseGate(page, `/api${fidelityPath(source)}/fidelity`, 'GET', {
      all: true,
    });
    try {
      await dispatch();
      expect((await gate.captured()).status).toBe(200);
      await expect(fidelity(page)).toHaveCount(0);
      await expect(page.locator('iframe[title="Original DOCX preview"]')).toHaveCount(0);
      await gate.release();
      await expect(fidelity(page)).toBeVisible();
      await expect(
        fidelity(page).getByRole('textbox', { name: 'Comparison scope', exact: true }),
      ).toHaveValue(draft);
    } finally {
      await gate.dispose();
    }
    try {
      await control.setSourceAccess(source.matterId, source.documentId, false);
      await dispatch();
      await expect(fidelity(page)).toHaveCount(0);
      await expect(page.locator('iframe[title="Original DOCX preview"]')).toHaveCount(0);
      await expect(
        page.getByRole('textbox', { name: 'Comparison scope', exact: true, includeHidden: true }),
      ).toHaveCount(0);
    } finally {
      await control.setSourceAccess(source.matterId, source.documentId, true);
    }
  });

test('a delayed original DOCX response cannot render after switching to another exact source', async ({
  page,
}) => {
  await signIn(page);
  const source = await seedFidelity(page, 'late original binary response');
  const otherFilename = 'Owned other Unicode original.docx';
  const otherId = await uploadDocx(
    page,
    source.matterId,
    otherFilename,
    '05-unicode-decomposed.docx',
  );
  await page.goto(`/?matter=${source.matterId}`);
  await showSource(page, source.filename);
  const gate = await responseGate(page, `/api${fidelityPath(source)}/original`, 'GET', {
    binary: true,
  });
  try {
    await page.getByRole('button', { name: 'Compare original', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(200);
    expect(captured.body).toEqual({ byteLength: ownedDocx().byteLength });
    await showSource(page, otherFilename);
    await page.getByRole('button', { name: 'Compare original', exact: true }).click();
    await expect(fidelity(page)).toBeVisible();
    await gate.release();
    await expect(fidelity(page).getByText(otherFilename, { exact: true })).toBeVisible();
    await expect(fidelity(page).getByText(source.filename, { exact: true })).toHaveCount(0);
    await expect(
      page
        .frameLocator('iframe[title="Original DOCX preview"]')
        .getByText('﻿Éire; Café; composed é differs from é.', { exact: true }),
    ).toBeVisible();
    const active = await fidelityWorkspace(page, { ...source, documentId: otherId });
    expect(active.document.id).toBe(otherId);
    expect(active.binding.documentContentSha256).toBe(
      createHash('sha256').update(ownedDocx('05-unicode-decomposed.docx')).digest('hex'),
    );
  } finally {
    await gate.dispose();
  }
});

for (const variant of ['pict-namespace', 'alternate-main'] as const)
  test(`${variant} unsupported original preview retains exact download and explicit external-app observations`, async ({
    page,
  }) => {
    await signIn(page);
    const matter = await createMatter(page, 'unsupported browser DOCX preview');
    const bytes = ownedUnsupportedPreviewDocx(variant);
    const filename = `Owned unsupported ${variant} original.docx`;
    const { job } = await post(
      page,
      'ingestion-response',
      `/matters/${matter.id}/documents`,
      {
        filename,
        mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        contentBase64: bytes.toString('base64'),
      },
      202,
    );
    const source = {
      matterId: matter.id,
      documentId: await waitForDocument(page, matter.id, job.id),
      filename,
    };
    await openFidelity(page, source);
    const workspace = fidelity(page);
    await expect(
      workspace.getByRole('alert').filter({ hasText: 'cannot be previewed safely' }),
    ).toBeVisible();
    await expect(
      workspace.getByRole('checkbox', { name: 'I opened the original DOCX preview', exact: true }),
    ).toBeDisabled();
    const downloadEvent = page.waitForEvent('download');
    await workspace
      .getByRole('link', { name: 'Download exact original DOCX', exact: true })
      .click();
    const download = await downloadEvent;
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
    expect(Buffer.concat(chunks)).toEqual(bytes);
    await workspace
      .getByRole('textbox', { name: 'Comparison scope', exact: true })
      .fill(
        'Owned fabricated external-app observation for browser regression only; not actual Word execution.',
      );
    await workspace
      .getByRole('checkbox', {
        name: 'I opened the exact downloaded original in an approved document app',
        exact: true,
      })
      .check();
    await expect(
      workspace.getByRole('textbox', { name: 'Application name', exact: true }),
    ).toBeVisible();
    await workspace.getByRole('button', { name: 'Save fidelity review', exact: true }).click();
    await expect(
      workspace.getByRole('alert').filter({ hasText: 'Record the approved document application' }),
    ).toBeVisible();
    await expect(
      workspace.getByRole('textbox', { name: 'Application name', exact: true }),
    ).toBeEditable();
    await workspace
      .getByRole('textbox', { name: 'Application name', exact: true })
      .fill('Fabricated browser regression application');
    await workspace
      .getByRole('textbox', { name: 'Application version', exact: true })
      .fill('synthetic-1');
    await workspace
      .getByRole('checkbox', { name: 'I understand the browser preview limitations', exact: true })
      .check();
    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api${fidelityPath(source)}/fidelity-reviews` &&
        response.request().method() === 'POST',
    );
    await workspace.getByRole('button', { name: 'Save fidelity review', exact: true }).click();
    const { record } = await contractResponse('fidelity-review-response', await saved, 201);
    expect(record.review.originalOpened).toBe(true);
    expect(record.review.application).toEqual({
      name: 'Fabricated browser regression application',
      version: 'synthetic-1',
    });
    expect(record.status).toBe('partial');
    expect(record.binding.documentContentSha256).toBe(
      createHash('sha256').update(bytes).digest('hex'),
    );
    expect(record.legalAcceptance).toBe('not-assessed');
  });
